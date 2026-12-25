import { berlinDateOf, type AssetSymbol, type DecimalString } from '../model/index.js';
import type { PriceBook, PriceSource } from '../types.js';

/**
 * Euro prices as a person writes them down: per coin and German calendar day, or for one moment ("2024-03-01T12:00:00Z"),
 * which wins over the day. One price per day and source is enough for the tax administration as long as the source stays
 * the same (BMF 06.03.2025 Rz. 91).
 */
export type PriceTable = Readonly<Record<AssetSymbol, Readonly<Record<string, DecimalString>>>>;

/** Where the prices come from, shown in every explanation that uses one. */
export type PriceTableSource = Partial<Pick<PriceSource, 'provider' | 'method' | 'note'>>;

/** A price book that answers from a {@link PriceTable}. */
export function createPriceTable(table: PriceTable, source: PriceTableSource = {}): PriceBook {
  const { provider = 'price table', method = 'daily-close', note } = source;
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
