import { resolveOutputLanguage, type OutputLanguage } from './i18n.js';

export type WalkForwardMode = 'rolling' | 'anchored';

export interface WalkForwardWindow {
  index: number;
  trainFromDate: string;
  trainToDate: string;
  testFromDate: string;
  testToDate: string;
}

export interface WalkForwardSummaryMetrics {
  totalNetProfit?: number;
  profitFactor?: number;
  winRate?: number;
  maxDrawdown?: number;
  totalTrades?: number;
}

export interface WalkForwardAggregateReport {
  foldCount: number;
  train: WalkForwardSummaryMetrics;
  test: WalkForwardSummaryMetrics;
  profitableFoldShare?: number;
  averageNetProfitRetention?: number;
  averageProfitFactorRetention?: number;
  averageTradeRetention?: number;
  warnings: string[];
}

export function buildWalkForwardWindows(input: {
  fromDate: string;
  toDate: string;
  trainDays: number;
  testDays: number;
  stepDays?: number;
  mode?: WalkForwardMode;
  maxFolds?: number;
}): WalkForwardWindow[] {
  const mode = input.mode ?? 'rolling';
  const stepDays = input.stepDays ?? input.testDays;
  const totalStart = parseDate(input.fromDate);
  const totalEnd = parseDate(input.toDate);

  if (!totalStart || !totalEnd) {
    throw new Error('Invalid walk-forward date range. Use YYYY-MM-DD or YYYY.MM.DD.');
  }
  if (input.trainDays < 1 || input.testDays < 1 || stepDays < 1) {
    throw new Error('trainDays, testDays, and stepDays must all be positive integers.');
  }
  if (totalStart > totalEnd) {
    throw new Error('Walk-forward fromDate must be on or before toDate.');
  }

  const windows: WalkForwardWindow[] = [];
  const maxFolds = input.maxFolds ?? Number.POSITIVE_INFINITY;

  if (mode === 'rolling') {
    let trainStart = totalStart;

    while (windows.length < maxFolds) {
      const trainEnd = addDays(trainStart, input.trainDays - 1);
      const testStart = addDays(trainEnd, 1);
      const testEnd = addDays(testStart, input.testDays - 1);

      if (testEnd > totalEnd) {
        break;
      }

      windows.push({
        index: windows.length + 1,
        trainFromDate: formatDate(trainStart),
        trainToDate: formatDate(trainEnd),
        testFromDate: formatDate(testStart),
        testToDate: formatDate(testEnd),
      });

      trainStart = addDays(trainStart, stepDays);
    }

    return windows;
  }

  let trainEnd = addDays(totalStart, input.trainDays - 1);
  while (windows.length < maxFolds) {
    const testStart = addDays(trainEnd, 1);
    const testEnd = addDays(testStart, input.testDays - 1);

    if (testEnd > totalEnd) {
      break;
    }

    windows.push({
      index: windows.length + 1,
      trainFromDate: formatDate(totalStart),
      trainToDate: formatDate(trainEnd),
      testFromDate: formatDate(testStart),
      testToDate: formatDate(testEnd),
    });

    trainEnd = addDays(trainEnd, stepDays);
  }

  return windows;
}

export function aggregateWalkForwardResults(
  folds: Array<{
    train: WalkForwardSummaryMetrics;
    test: WalkForwardSummaryMetrics;
    generalization?: {
      netProfitRetention?: number;
      profitFactorRetention?: number;
      tradeRetention?: number;
    };
  }>,
  options: { locale?: OutputLanguage } = {},
): WalkForwardAggregateReport {
  const locale = resolveOutputLanguage(options.locale);
  const warnings: string[] = [];
  const foldCount = folds.length;

  if (foldCount === 0) {
    warnings.push(
      locale === 'en'
        ? 'No walk-forward folds could be generated from the requested date range.'
        : locale === 'zh-CN'
          ? '指定日期范围内无法生成任何 walk-forward 分段。'
          : '指定日期範圍內無法生成任何 walk-forward 分段。',
    );
    return {
      foldCount: 0,
      train: {},
      test: {},
      warnings,
    };
  }

  if (foldCount < 3) {
    warnings.push(
      locale === 'en'
        ? 'Walk-forward fold count is low; stability conclusions will be weak.'
        : locale === 'zh-CN'
          ? 'Walk-forward 分段数量偏少，稳定性结论会比较弱。'
          : 'Walk-forward 分段數量偏少，穩定性結論會比較弱。',
    );
  }

  const train = aggregateSummaryMetrics(folds.map((fold) => fold.train));
  const test = aggregateSummaryMetrics(folds.map((fold) => fold.test));
  const profitableTestFolds = folds.filter((fold) => (fold.test.totalNetProfit ?? 0) > 0).length;
  const averageNetProfitRetention = averageNumbers(
    folds.map((fold) => fold.generalization?.netProfitRetention),
  );
  const averageProfitFactorRetention = averageNumbers(
    folds.map((fold) => fold.generalization?.profitFactorRetention),
  );
  const averageTradeRetention = averageNumbers(
    folds.map((fold) => fold.generalization?.tradeRetention),
  );

  if (typeof averageNetProfitRetention === 'number' && averageNetProfitRetention < 40) {
    warnings.push(
      locale === 'en'
        ? 'Out-of-sample net profit retention is low; train results are not carrying well into test windows.'
        : locale === 'zh-CN'
          ? '样本外净利保留率偏低，训练区间结果没有顺利延续到测试区间。'
          : '樣本外淨利保留率偏低，訓練區間結果沒有順利延續到測試區間。',
    );
  }

  if (typeof averageProfitFactorRetention === 'number' && averageProfitFactorRetention < 70) {
    warnings.push(
      locale === 'en'
        ? 'Profit Factor retention is weak across folds; this setup may be overfit to train windows.'
        : locale === 'zh-CN'
          ? '各分段的盈利因子保留率偏弱，这组设定可能对训练区间过拟合。'
          : '各分段的獲利因子保留率偏弱，這組設定可能對訓練區間過擬合。',
    );
  }

  if (foldCount >= 3 && profitableTestFolds / foldCount < 0.5) {
    warnings.push(
      locale === 'en'
        ? 'Less than half of the test folds are profitable.'
        : locale === 'zh-CN'
          ? '不到一半的测试分段获利。'
          : '不到一半的測試分段獲利。',
    );
  }

  return {
    foldCount,
    train,
    test,
    profitableFoldShare: (profitableTestFolds / foldCount) * 100,
    averageNetProfitRetention,
    averageProfitFactorRetention,
    averageTradeRetention,
    warnings,
  };
}

function aggregateSummaryMetrics(folds: WalkForwardSummaryMetrics[]): WalkForwardSummaryMetrics {
  const totalNetProfit = sumNumbers(folds.map((fold) => fold.totalNetProfit));
  const totalTrades = sumNumbers(folds.map((fold) => fold.totalTrades));
  const maxDrawdown = maxNumber(folds.map((fold) => fold.maxDrawdown));
  const profitFactor = averageNumbers(folds.map((fold) => fold.profitFactor));
  const winRate = weightedAverage(
    folds.map((fold) => ({
      value: fold.winRate,
      weight: fold.totalTrades,
    })),
  );

  return {
    totalNetProfit,
    profitFactor,
    winRate,
    maxDrawdown,
    totalTrades,
  };
}

function parseDate(value: string): Date | undefined {
  const match = value.trim().match(/^(\d{4})[.-](\d{2})[.-](\d{2})$/);
  if (!match) {
    return undefined;
  }

  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function formatDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function sumNumbers(values: Array<number | undefined>): number | undefined {
  const filtered = values.filter((value): value is number => typeof value === 'number');
  if (filtered.length === 0) {
    return undefined;
  }

  return filtered.reduce((sum, value) => sum + value, 0);
}

function averageNumbers(values: Array<number | undefined>): number | undefined {
  const filtered = values.filter((value): value is number => typeof value === 'number');
  if (filtered.length === 0) {
    return undefined;
  }

  return filtered.reduce((sum, value) => sum + value, 0) / filtered.length;
}

function weightedAverage(values: Array<{ value?: number; weight?: number }>): number | undefined {
  let totalWeight = 0;
  let weightedTotal = 0;

  for (const item of values) {
    if (typeof item.value !== 'number') {
      continue;
    }

    const weight = typeof item.weight === 'number' && item.weight > 0 ? item.weight : 1;
    totalWeight += weight;
    weightedTotal += item.value * weight;
  }

  return totalWeight > 0 ? weightedTotal / totalWeight : undefined;
}

function maxNumber(values: Array<number | undefined>): number | undefined {
  const filtered = values.filter((value): value is number => typeof value === 'number');
  return filtered.length > 0 ? Math.max(...filtered) : undefined;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
