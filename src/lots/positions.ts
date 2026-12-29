import { Decimal, ZERO, type AssetSymbol, type WalletId } from '../model/index.js';
import { byText } from '../model/order.js';
import type { LotHistory } from '../types.js';

/**
 * Lot amounts and cost basis per (wallet, asset) at any moment in the past,
 * replayed from the lot history — generic lot accounting, no tax meaning. A lot
 * counts from the moment it came into its wallet (`since`) until each piece
 * leaves it; the cost of a piece is taken exactly as the lot book took it
 * (remaining cost × piece / remaining amount), so the positions after the last
 * transaction equal the open lots to the last digit.
 *
 * Coins on their way between two wallets (after the withdrawal, before the
 * deposit) belong to neither. With a pooled cost basis lots never move, so the
 * wallet is the one where they were acquired.
 */

export interface LotPosition {
  wallet: WalletId;
  asset: AssetSymbol;
  amount: Decimal;
  costEur: Decimal;
}

interface Change {
  timestamp: number;
  key: string;
  wallet: WalletId;
  asset: AssetSymbol;
  amount: Decimal;
  cost: Decimal;
}

/** Something that left a lot: a piece with its cost, or cost alone (`amount` 0: it went to the coins of a hard fork). */
export interface LotChange {
  timestamp: number;
  txId: string;
  amount: Decimal;
  cost: Decimal;
}

/** Everything that left a lot, in order, with the cost the lot book took for it. */
export function* lotChanges(lot: LotHistory): Generator<LotChange> {
  let remaining = new Decimal(lot.amount);
  let remainingCost = new Decimal(lot.costEur);
  const moves = lot.costMoved ?? [];
  let next = 0;
  for (let i = 0; i <= lot.outflows.length; i++) {
    for (; next < moves.length && moves[next]!.after === i; next++) {
      const { timestamp, txId, costEur } = moves[next]!;
      const cost = new Decimal(costEur);
      remainingCost = remainingCost.minus(cost);
      yield { timestamp, txId, amount: ZERO, cost };
    }
    const o = lot.outflows[i];
    if (!o) return;
    const amount = new Decimal(o.amount);
    const cost = amount.equals(remaining) ? remainingCost : remainingCost.times(amount).dividedBy(remaining);
    remaining = remaining.minus(amount);
    remainingCost = remainingCost.minus(cost);
    yield { timestamp: o.timestamp, txId: o.txId, amount, cost };
  }
}

/** A lot as it stood at a moment: the part of it in its wallet then, and the cost of that part. */
export interface LotAt {
  lot: LotHistory;
  amount: Decimal;
  costEur: Decimal;
}

/**
 * Every lot in a wallet at `timestamp` (a change at exactly the timestamp counts), by wallet, asset and acquisition.
 * Per (wallet, asset) the lots add up to {@link lotPositionsAt} — the same replay, kept lot by lot.
 */
export function lotsAt(lotHistory: LotHistory[], timestamp: number): LotAt[] {
  const out: LotAt[] = [];
  for (const lot of lotHistory) {
    if (lot.since > timestamp) continue;
    let remaining = new Decimal(lot.amount);
    let remainingCost = new Decimal(lot.costEur);
    for (const c of lotChanges(lot)) {
      if (c.timestamp > timestamp) continue;
      remaining = remaining.minus(c.amount);
      remainingCost = remainingCost.minus(c.cost);
    }
    if (remaining.greaterThan(0)) out.push({ lot, amount: remaining, costEur: remainingCost });
  }
  return out.sort((a, b) => byText(a.lot.wallet, b.lot.wallet) || byText(a.lot.asset, b.lot.asset) || a.lot.acquiredAt - b.lot.acquiredAt);
}

/**
 * Positions at each of `timestamps` (UTC ms, any order): one list per timestamp,
 * in the same order, without empty positions. A change at exactly the timestamp
 * counts.
 */
export function lotPositionsAt(lotHistory: LotHistory[], timestamps: number[]): LotPosition[][] {
  const changes: Change[] = [];
  for (const lot of lotHistory) {
    const key = `${lot.wallet}\u0000${lot.asset}`;
    const base = { key, wallet: lot.wallet, asset: lot.asset };
    changes.push({ ...base, timestamp: lot.since, amount: new Decimal(lot.amount), cost: new Decimal(lot.costEur) });
    for (const c of lotChanges(lot)) changes.push({ ...base, timestamp: c.timestamp, amount: c.amount.negated(), cost: c.cost.negated() });
  }
  changes.sort((a, b) => a.timestamp - b.timestamp);

  const order = timestamps.map((t, i) => ({ t, i })).sort((a, b) => a.t - b.t);
  const out: LotPosition[][] = new Array(timestamps.length);
  const current = new Map<string, LotPosition>();
  let next = 0;
  for (const { t, i } of order) {
    for (; next < changes.length && changes[next]!.timestamp <= t; next++) {
      const c = changes[next]!;
      const p = current.get(c.key) ?? { wallet: c.wallet, asset: c.asset, amount: ZERO, costEur: ZERO };
      current.set(c.key, { ...p, amount: p.amount.plus(c.amount), costEur: p.costEur.plus(c.cost) });
    }
    out[i] = [...current.values()].filter((p) => p.amount.greaterThan(0));
  }
  return out;
}
