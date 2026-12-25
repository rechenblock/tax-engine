import { berlinDateOf, isFiat, isManualEntry, isNft, type Transaction } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { EngineRun } from '../mechanics/run.js';
import type { UnusableRow } from '../prepare/amounts.js';
import type { PreparedInput } from '../prepare/input.js';
import type { UserOverrides } from '../types.js';
import { isPriced } from '../valuation/valuate.js';

/* Single transactions that cannot be right as they stand. */

/** A trade entered by hand is doubtful when one side is worth this many times the other at the market… */
export const UNUSUAL_PRICE_RATIO = 3;
/** …and the larger side at least this much (below it a price is not worth a word). */
export const UNUSUAL_PRICE_MIN_EUR = 10;

/** Amounts none can have: the transaction is left out. */
export function flagUnusable(run: EngineRun, rows: readonly UnusableRow[]): void {
  for (const { tx, amount } of rows) {
    run.issue('unsupported-transaction', 'error', [tx.id], tx.timestamp, [
      step('warning', 'issue.unusableAmount', { value: `${amount.amount} ${amount.asset}`, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }),
      step('advice', 'advice.unusableAmount', {}),
    ], { wallet: tx.wallet });
  }
}

/** Types the user chose that the transaction cannot have. */
export function flagImpossibleLabels(run: EngineRun, rows: PreparedInput['impossibleLabels']): void {
  for (const { tx, to } of rows) {
    run.issue('label-correction-ignored', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.labelCorrectionIgnored', { from: tx.label, to, date: berlinDateOf(tx.timestamp) }),
    ], { wallet: tx.wallet });
  }
}

/**
 * A trade entered by hand whose two sides are worth very different amounts at the market (one at least
 * UNUSUAL_PRICE_RATIO times the other, the larger at least UNUSUAL_PRICE_MIN_EUR): a misplaced decimal point or a coin
 * on the wrong side looks like this. Not for imports (the exchange did what it did) and not once the user set the
 * value of the trade themselves. The calculation goes on with the numbers entered.
 */
export function flagUnusualManualPrices(run: EngineRun, transactions: readonly Transaction[], overrides: UserOverrides): void {
  for (const tx of transactions) {
    if (!isManualEntry(tx) || tx.label !== 'trade' || !tx.outgoing || !tx.incoming || tx.outgoing.asset === tx.incoming.asset) continue;
    if (overrides.transactionValuesEur?.[tx.id] !== undefined || isNft(tx.outgoing.asset) || isNft(tx.incoming.asset)) continue;
    const out = run.market(tx.outgoing, tx.timestamp, tx.id);
    const inn = run.market(tx.incoming, tx.timestamp, tx.id);
    if (!isPriced(out) || !isPriced(inn)) continue;
    const [lo, hi] = out.eur.lessThan(inn.eur) ? [out.eur, inn.eur] : [inn.eur, out.eur];
    if (hi.lessThan(UNUSUAL_PRICE_MIN_EUR) || hi.lessThan(lo.times(UNUSUAL_PRICE_RATIO))) continue;
    run.issue('unusual-trade-price', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.unusualTradePrice', {
        out: tx.outgoing,
        outEur: out.eur.toString(),
        inn: tx.incoming,
        innEur: inn.eur.toString(),
        wallet: tx.wallet,
        date: berlinDateOf(tx.timestamp),
        times: lo.isZero() ? null : hi.dividedBy(lo).toDecimalPlaces(0).toNumber(),
      }, run.m.valuation),
      step('advice', 'advice.unusualTradePrice', {}),
    ], { wallet: tx.wallet, asset: (isFiat(tx.incoming.asset) ? tx.outgoing : tx.incoming).asset, amount: hi.minus(lo).toString() });
  }
}
