import { berlinDateOf, Decimal, isLocalDate, type AssetSymbol, type DecimalString } from '../model/index.js';
import { isPossibleValue } from '../corrections.js';
import type { PriceBook, PriceSource } from '../types.js';

/**
 * Euro prices as a person writes them down: per coin and German calendar day, or for one moment ("2024-03-01T12:00:00Z"),
 * which wins over the day. One price per day and source is enough for the tax administration as long as the source stays
 * the same (BMF 06.03.2025 Rz. 91).
 */
export type PriceTable = Readonly<Record<AssetSymbol, Readonly<Record<string, DecimalString>>>>;

/** Where the prices come from, shown in every explanation that uses one. */
export type PriceTableSource = Partial<Pick<PriceSource, 'provider' | 'method' | 'note'>>;

/**
 * A day of the calendar, or a moment with its zone. "2024-03-01T12:00:00" is another moment on every computer: the price
 * would count on one and not on the other.
 */
export const isPriceTime = (at: string): boolean => isLocalDate(at.slice(0, 10)) && (at.length === 10 || (/^.{10}T.+(Z|[+-]\d{2}:\d{2})$/.test(at) && !Number.isNaN(Date.parse(at))));

export const noPriceTime = (at: string): string => `"${at}" is neither a day (2024-01-15) nor a moment (2024-01-15T09:30:00Z)`;

/** Two prices for one moment written in two ways (10:00Z and 10:00:00Z): nobody but whoever wrote them knows which is meant. */
export function contradictions(asset: AssetSymbol, prices: Readonly<Record<string, DecimalString>>): string[] {
  const read = new Map<number, Decimal>();
  return Object.entries(prices).flatMap(([at, eur]) => {
    const moment = at.length > 10 ? Date.parse(at) : NaN;
    if (Number.isNaN(moment) || !isPossibleValue(eur)) return [];
    const [earlier, price] = [read.get(moment), new Decimal(eur)];
    if (!earlier) read.set(moment, price);
    return earlier && !earlier.equals(price) ? [`${asset} has another price at ${at} already: ${earlier.toString()}`] : [];
  });
}

/**
 * A price book that answers from a {@link PriceTable}. Two prices for one moment, and a time that is none, are a mistake of
 * whoever made the table: thrown.
 */
export function createPriceTable(table: PriceTable, source: PriceTableSource = {}): PriceBook {
  const { provider = 'price table', method = 'daily-close', note } = source;
  const wrong = Object.entries(table).flatMap(([asset, prices]) => [
    ...Object.keys(prices).filter((at) => !isPriceTime(at)).map((at) => `${asset}: ${noPriceTime(at)}`),
    ...contradictions(asset, prices),
  ]);
  if (wrong.length > 0) throw new Error(wrong.join('; '));
  const moments = new Map<string, string>();
  for (const [asset, prices] of Object.entries(table)) {
    for (const key of Object.keys(prices)) if (key.length > 10) moments.set(`${asset}|${Date.parse(key)}`, key);
  }
  return {
    get(asset, timestamp) {
      const at = moments.get(`${asset}|${timestamp}`) ?? berlinDateOf(timestamp);
      const eur = table[asset]?.[at];
      return eur === undefined ? undefined : { asset, timestamp, eur, source: { provider, pair: `${asset}/EUR`, method, at, ...(note ? { note } : {}) } };
    },
  };
}
