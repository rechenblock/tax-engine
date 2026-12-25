import { normalizeAsset, parseDecimal, type AssetSymbol, type DecimalString } from '../model/index.js';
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
  const { header, rows } = parseTable(text);
  const names = header.map((h) => h.trim().toLowerCase());
  const missing = PRICE_COLUMNS.filter((c) => !names.includes(c));
  if (missing.length > 0) return { prices: {}, problems: [{ line: 1, message: `the header lacks ${missing.join(', ')}` }] };
  const prices: Record<AssetSymbol, Record<string, DecimalString>> = {};
  const problems: CsvProblem[] = [];
  for (const { line, cells } of rows) {
    const [asset, at, eur] = PRICE_COLUMNS.map((c) => cells[names.indexOf(c)] ?? '') as [string, string, string];
    if (eur === '') continue;
    const value = parseDecimal(eur);
    if (asset === '') problems.push({ line, message: 'no coin' });
    else if (!/^\d{4}-\d{2}-\d{2}(T.+Z)?$/.test(at) || Number.isNaN(Date.parse(at))) problems.push({ line, message: `"${at}" is neither a day (2024-01-15) nor a moment (2024-01-15T09:30:00Z)` });
    else if (!value || value.isNegative()) problems.push({ line, message: `"${eur}" is no price in euros (decimal point: 1234.56)` });
    else (prices[normalizeAsset(asset)] ??= {})[at] = value.toString();
  }
  return { prices, problems };
}

/** The price list a calculation needs, one row per coin and German day, the euros left open ({@link collectPriceRequests}). */
export function writePriceRequests(requests: readonly PriceRequest[]): string {
  const rows = new Set(requests.map((r) => formatRow([r.asset, berlinDateOf(r.timestamp), ''])));
  return [PRICE_COLUMNS.join(','), ...rows].join('\n') + '\n';
}
