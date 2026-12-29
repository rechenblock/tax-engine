import { Decimal, ZERO, yearEndAt, type AssetSymbol, type DecimalString, type Transaction, type WalletId } from '../model/index.js';
import type { EngineResult } from '../types.js';

/**
 * The coins left at the end of a year, ours against the user's. No rule changes how many coins there are: where they
 * differ, a transaction is missing in one of the two or counted twice, and it is no use comparing gains. What has exactly
 * the missing amount is usually what is missing.
 */

export interface CoinsLeft {
  ours: DecimalString;
  yours: DecimalString;
  /** Yours − ours. */
  difference: DecimalString;
  same: boolean;
  /** What has the size of the difference. */
  hints: CoinsLeftHint[];
}

export type CoinsLeftHint =
  /** One transaction moved exactly this much (never the other end of an own transfer). */
  | { kind: 'transaction'; txId: string }
  /** One wallet holds exactly this much. */
  | { kind: 'wallet'; wallet: WalletId }
  /** All fees paid in this coin together. */
  | { kind: 'fees' };

/** Amounts typed from a table are rounded. */
const ROUNDED = new Decimal('0.00001');
const MAX_HINTS = 3;

export function coinsLeftAt(result: Pick<EngineResult, 'ledger' | 'transfers'>, transactions: readonly Transaction[], asset: AssetSymbol, year: number, stated: DecimalString): CoinsLeft {
  const end = yearEndAt(year);
  const entries = result.ledger.filter((e) => e.asset === asset && e.timestamp <= end);
  const wallets = new Map<WalletId, Decimal>();
  let fees = ZERO;
  for (const e of entries) {
    wallets.set(e.wallet, (wallets.get(e.wallet) ?? ZERO).plus(e.change));
    if (e.role === 'fee') fees = fees.plus(e.change);
  }
  const ours = [...wallets.values()].reduce((s, v) => s.plus(v), ZERO);
  const difference = new Decimal(stated).minus(ours);
  const near = Decimal.max(ROUNDED, ours.abs().times(ROUNDED));
  const same = difference.abs().lessThanOrEqualTo(near);
  const is = (amount: Decimal | DecimalString) => new Decimal(amount).abs().minus(difference.abs()).abs().lessThanOrEqualTo(near);
  const hints: CoinsLeftHint[] = [];
  if (!same) {
    // a table without fees shows more coins than there are
    if (!fees.isZero() && is(fees)) hints.push({ kind: 'fees' });
    for (const [wallet, held] of wallets) if (wallets.size > 1 && !held.isZero() && is(held)) hints.push({ kind: 'wallet', wallet });
    const own = new Set(result.transfers.flatMap((t) => [t.withdrawalId, t.depositId]));
    // the ledger has the moments the user corrected
    const counted = new Map(result.ledger.map((e) => [e.txId, e.timestamp]));
    for (const t of transactions) {
      if ((counted.get(t.id) ?? t.timestamp) > end || own.has(t.id)) continue;
      const side = [t.incoming, t.outgoing].find((s) => s?.asset === asset);
      if (side && is(side.amount)) hints.push({ kind: 'transaction', txId: t.id });
    }
  }
  return { ours: ours.toString(), yours: new Decimal(stated).toString(), difference: difference.toString(), same, hints: hints.slice(0, MAX_HINTS) };
}
