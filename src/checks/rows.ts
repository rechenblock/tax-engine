import { berlinDateOf, isFiat, isManualEntry, isNft, type Decimal, type Transaction } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { EngineRun } from '../mechanics/run.js';
import type { UnusableRow } from '../prepare/amounts.js';
import type { PreparedInput } from '../prepare/input.js';
import type { UserOverrides } from '../types.js';
import { isPriced, type Valuation } from '../valuation/valuate.js';

/* Single transactions that cannot be right as they stand. */

/** A trade is doubtful when one side is worth this many times the other at the market… */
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
 * on the wrong side looks like this. Not once the user set the value of the trade themselves or said that the numbers are
 * right. The calculation goes on with the numbers entered. A swap from elsewhere: {@link flagUnusualSwapPrices}.
 */
export function flagUnusualManualPrices(run: EngineRun, transactions: readonly Transaction[], overrides: UserOverrides): void {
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

/** Two sides of a trade far apart: by how much, and how many times (null: one is worth nothing). */
function unusualGap(out: Decimal, inn: Decimal): { eur: Decimal; times: number | null } | undefined {
  const [lo, hi] = out.lessThan(inn) ? [out, inn] : [inn, out];
  if (hi.lessThan(UNUSUAL_PRICE_MIN_EUR) || hi.lessThan(lo.times(UNUSUAL_PRICE_RATIO))) return undefined;
  return { eur: hi.minus(lo), times: lo.isZero() ? null : hi.dividedBy(lo).toDecimalPlaces(0).toNumber() };
}

/**
 * A swap from a file or a wallet, both sides valued at the market, far apart: the amounts are what happened, so one of the
 * two prices is hardly that of these coins (another coin with the same ticker, a market with next to no trading). The
 * proceeds are the value of what came, the cost that of what was given; a wrong price of either makes a gain or a loss
 * nobody had. The calculation keeps both and says so. Whether it was asked about, or confirmed by the user.
 */
export function flagUnusualSwapPrices(run: EngineRun, swap: { txIds: string[]; timestamp: number; wallet: string; out: Valuation; inn: Valuation }): 'confirmed' | 'asked' | undefined {
  const { out, inn, timestamp, wallet } = swap;
  const gap = isPriced(out) && isPriced(inn) ? unusualGap(out.eur, inn.eur) : undefined;
  if (!gap) return undefined;
  if (run.confirmed(swap.txIds[0]!, 'unusual-trade-price')) return 'confirmed';
  const sides = { givenEur: out.eur.toString(), receivedEur: inn.eur.toString() };
  run.issue('unusual-trade-price', 'warning', swap.txIds, timestamp, [
    step('warning', 'issue.unusualSwapPrices', {
      out: out.amount,
      outEur: sides.givenEur,
      outSource: sourceOf(out),
      inn: inn.amount,
      innEur: sides.receivedEur,
      innSource: sourceOf(inn),
      wallet,
      date: berlinDateOf(timestamp),
      times: gap.times,
    }, run.m.valuation),
    step('assumption', 'issue.assumedSwapPrices', { out: out.amount, proceeds: sides.receivedEur, inn: inn.amount, cost: sides.givenEur }),
    step('advice', 'advice.unusualSwapPrices', {}),
  ], { wallet, asset: inn.amount.asset, amount: gap.eur.toString(), sides });
  return 'asked';
}

/** "Kraken ETH/EUR": where a price comes from; null for a value without a price point. */
const sourceOf = (v: Valuation): string | null => (v.price ? `${v.price.source.provider} ${v.price.source.pair}` : null);
