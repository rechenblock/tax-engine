import type { AssetSymbol } from '../model/index.js';
import { isManualPrice } from './manual-prices.js';
import type { Valuation } from './valuate.js';

/**
 * Coins traded in so many large markets that the price found for their ticker is hardly ever that of something else, the
 * most reliable first: what stands for a dollar or a euro, whose price is known without a market, then BTC, then ETH.
 */
const RELIABLE: readonly ReadonlySet<AssetSymbol>[] = [new Set(['USDT', 'USDC', 'DAI', 'BUSD', 'TUSD', 'FDUSD', 'PYUSD', 'EURC']), new Set(['BTC']), new Set(['ETH'])];

const rankOf = (asset: AssetSymbol): number => {
  const rank = RELIABLE.findIndex((coins) => coins.has(asset));
  return rank < 0 ? RELIABLE.length : rank;
};

/**
 * Of two market values that cannot both be right, the one to rely on: undefined where neither coin is more reliable than
 * the other, or where the user set the price of one by hand (then it is no price of another coin).
 */
export function moreReliable(a: Valuation, b: Valuation): Valuation | undefined {
  if (isManualPrice(a.price) || isManualPrice(b.price)) return undefined;
  const [x, y] = [rankOf(a.amount.asset), rankOf(b.amount.asset)];
  return x === y ? undefined : x < y ? a : b;
}
