import { Decimal, ZERO, berlinDateOf, isFiat, isManualEntry, type Transaction, type WalletId } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { Checking } from '../mechanics/run.js';
import type { BalanceCheck, LedgerEntry } from '../types.js';

/* Balances that cannot be, or that somebody knows better: transactions are missing. */

/** A stated balance that differs from the calculation: transactions are missing. */
export function flagBalanceMismatches(run: Checking, checks: readonly BalanceCheck[]): void {
  const wrong = checks.filter((c) => c.status !== 'match');
  // a file states the balance at every year end: one issue per coin, for the last one that differs
  const coin = (c: BalanceCheck) => `${c.wallet}\u0000${c.asset}`;
  const last = new Map(wrong.filter((c) => c.source === 'export').map((c) => [coin(c), c]));
  for (const c of wrong) {
    if (c.source === 'export' && last.get(coin(c)) !== c) continue;
    // the user states the same: their entry is the issue
    if (c.source === 'export' && wrong.some((o) => o.source !== 'export' && o.at === c.at && coin(o) === coin(c))) continue;
    const since = c.since === undefined ? {} : { since: c.since };
    run.issue('balance-mismatch', 'warning', [], c.at, [...c.explanation], { wallet: c.wallet, asset: c.asset, amount: new Decimal(c.difference).abs().toString(), ...since });
  }
}

/**
 * Money below zero in an account that was imported: a deposit is missing. Said once per wallet and currency. Records of one
 * moment have no order: what is back above zero when the moment is over never was below.
 */
export function flagNegativeFiat(run: Checking, ledger: readonly LedgerEntry[], transactions: readonly Transaction[], marginWallets: ReadonlySet<WalletId>): void {
  // A wallet with only manual entries (e.g. "Cash" for P2P purchases) has no
  // fiat deposits to miss: the money came from outside any account.
  const imported = new Set(transactions.filter((t) => !isManualEntry(t)).map((t) => t.wallet));
  // money paid by bank transfer between the two sides of a marketplace trade never was in the wallet
  const paidOutside = new Set(transactions.filter((t) => t.paidOutside).map((t) => t.id));
  // a purchase entered by hand says what the coins had cost, not that this account paid for them; what a sale brought counts
  const byHand = new Set(transactions.filter((t) => isManualEntry(t) && t.incoming && t.outgoing).map((t) => t.id));
  const outside = new Map<string, Decimal>();
  // tolerate rounding dust
  const below = (balance: Decimal) => balance.lessThan(-0.01);
  const known: { e: LedgerEntry; key: string; balance: Decimal }[] = [];
  const atTheEnd = new Map<string, Decimal>();
  const moment = (key: string, e: LedgerEntry) => `${key}|${e.timestamp}`;
  for (const e of ledger) {
    // on margin, euros below zero are the money borrowed
    if (!isFiat(e.asset) || !imported.has(e.wallet) || marginWallets.has(e.wallet)) continue;
    const key = `${e.wallet}|${e.asset}`;
    if (paidOutside.has(e.txId) || (byHand.has(e.txId) && new Decimal(e.change).isNegative())) outside.set(key, (outside.get(key) ?? ZERO).plus(e.change));
    const left = new Decimal(e.balance).minus(outside.get(key) ?? ZERO);
    // what the account lacked was the user's own money, from elsewhere
    const own = left.isNegative() && run.confirmed(e.txId, 'own-money');
    if (own) outside.set(key, (outside.get(key) ?? ZERO).plus(left));
    const balance = own ? ZERO : left;
    known.push({ e, key, balance });
    atTheEnd.set(moment(key, e), balance);
  }
  const flagged = new Set<string>();
  for (const { e, key, balance } of known) {
    if (flagged.has(key) || !below(balance) || !below(atTheEnd.get(moment(key, e))!)) continue;
    flagged.add(key);
    run.issue('negative-fiat-balance', 'info', [e.txId], e.timestamp, [
      step('warning', 'issue.negativeFiat', { asset: e.asset, wallet: e.wallet, date: berlinDateOf(e.timestamp), balance: balance.toString() }),
    ], { wallet: e.wallet, asset: e.asset });
  }
}
