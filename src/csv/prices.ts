import { isLocalDate, normalizeAsset, parseDecimal, type AssetSymbol, type Decimal, type DecimalString } from '../model/index.js';
import { berlinDateOf } from '../model/dates.js';
import type { PriceRequest } from '../types.js';
import type { PriceTable } from '../valuation/price-table.js';
import { formatRow, parseTable } from './table.js';
import type { CsvProblem } from './transactions.js';

/** Columns of a price list: the coin, the German calendar day or a moment ("2024-03-01T12:00:00Z"), euros for one coin. */
export const PRICE_COLUMNS = ['asset', 'at', 'eur'] as const;

export interface CsvPrices {
  prices: PriceTable;
  problems: CsvProblem[];
}

/** Reads a price list. A row without a price is one still to be filled in, not a problem. */
export function readPrices(text: string): CsvPrices {
  const { header: names, rows, problems } = parseTable(text);
  const missing = PRICE_COLUMNS.filter((c) => !names.includes(c));
  if (missing.length > 0) return { prices: {}, problems: [{ line: 1, message: `the header lacks ${missing.join(', ')}` }] };
  const prices: Record<AssetSymbol, Record<string, DecimalString>> = {};
  /** The price read for a coin and a time, however the time is written. */
  const read = new Map<string, Decimal>();
  for (const { line, cells } of rows) {
    const [asset, at, eur] = PRICE_COLUMNS.map((c) => cells[names.indexOf(c)] ?? '') as [string, string, string];
    if (eur === '') continue;
    const value = parseDecimal(eur);
    const coin = normalizeAsset(asset);
    const key = `${coin}|${at.length === 10 ? at : Date.parse(at)}`;
    const earlier = read.get(key);
    if (asset === '') problems.push({ line, message: 'no coin' });
    else if (!value || priceProblem(at, eur)) problems.push({ line, message: priceProblem(at, eur)! });
    else if (earlier && !earlier.equals(value)) problems.push({ line, message: `${coin} has another price at ${at} already: ${earlier.toString()}` });
    else if (!earlier) {
      read.set(key, value);
      (prices[coin] ??= {})[at] = value.toString();
    }
  }
  return { prices, problems: problems.sort((a, b) => a.line - b.line) };
}

/** What is wrong with a price or its time, if something is. */
export function priceProblem(at: string, eur: string): string | undefined {
  if (!isPriceTime(at)) return `"${at}" is neither a day (2024-01-15) nor a moment (2024-01-15T09:30:00Z)`;
  const value = parseDecimal(eur);
  return !value || value.isNegative() ? `"${eur}" is no price in euros (decimal point: 1234.56)` : undefined;
}

/** A day of the calendar or a moment in UTC. */
const isPriceTime = (at: string): boolean => isLocalDate(at.slice(0, 10)) && (at.length === 10 || (/^.{10}T.+Z$/.test(at) && !Number.isNaN(Date.parse(at))));

/** The price list a calculation needs, one row per coin and German day, the euros left open ({@link collectPriceRequests}). */
export function writePriceRequests(requests: readonly PriceRequest[]): string {
  const rows = new Set(requests.map((r) => formatRow([r.asset, berlinDateOf(r.timestamp), ''])));
  return [PRICE_COLUMNS.join(','), ...rows].join('\n') + '\n';
}
