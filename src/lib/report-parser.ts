import { promises as fs } from 'node:fs';
import path from 'node:path';
import { load } from 'cheerio';
import {
  resolveOutputLanguage,
  toHtmlLang,
  toIntlLocale,
  type OutputLanguage,
} from './i18n.js';

export interface TradeSplitMetric {
  count?: number;
  percentage?: number;
  raw: string;
}

export interface DrawdownMetric {
  amount?: number;
  percentage?: number;
  raw: string;
}

export interface TradeDetail {
  openTime: string;
  order: string;
  symbol: string;
  type: string;
  volume: string;
  openPrice: string;
  stopLoss: string;
  takeProfit: string;
  closeTime: string;
  closePrice: string;
  commission: string;
  swap: string;
  profit: string;
  balance: string;
  comment: string;
  duration?: string;
}

export interface ParsedBacktestMetrics {
  historyQuality?: number;
  bars?: number;
  ticks?: number;
  symbolsRequested?: number;
  initialDeposit?: number;
  withdrawal?: number;
  totalNetProfit?: number;
  grossProfit?: number;
  grossLoss?: number;
  profitFactor?: number;
  recoveryFactor?: number;
  expectedPayoff?: number;
  sharpeRatio?: number;
  totalTrades?: number;
  totalDeals?: number;
  winRate?: number;
  lossRate?: number;
  shortTrades?: TradeSplitMetric;
  longTrades?: TradeSplitMetric;
  profitTrades?: TradeSplitMetric;
  lossTrades?: TradeSplitMetric;
  balanceDrawdownAbsolute?: number;
  balanceDrawdownMaximal?: DrawdownMetric;
  balanceDrawdownRelative?: DrawdownMetric;
  equityDrawdownAbsolute?: number;
  equityDrawdownMaximal?: DrawdownMetric;
  equityDrawdownRelative?: DrawdownMetric;
  largestProfitTrade?: number;
  largestLossTrade?: number;
  averageProfitTrade?: number;
  averageLossTrade?: number;
}

export interface ParsedBacktestReport {
  reportPath: string;
  locale?: OutputLanguage;
  title?: string;
  rawSummary: Record<string, string>;
  canonicalSummary: Record<string, string>;
  metrics: ParsedBacktestMetrics;
  assessment: string[];
  summaryText: string;
  trades: TradeDetail[];
}

interface OrderEntry {
  order: string;
  stopLoss: string;
  takeProfit: string;
  comment: string;
}

interface PendingTrade {
  openTime: string;
  order: string;
  symbol: string;
  type: string;
  volume: string;
  openPrice: string;
  stopLoss: string;
  takeProfit: string;
  comment: string;
}

interface ReportTextSet {
  defaultTitle: string;
  assessment: {
    lowTradeCount: string;
    expectedPayoffWeak: string;
    expectedPayoffPositive: string;
    profitFactorWeak: string;
    profitFactorHealthy: string;
    drawdownHigh: string;
    drawdownControlled: string;
    sharpeNegative: string;
    sharpeHealthy: string;
    fallback: string;
  };
  summary: {
    totalNetProfit: string;
    winRate: string;
    profitFactor: string;
    maxDrawdown: string;
    totalTrades: string;
  };
  markdown: {
    testConfiguration: string;
    performanceSummary: string;
    tradeStatistics: string;
    riskMetrics: string;
    assessment: string;
    tradeDetails: string;
    expert: string;
    symbol: string;
    period: string;
    broker: string;
    currency: string;
    leverage: string;
    initialDeposit: string;
    bars: string;
    ticks: string;
    totalNetProfit: string;
    grossProfit: string;
    grossLoss: string;
    profitFactor: string;
    expectedPayoff: string;
    sharpeRatio: string;
    totalTrades: string;
    profitTrades: string;
    lossTrades: string;
    largestProfit: string;
    largestLoss: string;
    averageProfit: string;
    averageLoss: string;
    maxBalanceDrawdown: string;
    maxEquityDrawdown: string;
    recoveryFactor: string;
    tradeIndex: string;
    openTime: string;
    closeTime: string;
    type: string;
    volume: string;
    openPrice: string;
    closePrice: string;
    profit: string;
    duration: string;
    notAvailable: string;
  };
  cleanHtml: {
    summary: string;
    assessment: string;
    charts: string;
    tradeDetails: string;
    noCharts: string;
    noTrades: string;
    openTime: string;
    closeTime: string;
    symbol: string;
    type: string;
    volume: string;
    openPrice: string;
    closePrice: string;
    stopLoss: string;
    takeProfit: string;
    profit: string;
    duration: string;
    comment: string;
  };
}

const SUMMARY_DISPLAY_LABELS: Record<OutputLanguage, Record<string, string>> = {
  en: {
    expert: 'Expert',
    symbol: 'Symbol',
    period: 'Period',
    broker: 'Broker',
    currency: 'Currency',
    leverage: 'Leverage',
    historyQuality: 'History Quality',
    bars: 'Bars',
    ticks: 'Ticks',
    symbolsRequested: 'Symbols',
    initialDeposit: 'Initial Deposit',
    withdrawal: 'Withdrawal',
    totalNetProfit: 'Total Net Profit',
    grossProfit: 'Gross Profit',
    grossLoss: 'Gross Loss',
    balanceDrawdownAbsolute: 'Balance Drawdown Absolute',
    balanceDrawdownMaximal: 'Balance Drawdown Maximal',
    balanceDrawdownRelative: 'Balance Drawdown Relative',
    equityDrawdownAbsolute: 'Equity Drawdown Absolute',
    equityDrawdownMaximal: 'Equity Drawdown Maximal',
    equityDrawdownRelative: 'Equity Drawdown Relative',
    profitFactor: 'Profit Factor',
    recoveryFactor: 'Recovery Factor',
    expectedPayoff: 'Expected Payoff',
    sharpeRatio: 'Sharpe Ratio',
    totalTrades: 'Total Trades',
    totalDeals: 'Total Deals',
    shortTrades: 'Short Trades (won %)',
    longTrades: 'Long Trades (won %)',
    profitTrades: 'Profit Trades (% of total)',
    lossTrades: 'Loss Trades (% of total)',
    largestProfitTrade: 'Largest Profit Trade',
    largestLossTrade: 'Largest Loss Trade',
    averageProfitTrade: 'Average Profit Trade',
    averageLossTrade: 'Average Loss Trade',
  },
  'zh-TW': {
    expert: '專家',
    symbol: '交易品種',
    period: '期間',
    broker: '券商',
    currency: '貨幣',
    leverage: '槓桿',
    historyQuality: '歷史品質',
    bars: '柱數',
    ticks: 'Tick 數',
    symbolsRequested: '商品數',
    initialDeposit: '初始入金',
    withdrawal: '出金',
    totalNetProfit: '總淨利',
    grossProfit: '毛利',
    grossLoss: '毛損',
    balanceDrawdownAbsolute: '絕對餘額回撤',
    balanceDrawdownMaximal: '最大餘額回撤',
    balanceDrawdownRelative: '相對餘額回撤',
    equityDrawdownAbsolute: '絕對權益回撤',
    equityDrawdownMaximal: '最大權益回撤',
    equityDrawdownRelative: '相對權益回撤',
    profitFactor: '獲利因子',
    recoveryFactor: '恢復因子',
    expectedPayoff: '預期回報',
    sharpeRatio: '夏普比率',
    totalTrades: '交易總數',
    totalDeals: '成交總數',
    shortTrades: '空頭交易（勝率 %）',
    longTrades: '多頭交易（勝率 %）',
    profitTrades: '盈利交易（總數 %）',
    lossTrades: '虧損交易（總數 %）',
    largestProfitTrade: '最大盈利交易',
    largestLossTrade: '最大虧損交易',
    averageProfitTrade: '平均盈利交易',
    averageLossTrade: '平均虧損交易',
  },
  'zh-CN': {
    expert: '专家',
    symbol: '交易品种',
    period: '周期',
    broker: '券商',
    currency: '货币',
    leverage: '杠杆',
    historyQuality: '历史质量',
    bars: '柱数',
    ticks: 'Tick 数',
    symbolsRequested: '品种数',
    initialDeposit: '初始入金',
    withdrawal: '出金',
    totalNetProfit: '总净利',
    grossProfit: '毛利',
    grossLoss: '毛损',
    balanceDrawdownAbsolute: '绝对余额回撤',
    balanceDrawdownMaximal: '最大余额回撤',
    balanceDrawdownRelative: '相对余额回撤',
    equityDrawdownAbsolute: '绝对权益回撤',
    equityDrawdownMaximal: '最大权益回撤',
    equityDrawdownRelative: '相对权益回撤',
    profitFactor: '盈利因子',
    recoveryFactor: '恢复因子',
    expectedPayoff: '预期回报',
    sharpeRatio: '夏普比率',
    totalTrades: '交易总数',
    totalDeals: '成交总数',
    shortTrades: '空头交易（胜率 %）',
    longTrades: '多头交易（胜率 %）',
    profitTrades: '盈利交易（总数 %）',
    lossTrades: '亏损交易（总数 %）',
    largestProfitTrade: '最大盈利交易',
    largestLossTrade: '最大亏损交易',
    averageProfitTrade: '平均盈利交易',
    averageLossTrade: '平均亏损交易',
  },
};

const GENERIC_REPORT_TITLES = new Set([
  'strategy tester report',
  'backtest report',
  '策略測試報告',
  '策略测试报告',
  '回測報告',
  '回测报告',
]);

const REPORT_TEXT: Record<OutputLanguage, ReportTextSet> = {
  en: {
    defaultTitle: 'Backtest Report',
    assessment: {
      lowTradeCount: 'The trade sample is small, so this backtest has limited value for judging strategy stability.',
      expectedPayoffWeak: 'Expected Payoff is less than or equal to 0, which means average trade expectancy is weak.',
      expectedPayoffPositive: 'Expected Payoff is positive, so the average trade outcome in this report is at least positive.',
      profitFactorWeak: 'Profit Factor is below 1, so the overall profit/loss structure is still weak.',
      profitFactorHealthy: 'Profit Factor is at least 1.5, which suggests a healthier profit/loss structure.',
      drawdownHigh: 'Maximum drawdown is above 30%, so the strategy requires a high risk tolerance.',
      drawdownControlled: 'Maximum drawdown is within 10%, so risk appears relatively controlled.',
      sharpeNegative: 'Sharpe Ratio is below 0, which MT5 treats as an unprofitable strategy.',
      sharpeHealthy: 'Sharpe Ratio is at least 1, which gives some support to the risk-adjusted return profile.',
      fallback: 'The report was parsed successfully. Next, run forward tests, parameter stability checks, and cross-period validation.',
    },
    summary: {
      totalNetProfit: 'Net Profit',
      winRate: 'Win Rate',
      profitFactor: 'Profit Factor',
      maxDrawdown: 'Max Drawdown',
      totalTrades: 'Trades',
    },
    markdown: {
      testConfiguration: 'Test Configuration',
      performanceSummary: 'Performance Summary',
      tradeStatistics: 'Trade Statistics',
      riskMetrics: 'Risk Metrics',
      assessment: 'Assessment',
      tradeDetails: 'Trade Details',
      expert: 'Expert',
      symbol: 'Symbol',
      period: 'Period',
      broker: 'Broker',
      currency: 'Currency',
      leverage: 'Leverage',
      initialDeposit: 'Initial Deposit',
      bars: 'Bars',
      ticks: 'Ticks',
      totalNetProfit: 'Total Net Profit',
      grossProfit: 'Gross Profit',
      grossLoss: 'Gross Loss',
      profitFactor: 'Profit Factor',
      expectedPayoff: 'Expected Payoff',
      sharpeRatio: 'Sharpe Ratio',
      totalTrades: 'Total Trades',
      profitTrades: 'Profit Trades',
      lossTrades: 'Loss Trades',
      largestProfit: 'Largest Profit',
      largestLoss: 'Largest Loss',
      averageProfit: 'Average Profit',
      averageLoss: 'Average Loss',
      maxBalanceDrawdown: 'Max Balance Drawdown',
      maxEquityDrawdown: 'Max Equity Drawdown',
      recoveryFactor: 'Recovery Factor',
      tradeIndex: '#',
      openTime: 'Open Time',
      closeTime: 'Close Time',
      type: 'Type',
      volume: 'Volume',
      openPrice: 'Open Price',
      closePrice: 'Close Price',
      profit: 'Profit',
      duration: 'Duration',
      notAvailable: 'N/A',
    },
    cleanHtml: {
      summary: 'Summary',
      assessment: 'Assessment',
      charts: 'Charts',
      tradeDetails: 'Trade Details',
      noCharts: 'No chart images were copied for this run.',
      noTrades: 'No closed trades were parsed from the report.',
      openTime: 'Open Time',
      closeTime: 'Close Time',
      symbol: 'Symbol',
      type: 'Type',
      volume: 'Volume',
      openPrice: 'Open Price',
      closePrice: 'Close Price',
      stopLoss: 'Stop Loss',
      takeProfit: 'Take Profit',
      profit: 'Profit',
      duration: 'Duration',
      comment: 'Comment',
    },
  },
  'zh-TW': {
    defaultTitle: '回測報告',
    assessment: {
      lowTradeCount: '樣本交易數偏少，這份回測對策略穩定性的代表性有限。',
      expectedPayoffWeak: '預期回報小於等於 0，表示每筆交易平均期望值不佳。',
      expectedPayoffPositive: '預期回報為正，至少代表報表中的平均單筆結果是正值。',
      profitFactorWeak: '獲利因子小於 1，整體盈虧結構仍然偏弱。',
      profitFactorHealthy: '獲利因子大於等於 1.5，報表顯示盈虧比結構相對健康。',
      drawdownHigh: '最大回撤已超過 30%，風險承受要求偏高。',
      drawdownControlled: '最大回撤控制在 10% 以內，風險表現相對克制。',
      sharpeNegative: '夏普比率小於 0，依 MT5 定義屬於無利潤策略。',
      sharpeHealthy: '夏普比率大於等於 1，風險報酬表現有一定支撐。',
      fallback: '報表已成功解析，接下來建議再做前推測試、參數穩定性與跨區間檢查。',
    },
    summary: {
      totalNetProfit: '淨利',
      winRate: '勝率',
      profitFactor: '獲利因子',
      maxDrawdown: '最大回撤',
      totalTrades: '交易數',
    },
    markdown: {
      testConfiguration: '測試設定',
      performanceSummary: '績效摘要',
      tradeStatistics: '交易統計',
      riskMetrics: '風險指標',
      assessment: '評估',
      tradeDetails: '交易明細',
      expert: '專家',
      symbol: '交易品種',
      period: '期間',
      broker: '券商',
      currency: '貨幣',
      leverage: '槓桿',
      initialDeposit: '初始入金',
      bars: '柱數',
      ticks: 'Tick 數',
      totalNetProfit: '總淨利',
      grossProfit: '毛利',
      grossLoss: '毛損',
      profitFactor: '獲利因子',
      expectedPayoff: '預期回報',
      sharpeRatio: '夏普比率',
      totalTrades: '交易總數',
      profitTrades: '盈利交易',
      lossTrades: '虧損交易',
      largestProfit: '最大盈利',
      largestLoss: '最大虧損',
      averageProfit: '平均盈利',
      averageLoss: '平均虧損',
      maxBalanceDrawdown: '最大餘額回撤',
      maxEquityDrawdown: '最大權益回撤',
      recoveryFactor: '恢復因子',
      tradeIndex: '#',
      openTime: '開倉時間',
      closeTime: '平倉時間',
      type: '類型',
      volume: '交易量',
      openPrice: '開倉價',
      closePrice: '平倉價',
      profit: '盈利',
      duration: '持有時間',
      notAvailable: '無',
    },
    cleanHtml: {
      summary: '摘要',
      assessment: '評估',
      charts: '圖表',
      tradeDetails: '交易明細',
      noCharts: '這次執行沒有複製任何圖表圖片。',
      noTrades: '報表中沒有解析出已平倉交易。',
      openTime: '開倉時間',
      closeTime: '平倉時間',
      symbol: '交易品種',
      type: '類型',
      volume: '交易量',
      openPrice: '開倉價',
      closePrice: '平倉價',
      stopLoss: '止損',
      takeProfit: '止盈',
      profit: '盈利',
      duration: '持有時間',
      comment: '註釋',
    },
  },
  'zh-CN': {
    defaultTitle: '回测报告',
    assessment: {
      lowTradeCount: '样本交易数偏少，这份回测对策略稳定性的代表性有限。',
      expectedPayoffWeak: '预期回报小于等于 0，表示每笔交易平均期望值不佳。',
      expectedPayoffPositive: '预期回报为正，至少代表报表中的平均单笔结果是正值。',
      profitFactorWeak: '盈利因子小于 1，整体盈亏结构仍然偏弱。',
      profitFactorHealthy: '盈利因子大于等于 1.5，报表显示盈亏比结构相对健康。',
      drawdownHigh: '最大回撤已超过 30%，风险承受要求偏高。',
      drawdownControlled: '最大回撤控制在 10% 以内，风险表现相对克制。',
      sharpeNegative: '夏普比率小于 0，依 MT5 定义属于无利润策略。',
      sharpeHealthy: '夏普比率大于等于 1，风险回报表现有一定支撑。',
      fallback: '报表已成功解析，接下来建议再做前推测试、参数稳定性与跨区间检查。',
    },
    summary: {
      totalNetProfit: '净利',
      winRate: '胜率',
      profitFactor: '盈利因子',
      maxDrawdown: '最大回撤',
      totalTrades: '交易数',
    },
    markdown: {
      testConfiguration: '测试设置',
      performanceSummary: '绩效摘要',
      tradeStatistics: '交易统计',
      riskMetrics: '风险指标',
      assessment: '评估',
      tradeDetails: '交易明细',
      expert: '专家',
      symbol: '交易品种',
      period: '周期',
      broker: '券商',
      currency: '货币',
      leverage: '杠杆',
      initialDeposit: '初始入金',
      bars: '柱数',
      ticks: 'Tick 数',
      totalNetProfit: '总净利',
      grossProfit: '毛利',
      grossLoss: '毛损',
      profitFactor: '盈利因子',
      expectedPayoff: '预期回报',
      sharpeRatio: '夏普比率',
      totalTrades: '交易总数',
      profitTrades: '盈利交易',
      lossTrades: '亏损交易',
      largestProfit: '最大盈利',
      largestLoss: '最大亏损',
      averageProfit: '平均盈利',
      averageLoss: '平均亏损',
      maxBalanceDrawdown: '最大余额回撤',
      maxEquityDrawdown: '最大权益回撤',
      recoveryFactor: '恢复因子',
      tradeIndex: '#',
      openTime: '开仓时间',
      closeTime: '平仓时间',
      type: '类型',
      volume: '交易量',
      openPrice: '开仓价',
      closePrice: '平仓价',
      profit: '盈利',
      duration: '持有时间',
      notAvailable: '无',
    },
    cleanHtml: {
      summary: '摘要',
      assessment: '评估',
      charts: '图表',
      tradeDetails: '交易明细',
      noCharts: '这次执行没有复制任何图表图片。',
      noTrades: '报表中没有解析出已平仓交易。',
      openTime: '开仓时间',
      closeTime: '平仓时间',
      symbol: '交易品种',
      type: '类型',
      volume: '交易量',
      openPrice: '开仓价',
      closePrice: '平仓价',
      stopLoss: '止损',
      takeProfit: '止盈',
      profit: '盈利',
      duration: '持有时间',
      comment: '注释',
    },
  },
};

const LABEL_ALIASES: Record<string, string[]> = {
  expert: ['Expert', '專家', '专家'],
  symbol: ['Symbol', '交易品種', '品种', '交易品种'],
  period: ['Period', '期間', '周期', '时间周期'],
  broker: ['Broker', 'Company', '公司', '券商'],
  currency: ['Currency', '貨幣', '货币'],
  leverage: ['Leverage', '杠杆', '槓桿'],
  historyQuality: ['History Quality', '历史品质', '質量歷史'],
  bars: ['Bars', '柱线', '柱'],
  ticks: ['Ticks', '分时', '報價'],
  symbolsRequested: ['Symbols', '品种'],
  initialDeposit: ['Initial Deposit', '初始存款', '初始入金'],
  withdrawal: ['Withdrawal', '提款'],
  totalNetProfit: ['Total Net Profit', 'Total Net profit', '净盈利总额', '總淨盈利'],
  grossProfit: ['Gross Profit', '毛利'],
  grossLoss: ['Gross Loss', '毛损', '毛損'],
  balanceDrawdownAbsolute: ['Balance Drawdown Absolute', '结余亏损绝对值', '絕對本日餘額虧損'],
  balanceDrawdownMaximal: ['Balance Drawdown Maximal', '结余亏损最大值', '最大本日餘額虧損'],
  balanceDrawdownRelative: ['Balance Drawdown Relative', '结余亏损相对值', '相對本日餘額虧損'],
  equityDrawdownAbsolute: ['Equity Drawdown Absolute', '净值亏损绝对值', '絕對權益數虧損'],
  equityDrawdownMaximal: ['Equity Drawdown Maximal', '净值亏损最大值', '最大權益數虧損'],
  equityDrawdownRelative: ['Equity Drawdown Relative', '净值亏损相对值', '相對權益數虧損'],
  profitFactor: ['Profit Factor', '盈利因子'],
  recoveryFactor: ['Recovery Factor', '恢复因子', '採收率'],
  expectedPayoff: ['Expected Payoff', '预期回报', '預期收益'],
  sharpeRatio: ['Sharpe Ratio', '夏普比率'],
  totalTrades: ['Total Trades', '交易总数', '交易總計'],
  totalDeals: ['(Total Deals)', '(成交总数)', '總成交'],
  shortTrades: ['Short Trades (won %)', '空头交易 (胜率 %)', '賣出交易 (won %)'],
  longTrades: ['Long Trades (won %)', '多头交易 (胜率 %)', '買入交易 (贏得 %)'],
  profitTrades: ['Profit Trades (% of total)', '盈利交易 (总数的 %)', '盈利交易(%在全部)'],
  lossTrades: ['Loss Trades (% of total)', '亏损交易 (总数的 %)', '虧損交易 (%總計)'],
  largestProfitTrade: ['Largest profit trade', '最大盈利交易', '最大 盈利交易'],
  largestLossTrade: ['Largest loss trade', '最大亏损交易', '最大 虧損交易'],
  averageProfitTrade: ['Average profit trade', '平均盈利交易', '平均 盈利交易'],
  averageLossTrade: ['Average loss trade', '平均亏损交易', '平均 虧損交易'],
};

const NORMALIZED_ALIAS_TO_KEY = new Map<string, string>();
for (const [canonicalKey, aliases] of Object.entries(LABEL_ALIASES)) {
  for (const alias of aliases) {
    NORMALIZED_ALIAS_TO_KEY.set(normalizeLabel(alias), canonicalKey);
  }
}

export async function analyzeBacktestReportFile(
  reportPathInput: string,
  options: { locale?: OutputLanguage } = {},
): Promise<ParsedBacktestReport> {
  const reportPath = path.resolve(reportPathInput);
  const extension = path.extname(reportPath).toLowerCase();

  if (extension !== '.htm' && extension !== '.html') {
    throw new Error(
      `Unsupported report format "${extension || '<none>'}". This parser currently normalizes MT5 HTML backtest reports only.`,
    );
  }

  const buffer = await fs.readFile(reportPath);
  const html = decodeMt5Text(buffer);
  return parseBacktestReportHtml(reportPath, html, options);
}

export function parseBacktestReportHtml(
  reportPath: string,
  html: string,
  options: { locale?: OutputLanguage } = {},
): ParsedBacktestReport {
  const locale = resolveOutputLanguage(options.locale);
  const $ = load(html);
  const rawSummary = extractSummaryPairs($);
  const canonicalSummary = mapCanonicalSummary(rawSummary);
  const metrics = deriveMetrics(canonicalSummary);
  const assessment = buildAssessment(metrics, locale);
  const summaryText = buildSummaryText(metrics, locale);
  const title = cleanText($('title').first().text()) || undefined;
  const trades = extractTradeDetails($);

  return {
    reportPath: path.resolve(reportPath),
    locale,
    title,
    rawSummary,
    canonicalSummary,
    metrics,
    assessment,
    summaryText,
    trades,
  };
}

function extractSummaryPairs($: ReturnType<typeof load>): Record<string, string> {
  const pairs: Record<string, string> = {};

  $('table').each((_, table) => {
    $(table)
      .find('tr')
      .each((__, row) => {
        const cells = $(row)
          .find('th, td')
          .map((___, cell) => cleanText($(cell).text()))
          .get()
          .filter(Boolean);

        if (cells.length < 2) {
          return;
        }

        for (let index = 0; index + 1 < cells.length; index += 2) {
          const label = cells[index];
          const value = cells[index + 1];

          if (!label || !value || !looksLikeLabel(label)) {
            continue;
          }

          if (!(label in pairs)) {
            pairs[label] = value;
          }
        }
      });
  });

  return pairs;
}

function mapCanonicalSummary(rawSummary: Record<string, string>): Record<string, string> {
  const canonical: Record<string, string> = {};

  for (const [label, value] of Object.entries(rawSummary)) {
    const canonicalKey = NORMALIZED_ALIAS_TO_KEY.get(normalizeLabel(label));
    if (canonicalKey && !(canonicalKey in canonical)) {
      canonical[canonicalKey] = value;
    }
  }

  return canonical;
}

function deriveMetrics(summary: Record<string, string>): ParsedBacktestMetrics {
  const profitTrades = parseCountPercentage(summary.profitTrades);
  const lossTrades = parseCountPercentage(summary.lossTrades);

  return {
    historyQuality: parsePercentage(summary.historyQuality),
    bars: parseInteger(summary.bars),
    ticks: parseInteger(summary.ticks),
    symbolsRequested: parseInteger(summary.symbolsRequested),
    initialDeposit: parseNumber(summary.initialDeposit),
    withdrawal: parseNumber(summary.withdrawal),
    totalNetProfit: parseNumber(summary.totalNetProfit),
    grossProfit: parseNumber(summary.grossProfit),
    grossLoss: parseNumber(summary.grossLoss),
    profitFactor: parseNumber(summary.profitFactor),
    recoveryFactor: parseNumber(summary.recoveryFactor),
    expectedPayoff: parseNumber(summary.expectedPayoff),
    sharpeRatio: parseNumber(summary.sharpeRatio),
    totalTrades: parseInteger(summary.totalTrades),
    totalDeals: parseInteger(summary.totalDeals),
    winRate: profitTrades?.percentage,
    lossRate: lossTrades?.percentage,
    shortTrades: parseCountPercentage(summary.shortTrades),
    longTrades: parseCountPercentage(summary.longTrades),
    profitTrades,
    lossTrades,
    balanceDrawdownAbsolute: parseNumber(summary.balanceDrawdownAbsolute),
    balanceDrawdownMaximal: parseAmountPercentage(summary.balanceDrawdownMaximal),
    balanceDrawdownRelative: parsePercentageAmount(summary.balanceDrawdownRelative),
    equityDrawdownAbsolute: parseNumber(summary.equityDrawdownAbsolute),
    equityDrawdownMaximal: parseAmountPercentage(summary.equityDrawdownMaximal),
    equityDrawdownRelative: parsePercentageAmount(summary.equityDrawdownRelative),
    largestProfitTrade: parseNumber(summary.largestProfitTrade),
    largestLossTrade: parseNumber(summary.largestLossTrade),
    averageProfitTrade: parseNumber(summary.averageProfitTrade),
    averageLossTrade: parseNumber(summary.averageLossTrade),
  };
}

function buildAssessment(metrics: ParsedBacktestMetrics, locale: OutputLanguage): string[] {
  const text = getReportText(locale);
  const assessment: string[] = [];

  if ((metrics.totalTrades ?? 0) > 0 && (metrics.totalTrades ?? 0) < 30) {
    assessment.push(text.assessment.lowTradeCount);
  }

  if (typeof metrics.expectedPayoff === 'number') {
    if (metrics.expectedPayoff <= 0) {
      assessment.push(text.assessment.expectedPayoffWeak);
    } else {
      assessment.push(text.assessment.expectedPayoffPositive);
    }
  }

  if (typeof metrics.profitFactor === 'number') {
    if (metrics.profitFactor < 1) {
      assessment.push(text.assessment.profitFactorWeak);
    } else if (metrics.profitFactor >= 1.5) {
      assessment.push(text.assessment.profitFactorHealthy);
    }
  }

  const drawdownPercentage =
    metrics.equityDrawdownMaximal?.percentage ?? metrics.balanceDrawdownMaximal?.percentage;

  if (typeof drawdownPercentage === 'number') {
    if (drawdownPercentage >= 30) {
      assessment.push(text.assessment.drawdownHigh);
    } else if (drawdownPercentage <= 10) {
      assessment.push(text.assessment.drawdownControlled);
    }
  }

  if (typeof metrics.sharpeRatio === 'number') {
    if (metrics.sharpeRatio < 0) {
      assessment.push(text.assessment.sharpeNegative);
    } else if (metrics.sharpeRatio >= 1) {
      assessment.push(text.assessment.sharpeHealthy);
    }
  }

  if (assessment.length === 0) {
    assessment.push(text.assessment.fallback);
  }

  return assessment;
}

function buildSummaryText(metrics: ParsedBacktestMetrics, locale: OutputLanguage): string {
  const text = getReportText(locale);
  const parts: string[] = [];

  if (typeof metrics.totalNetProfit === 'number') {
    parts.push(`${text.summary.totalNetProfit} ${formatNumber(metrics.totalNetProfit, locale)}`);
  }

  if (typeof metrics.winRate === 'number') {
    parts.push(`${text.summary.winRate} ${formatPercentage(metrics.winRate)}`);
  }

  if (typeof metrics.profitFactor === 'number') {
    parts.push(`${text.summary.profitFactor} ${formatNumber(metrics.profitFactor, locale)}`);
  }

  const drawdown =
    metrics.equityDrawdownMaximal?.percentage ?? metrics.balanceDrawdownMaximal?.percentage;
  if (typeof drawdown === 'number') {
    parts.push(`${text.summary.maxDrawdown} ${formatPercentage(drawdown)}`);
  }

  if (typeof metrics.totalTrades === 'number') {
    parts.push(`${text.summary.totalTrades} ${metrics.totalTrades}`);
  }

  return parts.join(' | ');
}

function looksLikeLabel(value: string): boolean {
  if (!/[A-Za-z\u4e00-\u9fff]/.test(value)) {
    return false;
  }

  if (/^[-+]?[\d.,()%$ ]+$/.test(value)) {
    return false;
  }

  return true;
}

function normalizeLabel(value: string): string {
  return cleanText(value).replace(/[：:]/g, '').toLowerCase();
}

function cleanText(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseInteger(value?: string): number | undefined {
  const parsed = parseNumber(value);
  return typeof parsed === 'number' ? Math.trunc(parsed) : undefined;
}

function parsePercentage(value?: string): number | undefined {
  if (!value) {
    return undefined;
  }

  const match = cleanText(value).match(/-?\d[\d\s,]*(?:[.,]\d+)?(?=\s*%)/);
  return match ? normalizeNumericText(match[0]) : parseNumber(value);
}

function parseNumber(value?: string): number | undefined {
  if (!value) {
    return undefined;
  }

  const match = cleanText(value).match(/-?\d[\d\s,]*(?:[.,]\d+)?/);
  if (!match) {
    return undefined;
  }

  return normalizeNumericText(match[0]);
}

function parseCountPercentage(value?: string): TradeSplitMetric | undefined {
  if (!value) {
    return undefined;
  }

  const { primary, secondary } = parsePrimarySecondary(value);
  return {
    count: primary,
    percentage: secondary,
    raw: value,
  };
}

function parseAmountPercentage(value?: string): DrawdownMetric | undefined {
  if (!value) {
    return undefined;
  }

  const { primary, secondary } = parsePrimarySecondary(value);
  return {
    amount: primary,
    percentage: secondary,
    raw: value,
  };
}

function parsePercentageAmount(value?: string): DrawdownMetric | undefined {
  if (!value) {
    return undefined;
  }

  const { primary, secondary } = parsePrimarySecondary(value);
  return {
    percentage: primary,
    amount: secondary,
    raw: value,
  };
}

function parsePrimarySecondary(value: string): { primary?: number; secondary?: number } {
  const normalized = cleanText(value);
  const match = normalized.match(/^([^()]+?)(?:\s*\(([^()]+)\))?$/);

  if (!match) {
    return {
      primary: parseNumber(normalized),
      secondary: undefined,
    };
  }

  return {
    primary: parseNumber(match[1]),
    secondary: parseNumber(match[2]),
  };
}

function normalizeNumericText(value: string): number | undefined {
  const compact = value.replace(/\s+/g, '');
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

function formatNumber(value: number, locale: OutputLanguage): string {
  return value.toLocaleString(toIntlLocale(locale), { maximumFractionDigits: 2 });
}

function formatPercentage(value: number): string {
  return `${value.toFixed(2)}%`;
}

export function generateMarkdownReport(
  report: ParsedBacktestReport,
  options: { locale?: OutputLanguage } = {},
): string {
  const locale = resolveOutputLanguage(options.locale ?? report.locale);
  const text = getReportText(locale);
  const m = report.metrics;
  const s = report.canonicalSummary;
  const lines: string[] = [];

  // Title
  lines.push(`# ${resolveDisplayTitle(report.title, locale)}\n`);

  // Basic Info
  lines.push(`## ${text.markdown.testConfiguration}\n`);
  if (s.expert) {
    lines.push(`- ${text.markdown.expert}: ${s.expert}`);
  }
  if (s.symbol) {
    lines.push(`- ${text.markdown.symbol}: ${s.symbol}`);
  }
  if (s.period) {
    lines.push(`- ${text.markdown.period}: ${s.period}`);
  }
  if (s.broker) {
    lines.push(`- ${text.markdown.broker}: ${s.broker}`);
  }
  if (s.currency) {
    lines.push(`- ${text.markdown.currency}: ${s.currency}`);
  }
  if (s.leverage) {
    lines.push(`- ${text.markdown.leverage}: ${s.leverage}`);
  }
  if (s.initialDeposit) {
    const initialDeposit = parseNumber(s.initialDeposit);
    if (typeof initialDeposit === 'number') {
      lines.push(`- ${text.markdown.initialDeposit}: $${formatNumber(initialDeposit, locale)}`);
    }
  }
  if (s.bars) {
    lines.push(`- ${text.markdown.bars}: ${s.bars}`);
  }
  if (s.ticks) {
    lines.push(`- ${text.markdown.ticks}: ${s.ticks}`);
  }
  lines.push('');

  // Performance Summary
  lines.push(`## ${text.markdown.performanceSummary}\n`);
  if (m.totalNetProfit !== undefined) {
    lines.push(`- **${text.markdown.totalNetProfit}**: $${formatNumber(m.totalNetProfit, locale)}`);
  }
  if (m.grossProfit !== undefined) {
    lines.push(`- ${text.markdown.grossProfit}: $${formatNumber(m.grossProfit, locale)}`);
  }
  if (m.grossLoss !== undefined) {
    lines.push(`- ${text.markdown.grossLoss}: $${formatNumber(m.grossLoss, locale)}`);
  }
  if (m.profitFactor !== undefined) {
    lines.push(`- **${text.markdown.profitFactor}**: ${m.profitFactor.toFixed(2)}`);
  }
  if (m.expectedPayoff !== undefined) {
    lines.push(`- ${text.markdown.expectedPayoff}: $${formatNumber(m.expectedPayoff, locale)}`);
  }
  if (m.sharpeRatio !== undefined) {
    lines.push(`- ${text.markdown.sharpeRatio}: ${m.sharpeRatio.toFixed(2)}`);
  }
  lines.push('');

  // Trade Statistics
  lines.push(`## ${text.markdown.tradeStatistics}\n`);
  if (m.totalTrades !== undefined) {
    lines.push(`- **${text.markdown.totalTrades}**: ${m.totalTrades}`);
  }
  if (m.profitTrades) {
    lines.push(`- ${text.markdown.profitTrades}: ${m.profitTrades.count} (${formatPercentage(m.profitTrades.percentage || 0)})`);
  }
  if (m.lossTrades) {
    lines.push(`- ${text.markdown.lossTrades}: ${m.lossTrades.count} (${formatPercentage(m.lossTrades.percentage || 0)})`);
  }
  if (m.largestProfitTrade !== undefined) {
    lines.push(`- ${text.markdown.largestProfit}: $${formatNumber(m.largestProfitTrade, locale)}`);
  }
  if (m.largestLossTrade !== undefined) {
    lines.push(`- ${text.markdown.largestLoss}: $${formatNumber(m.largestLossTrade, locale)}`);
  }
  if (m.averageProfitTrade !== undefined) {
    lines.push(`- ${text.markdown.averageProfit}: $${formatNumber(m.averageProfitTrade, locale)}`);
  }
  if (m.averageLossTrade !== undefined) {
    lines.push(`- ${text.markdown.averageLoss}: $${formatNumber(m.averageLossTrade, locale)}`);
  }
  lines.push('');

  // Risk Metrics
  lines.push(`## ${text.markdown.riskMetrics}\n`);
  if (m.balanceDrawdownMaximal) {
    lines.push(`- **${text.markdown.maxBalanceDrawdown}**: $${formatNumber(m.balanceDrawdownMaximal.amount || 0, locale)} (${formatPercentage(m.balanceDrawdownMaximal.percentage || 0)})`);
  }
  if (m.equityDrawdownMaximal) {
    lines.push(`- **${text.markdown.maxEquityDrawdown}**: $${formatNumber(m.equityDrawdownMaximal.amount || 0, locale)} (${formatPercentage(m.equityDrawdownMaximal.percentage || 0)})`);
  }
  if (m.recoveryFactor !== undefined) {
    lines.push(`- ${text.markdown.recoveryFactor}: ${m.recoveryFactor.toFixed(2)}`);
  }
  lines.push('');

  // Assessment
  if (report.assessment && report.assessment.length > 0) {
    lines.push(`## ${text.markdown.assessment}\n`);
    report.assessment.forEach((item) => {
      lines.push(`- ${item}`);
    });
    lines.push('');
  }

  // Trade Details
  if (report.trades && report.trades.length > 0) {
    lines.push(`## ${text.markdown.tradeDetails}\n`);
    lines.push(`| ${text.markdown.tradeIndex} | ${text.markdown.openTime} | ${text.markdown.closeTime} | ${text.markdown.type} | ${text.markdown.volume} | ${text.markdown.openPrice} | ${text.markdown.closePrice} | ${text.markdown.profit} | ${text.markdown.duration} |`);
    lines.push('|---|-----------|------------|------|--------|------------|-------------|--------|----------|');

    report.trades.forEach((trade, index) => {
      const num = index + 1;
      const openTime = trade.openTime.substring(0, 16); // Remove seconds
      const closeTime = trade.closeTime.substring(0, 16);
      const type = localizeTradeType(trade.type, locale);
      const volume = trade.volume;
      const openPrice = trade.openPrice;
      const closePrice = trade.closePrice;
      const profit = trade.profit;
      const duration = formatTradeDuration(trade.duration, locale, text.markdown.notAvailable);

      lines.push(`| ${num} | ${openTime} | ${closeTime} | ${type} | ${volume} | ${openPrice} | ${closePrice} | ${profit} | ${duration} |`);
    });

    lines.push('');
  }

  return lines.join('\n');
}

export function generateCleanHtmlReport(
  report: ParsedBacktestReport,
  options: { title?: string; chartImageNames?: string[]; locale?: OutputLanguage } = {},
): string {
  const locale = resolveOutputLanguage(options.locale ?? report.locale);
  const text = getReportText(locale);
  const title = options.title || resolveDisplayTitle(report.title, locale);
  const chartImageNames = options.chartImageNames ?? [];
  const summaryRows = buildLocalizedSummaryRows(report, locale);
  const assessmentItems = report.assessment
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('\n');
  const chartMarkup = chartImageNames.length
    ? chartImageNames
        .map(
          (name) =>
            `<figure><img src="${escapeHtml(name)}" alt="${escapeHtml(name)}"><figcaption>${escapeHtml(name)}</figcaption></figure>`,
        )
        .join('\n')
    : `<p class="muted">${escapeHtml(text.cleanHtml.noCharts)}</p>`;
  const tradeRows = report.trades.length
    ? report.trades
        .map(
          (trade) => `
        <tr>
          <td>${escapeHtml(trade.openTime)}</td>
          <td>${escapeHtml(trade.closeTime)}</td>
          <td>${escapeHtml(trade.symbol)}</td>
          <td>${escapeHtml(localizeTradeType(trade.type, locale))}</td>
          <td>${escapeHtml(trade.volume)}</td>
          <td>${escapeHtml(trade.openPrice)}</td>
          <td>${escapeHtml(trade.closePrice)}</td>
          <td>${escapeHtml(trade.stopLoss)}</td>
          <td>${escapeHtml(trade.takeProfit)}</td>
          <td>${escapeHtml(trade.profit)}</td>
          <td>${escapeHtml(formatTradeDuration(trade.duration, locale, text.markdown.notAvailable))}</td>
          <td>${escapeHtml(trade.comment)}</td>
        </tr>`,
        )
        .join('\n')
    : `<tr><td colspan="12" class="muted">${escapeHtml(text.cleanHtml.noTrades)}</td></tr>`;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(toHtmlLang(locale))}">
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(title)}</title>
    <style>
      body { font: 14px/1.5 Arial, sans-serif; margin: 24px; color: #1f2937; }
      h1, h2 { margin: 0 0 12px; }
      section { margin: 0 0 24px; }
      table { width: 100%; border-collapse: collapse; margin: 0 0 12px; }
      th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; vertical-align: top; }
      th { background: #f3f4f6; }
      .label { width: 28%; white-space: nowrap; }
      .muted { color: #6b7280; }
      .summary { margin: 0 0 8px; }
      .charts { display: grid; gap: 16px; }
      figure { margin: 0; }
      img { max-width: 100%; height: auto; border: 1px solid #d1d5db; }
      figcaption { margin-top: 6px; color: #6b7280; font-size: 12px; }
      ul { margin: 0; padding-left: 20px; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(title)}</h1>
    <p class="summary">${escapeHtml(report.summaryText)}</p>

    <section>
      <h2>${escapeHtml(text.cleanHtml.summary)}</h2>
      <table>
        <tbody>
${indent(summaryRows, 10)}
        </tbody>
      </table>
    </section>

    <section>
      <h2>${escapeHtml(text.cleanHtml.assessment)}</h2>
      <ul>
${indent(assessmentItems, 8)}
      </ul>
    </section>

    <section>
      <h2>${escapeHtml(text.cleanHtml.charts)}</h2>
      <div class="charts">
${indent(chartMarkup, 8)}
      </div>
    </section>

    <section>
      <h2>${escapeHtml(text.cleanHtml.tradeDetails)}</h2>
      <table>
        <thead>
          <tr>
            <th>${escapeHtml(text.cleanHtml.openTime)}</th>
            <th>${escapeHtml(text.cleanHtml.closeTime)}</th>
            <th>${escapeHtml(text.cleanHtml.symbol)}</th>
            <th>${escapeHtml(text.cleanHtml.type)}</th>
            <th>${escapeHtml(text.cleanHtml.volume)}</th>
            <th>${escapeHtml(text.cleanHtml.openPrice)}</th>
            <th>${escapeHtml(text.cleanHtml.closePrice)}</th>
            <th>${escapeHtml(text.cleanHtml.stopLoss)}</th>
            <th>${escapeHtml(text.cleanHtml.takeProfit)}</th>
            <th>${escapeHtml(text.cleanHtml.profit)}</th>
            <th>${escapeHtml(text.cleanHtml.duration)}</th>
            <th>${escapeHtml(text.cleanHtml.comment)}</th>
          </tr>
        </thead>
        <tbody>
${indent(tradeRows, 10)}
        </tbody>
      </table>
    </section>
  </body>
</html>
`;
}

function getReportText(locale: OutputLanguage): ReportTextSet {
  return REPORT_TEXT[locale];
}

function resolveDisplayTitle(title: string | undefined, locale: OutputLanguage): string {
  const text = getReportText(locale);
  const cleanedTitle = cleanText(title || '');
  if (!cleanedTitle) {
    return text.defaultTitle;
  }

  return GENERIC_REPORT_TITLES.has(normalizeHeader(cleanedTitle)) ? text.defaultTitle : cleanedTitle;
}

function buildLocalizedSummaryRows(report: ParsedBacktestReport, locale: OutputLanguage): string {
  const labels = SUMMARY_DISPLAY_LABELS[locale];

  return Object.entries(report.canonicalSummary)
    .map(([key, value]) => {
      const label = labels[key];
      if (!label) {
        return '';
      }

      return `<tr><td class="label">${escapeHtml(label)}:</td><td><b>${escapeHtml(value)}</b></td></tr>`;
    })
    .filter(Boolean)
    .join('\n');
}

function localizeTradeType(type: string, locale: OutputLanguage): string {
  const normalized = cleanText(type).toLowerCase();

  if (normalized === 'buy') {
    return locale === 'en' ? 'BUY' : locale === 'zh-CN' ? '买入' : '買入';
  }

  if (normalized === 'sell') {
    return locale === 'en' ? 'SELL' : locale === 'zh-CN' ? '卖出' : '賣出';
  }

  return locale === 'en' ? type.toUpperCase() : type;
}

function formatTradeDuration(
  duration: string | undefined,
  locale: OutputLanguage,
  notAvailable: string,
): string {
  const normalized = cleanText(duration || '');
  if (!normalized || normalizeHeader(normalized) === 'n/a') {
    return notAvailable;
  }

  const dayHourMatch = normalized.match(/^(\d+)d\s+(\d+)h$/i);
  if (dayHourMatch) {
    const days = dayHourMatch[1];
    const hours = dayHourMatch[2];
    if (locale === 'en') {
      return `${days}d ${hours}h`;
    }

    return locale === 'zh-CN' ? `${days}天 ${hours}小时` : `${days}天 ${hours}小時`;
  }

  const hourMinuteMatch = normalized.match(/^(\d+)h\s+(\d+)m$/i);
  if (hourMinuteMatch) {
    const hours = hourMinuteMatch[1];
    const minutes = hourMinuteMatch[2];
    if (locale === 'en') {
      return `${hours}h ${minutes}m`;
    }

    return locale === 'zh-CN' ? `${hours}小时 ${minutes}分` : `${hours}小時 ${minutes}分`;
  }

  return normalized;
}

function extractTradeDetails($: ReturnType<typeof load>): TradeDetail[] {
  const rawTrades = extractRawTradeDetails($);
  if (rawTrades.length > 0) {
    return rawTrades;
  }

  return extractSimplifiedTradeDetails($);
}

function extractRawTradeDetails($: ReturnType<typeof load>): TradeDetail[] {
  const orderEntries = extractOrderEntries($);
  const trades: TradeDetail[] = [];
  const openTrades = new Map<string, PendingTrade[]>();
  const dealAliases = {
    time: ['時間', 'time'],
    deal: ['成交', 'deal'],
    symbol: ['交易品種', 'symbol'],
    type: ['類型', 'type'],
    direction: ['趨勢', 'direction'],
    volume: ['交易量', 'volume'],
    price: ['價位', 'price'],
    order: ['訂單', 'order'],
    commission: ['手續費', 'commission'],
    swap: ['隔夜利息', 'swap'],
    profit: ['盈利', 'profit'],
    balance: ['本日餘額', 'balance'],
    comment: ['註釋', 'comment'],
  };

  $('table').each((_, table) => {
    const rows = extractTableRows($, table);
    const headerIndex = findHeaderRowIndex(rows, dealAliases, [
      'time',
      'deal',
      'type',
      'direction',
      'commission',
      'profit',
    ], ['成交', 'deals', '订单成交']);

    if (headerIndex === -1) {
      return;
    }

    const headerMap = buildHeaderMap(rows[headerIndex], dealAliases);

    for (const row of rows.slice(headerIndex + 1)) {
      const type = getMappedCell(row, headerMap.type)?.toLowerCase();
      if (!type || type === 'type' || type === 'balance') {
        continue;
      }

      const direction = getMappedCell(row, headerMap.direction)?.toLowerCase();
      const symbol = getMappedCell(row, headerMap.symbol) || '';
      if (!direction || !symbol) {
        continue;
      }

      const time = getMappedCell(row, headerMap.time) || '';
      const order = getMappedCell(row, headerMap.order) || getMappedCell(row, headerMap.deal) || '';
      const volume = getMappedCell(row, headerMap.volume) || '';
      const price = getMappedCell(row, headerMap.price) || '';
      const comment = getMappedCell(row, headerMap.comment) || '';
      const commission = getMappedCell(row, headerMap.commission) || '';
      const swap = getMappedCell(row, headerMap.swap) || '';
      const profit = getMappedCell(row, headerMap.profit) || '';
      const balance = getMappedCell(row, headerMap.balance) || '';

      if (direction === 'in') {
        const orderEntry = orderEntries.get(order);
        const key = buildOpenTradeKey(symbol, type);
        const queue = openTrades.get(key) ?? [];
        queue.push({
          openTime: time,
          order,
          symbol,
          type,
          volume,
          openPrice: price,
          stopLoss: orderEntry?.stopLoss || '',
          takeProfit: orderEntry?.takeProfit || '',
          comment: orderEntry?.comment || comment,
        });
        openTrades.set(key, queue);
        continue;
      }

      if (direction !== 'out') {
        continue;
      }

      const oppositeType = type === 'buy' ? 'sell' : type === 'sell' ? 'buy' : '';
      if (!oppositeType) {
        continue;
      }

      const key = buildOpenTradeKey(symbol, oppositeType);
      const queue = openTrades.get(key);
      const openingTrade = queue?.shift();
      if (!openingTrade) {
        continue;
      }

      if (queue && queue.length === 0) {
        openTrades.delete(key);
      }

      trades.push({
        openTime: openingTrade.openTime,
        order: openingTrade.order,
        symbol: openingTrade.symbol,
        type: openingTrade.type,
        volume: openingTrade.volume,
        openPrice: openingTrade.openPrice,
        stopLoss: openingTrade.stopLoss,
        takeProfit: openingTrade.takeProfit,
        closeTime: time,
        closePrice: price,
        commission,
        swap,
        profit,
        balance,
        comment,
        duration: calculateDuration(openingTrade.openTime, time),
      });
    }
  });

  return trades;
}

function extractOrderEntries($: ReturnType<typeof load>): Map<string, OrderEntry> {
  const orderEntries = new Map<string, OrderEntry>();
  const orderAliases = {
    order: ['訂單', 'order'],
    stopLoss: ['止損', 'stop loss', 's/l'],
    takeProfit: ['止盈', 'take profit', 't/p'],
    comment: ['註釋', 'comment'],
  };

  $('table').each((_, table) => {
    const rows = extractTableRows($, table);
    const headerIndex = findHeaderRowIndex(
      rows,
      {
        openTime: ['開價時間', 'open time'],
        order: ['訂單', 'order'],
        type: ['類型', 'type'],
        stopLoss: ['止損', 'stop loss', 's/l'],
        takeProfit: ['止盈', 'take profit', 't/p'],
      },
      ['openTime', 'order', 'type', 'stopLoss', 'takeProfit'],
      ['訂單', 'orders', '订单'],
    );

    if (headerIndex === -1) {
      return;
    }

    const headerMap = buildHeaderMap(rows[headerIndex], orderAliases);

    for (const row of rows.slice(headerIndex + 1)) {
      if (isSectionTitleRow(row, ['成交', 'deals', '订单成交'])) {
        break;
      }

      const order = getMappedCell(row, headerMap.order) || '';
      if (!order || normalizeHeader(order) === 'order') {
        continue;
      }

      orderEntries.set(order, {
        order,
        stopLoss: getMappedCell(row, headerMap.stopLoss) || '',
        takeProfit: getMappedCell(row, headerMap.takeProfit) || '',
        comment: getMappedCell(row, headerMap.comment) || '',
      });
    }
  });

  return orderEntries;
}

function extractSimplifiedTradeDetails($: ReturnType<typeof load>): TradeDetail[] {
  const trades: TradeDetail[] = [];
  const simplifiedAliases = {
    openTime: ['open time', '開倉時間'],
    closeTime: ['close time', '平倉時間'],
    symbol: ['symbol', '交易品種'],
    type: ['type', '類型'],
    volume: ['volume', '交易量'],
    openPrice: ['open price', '開倉價'],
    closePrice: ['close price', '平倉價'],
    stopLoss: ['stop loss', '止損'],
    takeProfit: ['take profit', '止盈'],
    profit: ['profit', '盈利'],
    duration: ['duration', '持有時間'],
    comment: ['comment', '註釋'],
  };

  $('table').each((_, table) => {
    const rows = extractTableRows($, table);
    const headerIndex = findHeaderRowIndex(
      rows,
      simplifiedAliases,
      ['openTime', 'closeTime', 'type', 'openPrice', 'closePrice', 'profit'],
    );

    if (headerIndex === -1) {
      return;
    }

    const headerMap = buildHeaderMap(rows[headerIndex], simplifiedAliases);

    if (
      headerMap.openTime === undefined ||
      headerMap.closeTime === undefined ||
      headerMap.type === undefined
    ) {
      return;
    }

    for (const row of rows.slice(headerIndex + 1)) {
      const openTime = getMappedCell(row, headerMap.openTime) || '';
      const closeTime = getMappedCell(row, headerMap.closeTime) || '';
      const type = getMappedCell(row, headerMap.type) || '';
      if (!openTime || !closeTime || !type) {
        continue;
      }

      trades.push({
        openTime,
        order: '',
        symbol: getMappedCell(row, headerMap.symbol) || '',
        type,
        volume: getMappedCell(row, headerMap.volume) || '',
        openPrice: getMappedCell(row, headerMap.openPrice) || '',
        stopLoss: getMappedCell(row, headerMap.stopLoss) || '',
        takeProfit: getMappedCell(row, headerMap.takeProfit) || '',
        closeTime,
        closePrice: getMappedCell(row, headerMap.closePrice) || '',
        commission: '',
        swap: '',
        profit: getMappedCell(row, headerMap.profit) || '',
        balance: '',
        comment: getMappedCell(row, headerMap.comment) || '',
        duration:
          getMappedCell(row, headerMap.duration) || calculateDuration(openTime, closeTime),
      });
    }
  });

  return trades;
}

function extractTableRows($: ReturnType<typeof load>, table: unknown): string[][] {
  const rows: string[][] = [];

  $(table as never)
    .find('tr')
    .each((_, row) => {
      const cells = $(row)
        .find('th, td')
        .map((__, cell) => cleanText($(cell).text()))
        .get()
        .filter(Boolean);

      if (cells.length > 0) {
        rows.push(cells);
      }
    });

  return rows;
}

function findHeaderRowIndex(
  rows: string[][],
  aliases: Record<string, string[]>,
  requiredKeys: string[],
  requiredSectionTitles: string[] = [],
): number {
  for (let index = 0; index < rows.length; index += 1) {
    const headerMap = buildHeaderMap(rows[index], aliases);
    const hasHeaders = requiredKeys.every((key) => headerMap[key] !== undefined);
    if (!hasHeaders) {
      continue;
    }

    if (requiredSectionTitles.length === 0) {
      return index;
    }

    const relevantRows = rows
      .slice(0, index)
      .filter((row) => row.length <= 2)
      .flat()
      .map(normalizeHeader);
    const hasSectionTitle = requiredSectionTitles.some((title) =>
      relevantRows.includes(normalizeHeader(title)),
    );
    if (hasSectionTitle) {
      return index;
    }
  }

  return -1;
}

function buildHeaderMap(
  headers: string[],
  aliases: Record<string, string[]>,
): Record<string, number | undefined> {
  const normalizedHeaders = headers.map(normalizeHeader);
  const map: Record<string, number | undefined> = {};

  for (const [key, keyAliases] of Object.entries(aliases)) {
    map[key] = normalizedHeaders.findIndex((header) =>
      keyAliases.some((alias) => header === normalizeHeader(alias)),
    );
    if (map[key] === -1) {
      map[key] = undefined;
    }
  }

  return map;
}

function getMappedCell(row: string[], index: number | undefined): string | undefined {
  return typeof index === 'number' ? row[index] : undefined;
}

function buildOpenTradeKey(symbol: string, type: string): string {
  return `${symbol.toUpperCase()}|${type.toLowerCase()}`;
}

function isSectionTitleRow(row: string[], sectionTitles: string[]): boolean {
  if (row.length > 2) {
    return false;
  }

  const normalizedCells = row.map(normalizeHeader);
  return sectionTitles.some((title) => normalizedCells.includes(normalizeHeader(title)));
}

function calculateDuration(openTime: string, closeTime: string): string {
  const open = parseMt5DateTime(openTime);
  const close = parseMt5DateTime(closeTime);

  if (!open || !close) {
    return 'N/A';
  }

  const diffMs = close.getTime() - open.getTime();
  if (diffMs < 0) {
    return 'N/A';
  }

  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remainingHours = hours % 24;
    return `${days}d ${remainingHours}h`;
  }

  return `${hours}h ${minutes}m`;
}

function parseMt5DateTime(value: string): Date | undefined {
  const match = cleanText(value).match(
    /^(\d{4})[.-](\d{2})[.-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/,
  );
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

function normalizeHeader(value: string): string {
  return normalizeLabel(value).replace(/\s+/g, ' ');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function indent(value: string, spaces: number): string {
  const prefix = ' '.repeat(spaces);
  return value
    .split('\n')
    .map((line) => (line ? `${prefix}${line}` : line))
    .join('\n');
}
