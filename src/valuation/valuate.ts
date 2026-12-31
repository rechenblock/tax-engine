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
  /** What it was entered for, where `amount` is only a part of that. */
  share?: { of: AssetAmount; eur: string };
}

/**
 * When a second exchange's price makes the one used doubtful: more than 5 % apart and
 * at least 1 € of value. Normal spreads between exchanges stay well below that (hourly
 * closes of major coins differ by 0.0–2 %); more points to a thin market or an odd candle.
 */
export const PRICE_CHECK_TOLERANCE = new Decimal('0.05');
export const PRICE_CHECK_MIN_EUR = new Decimal('1');

/**
 * From when on a price nobody traded at is asked about, if no second exchange has one: a quiet hour of a small coin is
 * ordinary, a day without a trade (a halted exchange, a pair nobody uses any more) says little about what the coins were worth.
 */
export const PRICE_QUIET_MS = 24 * 3_600_000;

/**
 * Euro value at the market price. `choice` "check" takes the second exchange's price
 * instead (the first one becomes its check); "primary" keeps the first and only records
 * that the user confirmed it (against the second exchange's, or although it is an old one).
 */
export function valueAmount(amount: AssetAmount, timestamp: number, prices: PriceBook, choice?: PriceChoice): Valuation {
  const qty = dec(amount.amount);
  if (amount.asset === BASE_CURRENCY) return { eur: qty, method: 'eur', amount };
  // No market price, and no price source is asked for it.
  if (isNft(amount.asset)) return { eur: ZERO, method: 'missing', amount };
  const found = usablePrice(prices.get(amount.asset, timestamp));
  if (!found) return { eur: ZERO, method: 'missing', amount };
  const chosen = choice && (found.check || (choice === 'primary' && isOld(found))) ? choice : undefined;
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

/** Nobody had traded there for {@link PRICE_QUIET_MS}, and no second exchange says what the coin was worth then. */
const isOld = (p: PricePoint): boolean => !p.check && p.source.quietSince !== undefined && p.timestamp - Date.parse(p.source.quietSince) >= PRICE_QUIET_MS;

/** The value rests on an old price nothing confirms, the user has not confirmed it either, and it is no trifle. */
export const restsOnOldPrice = (v: Valuation): boolean =>
  v.method === 'market' && !v.choice && v.price !== undefined && isOld(v.price) && v.eur.abs().greaterThanOrEqualTo(PRICE_CHECK_MIN_EUR);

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
      return step('fact', 'valuation.manual', { amount: v.amount, eur: v.eur.toString(), reason: v.reason ?? '', ...(v.share ? { whole: v.share.of, wholeEur: v.share.eur } : {}) }, rule);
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
          ...(v.price!.source.quietSince ? { quietSince: v.price!.source.quietSince } : {}),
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

/** The value the user entered; `whole`: it was entered for that, and `amount` has its share of it. */
export function manualValuation(amount: AssetAmount, eur: string, reason = '', whole: AssetAmount = amount): Valuation {
  const all = new Decimal(whole.amount).equals(amount.amount);
  return {
    eur: all ? new Decimal(eur) : new Decimal(eur).times(amount.amount).dividedBy(whole.amount),
    method: 'manual',
    amount,
    ...(reason ? { reason } : {}),
    ...(all ? {} : { share: { of: whole, eur } }),
  };
}
