import type { AssetSymbol } from '../model/index.js';
import type { PriceBook, PricePoint } from '../types.js';

/** PriceBook backed by an in-memory list of price points (exact timestamp lookup). */
export function createPriceBook(points: Iterable<PricePoint>): PriceBook {
  const map = new Map<string, PricePoint>();
  for (const p of points) map.set(`${p.asset}|${p.timestamp}`, p);
  return {
    get(asset: AssetSymbol, timestamp: number) {
      return map.get(`${asset}|${timestamp}`);
    },
  };
}

export const EMPTY_PRICE_BOOK: PriceBook = { get: () => undefined };
