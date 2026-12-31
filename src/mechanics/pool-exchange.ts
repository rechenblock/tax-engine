import { Decimal, ZERO, type AssetAmount, type WalletId } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { LotSelection } from '../lots/lot-book.js';
import { valuationStep } from '../valuation/valuate.js';
import { amt, type Coins, type Law, type Results, type Values } from './run.js';

/**
 * A liquidity pool gives back another mix of coins than went in: what is missing of one coin was
 * exchanged for what came back on top of the other. Both sides count with the market value of the
 * coins received — the pool's fees are contained in them and cannot be separated.
 */
export interface PoolExchange {
  missing: { amount: AssetAmount; wallet: WalletId; select?: LotSelection }[];
  /** `of`: all of the coin that came on that row, for a value entered for it. */
  surplus: { amount: AssetAmount; txId: string; of: AssetAmount }[];
  txId: string;
  timestamp: number;
  wallet: WalletId;
  /** Read from the amounts only: nothing in the data says that it was a pool. */
  assumed: boolean;
}

export function exchangeInPool(run: Law & Values & Coins & Results, p: PoolExchange): void {
  const { m } = run;
  const received = p.surplus.map((s) => ({ ...s, v: run.manual(s.txId, s.amount, s.of) ?? run.value(s.amount, p.timestamp, s.txId, [{ kind: 'cost', asset: s.amount.asset }, ...p.missing.map((x) => ({ kind: 'proceeds' as const, asset: x.amount.asset }))]) }));
  const total = received.reduce((sum, r) => sum.plus(r.v.eur), ZERO);

  // Several missing coins share the value by what they were worth themselves.
  const worth = p.missing.length === 1 ? [new Decimal(1)] : p.missing.map((x) => run.value(x.amount, p.timestamp, p.txId).eur);
  const worthTotal = worth.reduce((sum, w) => sum.plus(w), ZERO);
  p.missing.forEach((x, i) => {
    const share = worthTotal.isZero() ? new Decimal(1).dividedBy(p.missing.length) : worth[i]!.dividedBy(worthTotal);
    run.dispose({
      txId: p.txId,
      timestamp: p.timestamp,
      wallet: x.wallet,
      amount: x.amount,
      kind: 'swap',
      proceeds: total.times(share),
      fees: ZERO,
      counter: received[0]!.amount,
      steps: [
        ...received.map((r) => valuationStep(r.v, m.valuation)),
        step(p.assumed ? 'assumption' : 'fact', 'pool.exchanged', { missing: p.missing.map((y) => y.amount), surplus: p.surplus.map((s) => s.amount), assumed: p.assumed }, m.liquidityPool),
      ],
      ...(x.select ? { select: x.select } : {}),
    });
  });
  for (const r of received) run.acquire({ txId: r.txId, timestamp: p.timestamp, wallet: p.wallet, amount: r.amount, cost: r.v.eur, origin: 'swap' });
}

/** Rounding in files (8 decimals) and in token prices is no income and no loss. */
export function isDust(difference: Decimal, of: Decimal): boolean {
  return difference.abs().lessThanOrEqualTo(Decimal.max('0.00000002', of.abs().times('0.00000001')));
}

export const sumOf = (amounts: readonly AssetAmount[]): AssetAmount => amt(amounts[0]!.asset, amounts.reduce((s, a) => s.plus(a.amount), ZERO));
