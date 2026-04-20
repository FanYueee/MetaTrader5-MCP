import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  ensureExtension,
  isAbsolutePathLike,
  resolveInsideRoot,
  toNativeFsPath,
  toWindowsPath,
  toWindowsRelativePath,
} from './path-utils.js';
import {
  ParsedBacktestReport,
  analyzeBacktestReportFile,
  generateCleanHtmlReport,
  generateMarkdownReport,
} from './report-parser.js';
import {
  analyzeOptimizationReportFile,
  type ParsedOptimizationReport,
} from './optimization-report.js';
import {
  applyOptimizationPassToSetEntries,
  extractEaInputsFromFile,
  formatSetScalar,
  parseSetFileFromPath,
  renderSetFileContent,
  type ExtractEaInputsResult,
  type SetFileEntry,
} from './set-file.js';
import {
  buildBacktestExperimentRecord,
  buildOptimizationExperimentRecord,
  buildWalkForwardExperimentRecord,
  compareExperimentRecords,
  getExperimentRecord,
  listExperimentRecords,
  saveExperimentRecord,
  sliceBacktestPerformance,
  type ExperimentComparison,
  type ExperimentListOptions,
  type ExperimentRecord,
  type PerformanceSliceBy,
  type PerformanceSliceReport,
  type PerformanceTimeBasis,
} from './experiments.js';
import {
  aggregateWalkForwardResults,
  buildWalkForwardWindows,
  type WalkForwardAggregateReport,
  type WalkForwardMode,
  type WalkForwardSummaryMetrics,
  type WalkForwardWindow,
} from './walk-forward.js';

const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

export type Mt5Model = 'every_tick' | 'ohlc_m1' | 'open_prices' | 'math' | 'real_ticks';
export type Mt5ExecutionMode = 'normal' | 'random_delay';
export type Mt5OptimizationMode = 'slow_complete' | 'fast_genetic' | 'all_market_watch';
export type Mt5OptimizationCriterion =
  | 'balance_max'
  | 'balance_profitability_max'
  | 'balance_expected_payoff_max'
  | 'drawdown_min'
  | 'recovery_factor_max'
  | 'sharpe_ratio_max'
  | 'custom_max'
  | 'complex_max';
export type Mt5ForwardMode = 'off' | 'half' | 'third' | 'quarter' | 'custom';

export interface Mt5Environment {
  runtime: 'windows' | 'wsl' | 'other';
  workspaceDir: string;
  portableMode: boolean;
  timeoutMs: number;
  terminalExecutableNative: string;
  terminalExecutableWindows: string;
  metaeditorExecutableNative: string;
  metaeditorExecutableWindows: string;
  installDirNative: string;
  installDirWindows: string;
  dataDirNative: string;
  dataDirWindows: string;
  expertsDirNative: string;
  profilesTesterDirNative: string;
  mt5ReportDirNative: string;
  artifactRootNative: string;
  artifactReportsDirNative: string;
  artifactConfigsDirNative: string;
  sharedLockFileNative: string;
}

export interface Mt5EnvironmentInspection {
  ready: boolean;
  issues: string[];
  runtime: Mt5Environment['runtime'];
  portableMode?: boolean;
  paths: Partial<Record<string, string>>;
}

export interface EaWriteResult {
  sourcePath: string;
  binaryPath: string;
  relativeExpertPath: string;
}

export interface SetFileWriteResult {
  setFilePath: string;
  relativeSetFilePath: string;
}

export interface ProcessExecutionResult {
  command: string;
  args: string[];
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

export interface CompileResult {
  success: boolean;
  sourcePath: string;
  binaryPath: string;
  logPath: string;
  logText?: string;
  errors: number;
  warnings: number;
  process: ProcessExecutionResult;
}

interface ResearchMetadataOptions {
  tags?: string[];
  notes?: string;
  recordExperiment?: boolean;
  strategyName?: string;
  sourcePath?: string;
  binaryPath?: string;
  family?: string;
  parentIds?: string[];
  baselineExperimentIds?: string[];
}

export interface BacktestOptions {
  expertPath: string;
  symbol: string;
  period: string;
  fromDate: string;
  toDate: string;
  deposit?: number;
  currency?: string;
  leverage?: string;
  login?: string;
  model?: Mt5Model;
  executionMode?: Mt5ExecutionMode;
  executionDelayMs?: number;
  allowDllImport?: boolean;
  setFile?: string;
  useRemote?: boolean;
  useCloud?: boolean;
  visual?: boolean;
  timeoutMs?: number;
  reportStem?: string;
}

export interface BacktestOptions extends ResearchMetadataOptions {}

export interface BacktestResult {
  experimentId?: string;
  runId: string;
  configPath: string;
  reportPath: string;
  mt5ReportPath: string;
  process: ProcessExecutionResult;
  autoCompile?: CompileResult;
  report: ParsedBacktestReport;
}

export interface BacktestSourceOptions extends Omit<BacktestOptions, 'expertPath' | 'setFile'> {
  name: string;
  source: string;
  overwrite?: boolean;
  setFileName?: string;
  setFileContent?: string;
  existingSetFile?: string;
}

export interface BacktestSourceResult {
  ea: EaWriteResult;
  setFile?: SetFileWriteResult;
  compile: CompileResult;
  backtest: BacktestResult;
  markdownPath: string;
  summary: {
    totalNetProfit?: number;
    profitFactor?: number;
    totalTrades?: number;
    winRate?: number;
    maxDrawdown?: number;
  };
}

export interface GenerateStructuredSetFileOptions {
  name: string;
  entries: Array<{
    name: string;
    value: string | number | boolean;
    start?: string | number | boolean;
    step?: string | number | boolean;
    stop?: string | number | boolean;
    optimize?: boolean;
  }>;
  comment?: string;
  overwrite?: boolean;
}

export interface OptimizationOptions extends Omit<BacktestOptions, 'reportStem'> {
  optimizationMode?: Mt5OptimizationMode;
  optimizationCriterion?: Mt5OptimizationCriterion;
  forwardMode?: Mt5ForwardMode;
  forwardDate?: string;
  maxResults?: number;
  bestSetFileName?: string;
  reportStem?: string;
}

export interface OptimizationResult {
  experimentId?: string;
  runId: string;
  configPath: string;
  reportPath: string;
  mt5ReportPath: string;
  process: ProcessExecutionResult;
  optimization: ParsedOptimizationReport;
  forward?: ParsedOptimizationReport;
  forwardReportPath?: string;
  mt5ForwardReportPath?: string;
  bestSetFile?: SetFileWriteResult;
}

export interface WalkForwardOptions extends Omit<BacktestOptions, 'fromDate' | 'toDate' | 'reportStem'> {
  fromDate: string;
  toDate: string;
  trainDays: number;
  testDays: number;
  stepDays?: number;
  mode?: WalkForwardMode;
  maxFolds?: number;
  optimizeOnTrain?: boolean;
  optimizationSetFile?: string;
  optimizationMode?: Mt5OptimizationMode;
  optimizationCriterion?: Mt5OptimizationCriterion;
  optimizationMaxResults?: number;
  recordFoldExperiments?: boolean;
  reportStem?: string;
}

export interface WalkForwardFoldResult {
  index: number;
  trainWindow: {
    fromDate: string;
    toDate: string;
  };
  testWindow: {
    fromDate: string;
    toDate: string;
  };
  optimization?: {
    experimentId?: string;
    runId: string;
    reportPath: string;
    bestSetFilePath?: string;
    bestResult?: number;
    passCount?: number;
    bestParameters?: Record<string, string | number | boolean>;
  };
  trainSummary: WalkForwardSummaryMetrics;
  testSummary: WalkForwardSummaryMetrics;
  trainArtifactPath: string;
  testReportPath: string;
  trainExperimentId?: string;
  testExperimentId?: string;
  generalization: {
    netProfitRetention?: number;
    profitFactorRetention?: number;
    winRateDelta?: number;
    drawdownDelta?: number;
    tradeRetention?: number;
  };
}

export interface WalkForwardResult {
  experimentId?: string;
  runId: string;
  windows: WalkForwardWindow[];
  folds: WalkForwardFoldResult[];
  aggregate: WalkForwardAggregateReport;
}

export async function inspectMt5Environment(workspaceDir = process.cwd()): Promise<Mt5EnvironmentInspection> {
  try {
    const environment = resolveMt5Environment(workspaceDir);
    const issues: string[] = [];

    if (!(await pathExists(environment.terminalExecutableNative))) {
      issues.push(`MT5 terminal executable not found: ${environment.terminalExecutableNative}`);
    }

    if (!(await pathExists(environment.metaeditorExecutableNative))) {
      issues.push(`MT5 MetaEditor executable not found: ${environment.metaeditorExecutableNative}`);
    }

    if (!(await pathExists(environment.dataDirNative))) {
      issues.push(`MT5 data directory not found: ${environment.dataDirNative}`);
    }

    return {
      ready: issues.length === 0,
      issues,
      runtime: environment.runtime,
      portableMode: environment.portableMode,
      paths: {
        terminalExecutableNative: environment.terminalExecutableNative,
        terminalExecutableWindows: environment.terminalExecutableWindows,
        metaeditorExecutableNative: environment.metaeditorExecutableNative,
        metaeditorExecutableWindows: environment.metaeditorExecutableWindows,
        dataDirNative: environment.dataDirNative,
        dataDirWindows: environment.dataDirWindows,
        expertsDirNative: environment.expertsDirNative,
        profilesTesterDirNative: environment.profilesTesterDirNative,
        mt5ReportDirNative: environment.mt5ReportDirNative,
        artifactRootNative: environment.artifactRootNative,
      },
    };
  } catch (error) {
    return {
      ready: false,
      issues: [toErrorMessage(error)],
      runtime: detectRuntime(),
      paths: {},
    };
  }
}

export function resolveMt5Environment(workspaceDir = process.cwd()): Mt5Environment {
  const terminalInput = requireEnv('MT5_TERMINAL_PATH');
  const portableMode = parseBoolean(process.env.MT5_PORTABLE_MODE, false);
  const terminalExecutableNative = toNativeFsPath(terminalInput);
  const terminalExecutableWindows = toWindowsPath(terminalInput);
  const installDirNative = path.dirname(terminalExecutableNative);
  const installDirWindows = path.win32.dirname(terminalExecutableWindows);

  const metaeditorInput =
    process.env.MT5_METAEDITOR_PATH || path.win32.join(installDirWindows, 'metaeditor64.exe');
  const metaeditorExecutableNative = toNativeFsPath(metaeditorInput);
  const metaeditorExecutableWindows = toWindowsPath(metaeditorInput);

  const dataDirInput = process.env.MT5_DATA_PATH || (portableMode ? installDirWindows : '');
  if (!dataDirInput) {
    throw new Error(
      'MT5_DATA_PATH is required when MT5_PORTABLE_MODE is false. Point it to the MT5 data folder that contains MQL5/Experts.',
    );
  }

  const dataDirNative = toNativeFsPath(dataDirInput);
  const dataDirWindows = toWindowsPath(dataDirInput);
  const artifactRootNative = path.resolve(workspaceDir, '.mt5');

  return {
    runtime: detectRuntime(),
    workspaceDir: path.resolve(workspaceDir),
    portableMode,
    timeoutMs: parseInteger(process.env.MT5_TIMEOUT_MS) ?? DEFAULT_TIMEOUT_MS,
    terminalExecutableNative,
    terminalExecutableWindows,
    metaeditorExecutableNative,
    metaeditorExecutableWindows,
    installDirNative,
    installDirWindows,
    dataDirNative,
    dataDirWindows,
    expertsDirNative: path.join(dataDirNative, 'MQL5', 'Experts'),
    profilesTesterDirNative: path.join(dataDirNative, 'MQL5', 'Profiles', 'Tester'),
    mt5ReportDirNative: path.join(dataDirNative, 'reports'),
    artifactRootNative,
    artifactReportsDirNative: path.join(artifactRootNative, 'reports'),
    artifactConfigsDirNative: path.join(artifactRootNative, 'configs'),
    sharedLockFileNative: path.join(dataDirNative, 'MetaTrader5-MCP-terminal.lock'),
  };
}

export async function writeEaSource(
  environment: Mt5Environment,
  input: { name: string; source: string; overwrite?: boolean },
): Promise<EaWriteResult> {
  const sourcePath = resolveExpertSourcePath(environment, input.name);
  const binaryPath = replaceExtension(sourcePath, '.ex5');

  if (!input.overwrite && (await pathExists(sourcePath))) {
    throw new Error(`EA source already exists: ${sourcePath}`);
  }

  await fs.mkdir(path.dirname(sourcePath), { recursive: true });
  await fs.writeFile(sourcePath, input.source, 'utf8');

  return {
    sourcePath,
    binaryPath,
    relativeExpertPath: toWindowsRelativePath(environment.expertsDirNative, sourcePath),
  };
}

export async function writeSetFile(
  environment: Mt5Environment,
  input: { name: string; content: string; overwrite?: boolean },
): Promise<SetFileWriteResult> {
  const setFilePath = resolveSetFilePath(environment, input.name);

  if (!input.overwrite && (await pathExists(setFilePath))) {
    throw new Error(`Preset file already exists: ${setFilePath}`);
  }

  await fs.mkdir(path.dirname(setFilePath), { recursive: true });
  await writeMt5UnicodeFile(setFilePath, input.content);

  return {
    setFilePath,
    relativeSetFilePath: toWindowsRelativePath(environment.profilesTesterDirNative, setFilePath),
  };
}

export async function compileExpert(
  environment: Mt5Environment,
  expertPathInput: string,
  timeoutMs = environment.timeoutMs,
): Promise<CompileResult> {
  const sourcePath = resolveExpertCompilePath(environment, expertPathInput);
  const binaryPath = replaceExtension(sourcePath, '.ex5');
  const logPath = replaceExtension(sourcePath, '.log');

  if (!(await pathExists(sourcePath))) {
    throw new Error(`EA source file not found: ${sourcePath}`);
  }

  await fs.mkdir(path.dirname(sourcePath), { recursive: true });
  await safeUnlink(logPath);

  const processResult = await runProcess(
    environment.metaeditorExecutableNative,
    [`/compile:${toWindowsPath(sourcePath)}`, '/log'],
    timeoutMs,
  );

  const logExists = await waitForFile(logPath, 5_000);
  const logText = logExists ? decodeMt5Text(await fs.readFile(logPath)) : undefined;
  const errors = extractCompileCount(logText, /(\d+)\s+error\(s\)/i);
  const warnings = extractCompileCount(logText, /(\d+)\s+warning\(s\)/i);
  const success = (await pathExists(binaryPath)) && errors === 0;

  return {
    success,
    sourcePath,
    binaryPath,
    logPath,
    logText,
    errors,
    warnings,
    process: processResult,
  };
}

export async function runBacktest(
  environment: Mt5Environment,
  options: BacktestOptions,
): Promise<BacktestResult> {
  await ensureMt5Layout(environment);

  const preparedExpert = await ensureCompiledExpert(environment, options.expertPath);
  const runId = sanitizeRunId(options.reportStem) || `bt-${timestampFragment()}-${randomUUID().slice(0, 8)}`;
  const reportFileName = `${runId}.htm`;
  const artifactReportPath = path.join(environment.artifactReportsDirNative, reportFileName);
  const configPath = path.join(environment.artifactConfigsDirNative, `${runId}.ini`);
  const configText = buildTesterConfig(environment, preparedExpert.binaryPath, {
    expertPath: options.expertPath,
    symbol: options.symbol,
    period: options.period,
    fromDate: options.fromDate,
    toDate: options.toDate,
    deposit: options.deposit,
    currency: options.currency,
    leverage: options.leverage,
    login: options.login,
    model: options.model,
    executionMode: options.executionMode,
    executionDelayMs: options.executionDelayMs,
    allowDllImport: options.allowDllImport,
    setFile: options.setFile,
    useRemote: options.useRemote,
    useCloud: options.useCloud,
    visual: options.visual,
    timeoutMs: options.timeoutMs,
    reportStem: options.reportStem,
    reportFileName,
    reportName: runId,
  });

  await writeMt5UnicodeFile(configPath, configText);
  await safeUnlink(artifactReportPath);

  const { processResult, foundReportPath } = await withTerminalLock(
    environment,
    options.timeoutMs ?? environment.timeoutMs,
    async () => {
      const processResult = await runProcess(
        environment.terminalExecutableNative,
        buildTerminalArgs(environment, configPath),
        options.timeoutMs ?? environment.timeoutMs,
      );

      const foundReportPath = await findReportPath(environment, runId, artifactReportPath);
      if (!foundReportPath) {
        const stderr = processResult.stderr.trim();
        const stdout = processResult.stdout.trim();
        const autoCompileHint = preparedExpert.compileResult?.logText?.trim();
        throw new Error(
          [
            `MT5 did not produce a backtest report at ${artifactReportPath}.`,
            stderr ? `stderr: ${stderr}` : '',
            stdout ? `stdout: ${stdout}` : '',
            autoCompileHint ? `compile log: ${lastLines(autoCompileHint, 8)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        );
      }

      return {
        processResult,
        foundReportPath,
      };
    },
  );

  if (foundReportPath !== artifactReportPath) {
    await fs.copyFile(foundReportPath, artifactReportPath);
  }

  const chartFileNames = await copyReportCharts(environment, runId, foundReportPath);

  const report = await analyzeBacktestReportFile(artifactReportPath);

  const cleanHtml = parseBoolean(process.env.MT5_CLEAN_HTML_REPORT, false);
  if (cleanHtml) {
    const cleanHtmlContent = generateCleanHtmlReport(report, {
      chartImageNames: chartFileNames,
      title: report.title,
    });
    await fs.writeFile(artifactReportPath, cleanHtmlContent, 'utf8');
  }

  const generateMd = parseBoolean(process.env.MT5_GENERATE_MARKDOWN_REPORT, true);
  if (generateMd) {
    const markdownPath = artifactReportPath.replace(/\.html?$/i, '.md');
    const markdownContent = generateMarkdownReport(report);
    await fs.writeFile(markdownPath, markdownContent, 'utf8');
  }

  let experimentId: string | undefined;
  if (options.recordExperiment !== false) {
    const experimentRecord = buildBacktestExperimentRecord({
      runId,
      label: options.strategyName || runId,
      family: options.family,
      parentIds: options.parentIds,
      baselineExperimentIds: options.baselineExperimentIds,
      tags: options.tags,
      notes: options.notes,
      strategy: {
        name: options.strategyName,
        expertPath: options.expertPath,
        sourcePath: options.sourcePath,
        binaryPath: preparedExpert.binaryPath,
        setFile: options.setFile,
      },
      market: {
        symbol: options.symbol,
        period: options.period,
        fromDate: options.fromDate,
        toDate: options.toDate,
      },
      artifacts: {
        configPath,
        reportPath: artifactReportPath,
        mt5ReportPath: foundReportPath,
        markdownPath: artifactReportPath.replace(/\.html?$/i, '.md'),
      },
      report,
    });

    await saveExperimentRecord(environment.workspaceDir, experimentRecord);
    experimentId = experimentRecord.id;
  }

  return {
    experimentId,
    runId,
    configPath,
    reportPath: artifactReportPath,
    mt5ReportPath: foundReportPath,
    process: processResult,
    autoCompile: preparedExpert.compileResult,
    report,
  };
}

export async function backtestEaSource(
  environment: Mt5Environment,
  options: BacktestSourceOptions,
): Promise<BacktestSourceResult> {
  const ea = await writeEaSource(environment, {
    name: options.name,
    source: options.source,
    overwrite: options.overwrite ?? true,
  });

  let setFile: SetFileWriteResult | undefined;
  if (options.setFileContent) {
    const defaultSetName = `${stripExtension(options.name)}.set`;
    setFile = await writeSetFile(environment, {
      name: options.setFileName || defaultSetName,
      content: options.setFileContent,
      overwrite: true,
    });
  }

  const compile = await compileExpert(environment, ea.sourcePath);
  if (!compile.success) {
    throw new Error(
      [
        `EA compilation failed for ${ea.sourcePath}.`,
        compile.logText ? lastLines(compile.logText, 12) : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  const backtest = await runBacktest(environment, {
    expertPath: compile.binaryPath,
    symbol: options.symbol,
    period: options.period,
    fromDate: options.fromDate,
    toDate: options.toDate,
    deposit: options.deposit,
    currency: options.currency,
    leverage: options.leverage,
    login: options.login,
    model: options.model,
    executionMode: options.executionMode,
    executionDelayMs: options.executionDelayMs,
    allowDllImport: options.allowDllImport,
    setFile: setFile?.relativeSetFilePath || options.existingSetFile,
    useRemote: options.useRemote,
    useCloud: options.useCloud,
    visual: options.visual,
    timeoutMs: options.timeoutMs,
    reportStem: options.reportStem,
    tags: options.tags,
    notes: options.notes,
    strategyName: options.name,
    sourcePath: ea.sourcePath,
    binaryPath: compile.binaryPath,
  });

  const markdownPath = backtest.reportPath.replace(/\.html?$/i, '.md');

  return {
    ea,
    setFile,
    compile,
    backtest,
    markdownPath,
    summary: {
      totalNetProfit: backtest.report.metrics.totalNetProfit,
      profitFactor: backtest.report.metrics.profitFactor,
      totalTrades: backtest.report.metrics.totalTrades,
      winRate: backtest.report.metrics.profitTrades?.percentage,
      maxDrawdown: backtest.report.metrics.equityDrawdownMaximal?.percentage,
    },
  };
}

export async function analyzeReportPath(reportPath: string): Promise<ParsedBacktestReport> {
  return analyzeBacktestReportFile(reportPath);
}

export async function analyzeOptimizationReportPath(reportPath: string): Promise<ParsedOptimizationReport> {
  return analyzeOptimizationReportFile(reportPath);
}

export async function extractEaInputs(
  environment: Mt5Environment,
  input: { expertPath: string; setFile?: string },
): Promise<ExtractEaInputsResult> {
  const sourcePath = resolveExpertCompilePath(environment, input.expertPath);
  return extractEaInputsFromFile(sourcePath, {
    setFilePath: input.setFile ? resolveSetFileAbsolutePath(environment, input.setFile) : undefined,
  });
}

export async function generateStructuredSetFile(
  environment: Mt5Environment,
  input: GenerateStructuredSetFileOptions,
): Promise<SetFileWriteResult> {
  const entries: SetFileEntry[] = input.entries.map((entry) => ({
    name: entry.name,
    value: formatSetScalar(entry.value),
    start: entry.start === undefined ? undefined : formatSetScalar(entry.start),
    step: entry.step === undefined ? undefined : formatSetScalar(entry.step),
    stop: entry.stop === undefined ? undefined : formatSetScalar(entry.stop),
    optimize: entry.optimize,
  }));
  const content = renderSetFileContent(entries, {
    comment: input.comment,
  });

  return writeSetFile(environment, {
    name: input.name,
    content,
    overwrite: input.overwrite ?? true,
  });
}

export async function runOptimization(
  environment: Mt5Environment,
  options: OptimizationOptions,
): Promise<OptimizationResult> {
  await ensureMt5Layout(environment);
  const normalizedOptions: OptimizationOptions = {
    ...options,
    optimizationMode: options.optimizationMode ?? 'slow_complete',
  };

  if (!normalizedOptions.setFile) {
    throw new Error(
      'Optimization requires a .set file with optimization ranges. Use mt5_generate_set_file or mt5_write_set_file first.',
    );
  }

  const preparedExpert = await ensureCompiledExpert(environment, normalizedOptions.expertPath);
  const runId = sanitizeRunId(normalizedOptions.reportStem) || `opt-${timestampFragment()}-${randomUUID().slice(0, 8)}`;
  const reportFileName = `${runId}.xml`;
  const artifactReportPath = path.join(environment.artifactReportsDirNative, reportFileName);
  const artifactForwardReportPath = path.join(environment.artifactReportsDirNative, `${runId}.forward.xml`);
  const configPath = path.join(environment.artifactConfigsDirNative, `${runId}.ini`);
  const configText = buildTesterConfig(environment, preparedExpert.binaryPath, {
    ...normalizedOptions,
    reportFileName,
    reportName: runId,
  });

  await writeMt5UnicodeFile(configPath, configText);
  await safeUnlink(artifactReportPath);
  await safeUnlink(artifactForwardReportPath);

  const { processResult, foundReportPath, foundForwardReportPath } = await withTerminalLock(
    environment,
    normalizedOptions.timeoutMs ?? environment.timeoutMs,
    async () => {
      const processResult = await runProcess(
        environment.terminalExecutableNative,
        buildTerminalArgs(environment, configPath),
        normalizedOptions.timeoutMs ?? environment.timeoutMs,
      );

      const foundReportPath = await findGeneratedReportPath(environment, runId, artifactReportPath, ['.xml']);
      if (!foundReportPath) {
        throw new Error(
          [
            `MT5 did not produce an optimization XML report at ${artifactReportPath}.`,
            processResult.stderr.trim() ? `stderr: ${processResult.stderr.trim()}` : '',
            processResult.stdout.trim() ? `stdout: ${processResult.stdout.trim()}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        );
      }

      const foundForwardReportPath =
        normalizedOptions.forwardMode && normalizedOptions.forwardMode !== 'off'
          ? await findGeneratedReportPath(
              environment,
              `${runId}.forward`,
              artifactForwardReportPath,
              ['.xml'],
            )
          : undefined;

      return {
        processResult,
        foundReportPath,
        foundForwardReportPath,
      };
    },
  );

  if (foundReportPath !== artifactReportPath) {
    await fs.copyFile(foundReportPath, artifactReportPath);
  }

  if (foundForwardReportPath && foundForwardReportPath !== artifactForwardReportPath) {
    await fs.copyFile(foundForwardReportPath, artifactForwardReportPath);
  }

  const optimizationFull = await analyzeOptimizationReportFile(artifactReportPath);
  const forwardFull = foundForwardReportPath ? await analyzeOptimizationReportFile(artifactForwardReportPath) : undefined;
  const maxResults = Math.max(normalizedOptions.maxResults ?? 20, 1);
  const optimization = limitOptimizationRows(optimizationFull, maxResults);
  const forward = forwardFull ? limitOptimizationRows(forwardFull, maxResults) : undefined;

  let bestSetFile: SetFileWriteResult | undefined;
  if (normalizedOptions.bestSetFileName && optimizationFull.rows[0]) {
    const baseEntries = await parseSetFileFromPath(resolveSetFileAbsolutePath(environment, normalizedOptions.setFile));
    const bestEntries = applyOptimizationPassToSetEntries(
      baseEntries,
      optimizationFull.rows[0].parameterValues,
    );
    const content = renderSetFileContent(bestEntries, {
      comment: `Best optimization pass generated from ${runId}`,
    });
    bestSetFile = await writeSetFile(environment, {
      name: normalizedOptions.bestSetFileName,
      content,
      overwrite: true,
    });
  }

  let experimentId: string | undefined;
  if (normalizedOptions.recordExperiment !== false) {
    const experimentRecord = buildOptimizationExperimentRecord({
      runId,
      label: normalizedOptions.strategyName || runId,
      family: normalizedOptions.family,
      parentIds: normalizedOptions.parentIds,
      baselineExperimentIds: normalizedOptions.baselineExperimentIds,
      tags: normalizedOptions.tags,
      notes: normalizedOptions.notes,
      strategy: {
        name: normalizedOptions.strategyName,
        expertPath: normalizedOptions.expertPath,
        sourcePath: normalizedOptions.sourcePath,
        binaryPath: preparedExpert.binaryPath,
        setFile: bestSetFile?.relativeSetFilePath || normalizedOptions.setFile,
      },
      market: {
        symbol: normalizedOptions.symbol,
        period: normalizedOptions.period,
        fromDate: normalizedOptions.fromDate,
        toDate: normalizedOptions.toDate,
      },
      artifacts: {
        configPath,
        reportPath: artifactReportPath,
        mt5ReportPath: foundReportPath,
        forwardReportPath: forward ? artifactForwardReportPath : undefined,
        mt5ForwardReportPath: foundForwardReportPath,
        bestSetFilePath: bestSetFile?.setFilePath,
      },
      optimization: optimizationFull,
      forward: forwardFull,
    });

    await saveExperimentRecord(environment.workspaceDir, experimentRecord);
    experimentId = experimentRecord.id;
  }

  return {
    experimentId,
    runId,
    configPath,
    reportPath: artifactReportPath,
    mt5ReportPath: foundReportPath,
    process: processResult,
    optimization,
    forward,
    forwardReportPath: forward ? artifactForwardReportPath : undefined,
    mt5ForwardReportPath: foundForwardReportPath,
    bestSetFile,
  };
}

export async function runWalkForward(
  environment: Mt5Environment,
  options: WalkForwardOptions,
): Promise<WalkForwardResult> {
  const family = options.family ?? sanitizeRunId(options.reportStem) ?? `wf-family-${randomUUID().slice(0, 8)}`;
  const recordFoldExperiments = options.recordFoldExperiments ?? true;
  const optimizationSetFile = options.optimizationSetFile ?? options.setFile;

  if (options.optimizeOnTrain && !optimizationSetFile) {
    throw new Error(
      'Walk-forward with optimizeOnTrain=true requires setFile or optimizationSetFile so MT5 has optimization ranges to train on.',
    );
  }

  const windows = buildWalkForwardWindows({
    fromDate: options.fromDate,
    toDate: options.toDate,
    trainDays: options.trainDays,
    testDays: options.testDays,
    stepDays: options.stepDays,
    mode: options.mode,
    maxFolds: options.maxFolds,
  });
  const runId = sanitizeRunId(options.reportStem) || `wf-${timestampFragment()}-${randomUUID().slice(0, 8)}`;

  const folds: WalkForwardFoldResult[] = [];
  for (const window of windows) {
    let trainSummary: WalkForwardSummaryMetrics;
    let trainArtifactPath: string;
    let trainExperimentId: string | undefined;
    let optimizationDetails: WalkForwardFoldResult['optimization'];
    let testSetFile = options.setFile;

    if (options.optimizeOnTrain) {
      const bestSetFileName = buildWalkForwardBestSetFileName(runId, window.index);
      const trainOptimization = await runOptimization(environment, {
        ...options,
        expertPath: options.expertPath,
        setFile: optimizationSetFile,
        fromDate: window.trainFromDate,
        toDate: window.trainToDate,
        optimizationMode: options.optimizationMode ?? 'slow_complete',
        optimizationCriterion: options.optimizationCriterion,
        maxResults: options.optimizationMaxResults,
        bestSetFileName,
        reportStem: `${runId}-fold${window.index}-opt`,
        recordExperiment: recordFoldExperiments,
        family,
        parentIds: options.parentIds,
        baselineExperimentIds: options.baselineExperimentIds,
      });

      trainSummary = summarizeOptimizationMetrics(trainOptimization.optimization);
      trainArtifactPath = trainOptimization.reportPath;
      trainExperimentId = trainOptimization.experimentId;
      testSetFile = trainOptimization.bestSetFile?.relativeSetFilePath;
      optimizationDetails = {
        experimentId: trainOptimization.experimentId,
        runId: trainOptimization.runId,
        reportPath: trainOptimization.reportPath,
        bestSetFilePath: trainOptimization.bestSetFile?.setFilePath,
        bestResult: trainOptimization.optimization.rows[0]?.result,
        passCount: trainOptimization.optimization.summary.passCount,
        bestParameters: trainOptimization.optimization.rows[0]?.parameterValues,
      };

      if (!testSetFile) {
        throw new Error(`Walk-forward fold ${window.index} did not produce a best set file for test validation.`);
      }

    } else {
      const trainBacktest = await runBacktest(environment, {
        ...options,
        expertPath: options.expertPath,
        fromDate: window.trainFromDate,
        toDate: window.trainToDate,
        reportStem: `${runId}-fold${window.index}-train`,
        recordExperiment: recordFoldExperiments,
        family,
        parentIds: options.parentIds,
        baselineExperimentIds: options.baselineExperimentIds,
      });

      trainSummary = summarizeBacktestMetrics(trainBacktest.report);
      trainArtifactPath = trainBacktest.reportPath;
      trainExperimentId = trainBacktest.experimentId;
    }

    const testParentIds = uniqueDefinedValues([...(options.parentIds ?? []), trainExperimentId]);
    const testBacktest = await runBacktest(environment, {
      ...options,
      expertPath: options.expertPath,
      setFile: testSetFile,
      fromDate: window.testFromDate,
      toDate: window.testToDate,
      reportStem: `${runId}-fold${window.index}-test`,
      recordExperiment: recordFoldExperiments,
      family,
      parentIds: testParentIds,
      baselineExperimentIds: options.baselineExperimentIds,
    });
    const testSummary = summarizeBacktestMetrics(testBacktest.report);

    folds.push({
      index: window.index,
      trainWindow: {
        fromDate: window.trainFromDate,
        toDate: window.trainToDate,
      },
      testWindow: {
        fromDate: window.testFromDate,
        toDate: window.testToDate,
      },
      optimization: optimizationDetails,
      trainSummary,
      testSummary,
      trainArtifactPath,
      testReportPath: testBacktest.reportPath,
      trainExperimentId,
      testExperimentId: testBacktest.experimentId,
      generalization: computeWalkForwardGeneralization(trainSummary, testSummary),
    });
  }

  const aggregate = aggregateWalkForwardResults(
    folds.map((fold) => ({
      train: fold.trainSummary,
      test: fold.testSummary,
      generalization: fold.generalization,
    })),
  );

  let experimentId: string | undefined;
  if (options.recordExperiment !== false) {
    const experimentRecord = buildWalkForwardExperimentRecord({
      runId,
      label: options.strategyName || runId,
      family,
      parentIds: options.parentIds,
      baselineExperimentIds: options.baselineExperimentIds,
      tags: options.tags,
      notes: options.notes,
      strategy: {
        name: options.strategyName,
        expertPath: options.expertPath,
        sourcePath: options.sourcePath,
        binaryPath: options.binaryPath,
        setFile: options.optimizeOnTrain ? optimizationSetFile : options.setFile,
      },
      market: {
        symbol: options.symbol,
        period: options.period,
        fromDate: options.fromDate,
        toDate: options.toDate,
      },
      artifacts: {
        family,
      },
      aggregate,
      folds: folds.map((fold) => ({
        ...fold,
      })),
    });

    await saveExperimentRecord(environment.workspaceDir, experimentRecord);
    experimentId = experimentRecord.id;
  }

  return {
    experimentId,
    runId,
    windows,
    folds,
    aggregate,
  };
}

export async function listExperiments(
  environment: Mt5Environment,
  options: ExperimentListOptions = {},
): Promise<ExperimentRecord[]> {
  return listExperimentRecords(environment.workspaceDir, options);
}

export async function getExperiment(
  environment: Mt5Environment,
  experimentId: string,
): Promise<ExperimentRecord> {
  return getExperimentRecord(environment.workspaceDir, experimentId);
}

export async function compareExperimentsById(
  environment: Mt5Environment,
  experimentIds: string[],
): Promise<ExperimentComparison> {
  const records = await Promise.all(
    experimentIds.map((experimentId) => getExperimentRecord(environment.workspaceDir, experimentId)),
  );
  return compareExperimentRecords(records);
}

export async function sliceReportPerformance(
  environment: Mt5Environment,
  input: {
    sliceBy: PerformanceSliceBy;
    timeBasis?: PerformanceTimeBasis;
    reportPath?: string;
    experimentId?: string;
  },
): Promise<PerformanceSliceReport & { source: { reportPath: string; experimentId?: string } }> {
  const reportPath = await resolveSliceReportPath(environment, input);
  const report = await analyzeBacktestReportFile(reportPath);
  const sliced = sliceBacktestPerformance(report, {
    sliceBy: input.sliceBy,
    timeBasis: input.timeBasis,
  });

  return {
    ...sliced,
    source: {
      reportPath,
      experimentId: input.experimentId,
    },
  };
}

function buildTerminalArgs(environment: Mt5Environment, configPath: string): string[] {
  const args = [`/config:${toWindowsPath(configPath)}`];
  const profileName = process.env.MT5_PROFILE;

  if (profileName) {
    args.push(`/profile:${profileName}`);
  }

  if (environment.portableMode) {
    args.push('/portable');
  }

  return args;
}

function buildTesterConfig(
  environment: Mt5Environment,
  expertBinaryPath: string,
  options: (BacktestOptions | OptimizationOptions) & { reportFileName: string; reportName: string },
): string {
  const period = normalizePeriod(options.period);
  const expertIdentifier = toWindowsRelativePath(
    environment.expertsDirNative,
    expertBinaryPath,
    true,
  );
  const lines: string[] = [
    '[Experts]',
    'AllowLiveTrading=1',
    `AllowDllImport=${options.allowDllImport ? 1 : 0}`,
    'Enabled=1',
    '',
    '[Tester]',
    `Expert=${expertIdentifier}`,
  ];

  if (options.setFile) {
    const relativeSetFile = resolveExistingSetFileIdentifier(environment, options.setFile);
    lines.push(`ExpertParameters=${relativeSetFile}`);
  }

  lines.push(
    `Symbol=${options.symbol}`,
    `Period=${period}`,
    options.login ? `Login=${options.login}` : '',
    typeof options.deposit === 'number' ? `Deposit=${options.deposit}` : '',
    options.currency ? `Currency=${options.currency}` : '',
    options.leverage ? `Leverage=${options.leverage}` : '',
    `Model=${mapModelToCode(options.model ?? 'every_tick')}`,
    `ExecutionMode=${resolveExecutionMode(options)}`,
    `Optimization=${resolveOptimizationMode(options)}`,
    resolveOptimizationCriterion(options),
    `FromDate=${normalizeMt5Date(options.fromDate)}`,
    `ToDate=${normalizeMt5Date(options.toDate)}`,
    resolveForwardMode(options),
    resolveForwardDate(options),
    `UseRemote=${options.useRemote ? 1 : 0}`,
    `UseCloud=${options.useCloud ? 1 : 0}`,
    `Visual=${options.visual ? 1 : 0}`,
    `Report=${options.reportFileName}`,
    'ReplaceReport=1',
    'ShutdownTerminal=1',
  );

  return `${lines.filter(Boolean).join('\r\n')}\r\n`;
}

async function ensureCompiledExpert(
  environment: Mt5Environment,
  expertPathInput: string,
): Promise<{ binaryPath: string; compileResult?: CompileResult }> {
  const resolved = resolveExpertCandidates(environment, expertPathInput);

  if (resolved.binaryPath && path.extname(expertPathInput).toLowerCase() === '.ex5') {
    if (!(await pathExists(resolved.binaryPath))) {
      throw new Error(`Compiled EA file not found: ${resolved.binaryPath}`);
    }
    return { binaryPath: resolved.binaryPath };
  }

  if (!resolved.sourcePath && resolved.binaryPath && (await pathExists(resolved.binaryPath))) {
    return { binaryPath: resolved.binaryPath };
  }

  if (!resolved.sourcePath) {
    throw new Error(
      `Unable to resolve an EA source file for "${expertPathInput}". Provide a .mq5 file or a relative path under MQL5/Experts.`,
    );
  }

  const sourceExists = await pathExists(resolved.sourcePath);
  if (!sourceExists) {
    throw new Error(`EA source file not found: ${resolved.sourcePath}`);
  }

  const binaryExists = resolved.binaryPath ? await pathExists(resolved.binaryPath) : false;
  const shouldCompile = !binaryExists || (await isSourceNewer(resolved.sourcePath, resolved.binaryPath!));

  if (!resolved.binaryPath) {
    throw new Error(`Unable to determine compiled EA path for "${resolved.sourcePath}".`);
  }

  if (!shouldCompile) {
    return { binaryPath: resolved.binaryPath };
  }

  const compileResult = await compileExpert(environment, resolved.sourcePath);
  if (!compileResult.success) {
    throw new Error(
      [
        `EA compilation failed for ${resolved.sourcePath}.`,
        compileResult.logText ? lastLines(compileResult.logText, 12) : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  return {
    binaryPath: compileResult.binaryPath,
    compileResult,
  };
}

function resolveExpertSourcePath(environment: Mt5Environment, expertName: string): string {
  const normalized = ensureExtension(expertName.replace(/\\/g, '/'), '.mq5');
  return resolveInsideRoot(environment.expertsDirNative, normalized);
}

function resolveExpertCompilePath(environment: Mt5Environment, expertPathInput: string): string {
  const ext = path.extname(expertPathInput).toLowerCase();
  if (ext === '.ex5') {
    return replaceExtension(resolveExpertAbsolutePath(environment, expertPathInput), '.mq5');
  }

  return ext === '.mq5'
    ? resolveExpertAbsolutePath(environment, expertPathInput)
    : resolveExpertSourcePath(environment, expertPathInput);
}

function resolveExpertAbsolutePath(environment: Mt5Environment, expertPathInput: string): string {
  if (isAbsolutePathLike(expertPathInput)) {
    return toNativeFsPath(expertPathInput);
  }

  return resolveInsideRoot(environment.expertsDirNative, expertPathInput.replace(/\\/g, '/'));
}

function resolveExpertCandidates(
  environment: Mt5Environment,
  expertPathInput: string,
): { sourcePath?: string; binaryPath?: string } {
  const inputExt = path.extname(expertPathInput).toLowerCase();

  if (!inputExt) {
    const sourcePath = isAbsolutePathLike(expertPathInput)
      ? ensureExtension(toNativeFsPath(expertPathInput), '.mq5')
      : resolveExpertSourcePath(environment, expertPathInput);

    return {
      sourcePath,
      binaryPath: replaceExtension(sourcePath, '.ex5'),
    };
  }

  const absoluteBase = resolveExpertAbsolutePath(
    environment,
    expertPathInput,
  );

  if (inputExt === '.mq5') {
    return {
      sourcePath: absoluteBase,
      binaryPath: replaceExtension(absoluteBase, '.ex5'),
    };
  }

  if (inputExt === '.ex5') {
    return {
      sourcePath: replaceExtension(absoluteBase, '.mq5'),
      binaryPath: absoluteBase,
    };
  }

  return {};
}

function resolveSetFilePath(environment: Mt5Environment, name: string): string {
  const normalized = ensureExtension(name.replace(/\\/g, '/'), '.set');
  return resolveInsideRoot(environment.profilesTesterDirNative, normalized);
}

function resolveSetFileAbsolutePath(environment: Mt5Environment, setFile: string): string {
  return isAbsolutePathLike(setFile)
    ? toNativeFsPath(setFile)
    : resolveSetFilePath(environment, setFile);
}

function resolveExistingSetFileIdentifier(environment: Mt5Environment, setFile: string): string {
  const absolutePath = resolveSetFileAbsolutePath(environment, setFile);
  return toWindowsRelativePath(environment.profilesTesterDirNative, absolutePath);
}

async function ensureMt5Layout(environment: Mt5Environment): Promise<void> {
  await fs.mkdir(environment.expertsDirNative, { recursive: true });
  await fs.mkdir(environment.profilesTesterDirNative, { recursive: true });
  await fs.mkdir(environment.mt5ReportDirNative, { recursive: true });
  await fs.mkdir(environment.artifactRootNative, { recursive: true });
  await fs.mkdir(environment.artifactReportsDirNative, { recursive: true });
  await fs.mkdir(environment.artifactConfigsDirNative, { recursive: true });
}

async function runProcess(
  executable: string,
  args: string[],
  timeoutMs: number,
): Promise<ProcessExecutionResult> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const child = spawn(executable, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let timeoutHandle: NodeJS.Timeout | undefined;

    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });

    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });

    child.once('error', (error) => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
      reject(error);
    });

    child.once('close', (exitCode, signal) => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }

      resolve({
        command: executable,
        args,
        exitCode,
        signal,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
        timedOut,
      });
    });

    timeoutHandle = setTimeout(() => {
      timedOut = true;
      child.kill();
      setTimeout(() => child.kill('SIGKILL'), 2_000);
    }, timeoutMs);
  });
}

async function waitForFile(filePath: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await pathExists(filePath)) {
      return true;
    }

    await sleep(500);
  }

  return false;
}

async function findReportPath(
  environment: Mt5Environment,
  runId: string,
  preferredPath: string,
): Promise<string | undefined> {
  const reportNames = [`${runId}.htm`, `${runId}.html`, runId];
  const reportRoots = [
    environment.mt5ReportDirNative,
    environment.dataDirNative,
    environment.installDirNative,
    path.join(environment.installDirNative, 'reports'),
  ];
  const candidates = [
    preferredPath,
    ...reportRoots.flatMap((root) => reportNames.map((name) => path.join(root, name))),
  ];

  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    for (const candidate of candidates) {
      if (await pathExists(candidate)) {
        return candidate;
      }
    }

    await sleep(500);
  }

  return undefined;
}

async function findGeneratedReportPath(
  environment: Mt5Environment,
  reportStem: string,
  preferredPath: string,
  extensions: string[],
): Promise<string | undefined> {
  const reportNames = [
    ...extensions.map((extension) => `${reportStem}${extension}`),
    reportStem,
  ];
  const reportRoots = [
    environment.mt5ReportDirNative,
    environment.dataDirNative,
    environment.installDirNative,
    path.join(environment.installDirNative, 'reports'),
  ];
  const candidates = [
    preferredPath,
    ...reportRoots.flatMap((root) => reportNames.map((name) => path.join(root, name))),
  ];

  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    for (const candidate of candidates) {
      if (await pathExists(candidate)) {
        return candidate;
      }
    }

    await sleep(500);
  }

  return undefined;
}

async function copyReportCharts(
  environment: Mt5Environment,
  runId: string,
  foundReportPath: string,
): Promise<string[]> {
  const reportDir = path.dirname(foundReportPath);
  const copiedFiles: string[] = [];

  try {
    const files = await fs.readdir(reportDir);
    const chartFiles = files.filter((file) => {
      const lowerFile = file.toLowerCase();
      return (
        lowerFile.startsWith(runId.toLowerCase()) &&
        lowerFile.endsWith('.png')
      );
    });

    for (const chartFile of chartFiles) {
      const sourcePath = path.join(reportDir, chartFile);
      const targetPath = path.join(environment.artifactReportsDirNative, chartFile);

      try {
        await fs.copyFile(sourcePath, targetPath);
        copiedFiles.push(chartFile);
      } catch (error) {
        // Ignore individual file copy errors
      }
    }
  } catch (error) {
    // Ignore if we can't read the directory or copy charts
  }

  return copiedFiles;
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function safeUnlink(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath);
  } catch {
    // Ignore missing files.
  }
}

async function isSourceNewer(sourcePath: string, binaryPath: string): Promise<boolean> {
  const [sourceStats, binaryStats] = await Promise.all([fs.stat(sourcePath), fs.stat(binaryPath)]);
  return sourceStats.mtimeMs > binaryStats.mtimeMs;
}

async function writeMt5UnicodeFile(filePath: string, content: string): Promise<void> {
  const normalized = content.replace(/\r?\n/g, '\r\n');
  await fs.writeFile(filePath, `\uFEFF${normalized}`, 'utf16le');
}

function normalizePeriod(value: string): string {
  const normalized = value.trim().toUpperCase();
  const validPeriods = new Set([
    'M1',
    'M2',
    'M3',
    'M4',
    'M5',
    'M6',
    'M10',
    'M12',
    'M15',
    'M20',
    'M30',
    'H1',
    'H2',
    'H3',
    'H4',
    'H6',
    'H8',
    'H12',
    'D1',
    'W1',
    'MN1',
  ]);

  if (!validPeriods.has(normalized)) {
    throw new Error(`Unsupported MT5 period "${value}".`);
  }

  return normalized;
}

function normalizeMt5Date(value: string): string {
  const trimmed = value.trim();
  const direct = trimmed.match(/^(\d{4})[.-](\d{2})[.-](\d{2})$/);
  if (direct) {
    return `${direct[1]}.${direct[2]}.${direct[3]}`;
  }

  throw new Error(`Invalid date "${value}". Use YYYY-MM-DD or YYYY.MM.DD.`);
}

function mapModelToCode(model: Mt5Model): number {
  switch (model) {
    case 'every_tick':
      return 0;
    case 'ohlc_m1':
      return 1;
    case 'open_prices':
      return 2;
    case 'math':
      return 3;
    case 'real_ticks':
      return 4;
  }
}

function resolveExecutionMode(options: BacktestOptions): number {
  if (typeof options.executionDelayMs === 'number') {
    if (options.executionDelayMs < 1 || options.executionDelayMs > 600_000) {
      throw new Error('executionDelayMs must be between 1 and 600000.');
    }

    return options.executionDelayMs;
  }

  if (options.executionMode === 'random_delay') {
    return -1;
  }

  return 0;
}

function resolveOptimizationMode(options: BacktestOptions | OptimizationOptions): number {
  if (!('optimizationMode' in options) || !options.optimizationMode) {
    return 0;
  }

  switch (options.optimizationMode) {
    case 'slow_complete':
      return 1;
    case 'fast_genetic':
      return 2;
    case 'all_market_watch':
      return 3;
  }
}

function resolveOptimizationCriterion(options: BacktestOptions | OptimizationOptions): string {
  if (!('optimizationMode' in options) || !options.optimizationMode) {
    return '';
  }

  switch (options.optimizationCriterion ?? 'complex_max') {
    case 'balance_max':
      return 'OptimizationCriterion=0';
    case 'balance_profitability_max':
      return 'OptimizationCriterion=1';
    case 'balance_expected_payoff_max':
      return 'OptimizationCriterion=2';
    case 'drawdown_min':
      return 'OptimizationCriterion=3';
    case 'recovery_factor_max':
      return 'OptimizationCriterion=4';
    case 'sharpe_ratio_max':
      return 'OptimizationCriterion=5';
    case 'custom_max':
      return 'OptimizationCriterion=6';
    case 'complex_max':
      return 'OptimizationCriterion=7';
  }
}

function resolveForwardMode(options: BacktestOptions | OptimizationOptions): string {
  if (!('optimizationMode' in options) || !options.optimizationMode) {
    return '';
  }

  switch (options.forwardMode ?? 'off') {
    case 'off':
      return 'ForwardMode=0';
    case 'half':
      return 'ForwardMode=1';
    case 'third':
      return 'ForwardMode=2';
    case 'quarter':
      return 'ForwardMode=3';
    case 'custom':
      return 'ForwardMode=4';
  }
}

function resolveForwardDate(options: BacktestOptions | OptimizationOptions): string {
  if (
    !('optimizationMode' in options) ||
    !options.optimizationMode ||
    options.forwardMode !== 'custom'
  ) {
    return '';
  }

  if (!options.forwardDate) {
    throw new Error('forwardDate is required when forwardMode is "custom".');
  }

  return `ForwardDate=${normalizeMt5Date(options.forwardDate)}`;
}

function replaceExtension(filePath: string, extension: string): string {
  return path.join(path.dirname(filePath), `${path.basename(filePath, path.extname(filePath))}${extension}`);
}

function limitOptimizationRows(
  report: ParsedOptimizationReport,
  maxResults: number,
): ParsedOptimizationReport {
  return {
    ...report,
    rows: report.rows.slice(0, maxResults),
  };
}

function summarizeBacktestMetrics(report: ParsedBacktestReport): WalkForwardSummaryMetrics {
  return {
    totalNetProfit: report.metrics.totalNetProfit,
    profitFactor: report.metrics.profitFactor,
    winRate: report.metrics.winRate,
    maxDrawdown:
      report.metrics.equityDrawdownMaximal?.percentage ??
      report.metrics.balanceDrawdownMaximal?.percentage,
    totalTrades: report.metrics.totalTrades,
  };
}

function summarizeOptimizationMetrics(report: ParsedOptimizationReport): WalkForwardSummaryMetrics {
  const bestRow = report.rows[0];
  return {
    totalNetProfit: bestRow?.totalNetProfit,
    profitFactor: bestRow?.profitFactor,
    maxDrawdown: bestRow?.drawdownPercent,
    totalTrades: bestRow?.totalTrades,
  };
}

function computeWalkForwardGeneralization(
  train: WalkForwardSummaryMetrics,
  test: WalkForwardSummaryMetrics,
): WalkForwardFoldResult['generalization'] {
  return {
    netProfitRetention: toPercentageRetention(train.totalNetProfit, test.totalNetProfit),
    profitFactorRetention: toPercentageRetention(train.profitFactor, test.profitFactor),
    winRateDelta:
      typeof train.winRate === 'number' && typeof test.winRate === 'number'
        ? test.winRate - train.winRate
        : undefined,
    drawdownDelta:
      typeof train.maxDrawdown === 'number' && typeof test.maxDrawdown === 'number'
        ? test.maxDrawdown - train.maxDrawdown
        : undefined,
    tradeRetention: toPercentageRetention(train.totalTrades, test.totalTrades),
  };
}

function toPercentageRetention(
  baseline?: number,
  observed?: number,
): number | undefined {
  if (
    typeof baseline !== 'number' ||
    typeof observed !== 'number' ||
    !Number.isFinite(baseline) ||
    !Number.isFinite(observed) ||
    baseline === 0
  ) {
    return undefined;
  }

  return (observed / baseline) * 100;
}

function buildWalkForwardBestSetFileName(runId: string, foldIndex: number): string {
  return path.posix.join('research', runId, `fold-${String(foldIndex).padStart(3, '0')}-best.set`);
}

function uniqueDefinedValues(values: Array<string | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

async function resolveSliceReportPath(
  environment: Mt5Environment,
  input: { reportPath?: string; experimentId?: string },
): Promise<string> {
  if (input.reportPath) {
    return isAbsolutePathLike(input.reportPath) ? toNativeFsPath(input.reportPath) : path.resolve(input.reportPath);
  }

  if (!input.experimentId) {
    throw new Error('Provide either reportPath or experimentId for performance slicing.');
  }

  const record = await getExperimentRecord(environment.workspaceDir, input.experimentId);
  const reportPath = record.artifacts.reportPath;
  if (!reportPath) {
    throw new Error(`Experiment ${input.experimentId} does not have a reportPath artifact.`);
  }

  return reportPath;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (!value) {
    return fallback;
  }

  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function parseInteger(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function extractCompileCount(logText: string | undefined, pattern: RegExp): number {
  if (!logText) {
    return 0;
  }

  const match = logText.match(pattern);
  return match ? Number.parseInt(match[1], 10) : 0;
}

function sanitizeRunId(value?: string): string | undefined {
  if (!value) {
    return undefined;
  }

  const sanitized = value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return sanitized || undefined;
}

function timestampFragment(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(
    now.getUTCHours(),
  )}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function stripExtension(filePath: string): string {
  const withoutExt = filePath.slice(0, filePath.length - path.extname(filePath).length);
  return withoutExt.replace(/\\/g, '/');
}

function detectRuntime(): Mt5Environment['runtime'] {
  if (process.platform === 'win32') {
    return 'windows';
  }

  if (process.platform === 'linux' && process.env.WSL_DISTRO_NAME) {
    return 'wsl';
  }

  return 'other';
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}.`);
  }

  return value;
}

function lastLines(value: string, count: number): string {
  return value
    .trim()
    .split(/\r?\n/)
    .slice(-count)
    .join('\n');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function withTerminalLock<T>(
  environment: Mt5Environment,
  waitTimeoutMs: number,
  handler: () => Promise<T>,
): Promise<T> {
  const release = await acquireFileLock(environment.sharedLockFileNative, waitTimeoutMs);

  try {
    return await handler();
  } finally {
    await release();
  }
}

async function acquireFileLock(
  lockPath: string,
  waitTimeoutMs: number,
): Promise<() => Promise<void>> {
  const startedAt = Date.now();
  const staleAfterMs = Math.max(DEFAULT_TIMEOUT_MS * 2, 60 * 60 * 1000);

  while (Date.now() - startedAt < waitTimeoutMs) {
    try {
      const handle = await fs.open(lockPath, 'wx');
      await handle.writeFile(
        JSON.stringify(
          {
            pid: process.pid,
            createdAt: new Date().toISOString(),
          },
          null,
          2,
        ),
        'utf8',
      );
      await handle.close();

      return async () => {
        await safeUnlink(lockPath);
      };
    } catch (error) {
      if (!isAlreadyExistsError(error)) {
        throw error;
      }

      const stale = await isStaleLockFile(lockPath, staleAfterMs);
      if (stale) {
        await safeUnlink(lockPath);
        continue;
      }

      await sleep(500);
    }
  }

  throw new Error(`Timed out waiting for exclusive MT5 terminal access at ${lockPath}.`);
}

async function isStaleLockFile(lockPath: string, staleAfterMs: number): Promise<boolean> {
  try {
    const stats = await fs.stat(lockPath);
    return Date.now() - stats.mtimeMs > staleAfterMs;
  } catch {
    return false;
  }
}

function isAlreadyExistsError(error: unknown): error is NodeJS.ErrnoException {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as NodeJS.ErrnoException).code === 'EEXIST');
}

function decodeMt5Text(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.slice(2).toString('utf16le');
  }

  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.from(buffer.slice(2));
    for (let index = 0; index + 1 < swapped.length; index += 2) {
      const first = swapped[index];
      swapped[index] = swapped[index + 1];
      swapped[index + 1] = first;
    }
    return swapped.toString('utf16le');
  }

  let nullBytes = 0;
  for (const byte of buffer) {
    if (byte === 0) {
      nullBytes += 1;
    }
  }

  if (buffer.length > 0 && nullBytes / buffer.length > 0.2) {
    return buffer.toString('utf16le');
  }

  return buffer.toString('utf8');
}
