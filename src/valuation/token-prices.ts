import { Decimal, type AssetSymbol } from '../model/index.js';
import type { PriceBook, PricePoint, PriceRequest, TokenRate } from '../types.js';

/**
 * Prices of tokens no exchange trades: receipt and wrapped tokens (aWETH, cUSDC) are worth the
 * coins they give back. How many, the user's own deposits and returns tell ({@link TokenRate});
 * the last one before the moment counts. A market price of the token itself wins.
 */

/** The price book, with tokens valued by the coins they stand for. `rates` may still grow. */
export function withTokenPrices(prices: PriceBook, rates: readonly TokenRate[]): PriceBook {
  return {
    get(asset, timestamp) {
      const own = prices.get(asset, timestamp);
      if (own || rates.length === 0) return own;
      for (const via of standsFor(asset, timestamp, rates)) {
        const price = prices.get(via.asset, timestamp);
        if (price) return scaled(price, asset, via);
      }
      return undefined;
    },
  };
}

/** The requests, and for tokens also those for the coins they stand for. */
export function withTokenRequests(requests: readonly PriceRequest[], rates: readonly TokenRate[]): PriceRequest[] {
  if (rates.length === 0) return [...requests];
  const all = new Map(requests.map((r) => [`${r.asset}|${r.timestamp}`, r]));
  for (const r of requests) {
    for (const { asset } of standsFor(r.asset, r.timestamp, rates)) all.set(`${asset}|${r.timestamp}`, { asset, timestamp: r.timestamp });
  }
  return [...all.values()];
}

interface Via {
  asset: AssetSymbol;
  perToken: Decimal;
}

/** What one token stands for, step by step: AWETH → 1 WETH → 1 ETH. */
function standsFor(token: AssetSymbol, timestamp: number, rates: readonly TokenRate[]): Via[] {
  const chain: Via[] = [];
  const seen = new Set([token]);
  let at: Via = { asset: token, perToken: new Decimal(1) };
  for (;;) {
    const rate = rates.filter((r) => r.token === at.asset && r.since <= timestamp).at(-1);
    if (!rate || seen.has(rate.asset)) return chain;
    seen.add(rate.asset);
    at = { asset: rate.asset, perToken: at.perToken.times(rate.perToken) };
    chain.push(at);
  }
}

function scaled(price: PricePoint, asset: AssetSymbol, { asset: coin, perToken }: Via): PricePoint {
  const times = (eur: string) => new Decimal(eur).times(perToken).toSignificantDigits(18).toString();
  return {
    ...price,
    asset,
    eur: times(price.eur),
    standsFor: { asset: coin, amount: perToken.toSignificantDigits(10).toString() },
    ...(price.check ? { check: { ...price.check, eur: times(price.check.eur) } } : {}),
  };
}
