import { TX_LABELS, berlinDateOf, isFiat, isManualEntry, isNft, type Transaction } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { Checking } from '../mechanics/run.js';
import { unusualGap } from '../mechanics/swap-prices.js';
import { usableAmounts, type UnusableRow } from '../prepare/amounts.js';
import type { PreparedInput } from '../prepare/input.js';
import type { UserOverrides } from '../types.js';
import { isPriced } from '../valuation/valuate.js';

/* Single transactions that cannot be right as they stand. */

/** Amounts none can have: the transaction is left out. */
export function flagUnusable(run: Checking, rows: readonly UnusableRow[]): void {
  for (const { tx, amount } of rows) {
    run.issue('unsupported-transaction', 'error', [tx.id], tx.timestamp, [
      step('warning', 'issue.unusableAmount', { value: `${amount.amount} ${amount.asset}`, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }),
      step('advice', 'advice.unusableAmount', {}),
    ], { wallet: tx.wallet });
  }
}

/** Replaced with an entry that is not there, left out, or replaced itself: neither the transaction nor the entry counts. */
export function flagMissingReplacements(run: Checking, rows: PreparedInput['replacedByNothing']): void {
  for (const tx of rows) {
    // an amount none can have may be why it was replaced
    const [side] = usableAmounts([tx]).usable.flatMap((t) => t.incoming ?? t.outgoing ?? t.fee ?? []);
    run.issue('replacement-missing', 'error', [tx.id], tx.timestamp, [
      step('warning', 'issue.replacementMissing', { wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }),
      step('advice', 'advice.replacementMissing', {}),
    ], { wallet: tx.wallet, ...side });
  }
}

const sidesOf = (tx: Transaction) => (tx.incoming && tx.outgoing ? 'both' : tx.incoming ? 'in' : tx.outgoing ? 'out' : 'fee');

/** Types the user chose that the transaction cannot have. */
export function flagImpossibleLabels(run: Checking, rows: PreparedInput['impossibleLabels']): void {
  for (const { tx, to } of rows) {
    run.issue('label-correction-ignored', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.labelCorrectionIgnored', { from: tx.label, to, date: berlinDateOf(tx.timestamp), needs: TX_LABELS[to]?.direction ?? null, has: sidesOf(tx) }),
    ], { wallet: tx.wallet });
  }
}

/**
 * A trade entered by hand whose two sides are worth very different amounts at the market (one at least
 * UNUSUAL_PRICE_RATIO times the other, the larger at least UNUSUAL_PRICE_MIN_EUR): a misplaced decimal point or a coin
 * on the wrong side looks like this. Not once the user set the value of the trade themselves or said that the numbers are
 * right. The calculation goes on with the numbers entered. A swap from elsewhere: `unusualSwapPrices` (mechanics/swap-prices.ts).
 */
export function flagUnusualManualPrices(run: Checking, transactions: readonly Transaction[], overrides: UserOverrides): void {
  for (const tx of transactions) {
    if (!isManualEntry(tx) || tx.label !== 'trade' || !tx.outgoing || !tx.incoming || tx.outgoing.asset === tx.incoming.asset) continue;
    if (overrides.transactionValuesEur?.[tx.id] !== undefined || run.confirmed(tx.id, 'unusual-trade-price') || isNft(tx.outgoing.asset) || isNft(tx.incoming.asset)) continue;
    const out = run.market(tx.outgoing, tx.timestamp, tx.id);
    const inn = run.market(tx.incoming, tx.timestamp, tx.id);
    if (!isPriced(out) || !isPriced(inn)) continue;
    const gap = unusualGap(out.eur, inn.eur);
    if (!gap) continue;
    run.issue('unusual-trade-price', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.unusualTradePrice', {
        out: tx.outgoing,
        outEur: out.eur.toString(),
        inn: tx.incoming,
        innEur: inn.eur.toString(),
        wallet: tx.wallet,
        date: berlinDateOf(tx.timestamp),
        times: gap.times,
      }, run.m.valuation),
      step('advice', 'advice.unusualTradePrice', {}),
    ], { wallet: tx.wallet, asset: (isFiat(tx.incoming.asset) ? tx.outgoing : tx.incoming).asset, amount: gap.eur.toString(), sides: { givenEur: out.eur.toString(), receivedEur: inn.eur.toString() } });
  }
}
