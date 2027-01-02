import { Decimal, ZERO, berlinDateOf, isFiat, pushTo, type AssetAmount, type AssetSymbol, type Transaction, type WalletId } from '../model/index.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { LaterArrival } from '../types.js';
import { amt, type Law, type Questions } from './run.js';

/* Coins leave a wallet that, as far as the data go, does not have them: what is said about it, and asked. */

/** How long after a wallet lacked coins an arrival of the same coins is named: two records' clocks, a time zone. */
const CLOCK_GAP_MS = 2 * 60 * 60 * 1000;

interface Arrival {
  txId: string;
  timestamp: number;
  amount: Decimal;
}

/** What is known about coins a wallet lacked: the steps that name them, and where a time correction would help. */
export interface Later {
  steps: ExplanationStep[];
  laterArrival?: LaterArrival;
}

/** Coins arriving in each wallet, in order of time: to name those that come just after a shortfall. */
export class Arrivals {
  private readonly byQueue = new Map<string, Arrival[]>();

  constructor(
    private readonly run: Law,
    transactions: readonly Transaction[],
  ) {
    for (const t of transactions) {
      if (!t.incoming || t.label === 'unsupported' || isFiat(t.incoming.asset)) continue;
      pushTo(this.byQueue, `${t.wallet}\u0000${t.incoming.asset}`, { txId: t.id, timestamp: t.timestamp, amount: new Decimal(t.incoming.amount) });
    }
    for (const list of this.byQueue.values()) list.sort((a, b) => a.timestamp - b.timestamp);
  }

  /**
   * Coins of the asset that came into the wallet within {@link CLOCK_GAP_MS} after a moment it lacked them: the two
   * records' clocks may differ (a file read in another time zone, an exchange booking later), so the history need not be
   * incomplete. Named, never moved: the order of the data stays as it is. When they cover the shortfall, `laterArrival` is
   * the moment just after the last one needed (for a time correction).
   */
  after(wallet: WalletId, asset: AssetSymbol, timestamp: number, shortfall: Decimal): Later {
    const soon = (this.byQueue.get(`${wallet}\u0000${asset}`) ?? []).filter((a) => a.timestamp > timestamp && a.timestamp - timestamp <= CLOCK_GAP_MS);
    if (soon.length === 0) return { steps: [] };
    const amount = soon.reduce((sum, a) => sum.plus(a.amount), ZERO);
    const steps = [step('fact', 'issue.arrivedLater', { amount: amt(asset, amount), wallet, seconds: Math.round((soon[0]!.timestamp - timestamp) / 1000) }, this.run.m.missingHistory)];
    let covered = ZERO;
    const needed: Arrival[] = [];
    for (const a of soon) {
      if (!covered.lessThan(shortfall)) break;
      needed.push(a);
      covered = covered.plus(a.amount);
    }
    if (covered.lessThan(shortfall)) return { steps };
    return { steps, laterArrival: { txIds: needed.map((a) => a.txId), at: needed.at(-1)!.timestamp + 1000 } };
  }
}

/** A wallet lacks no more of the coins that leave it than two records round differently: said, not asked about. */
export function heldLess(run: Law, wallet: WalletId, missing: AssetAmount): ExplanationStep {
  return step('fact', 'transfer.heldLess', { amount: missing, wallet }, run.m.missingHistory);
}

/** Coins left without a sale that the wallet did not have. `later`: those that arrived soon after. Money of the user's own is not asked about. */
export function askAboutShortfall(run: Law & Questions, txIds: string[], wallet: WalletId, missing: AssetAmount, timestamp: number, later: Later = { steps: [] }): void {
  if (isFiat(missing.asset) && run.confirmed(txIds[0]!, 'own-money')) return;
  run.issue('missing-history', 'warning', txIds, timestamp, [
    step('warning', 'issue.outflowShortfall', { amount: missing, wallet, date: berlinDateOf(timestamp) }, run.m.missingHistory),
    ...later.steps,
  ], { wallet, asset: missing.asset, amount: missing.amount, ...(later.laterArrival ? { laterArrival: later.laterArrival } : {}) });
}
