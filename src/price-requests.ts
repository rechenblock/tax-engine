import { calculate } from './engine.js';
import { byText } from './model/order.js';
import type { EngineInput, PriceBook, PriceRequest } from './types.js';

/**
 * Which prices does a calculation need?
 *
 * Determined by a dry run of the engine with a recording price book, so the
 * list is exactly what {@link calculate} will look up — no duplicated logic.
 * The application looks these prices up, then runs the real
 * calculation with the answers.
 */
export function collectPriceRequests(input: Omit<EngineInput, 'prices'>): PriceRequest[] {
  const seen = new Map<string, PriceRequest>();
  const recorder: PriceBook = {
    get(asset, timestamp) {
      const key = `${asset}|${timestamp}`;
      if (!seen.has(key)) seen.set(key, { asset, timestamp });
      return undefined;
    },
  };
  calculate({ ...input, prices: recorder });
  return [...seen.values()].sort((a, b) => a.timestamp - b.timestamp || byText(a.asset, b.asset));
}
