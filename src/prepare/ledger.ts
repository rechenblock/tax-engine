import { Decimal, ZERO, type AssetSymbol, type Transaction, type WalletId, pushTo } from '../model/index.js';
import type { LedgerEntry } from '../types.js';

/** A movement that is not a side of the transaction itself: coins going into or out of a protocol place. */
export interface LedgerMovement {
  txId: string;
  wallet: WalletId;
  asset: AssetSymbol;
  change: Decimal;
}

/**
 * "Ledger mode": running balance per wallet and asset after every movement.
 * Independent of tax rules — this is plain bookkeeping and the first place to
 * look when a balance goes negative (missing or duplicated transactions).
 *
 * `reordered`: the transactions of moments the calculation took in another order than the data list them (prepare/moments.ts).
 */
export function buildLedger(transactions: Transaction[], movements: readonly LedgerMovement[] = [], reordered: readonly string[] = []): LedgerEntry[] {
  const extra = new Map<string, LedgerMovement[]>();
  for (const m of movements) pushTo(extra, m.txId, m);
  const place = new Map(reordered.map((id, i) => [id, i]));
  // at such a moment a transaction that is not in its list belongs to an earlier one (an arrival of coins sent before)
  const placeOf = (tx: Transaction) => place.get(tx.id) ?? -1;
  const ordered = [...transactions].sort((a, b) => a.timestamp - b.timestamp || placeOf(a) - placeOf(b));
  const balances = new Map<string, Decimal>();
  const entries: LedgerEntry[] = [];

  const apply = (tx: Transaction, asset: string, change: Decimal, role: LedgerEntry['role'], wallet = tx.wallet) => {
    const key = `${wallet}\u0000${asset}`;
    const balance = (balances.get(key) ?? ZERO).plus(change);
    balances.set(key, balance);
    entries.push({
      txId: tx.id,
      timestamp: tx.timestamp,
      wallet,
      asset,
      change: change.toString(),
      balance: balance.toString(),
      role,
    });
  };

  for (const tx of ordered) {
    if (tx.label === 'unsupported') continue;
    for (const m of extra.get(tx.id) ?? []) apply(tx, m.asset, m.change, m.change.isNegative() ? 'outgoing' : 'incoming', m.wallet);
    if (tx.incoming) apply(tx, tx.incoming.asset, new Decimal(tx.incoming.amount), 'incoming');
    if (tx.outgoing) apply(tx, tx.outgoing.asset, new Decimal(tx.outgoing.amount).negated(), 'outgoing');
    if (tx.fee) apply(tx, tx.fee.asset, new Decimal(tx.fee.amount).negated(), 'fee');
  }
  return entries;
}
