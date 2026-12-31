import { Decimal, ZERO, type Transaction } from '../model/index.js';

/**
 * A reward that grew without transactions and was paid out later (`Transaction.accruedSince`), split at moments the law
 * names. Each part is the share of the reward that grew by then: in proportion to the time and, where the source shows
 * it, to the coins staked at each time (`Transaction.accruedOn`). Which moments: the jurisdiction (`accrualCuts`).
 */

export interface AccruedPart {
  from: number;
  /** When it counts as received: the cut-off, the last moment of a day, or the claim. */
  to: number;
  amount: Decimal;
  /** Of the whole reward, 0…1. */
  share: Decimal;
}

export function accruedParts(tx: Transaction, cuts: readonly number[]): AccruedPart[] {
  const since = tx.accruedSince!;
  const total = new Decimal(tx.incoming!.amount);
  const places = Math.max(total.decimalPlaces(), 8);
  const even = [{ from: since, stake: new Decimal(1) }];
  const stated = (tx.accruedOn ?? []).map((s) => ({ from: Math.max(s.from, since), stake: new Decimal(s.stake) }));
  const steps = grown(stated, since, tx.timestamp).greaterThan(0) ? stated : even;
  const whole = grown(steps, since, tx.timestamp);

  const parts: AccruedPart[] = [];
  let from = since;
  for (const to of [...cuts, tx.timestamp]) {
    // a day ends with the millisecond that is its last: what grows in it still belongs to the day, and the next part begins at midnight
    const end = to === tx.timestamp ? to : to + 1;
    const share = whole.greaterThan(0) ? grown(steps, from, end).dividedBy(whole) : ZERO;
    const amount = total.times(share).toDecimalPlaces(places, Decimal.ROUND_DOWN);
    // nothing grew in this stretch (no stake, or the stake taken out before): nothing was received at its end
    if (amount.greaterThan(0)) parts.push({ from, to, amount, share });
    from = end;
  }
  const last = parts.at(-1);
  if (!last) return [{ from: since, to: tx.timestamp, amount: total, share: new Decimal(1) }];
  // what rounding left over belongs to the last part
  last.amount = total.minus(parts.slice(0, -1).reduce((s, p) => s.plus(p.amount), ZERO));
  return parts;
}

/** Stake × time between two moments. */
function grown(steps: readonly { from: number; stake: Decimal }[], from: number, to: number): Decimal {
  let sum = ZERO;
  steps.forEach((step, i) => {
    const start = Math.max(step.from, from);
    const end = Math.min(steps[i + 1]?.from ?? to, to);
    if (end > start) sum = sum.plus(step.stake.times(end - start));
  });
  return sum;
}
