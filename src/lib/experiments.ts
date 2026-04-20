import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { resolveOutputLanguage, type OutputLanguage } from './i18n.js';
import type { ParsedBacktestReport, TradeDetail } from './report-parser.js';
import type { ParsedOptimizationReport } from './optimization-report.js';

export type ExperimentKind = 'backtest' | 'optimization' | 'walk_forward';
export type ExperimentSortField =
  | 'createdAt'
  | 'score'
  | 'totalNetProfit'
  | 'profitFactor'
  | 'winRate'
  | 'maxDrawdown'
  | 'totalTrades'
  | 'profitableFoldShare'
  | 'bestResult';

export type PerformanceSliceBy =
  | 'hour_of_day'
  | 'day_of_week'
  | 'month'
  | 'direction'
  | 'duration_bucket';

export type PerformanceTimeBasis = 'open_time' | 'close_time';

export interface ExperimentRecord {
  id: string;
  kind: ExperimentKind;
  createdAt: string;
  label: string;
  runId?: string;
  family?: string;
  parentIds: string[];
  baselineExperimentIds: string[];
  tags: string[];
  notes?: string;
  strategy: {
    name?: string;
    expertPath?: string;
    sourcePath?: string;
    binaryPath?: string;
    setFile?: string;
  };
  market: {
    symbol?: string;
    period?: string;
    fromDate?: string;
    toDate?: string;
  };
  summary: {
    totalNetProfit?: number;
    profitFactor?: number;
    winRate?: number;
    maxDrawdown?: number;
    totalTrades?: number;
    score?: number;
    passCount?: number;
    bestResult?: number;
    profitableFoldShare?: number;
    averageNetProfitRetention?: number;
    averageProfitFactorRetention?: number;
  };
  artifacts: Record<string, string | undefined>;
  telemetry: Record<string, unknown>;
}

export interface ExperimentListOptions {
  kind?: ExperimentKind;
  symbol?: string;
  period?: string;
  family?: string;
  tag?: string;
  limit?: number;
  sortBy?: ExperimentSortField;
  sortDirection?: 'asc' | 'desc';
}

export interface ExperimentIndexRecord {
  id: string;
  kind: ExperimentKind;
  createdAt: string;
  label: string;
  runId?: string;
  family?: string;
  parentIds: string[];
  baselineExperimentIds: string[];
  tags: string[];
  strategy: ExperimentRecord['strategy'];
  market: ExperimentRecord['market'];
  summary: ExperimentRecord['summary'];
  recordPath: string;
}

export interface ExperimentComparison {
  records: ExperimentRecord[];
  winners: Record<string, { experimentId: string; value: number }>;
}

export interface PerformanceSliceSummary {
  bucket: string;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
  averageProfit: number;
  shareOfTrades: number;
}

export interface PerformanceSliceReport {
  sliceBy: PerformanceSliceBy;
  timeBasis: PerformanceTimeBasis;
  totalTrades: number;
  slices: PerformanceSliceSummary[];
  bestBucket?: PerformanceSliceSummary;
  worstBucket?: PerformanceSliceSummary;
}

export function buildBacktestExperimentRecord(input: {
  id?: string;
  createdAt?: string;
  runId: string;
  label?: string;
  family?: string;
  parentIds?: string[];
  baselineExperimentIds?: string[];
  tags?: string[];
  notes?: string;
  strategy: ExperimentRecord['strategy'];
  market: ExperimentRecord['market'];
  artifacts: ExperimentRecord['artifacts'];
  report: ParsedBacktestReport;
}): ExperimentRecord {
  const metrics = input.report.metrics;
  const maxDrawdown =
    metrics.equityDrawdownMaximal?.percentage ?? metrics.balanceDrawdownMaximal?.percentage;

  return {
    id: input.id || createExperimentId('backtest', input.runId),
    kind: 'backtest',
    createdAt: input.createdAt || new Date().toISOString(),
    label: input.label || input.runId,
    runId: input.runId,
    family: input.family,
    parentIds: input.parentIds ?? [],
    baselineExperimentIds: input.baselineExperimentIds ?? [],
    tags: input.tags ?? [],
    notes: input.notes,
    strategy: input.strategy,
    market: input.market,
    summary: {
      totalNetProfit: metrics.totalNetProfit,
      profitFactor: metrics.profitFactor,
      winRate: metrics.winRate,
      maxDrawdown,
      totalTrades: metrics.totalTrades,
      score: computeBacktestScore(
        metrics.totalNetProfit,
        metrics.profitFactor,
        maxDrawdown,
        metrics.totalTrades,
      ),
    },
    artifacts: input.artifacts,
    telemetry: {
      summaryText: input.report.summaryText,
      assessment: input.report.assessment,
      canonicalSummary: input.report.canonicalSummary,
      tradeCount: input.report.trades.length,
    },
  };
}

export function buildOptimizationExperimentRecord(input: {
  id?: string;
  createdAt?: string;
  runId: string;
  label?: string;
  family?: string;
  parentIds?: string[];
  baselineExperimentIds?: string[];
  tags?: string[];
  notes?: string;
  strategy: ExperimentRecord['strategy'];
  market: ExperimentRecord['market'];
  artifacts: ExperimentRecord['artifacts'];
  optimization: ParsedOptimizationReport;
  forward?: ParsedOptimizationReport;
}): ExperimentRecord {
  const bestRow = input.optimization.rows[0];

  return {
    id: input.id || createExperimentId('optimization', input.runId),
    kind: 'optimization',
    createdAt: input.createdAt || new Date().toISOString(),
    label: input.label || input.runId,
    runId: input.runId,
    family: input.family,
    parentIds: input.parentIds ?? [],
    baselineExperimentIds: input.baselineExperimentIds ?? [],
    tags: input.tags ?? [],
    notes: input.notes,
    strategy: input.strategy,
    market: input.market,
    summary: {
      totalNetProfit: bestRow?.totalNetProfit,
      profitFactor: bestRow?.profitFactor,
      maxDrawdown: bestRow?.drawdownPercent,
      totalTrades: bestRow?.totalTrades,
      score: computeBacktestScore(
        bestRow?.totalNetProfit,
        bestRow?.profitFactor,
        bestRow?.drawdownPercent,
        bestRow?.totalTrades,
      ),
      passCount: input.optimization.summary.passCount,
      bestResult: bestRow?.result,
    },
    artifacts: input.artifacts,
    telemetry: {
      optimizationSummary: input.optimization.summary,
      parameterNames: input.optimization.parameterNames,
      topResults: input.optimization.rows.slice(0, 20),
      forwardSummary: input.forward?.summary,
      forwardTopResults: input.forward?.rows.slice(0, 20),
    },
  };
}

export function buildWalkForwardExperimentRecord(input: {
  id?: string;
  createdAt?: string;
  runId: string;
  label?: string;
  family?: string;
  parentIds?: string[];
  baselineExperimentIds?: string[];
  tags?: string[];
  notes?: string;
  strategy: ExperimentRecord['strategy'];
  market: ExperimentRecord['market'];
  artifacts?: ExperimentRecord['artifacts'];
  aggregate: {
    foldCount: number;
    train: {
      totalNetProfit?: number;
      profitFactor?: number;
      winRate?: number;
      maxDrawdown?: number;
      totalTrades?: number;
    };
    test: {
      totalNetProfit?: number;
      profitFactor?: number;
      winRate?: number;
      maxDrawdown?: number;
      totalTrades?: number;
    };
    profitableFoldShare?: number;
    averageNetProfitRetention?: number;
    averageProfitFactorRetention?: number;
    warnings?: string[];
  };
  folds: unknown[];
}): ExperimentRecord {
  const test = input.aggregate.test;

  return {
    id: input.id || createExperimentId('walk_forward', input.runId),
    kind: 'walk_forward',
    createdAt: input.createdAt || new Date().toISOString(),
    label: input.label || input.runId,
    runId: input.runId,
    family: input.family,
    parentIds: input.parentIds ?? [],
    baselineExperimentIds: input.baselineExperimentIds ?? [],
    tags: input.tags ?? [],
    notes: input.notes,
    strategy: input.strategy,
    market: input.market,
    summary: {
      totalNetProfit: test.totalNetProfit,
      profitFactor: test.profitFactor,
      winRate: test.winRate,
      maxDrawdown: test.maxDrawdown,
      totalTrades: test.totalTrades,
      score: computeBacktestScore(
        test.totalNetProfit,
        test.profitFactor,
        test.maxDrawdown,
        test.totalTrades,
      ),
      profitableFoldShare: input.aggregate.profitableFoldShare,
      averageNetProfitRetention: input.aggregate.averageNetProfitRetention,
      averageProfitFactorRetention: input.aggregate.averageProfitFactorRetention,
    },
    artifacts: input.artifacts ?? {},
    telemetry: {
      foldCount: input.aggregate.foldCount,
      train: input.aggregate.train,
      test: input.aggregate.test,
      profitableFoldShare: input.aggregate.profitableFoldShare,
      warnings: input.aggregate.warnings ?? [],
      folds: input.folds,
    },
  };
}

export async function saveExperimentRecord(
  workspaceDir: string,
  record: ExperimentRecord,
): Promise<{ recordPath: string; record: ExperimentRecord }> {
  const normalizedRecord = normalizeExperimentRecord(record);
  const experimentDir = getExperimentDirectory(workspaceDir);
  await fs.mkdir(experimentDir, { recursive: true });

  const recordPath = path.join(experimentDir, `${normalizedRecord.id}.json`);
  await fs.writeFile(recordPath, `${JSON.stringify(normalizedRecord, null, 2)}\n`, 'utf8');
  await upsertExperimentIndex(workspaceDir, normalizedRecord, recordPath);

  return {
    recordPath,
    record: normalizedRecord,
  };
}

export async function getExperimentRecord(
  workspaceDir: string,
  experimentId: string,
): Promise<ExperimentRecord> {
  const recordPath = path.join(getExperimentDirectory(workspaceDir), `${experimentId}.json`);
  const content = await fs.readFile(recordPath, 'utf8');
  return normalizeExperimentRecord(JSON.parse(content) as ExperimentRecord);
}

export async function listExperimentRecords(
  workspaceDir: string,
  options: ExperimentListOptions = {},
): Promise<ExperimentRecord[]> {
  const limit = options.limit ?? 20;
  const indexEntries = await loadExperimentIndex(workspaceDir);

  if (indexEntries.length > 0) {
    const filteredIndex = indexEntries.filter((record) => {
      if (options.kind && record.kind !== options.kind) {
        return false;
      }
      if (options.symbol && normalizeText(record.market.symbol) !== normalizeText(options.symbol)) {
        return false;
      }
      if (options.period && normalizeText(record.market.period) !== normalizeText(options.period)) {
        return false;
      }
      if (options.family && normalizeText(record.family) !== normalizeText(options.family)) {
        return false;
      }
      if (options.tag && !record.tags.some((tag) => normalizeText(tag) === normalizeText(options.tag))) {
        return false;
      }
      return true;
    });

    const sortBy = options.sortBy ?? 'createdAt';
    const sortDirection = options.sortDirection ?? 'desc';
    filteredIndex.sort((left, right) =>
      compareExperimentRecordsForSort(
        indexRecordToExperimentRecord(left),
        indexRecordToExperimentRecord(right),
        sortBy,
        sortDirection,
      ),
    );

    const selected = filteredIndex.slice(0, Math.max(limit, 0));
    const loadedRecords = await Promise.all(
      selected.map(async (entry) => {
        try {
          return await getExperimentRecord(workspaceDir, entry.id);
        } catch {
          return undefined;
        }
      }),
    );

    return loadedRecords.filter((record): record is ExperimentRecord => Boolean(record));
  }

  const experimentDir = getExperimentDirectory(workspaceDir);

  let fileNames: string[];
  try {
    fileNames = (await fs.readdir(experimentDir)).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }

  const records = await Promise.all(
    fileNames.map(async (fileName) => {
      const content = await fs.readFile(path.join(experimentDir, fileName), 'utf8');
      return normalizeExperimentRecord(JSON.parse(content) as ExperimentRecord);
    }),
  );

  const filtered = records.filter((record) => {
    if (options.kind && record.kind !== options.kind) {
      return false;
    }
    if (options.symbol && normalizeText(record.market.symbol) !== normalizeText(options.symbol)) {
      return false;
    }
    if (options.period && normalizeText(record.market.period) !== normalizeText(options.period)) {
      return false;
    }
    if (options.family && normalizeText(record.family) !== normalizeText(options.family)) {
      return false;
    }
    if (options.tag && !record.tags.some((tag) => normalizeText(tag) === normalizeText(options.tag))) {
      return false;
    }
    return true;
  });

  const sortBy = options.sortBy ?? 'createdAt';
  const sortDirection = options.sortDirection ?? 'desc';

  filtered.sort((left, right) => compareExperimentRecordsForSort(left, right, sortBy, sortDirection));
  return filtered.slice(0, Math.max(limit, 0));
}

export function compareExperimentRecords(records: ExperimentRecord[]): ExperimentComparison {
  const winners: Record<string, { experimentId: string; value: number }> = {};
  const numericMetrics = collectComparableMetrics(records);

  for (const metric of numericMetrics) {
    const ranked = records
      .map((record) => ({
        experimentId: record.id,
        value: getComparableMetricValue(record, metric),
      }))
      .filter((entry): entry is { experimentId: string; value: number } => typeof entry.value === 'number')
      .sort((left, right) => {
        if (metric === 'maxDrawdown') {
          return left.value - right.value;
        }
        return right.value - left.value;
      });

    if (ranked[0]) {
      winners[metric] = ranked[0];
    }
  }

  return {
    records,
    winners,
  };
}

export function sliceBacktestPerformance(
  report: ParsedBacktestReport,
  options: {
    sliceBy: PerformanceSliceBy;
    timeBasis?: PerformanceTimeBasis;
    locale?: OutputLanguage;
  },
): PerformanceSliceReport {
  const locale = resolveOutputLanguage(options.locale ?? report.locale);
  const timeBasis = options.timeBasis ?? 'close_time';
  const buckets = new Map<
    string,
    {
      trades: number;
      wins: number;
      losses: number;
      netProfit: number;
      grossProfit: number;
      grossLoss: number;
    }
  >();

  for (const trade of report.trades) {
    const profit = parseNumber(trade.profit);
    if (typeof profit !== 'number') {
      continue;
    }

    const bucket = getPerformanceBucket(trade, options.sliceBy, timeBasis, locale);
    if (!bucket) {
      continue;
    }

    const state = buckets.get(bucket) ?? {
      trades: 0,
      wins: 0,
      losses: 0,
      netProfit: 0,
      grossProfit: 0,
      grossLoss: 0,
    };

    state.trades += 1;
    state.netProfit += profit;
    if (profit >= 0) {
      state.wins += 1;
      state.grossProfit += profit;
    } else {
      state.losses += 1;
      state.grossLoss += profit;
    }

    buckets.set(bucket, state);
  }

  const totalTrades = Array.from(buckets.values()).reduce((sum, bucket) => sum + bucket.trades, 0);
  const slices = Array.from(buckets.entries())
    .map(([bucket, state]) => ({
      bucket,
      trades: state.trades,
      wins: state.wins,
      losses: state.losses,
      winRate: state.trades > 0 ? (state.wins / state.trades) * 100 : 0,
      netProfit: state.netProfit,
      grossProfit: state.grossProfit,
      grossLoss: state.grossLoss,
      averageProfit: state.trades > 0 ? state.netProfit / state.trades : 0,
      shareOfTrades: totalTrades > 0 ? (state.trades / totalTrades) * 100 : 0,
    }))
    .sort(compareSliceBuckets(options.sliceBy, locale));

  const rankedByProfit = [...slices].sort((left, right) => right.netProfit - left.netProfit);

  return {
    sliceBy: options.sliceBy,
    timeBasis,
    totalTrades,
    slices,
    bestBucket: rankedByProfit[0],
    worstBucket: rankedByProfit[rankedByProfit.length - 1],
  };
}

export function computeBacktestScore(
  totalNetProfit?: number,
  profitFactor?: number,
  maxDrawdown?: number,
  totalTrades?: number,
): number | undefined {
  if (
    totalNetProfit === undefined ||
    profitFactor === undefined ||
    maxDrawdown === undefined ||
    totalTrades === undefined
  ) {
    return undefined;
  }

  const tradeWeight = Math.min(Math.max(totalTrades, 1), 500) / 100;
  return (totalNetProfit * Math.max(profitFactor, 0)) / (1 + Math.max(maxDrawdown, 0)) + tradeWeight;
}

export function createExperimentId(kind: ExperimentKind, runId?: string): string {
  const suffix = runId || randomUUID().slice(0, 8);
  return `${kind}-${suffix}`.replace(/[^A-Za-z0-9._-]+/g, '-');
}

function getResearchDirectory(workspaceDir: string): string {
  return path.join(path.resolve(workspaceDir), '.mt5', 'research');
}

function getExperimentDirectory(workspaceDir: string): string {
  return path.join(getResearchDirectory(workspaceDir), 'experiments');
}

function getExperimentIndexPath(workspaceDir: string): string {
  return path.join(getResearchDirectory(workspaceDir), 'index.json');
}

function compareExperimentRecordsForSort(
  left: ExperimentRecord,
  right: ExperimentRecord,
  sortBy: ExperimentSortField,
  sortDirection: 'asc' | 'desc',
): number {
  if (sortBy === 'createdAt') {
    const leftTime = Date.parse(left.createdAt);
    const rightTime = Date.parse(right.createdAt);
    return sortDirection === 'asc' ? leftTime - rightTime : rightTime - leftTime;
  }

  const leftValue = getComparableMetricValue(left, sortBy);
  const rightValue = getComparableMetricValue(right, sortBy);
  if (leftValue === undefined && rightValue === undefined) {
    return 0;
  }
  if (leftValue === undefined) {
    return 1;
  }
  if (rightValue === undefined) {
    return -1;
  }

  const base = sortDirection === 'asc' ? leftValue - rightValue : rightValue - leftValue;
  return base;
}

function collectComparableMetrics(records: ExperimentRecord[]): string[] {
  const metrics = new Set<string>();

  for (const record of records) {
    for (const [key, value] of Object.entries(record.summary)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        metrics.add(key);
      }
    }
  }

  return Array.from(metrics).sort();
}

function getComparableMetricValue(record: ExperimentRecord, metric: string): number | undefined {
  const value = record.summary[metric as keyof ExperimentRecord['summary']];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function getPerformanceBucket(
  trade: TradeDetail,
  sliceBy: PerformanceSliceBy,
  timeBasis: PerformanceTimeBasis,
  locale: OutputLanguage,
): string | undefined {
  if (sliceBy === 'direction') {
    const normalizedType = trade.type.toLowerCase();
    if (normalizedType === 'buy') {
      return locale === 'en' ? 'buy' : locale === 'zh-CN' ? '买入' : '買入';
    }
    if (normalizedType === 'sell') {
      return locale === 'en' ? 'sell' : locale === 'zh-CN' ? '卖出' : '賣出';
    }
    return normalizedType;
  }

  if (sliceBy === 'duration_bucket') {
    const minutes = getTradeDurationMinutes(trade);
    if (minutes === undefined) {
      return undefined;
    }
    if (minutes < 60) {
      return locale === 'en' ? '<1h' : locale === 'zh-CN' ? '<1小时' : '<1小時';
    }
    if (minutes < 4 * 60) {
      return locale === 'en' ? '1h-4h' : locale === 'zh-CN' ? '1小时-4小时' : '1小時-4小時';
    }
    if (minutes < 24 * 60) {
      return locale === 'en' ? '4h-24h' : locale === 'zh-CN' ? '4小时-24小时' : '4小時-24小時';
    }
    if (minutes < 3 * 24 * 60) {
      return locale === 'en' ? '1d-3d' : locale === 'zh-CN' ? '1天-3天' : '1天-3天';
    }
    return locale === 'en' ? '3d+' : locale === 'zh-CN' ? '3天+' : '3天+';
  }

  const date =
    parseMt5DateTime(timeBasis === 'open_time' ? trade.openTime : trade.closeTime) ??
    parseMt5DateTime(trade.closeTime) ??
    parseMt5DateTime(trade.openTime);

  if (!date) {
    return undefined;
  }

  switch (sliceBy) {
    case 'hour_of_day':
      return `${String(date.getUTCHours()).padStart(2, '0')}:00`;
    case 'day_of_week':
      if (locale === 'en') {
        return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getUTCDay()];
      }
      if (locale === 'zh-CN') {
        return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getUTCDay()];
      }
      return ['週日', '週一', '週二', '週三', '週四', '週五', '週六'][date.getUTCDay()];
    case 'month':
      return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    default:
      return undefined;
  }
}

function compareSliceBuckets(
  sliceBy: PerformanceSliceBy,
  locale: OutputLanguage,
): (left: PerformanceSliceSummary, right: PerformanceSliceSummary) => number {
  if (sliceBy === 'day_of_week') {
    const values =
      locale === 'en'
        ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
        : locale === 'zh-CN'
          ? ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
          : ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
    const order = new Map(values.map((day, index) => [day, index]));
    return (left, right) => (order.get(left.bucket) ?? 999) - (order.get(right.bucket) ?? 999);
  }

  if (sliceBy === 'duration_bucket') {
    const values =
      locale === 'en'
        ? ['<1h', '1h-4h', '4h-24h', '1d-3d', '3d+']
        : locale === 'zh-CN'
          ? ['<1小时', '1小时-4小时', '4小时-24小时', '1天-3天', '3天+']
          : ['<1小時', '1小時-4小時', '4小時-24小時', '1天-3天', '3天+'];
    const order = new Map(values.map((bucket, index) => [bucket, index]));
    return (left, right) => (order.get(left.bucket) ?? 999) - (order.get(right.bucket) ?? 999);
  }

  return (left, right) => left.bucket.localeCompare(right.bucket);
}

function getTradeDurationMinutes(trade: TradeDetail): number | undefined {
  const open = parseMt5DateTime(trade.openTime);
  const close = parseMt5DateTime(trade.closeTime);
  if (!open || !close) {
    return undefined;
  }

  const diffMs = close.getTime() - open.getTime();
  if (diffMs < 0) {
    return undefined;
  }

  return Math.round(diffMs / (1000 * 60));
}

function parseMt5DateTime(value: string): Date | undefined {
  const match = value
    .replace(/\u00a0/g, ' ')
    .trim()
    .match(/^(\d{4})[.-](\d{2})[.-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);

  if (!match) {
    return undefined;
  }

  return new Date(
    Date.UTC(
      Number.parseInt(match[1], 10),
      Number.parseInt(match[2], 10) - 1,
      Number.parseInt(match[3], 10),
      Number.parseInt(match[4], 10),
      Number.parseInt(match[5], 10),
      Number.parseInt(match[6] || '0', 10),
    ),
  );
}

function parseNumber(value: string): number | undefined {
  const match = value.replace(/\u00a0/g, ' ').trim().match(/-?\d[\d\s,]*(?:[.,]\d+)?/);
  if (!match) {
    return undefined;
  }

  const compact = match[0].replace(/\s+/g, '');
  const commaCount = (compact.match(/,/g) ?? []).length;
  const dotCount = (compact.match(/\./g) ?? []).length;
  let normalized = compact;

  if (commaCount > 0 && dotCount === 0) {
    normalized = commaCount === 1 ? compact.replace(',', '.') : compact.replace(/,/g, '');
  } else {
    normalized = compact.replace(/,/g, '');
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeText(value?: string): string {
  return (value ?? '').trim().toLowerCase();
}

function normalizeExperimentRecord(record: ExperimentRecord): ExperimentRecord {
  return {
    ...record,
    parentIds: Array.isArray(record.parentIds) ? record.parentIds : [],
    baselineExperimentIds: Array.isArray(record.baselineExperimentIds) ? record.baselineExperimentIds : [],
    tags: Array.isArray(record.tags) ? record.tags : [],
  };
}

function toExperimentIndexRecord(record: ExperimentRecord, recordPath: string): ExperimentIndexRecord {
  const normalized = normalizeExperimentRecord(record);
  return {
    id: normalized.id,
    kind: normalized.kind,
    createdAt: normalized.createdAt,
    label: normalized.label,
    runId: normalized.runId,
    family: normalized.family,
    parentIds: normalized.parentIds,
    baselineExperimentIds: normalized.baselineExperimentIds,
    tags: normalized.tags,
    strategy: normalized.strategy,
    market: normalized.market,
    summary: normalized.summary,
    recordPath,
  };
}

function indexRecordToExperimentRecord(record: ExperimentIndexRecord): ExperimentRecord {
  return {
    id: record.id,
    kind: record.kind,
    createdAt: record.createdAt,
    label: record.label,
    runId: record.runId,
    family: record.family,
    parentIds: record.parentIds,
    baselineExperimentIds: record.baselineExperimentIds,
    tags: record.tags,
    strategy: record.strategy,
    market: record.market,
    summary: record.summary,
    artifacts: {},
    telemetry: {},
  };
}

async function loadExperimentIndex(workspaceDir: string): Promise<ExperimentIndexRecord[]> {
  const indexPath = getExperimentIndexPath(workspaceDir);

  try {
    const content = await fs.readFile(indexPath, 'utf8');
    const parsed = JSON.parse(content) as ExperimentIndexRecord[];
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.map((record) => ({
      ...record,
      parentIds: Array.isArray(record.parentIds) ? record.parentIds : [],
      baselineExperimentIds: Array.isArray(record.baselineExperimentIds) ? record.baselineExperimentIds : [],
      tags: Array.isArray(record.tags) ? record.tags : [],
    }));
  } catch {
    return [];
  }
}

async function upsertExperimentIndex(
  workspaceDir: string,
  record: ExperimentRecord,
  recordPath: string,
): Promise<void> {
  const researchDir = getResearchDirectory(workspaceDir);
  await fs.mkdir(researchDir, { recursive: true });

  const indexPath = getExperimentIndexPath(workspaceDir);
  const indexEntries = await loadExperimentIndex(workspaceDir);
  const nextEntry = toExperimentIndexRecord(record, recordPath);
  const existingIndex = indexEntries.findIndex((entry) => entry.id === record.id);

  if (existingIndex === -1) {
    indexEntries.push(nextEntry);
  } else {
    indexEntries[existingIndex] = nextEntry;
  }

  indexEntries.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  await fs.writeFile(indexPath, `${JSON.stringify(indexEntries, null, 2)}\n`, 'utf8');
}
