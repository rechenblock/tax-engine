import { manualPriceKey, type ManualPrice, type PriceBook, type PricePoint } from '../types.js';

/** `PriceSource.method` of a price set by hand. */
export const MANUAL_PRICE_METHOD = 'manual';

/**
 * The price book with the user's own prices first: a price set by hand for a coin and an hour answers every lookup of
 * that coin in that hour; everything else is asked from `prices`. So a source is never asked for an hour the user
 * priced (the dry run of `collectPriceRequests` does not list it).
 */
export function withManualPrices(prices: PriceBook, manual: Readonly<Record<string, ManualPrice>> | undefined): PriceBook {
  if (!manual || Object.keys(manual).length === 0) return prices;
  return {
    get(asset, timestamp) {
      const key = manualPriceKey(asset, timestamp);
      const m = manual[key];
      return m ? manualPricePoint(asset, timestamp, key, m) : prices.get(asset, timestamp);
    },
  };
}

function manualPricePoint(asset: string, timestamp: number, key: string, m: ManualPrice): PricePoint {
  const note = m.evidence ? `${m.reason} (${m.evidence})` : m.reason;
  return {
    asset,
    timestamp,
    eur: m.eur,
    source: { provider: 'manual', pair: `${asset}/EUR`, method: MANUAL_PRICE_METHOD, at: key.slice(key.lastIndexOf('|') + 1), ...(note ? { note } : {}) },
  };
}

export const isManualPrice = (p: PricePoint | undefined): boolean => p?.source.method === MANUAL_PRICE_METHOD;
