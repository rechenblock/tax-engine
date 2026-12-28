import { BASE_CURRENCY, Decimal, ZERO, dec, isNft, type AssetAmount } from '../model/index.js';
import { isPossibleValue } from '../corrections.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { PriceBook, PriceCheck, PriceChoice, PricePoint } from '../types.js';
import { isManualPrice } from './manual-prices.js';

/**
 * Turning amounts into euros — with provenance.
 *
 * Every valuation records *how* the euro value was obtained so it can be shown
 * to the user and printed in the report (BMF 06.03.2025 Rz. 90, 102 f.: price
 * and price source must be documented).
 */

export type ValuationMethod =
  /** The amount is EUR already. */
  | 'eur'
  /** Taken from the EUR side of the same trade. */
  | 'trade-eur-leg'
  /** Market price from the price book (crypto or fiat FX). */
  | 'market'
  /** Entered by the user. */
  | 'manual'
  /** No price available — valued at 0 €. */
  | 'missing';

export interface Valuation {
  eur: Decimal;
  method: ValuationMethod;
  amount: AssetAmount;
  price?: PricePoint;
  /** The user chose between two exchanges' prices (`UserOverrides.priceChoices`). */
  choice?: PriceChoice;
  /** Why the user entered this value (method "manual"), if they said so. */
  reason?: string;
}

/**
 * When a second exchange's price makes the one used doubtful: more than 5 % apart and
 * at least 1 € of value. Normal spreads between exchanges stay well below that (hourly
 * closes of major coins differ by 0.0–2 %); more points to a thin market or an odd candle.
 */
export const PRICE_CHECK_TOLERANCE = new Decimal('0.05');
export const PRICE_CHECK_MIN_EUR = new Decimal('1');

/**
 * Euro value at the market price. `choice` "check" takes the second exchange's price
 * instead (the first one becomes its check); "primary" keeps the first and only records
 * that the user confirmed it.
 */
export function valueAmount(amount: AssetAmount, timestamp: number, prices: PriceBook, choice?: PriceChoice): Valuation {
  const qty = dec(amount.amount);
  if (amount.asset === BASE_CURRENCY) return { eur: qty, method: 'eur', amount };
  // No market price, and no price source is asked for it.
  if (isNft(amount.asset)) return { eur: ZERO, method: 'missing', amount };
  const found = usablePrice(prices.get(amount.asset, timestamp));
  if (!found) return { eur: ZERO, method: 'missing', amount };
  const chosen = choice && found.check ? choice : undefined;
  const price = chosen === 'check' ? swapCheck(found as PricePoint & { check: PriceCheck }) : found;
  return { eur: qty.times(price.eur), method: 'market', amount, price, ...(chosen ? { choice: chosen } : {}) };
}

/** A price that is none (no number, below zero) is a missing one; a second price that is none does not count. */
function usablePrice(found: PricePoint | undefined): PricePoint | undefined {
  if (!found || !isPossibleValue(found.eur)) return undefined;
  const { check, ...alone } = found;
  return check && !isPossibleValue(check.eur) ? alone : found;
}

/** The second exchange's price as the price used, with the first one as its check. */
function swapCheck(p: PricePoint & { check: PriceCheck }): PricePoint {
  const c = p.check;
  // (first − second) ÷ second = d  ⇒  (second − first) ÷ first = −d ÷ (1 + d)
  const d = new Decimal(c.deviation);
  return {
    asset: p.asset,
    timestamp: p.timestamp,
    ...(p.standsFor ? { standsFor: p.standsFor } : {}),
    eur: c.eur,
    source: { provider: c.provider, pair: c.pair, method: c.method, at: c.at },
    check: {
      provider: p.source.provider,
      pair: p.source.pair,
      method: p.source.method,
      at: p.source.at,
      eur: p.eur,
      deviation: d.negated().dividedBy(d.plus(1)).toSignificantDigits(4).toString(),
    },
  };
}

/** The second exchange's value of the same amount, if it doubts the price used (see PRICE_CHECK_TOLERANCE). */
export function doubtedBy(v: Valuation): Decimal | undefined {
  const check = v.method === 'market' && !v.choice ? v.price?.check : undefined;
  if (!check || new Decimal(check.deviation).abs().lessThanOrEqualTo(PRICE_CHECK_TOLERANCE)) return undefined;
  const other = dec(v.amount.amount).times(check.eur);
  return other.minus(v.eur).abs().lessThan(PRICE_CHECK_MIN_EUR) ? undefined : other;
}

export function isPriced(v: Valuation): boolean {
  return v.method !== 'missing';
}

/** Explanation step describing a valuation. */
export function valuationStep(v: Valuation, rule: string): ExplanationStep {
  switch (v.method) {
    case 'eur':
    case 'trade-eur-leg':
      return step('fact', 'valuation.eur', { amount: v.amount, eur: v.eur.toString() }, rule);
    case 'manual':
      return step('fact', 'valuation.manual', { amount: v.amount, eur: v.eur.toString(), reason: v.reason ?? '' }, rule);
    case 'market':
      if (isManualPrice(v.price)) {
        const p = v.price!;
        return step('fact', 'valuation.manualPrice', { amount: v.amount, eur: v.eur.toString(), unitPrice: p.eur, at: p.source.at, note: p.source.note ?? '' }, rule);
      }
      return step(
        'fact',
        'valuation.market',
        {
          amount: v.amount,
          eur: v.eur.toString(),
          unitPrice: v.price!.eur,
          provider: v.price!.source.provider,
          pair: v.price!.source.pair,
          method: v.price!.source.method,
          at: v.price!.source.at,
          note: v.price!.source.note ?? '',
          check: v.price!.check ? { provider: v.price!.check.provider, pair: v.price!.check.pair, unitPrice: v.price!.check.eur, deviation: v.price!.check.deviation } : null,
          chosen: v.choice ?? null,
          standsFor: v.price!.standsFor ?? null,
        },
        rule,
      );
    case 'missing':
      return step('warning', 'valuation.missing', { amount: v.amount }, rule);
  }
}

export function manualValuation(amount: AssetAmount, eur: string, reason = ''): Valuation {
  return { eur: new Decimal(eur), method: 'manual', amount, ...(reason ? { reason } : {}) };
}
