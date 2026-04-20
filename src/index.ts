#!/usr/bin/env node

import dotenv from 'dotenv';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  analyzeOptimizationReportPath,
  analyzeReportPath,
  backtestEaSource,
  compareExperimentsById,
  compileExpert,
  extractEaInputs,
  generateStructuredSetFile,
  getExperiment,
  inspectMt5Environment,
  listExperiments,
  resolveMt5Environment,
  runBacktest,
  runOptimization,
  runWalkForward,
  sliceReportPerformance,
  writeEaSource,
  writeSetFile,
} from './lib/mt5.js';

dotenv.config({ quiet: true });

const server = new McpServer({
  name: 'MetaTrader5-MCP',
  version: '0.2.0',
});

const backtestInputSchema = z.object({
  expertPath: z
    .string()
    .describe('Relative path under MQL5/Experts or absolute path to an EA source/binary.'),
  symbol: z.string().describe('MT5 symbol, for example EURUSD or XAUUSD.'),
  period: z.string().describe('MT5 timeframe, for example M1, M15, H1, D1.'),
  fromDate: z.string().describe('Backtest start date in YYYY-MM-DD or YYYY.MM.DD.'),
  toDate: z.string().describe('Backtest end date in YYYY-MM-DD or YYYY.MM.DD.'),
  deposit: z.number().optional().describe('Initial deposit for the test account.'),
  currency: z
    .string()
    .optional()
    .describe('Deposit currency such as USD, EUR, CHF. Uses MT5 default when omitted.'),
  leverage: z.string().optional().describe('Leverage string such as 1:100.'),
  login: z
    .string()
    .optional()
    .describe('Optional emulated account number passed into the EA during testing.'),
  model: z
    .enum(['every_tick', 'ohlc_m1', 'open_prices', 'math', 'real_ticks'])
    .optional()
    .describe('Strategy tester tick model.'),
  executionMode: z
    .enum(['normal', 'random_delay'])
    .optional()
    .describe('Normal execution or random delay simulation.'),
  executionDelayMs: z
    .number()
    .int()
    .positive()
    .max(600000)
    .optional()
    .describe('Fixed execution delay in milliseconds. Overrides executionMode if provided.'),
  allowDllImport: z
    .boolean()
    .optional()
    .describe('Allow DLL imports for the tested EA. Defaults to false.'),
  setFile: z
    .string()
    .optional()
    .describe('Preset .set file path. Relative paths are resolved under MT5/MQL5/Profiles/Tester.'),
  useRemote: z.boolean().optional().describe('Enable remote MT5 tester agents. Defaults to false.'),
  useCloud: z.boolean().optional().describe('Enable MQL5 Cloud agents. Defaults to false.'),
  visual: z.boolean().optional().describe('Enable visual mode. Defaults to false.'),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Override process timeout for this test run.'),
  reportStem: z
    .string()
    .optional()
    .describe('Optional report file prefix. Sanitized to a filesystem-safe value.'),
  family: z
    .string()
    .optional()
    .describe('Optional research family/group id used to link related experiments together.'),
  parentIds: z
    .array(z.string())
    .optional()
    .describe('Optional upstream experiment ids that this run depends on or was derived from.'),
  baselineExperimentIds: z
    .array(z.string())
    .optional()
    .describe('Optional baseline experiment ids kept for later comparison and lineage tracking.'),
  tags: z.array(z.string()).optional().describe('Optional research tags stored with the experiment record.'),
  notes: z.string().optional().describe('Optional research note stored with the experiment record.'),
});

const scalarValueSchema = z.union([z.string(), z.number(), z.boolean()]);

const optimizationInputSchema = backtestInputSchema.extend({
  optimizationMode: z
    .enum(['slow_complete', 'fast_genetic', 'all_market_watch'])
    .optional()
    .describe('MT5 optimization mode.'),
  optimizationCriterion: z
    .enum([
      'balance_max',
      'balance_profitability_max',
      'balance_expected_payoff_max',
      'drawdown_min',
      'recovery_factor_max',
      'sharpe_ratio_max',
      'custom_max',
      'complex_max',
    ])
    .optional()
    .describe('Optimization ranking criterion. Defaults to complex_max.'),
  forwardMode: z
    .enum(['off', 'half', 'third', 'quarter', 'custom'])
    .optional()
    .describe('Forward optimization split mode.'),
  forwardDate: z
    .string()
    .optional()
    .describe('Required when forwardMode is custom. Use YYYY-MM-DD or YYYY.MM.DD.'),
  maxResults: z
    .number()
    .int()
    .positive()
    .max(500)
    .optional()
    .describe('Maximum number of optimization rows returned in the tool response.'),
  bestSetFileName: z
    .string()
    .optional()
    .describe('Optional .set file name to write the best optimization pass back into MQL5/Profiles/Tester.'),
});

const walkForwardInputSchema = backtestInputSchema
  .omit({ fromDate: true, toDate: true })
  .extend({
    fromDate: z.string().describe('Overall suite start date in YYYY-MM-DD or YYYY.MM.DD.'),
    toDate: z.string().describe('Overall suite end date in YYYY-MM-DD or YYYY.MM.DD.'),
    trainDays: z.number().int().positive().describe('Length of each training window in days.'),
    testDays: z.number().int().positive().describe('Length of each test window in days.'),
    stepDays: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('How many days to move the window each fold. Defaults to testDays.'),
    mode: z
      .enum(['rolling', 'anchored'])
      .optional()
      .describe('Rolling uses a fixed-length train window. Anchored keeps the train start fixed.'),
    maxFolds: z
      .number()
      .int()
      .positive()
      .max(200)
      .optional()
      .describe('Optional cap on the number of walk-forward folds.'),
    optimizeOnTrain: z
      .boolean()
      .optional()
      .describe(
        'When true, each train fold runs MT5 optimization first and then tests the best pass out of sample.',
      ),
    optimizationSetFile: z
      .string()
      .optional()
      .describe(
        'Optional .set file used only for train-side optimization ranges. Defaults to setFile when omitted.',
      ),
    optimizationMode: z
      .enum(['slow_complete', 'fast_genetic', 'all_market_watch'])
      .optional()
      .describe('MT5 optimization mode used inside each train fold when optimizeOnTrain=true.'),
    optimizationCriterion: z
      .enum([
        'balance_max',
        'balance_profitability_max',
        'balance_expected_payoff_max',
        'drawdown_min',
        'recovery_factor_max',
        'sharpe_ratio_max',
        'custom_max',
        'complex_max',
      ])
      .optional()
      .describe('Optimization ranking criterion used inside each train fold. Defaults to complex_max.'),
    optimizationMaxResults: z
      .number()
      .int()
      .positive()
      .max(500)
      .optional()
      .describe('Maximum optimization rows returned per train fold in the MCP response.'),
    recordFoldExperiments: z
      .boolean()
      .optional()
      .describe('Record each fold train/test run as standalone experiments in addition to the umbrella walk-forward run.'),
  });

const experimentListSchema = z.object({
  kind: z.enum(['backtest', 'optimization', 'walk_forward']).optional(),
  symbol: z.string().optional(),
  period: z.string().optional(),
  family: z.string().optional(),
  tag: z.string().optional(),
  limit: z.number().int().positive().max(200).optional(),
  sortBy: z
    .enum([
      'createdAt',
      'score',
      'totalNetProfit',
      'profitFactor',
      'winRate',
      'maxDrawdown',
      'totalTrades',
      'profitableFoldShare',
      'bestResult',
    ])
    .optional(),
  sortDirection: z.enum(['asc', 'desc']).optional(),
});

server.registerTool(
  'mt5_get_environment',
  {
    description:
      'Inspect the current MT5 automation environment and verify that terminal/metaeditor/data paths are available.',
  },
  async () => runTool(async () => inspectMt5Environment()),
);

server.registerTool(
  'mt5_write_ea_source',
  {
    description:
      'Write or update an EA source file under the configured MT5 MQL5/Experts folder.',
    inputSchema: z.object({
      name: z
        .string()
        .describe('Relative EA name under MQL5/Experts, for example Strategies/MyStrategy.'),
      source: z.string().describe('Full MQL5 source code.'),
      overwrite: z.boolean().optional().describe('Overwrite an existing source file. Defaults to true.'),
    }),
  },
  async ({ name, source, overwrite }) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return writeEaSource(environment, {
        name,
        source,
        overwrite: overwrite ?? true,
      });
    }),
);

server.registerTool(
  'mt5_write_set_file',
  {
    description:
      'Write a raw MT5 .set preset file into MQL5/Profiles/Tester so it can be used in automated backtests.',
    inputSchema: z.object({
      name: z
        .string()
        .describe('Preset file name relative to MQL5/Profiles/Tester, for example presets/my-run.set.'),
      content: z.string().describe('Raw preset file contents.'),
      overwrite: z.boolean().optional().describe('Overwrite an existing .set file. Defaults to true.'),
    }),
  },
  async ({ name, content, overwrite }) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return writeSetFile(environment, {
        name,
        content,
        overwrite: overwrite ?? true,
      });
    }),
);

server.registerTool(
  'mt5_generate_set_file',
  {
    description:
      'Generate a structured MT5 .set preset from typed parameter values and optional optimization ranges, then save it into MQL5/Profiles/Tester.',
    inputSchema: z.object({
      name: z
        .string()
        .describe('Preset file name relative to MQL5/Profiles/Tester, for example presets/my-run.set.'),
      entries: z.array(
        z.object({
          name: z.string().describe('EA input parameter name.'),
          value: scalarValueSchema.describe('Current parameter value.'),
          start: scalarValueSchema.optional().describe('Optimization start value.'),
          step: scalarValueSchema.optional().describe('Optimization step value.'),
          stop: scalarValueSchema.optional().describe('Optimization stop value.'),
          optimize: z.boolean().optional().describe('Whether MT5 should optimize this parameter.'),
        }),
      ),
      comment: z.string().optional().describe('Optional comment text added to the top of the .set file.'),
      overwrite: z.boolean().optional().describe('Overwrite an existing .set file. Defaults to true.'),
    }),
  },
  async (input) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return generateStructuredSetFile(environment, {
        ...input,
        overwrite: input.overwrite ?? true,
      });
    }),
);

server.registerTool(
  'mt5_compile_ea',
  {
    description: 'Compile an MT5 Expert Advisor source file with MetaEditor and return the compile log summary.',
    inputSchema: z.object({
      expertPath: z
        .string()
        .describe('Relative path under MQL5/Experts or absolute path to a .mq5/.ex5 file.'),
      timeoutMs: z
        .number()
        .int()
        .positive()
        .optional()
        .describe('Optional compile timeout override.'),
    }),
  },
  async ({ expertPath, timeoutMs }) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return compileExpert(environment, expertPath, timeoutMs ?? environment.timeoutMs);
    }),
);

server.registerTool(
  'mt5_extract_ea_inputs',
  {
    description:
      'Parse input/sinput declarations from an EA source file and optionally merge them with values/ranges from a .set preset.',
    inputSchema: z.object({
      expertPath: z
        .string()
        .describe('Relative path under MQL5/Experts or absolute path to a .mq5/.ex5 file.'),
      setFile: z
        .string()
        .optional()
        .describe('Optional .set file to merge current values and optimization ranges onto the EA inputs.'),
    }),
  },
  async ({ expertPath, setFile }) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return extractEaInputs(environment, { expertPath, setFile });
    }),
);

server.registerTool(
  'mt5_run_backtest',
  {
    description:
      'Run an MT5 historical backtest through terminal64.exe /config and return the parsed HTML report metrics.',
    inputSchema: backtestInputSchema,
  },
  async (input) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return runBacktest(environment, input);
    }),
);

server.registerTool(
  'mt5_run_optimization',
  {
    description:
      'Run an MT5 parameter optimization, parse the XML results, and optionally write the best pass back into a new .set file.',
    inputSchema: optimizationInputSchema,
  },
  async (input) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return runOptimization(environment, input);
    }),
);

server.registerTool(
  'mt5_run_walk_forward',
  {
    description:
      'Run a segmented walk-forward validation suite, optionally optimizing on each train fold before testing the best pass out of sample.',
    inputSchema: walkForwardInputSchema,
  },
  async (input) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return runWalkForward(environment, input);
    }),
);

server.registerTool(
  'mt5_backtest_ea_source',
  {
    description:
      'Convenience tool: write EA source, optionally write a .set file, compile the EA, run an MT5 backtest, and return parsed metrics.',
    inputSchema: backtestInputSchema
      .omit({ expertPath: true, setFile: true })
      .extend({
        name: z
          .string()
          .describe('Relative EA name under MQL5/Experts, for example Strategies/MyStrategy.'),
        source: z.string().describe('Full MQL5 source code.'),
        overwrite: z.boolean().optional().describe('Overwrite an existing source file. Defaults to true.'),
        setFileName: z
          .string()
          .optional()
          .describe('Optional .set file name relative to MQL5/Profiles/Tester.'),
        setFileContent: z
          .string()
          .optional()
          .describe('Optional raw .set file contents to write before running the test.'),
        existingSetFile: z
          .string()
          .optional()
          .describe('Existing .set file path if you do not want to write a new one.'),
      }),
  },
  async (input) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return backtestEaSource(environment, input);
    }),
);

server.registerTool(
  'mt5_backtest_ea_file',
  {
    description:
      'Convenience tool: read EA source from file, compile, and run MT5 backtest. Use this when EA source code is in a file to avoid large request payloads.',
    inputSchema: backtestInputSchema
      .omit({ expertPath: true, setFile: true })
      .extend({
        name: z
          .string()
          .describe('Relative EA name under MQL5/Experts, for example Strategies/MyStrategy.'),
        sourceFilePath: z
          .string()
          .describe('Absolute or relative path to the .mq5 source file to read.'),
        overwrite: z.boolean().optional().describe('Overwrite an existing source file. Defaults to true.'),
        setFileName: z
          .string()
          .optional()
          .describe('Optional .set file name relative to MQL5/Profiles/Tester.'),
        setFileContent: z
          .string()
          .optional()
          .describe('Optional raw .set file contents to write before running the test.'),
        existingSetFile: z
          .string()
          .optional()
          .describe('Existing .set file path if you do not want to write a new one.'),
      }),
  },
  async (input) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      const fs = await import('node:fs/promises');
      const source = await fs.readFile(input.sourceFilePath, 'utf8');
      return backtestEaSource(environment, {
        ...input,
        source,
      });
    }),
);

server.registerTool(
  'mt5_analyze_report',
  {
    description:
      'Parse an MT5 HTML backtest report and normalize key metrics such as net profit, win rate, drawdown, and trade counts.',
    inputSchema: z.object({
      reportPath: z
        .string()
        .describe('Absolute path to a report or a path relative to the local workspace.'),
    }),
  },
  async ({ reportPath }) => runTool(async () => analyzeReportPath(reportPath)),
);

server.registerTool(
  'mt5_analyze_optimization_report',
  {
    description:
      'Parse an MT5 optimization XML report and normalize the best passes, parameter columns, and summary metrics.',
    inputSchema: z.object({
      reportPath: z
        .string()
        .describe('Absolute path to an optimization XML report or a path relative to the local workspace.'),
    }),
  },
  async ({ reportPath }) => runTool(async () => analyzeOptimizationReportPath(reportPath)),
);

server.registerTool(
  'mt5_list_experiments',
  {
    description:
      'List recorded research experiments from the local registry with optional family/tag filters and leaderboard-style sorting.',
    inputSchema: experimentListSchema,
  },
  async (input) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return listExperiments(environment, input);
    }),
);

server.registerTool(
  'mt5_get_experiment',
  {
    description: 'Read a single recorded experiment by id, including its stored telemetry and artifact paths.',
    inputSchema: z.object({
      experimentId: z.string().describe('Experiment id returned by a backtest, optimization, or walk-forward run.'),
    }),
  },
  async ({ experimentId }) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return getExperiment(environment, experimentId);
    }),
);

server.registerTool(
  'mt5_compare_experiments',
  {
    description:
      'Compare multiple recorded experiments side by side and compute per-metric winners across the selected ids.',
    inputSchema: z.object({
      experimentIds: z
        .array(z.string())
        .min(2)
        .describe('Two or more experiment ids to compare.'),
    }),
  },
  async ({ experimentIds }) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return compareExperimentsById(environment, experimentIds);
    }),
);

server.registerTool(
  'mt5_slice_performance',
  {
    description:
      'Slice a parsed backtest by hour, day, month, direction, or duration bucket to show where performance is concentrated.',
    inputSchema: z.object({
      sliceBy: z.enum(['hour_of_day', 'day_of_week', 'month', 'direction', 'duration_bucket']),
      timeBasis: z.enum(['open_time', 'close_time']).optional(),
      reportPath: z
        .string()
        .optional()
        .describe('Optional report path. If omitted, experimentId must be provided.'),
      experimentId: z
        .string()
        .optional()
        .describe('Optional recorded experiment id. If provided without reportPath, its report artifact is used.'),
    }),
  },
  async (input) =>
    runTool(async () => {
      const environment = resolveMt5Environment();
      return sliceReportPerformance(environment, input);
    }),
);

async function runTool<T>(handler: () => Promise<T>) {
  try {
    const result = await handler();
    return jsonResult(result);
  } catch (error) {
    return jsonError(error);
  }
}

function jsonResult(value: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(value, null, 2),
      },
    ],
  };
}

function jsonError(error: unknown) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            error: error instanceof Error ? error.message : String(error),
          },
          null,
          2,
        ),
      },
    ],
  };
}

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exit(1);
});
