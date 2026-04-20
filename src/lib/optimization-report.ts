import { promises as fs } from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';

export interface OptimizationPass {
  rank: number;
  raw: Record<string, string>;
  parameterValues: Record<string, string | number | boolean>;
  pass?: number;
  result?: number;
  totalNetProfit?: number;
  profitFactor?: number;
  expectedPayoff?: number;
  drawdownPercent?: number;
  totalTrades?: number;
  sharpeRatio?: number;
  recoveryFactor?: number;
}

export interface ParsedOptimizationReport {
  reportPath: string;
  worksheetName?: string;
  headers: string[];
  parameterNames: string[];
  rows: OptimizationPass[];
  summary: {
    passCount: number;
    parameterCount: number;
    bestResult?: number;
    bestTotalNetProfit?: number;
    bestProfitFactor?: number;
    bestExpectedPayoff?: number;
    bestDrawdownPercent?: number;
    bestTotalTrades?: number;
  };
}

const XML_PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: false,
});

const METRIC_HEADER_ALIASES: Record<string, string[]> = {
  pass: ['pass', '#', 'no.', 'number'],
  result: ['result', 'criterion', 'complex criterion'],
  totalNetProfit: ['profit', 'net profit', 'total net profit', 'balance'],
  profitFactor: ['profit factor'],
  expectedPayoff: ['expected payoff', 'payoff'],
  drawdownPercent: [
    'drawdown %',
    'drawdown, %',
    'relative drawdown',
    'relative drawdown %',
    'equity dd %',
    'balance dd %',
    'dd %',
  ],
  totalTrades: ['trades', 'total trades', 'deals', 'total deals'],
  sharpeRatio: ['sharpe ratio'],
  recoveryFactor: ['recovery factor'],
};

const NORMALIZED_METRIC_HEADERS = new Map<string, string>();
for (const [key, aliases] of Object.entries(METRIC_HEADER_ALIASES)) {
  for (const alias of aliases) {
    NORMALIZED_METRIC_HEADERS.set(normalizeHeader(alias), key);
  }
}

export async function analyzeOptimizationReportFile(reportPathInput: string): Promise<ParsedOptimizationReport> {
  const reportPath = path.resolve(reportPathInput);
  const content = decodeXmlText(await fs.readFile(reportPath));
  return parseOptimizationReportXml(reportPath, content);
}

export function parseOptimizationReportXml(reportPath: string, xml: string): ParsedOptimizationReport {
  const parsed = XML_PARSER.parse(xml) as unknown;
  const worksheets = extractWorksheetViews(parsed);
  const selectedWorksheet =
    worksheets.find((candidate) => findHeaderRowIndex(candidate.rows) !== -1) ?? worksheets[0];

  if (!selectedWorksheet) {
    throw new Error('Unable to locate a worksheet/table inside the optimization XML report.');
  }

  const headerIndex = findHeaderRowIndex(selectedWorksheet.rows);
  if (headerIndex === -1) {
    throw new Error('Unable to find a tabular optimization result section in the XML report.');
  }

  const headers = selectedWorksheet.rows[headerIndex].map(cleanCell);
  const dataRows = selectedWorksheet.rows
    .slice(headerIndex + 1)
    .map((row) => row.map(cleanCell))
    .filter((row) => row.some(Boolean));

  const rows = dataRows
    .map((row) => toOptimizationPass(headers, row))
    .filter((row) => Object.keys(row.raw).length > 0)
    .sort(compareOptimizationPasses)
    .map((row, index) => ({
      ...row,
      rank: index + 1,
    }));

  const parameterNames = headers.filter((header) => {
    if (!header) {
      return false;
    }

    return !NORMALIZED_METRIC_HEADERS.has(normalizeHeader(header));
  });

  const bestRow = rows[0];

  return {
    reportPath: path.resolve(reportPath),
    worksheetName: selectedWorksheet.name,
    headers,
    parameterNames,
    rows,
    summary: {
      passCount: rows.length,
      parameterCount: parameterNames.length,
      bestResult: bestRow?.result,
      bestTotalNetProfit: bestRow?.totalNetProfit,
      bestProfitFactor: bestRow?.profitFactor,
      bestExpectedPayoff: bestRow?.expectedPayoff,
      bestDrawdownPercent: bestRow?.drawdownPercent,
      bestTotalTrades: bestRow?.totalTrades,
    },
  };
}

function extractWorksheetViews(parsed: unknown): Array<{ name?: string; rows: string[][] }> {
  const root = toRecord(parsed) ?? {};
  const workbook = toRecord(root.Workbook) ?? root;
  const directWorksheets = arrayify(workbook.Worksheet)
    .map((worksheet) => toWorksheetView(worksheet))
    .filter((worksheet): worksheet is { name?: string; rows: string[][] } => Boolean(worksheet));

  if (directWorksheets.length > 0) {
    return directWorksheets;
  }

  const fallbackRows = findRowsRecursively(parsed);
  if (fallbackRows.length > 0) {
    return [{ rows: fallbackRows }];
  }

  return [];
}

function toWorksheetView(node: unknown): { name?: string; rows: string[][] } | undefined {
  const worksheet = toRecord(node);
  if (!worksheet) {
    return undefined;
  }

  const table = toRecord(worksheet.Table) ?? worksheet;
  const rows = arrayify(table.Row)
    .map(extractSpreadsheetRow)
    .filter((row) => row.length > 0);

  if (rows.length === 0) {
    return undefined;
  }

  return {
    name: asString(worksheet.Name) || undefined,
    rows,
  };
}

function findRowsRecursively(node: unknown): string[][] {
  const record = toRecord(node);
  if (!record) {
    return [];
  }

  if (record.Row !== undefined) {
    return arrayify(record.Row)
      .map(extractSpreadsheetRow)
      .filter((row) => row.length > 0);
  }

  for (const value of Object.values(record)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        const rows = findRowsRecursively(item);
        if (rows.length > 0) {
          return rows;
        }
      }
      continue;
    }

    const rows = findRowsRecursively(value);
    if (rows.length > 0) {
      return rows;
    }
  }

  return [];
}

function extractSpreadsheetRow(node: unknown): string[] {
  const row = toRecord(node);
  if (!row) {
    return [];
  }

  const result: string[] = [];

  for (const cellNode of arrayify(row.Cell)) {
    const cell = toRecord(cellNode);
    const index = parseInteger(cell?.Index);

    if (typeof index === 'number' && index > 1) {
      while (result.length < index - 1) {
        result.push('');
      }
    }

    result.push(extractCellText(cellNode));
  }

  return result;
}

function extractCellText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return String(node);
  }

  const record = toRecord(node);
  if (!record) {
    return '';
  }

  if ('Data' in record) {
    return extractCellText(record.Data);
  }

  if ('#text' in record && typeof record['#text'] !== 'object') {
    return String(record['#text']);
  }

  return Object.values(record)
    .map((value) => extractCellText(value))
    .find(Boolean) || '';
}

function findHeaderRowIndex(rows: string[][]): number {
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index].map(cleanCell);
    const nonEmpty = row.filter(Boolean);
    if (nonEmpty.length < 3) {
      continue;
    }

    const nextRowsHaveData = rows
      .slice(index + 1, index + 4)
      .some((candidate) => candidate.map(cleanCell).filter(Boolean).length >= 2);
    if (nextRowsHaveData) {
      return index;
    }
  }

  return -1;
}

function toOptimizationPass(headers: string[], row: string[]): OptimizationPass {
  const raw: Record<string, string> = {};
  const parameterValues: Record<string, string | number | boolean> = {};
  const metrics: Partial<OptimizationPass> = {};

  for (let index = 0; index < headers.length; index += 1) {
    const header = headers[index];
    const value = row[index] ?? '';

    if (!header || !value) {
      continue;
    }

    raw[header] = value;
    const metricKey = NORMALIZED_METRIC_HEADERS.get(normalizeHeader(header));

    if (metricKey) {
      switch (metricKey) {
        case 'pass':
          metrics.pass = parseInteger(value);
          break;
        case 'result':
          metrics.result = parseNumber(value);
          break;
        case 'totalNetProfit':
          metrics.totalNetProfit = parseNumber(value);
          break;
        case 'profitFactor':
          metrics.profitFactor = parseNumber(value);
          break;
        case 'expectedPayoff':
          metrics.expectedPayoff = parseNumber(value);
          break;
        case 'drawdownPercent':
          metrics.drawdownPercent = parsePercentage(value);
          break;
        case 'totalTrades':
          metrics.totalTrades = parseInteger(value);
          break;
        case 'sharpeRatio':
          metrics.sharpeRatio = parseNumber(value);
          break;
        case 'recoveryFactor':
          metrics.recoveryFactor = parseNumber(value);
          break;
      }
      continue;
    }

    parameterValues[header] = coerceScalar(value);
  }

  return {
    rank: 0,
    raw,
    parameterValues,
    ...metrics,
  };
}

function compareOptimizationPasses(left: OptimizationPass, right: OptimizationPass): number {
  return (
    compareNumbers(right.result, left.result) ||
    compareNumbers(right.totalNetProfit, left.totalNetProfit) ||
    compareNumbers(right.profitFactor, left.profitFactor) ||
    compareNumbers(right.expectedPayoff, left.expectedPayoff) ||
    compareNumbers(left.drawdownPercent, right.drawdownPercent) ||
    compareNumbers(right.totalTrades, left.totalTrades)
  );
}

function compareNumbers(left: number | undefined, right: number | undefined): number {
  if (left === undefined && right === undefined) {
    return 0;
  }
  if (left === undefined) {
    return -1;
  }
  if (right === undefined) {
    return 1;
  }
  return left === right ? 0 : left > right ? 1 : -1;
}

function coerceScalar(value: string): string | number | boolean {
  const normalized = cleanCell(value);
  if (/^(true|false)$/i.test(normalized)) {
    return normalized.toLowerCase() === 'true';
  }

  const numeric = parseNumber(normalized);
  if (typeof numeric === 'number' && /^-?[\d\s.,%]+$/.test(normalized)) {
    return numeric;
  }

  return normalized;
}

function cleanCell(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeHeader(value: string): string {
  return cleanCell(value).replace(/[：:]/g, '').toLowerCase();
}

function parseNumber(value: string): number | undefined {
  const match = cleanCell(value).match(/-?\d[\d\s,]*(?:[.,]\d+)?/);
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

function parseInteger(value: unknown): number | undefined {
  const parsed = parseNumber(String(value ?? ''));
  return typeof parsed === 'number' ? Math.trunc(parsed) : undefined;
}

function parsePercentage(value: string): number | undefined {
  const match = cleanCell(value).match(/-?\d[\d\s,]*(?:[.,]\d+)?(?=\s*%)/);
  return match ? parseNumber(match[0]) : parseNumber(value);
}

function arrayify<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

function toRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function decodeXmlText(buffer: Buffer): string {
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
