import { berlinDateOf, Decimal, ZERO } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { BalanceCheck, FileBalance, LedgerEntry, PriceBook, StatedBalance } from '../types.js';
import { isPriced, valueAmount } from '../valuation/valuate.js';

/**
 * Balance check: a balance the user stated (from the exchange's app, or "account
 * closed") or an imported file states against the calculated balance of the same
 * wallet and coin at that moment. Plain bookkeeping, no tax rules: a difference
 * means transactions are missing from the data — real more than calculated:
 * purchases, deposits or rewards; real less: sales, withdrawals or fees.
 *
 * A typed number is only as exact as its last digit: "0.412" matches anything
 * from 0.4115 to 0.4125. Zero is no rounded number: whoever types 0, like an account stated as closed, says that nothing is left,
 * and it must be so to the satoshi.
 *
 * A file that states balances shows everything that happened there: a difference can also
 * be something that counts twice in the data.
 */

const DUST = new Decimal('0.00000001');

export function checkBalances(stated: (StatedBalance | FileBalance)[], ledger: LedgerEntry[], prices: PriceBook): BalanceCheck[] {
  const entries = new Map<string, LedgerEntry[]>();
  for (const e of ledger) {
    const k = keyOf(e);
    const list = entries.get(k);
    if (list) list.push(e);
    else entries.set(k, [e]);
  }
  return [...stated].sort((a, b) => a.at - b.at).map((s) => check(s, entries.get(keyOf(s)) ?? [], prices));
}

const keyOf = (x: { wallet: string; asset: string }) => `${x.wallet}\u0000${x.asset}`;

/** @param entries the ledger of this wallet and coin. */
function check(s: StatedBalance | FileBalance, entries: LedgerEntry[], prices: PriceBook): BalanceCheck {
  let calculated = ZERO;
  for (const e of entries) if (e.timestamp <= s.at) calculated = new Decimal(e.balance);
  const stated = new Decimal(s.amount);
  const difference = stated.minus(calculated);
  const tolerance =
    s.source === 'export' ? Decimal.max(DUST, s.tolerance) : s.source === 'account-closed' || stated.isZero() ? DUST : Decimal.max(DUST, new Decimal(5).times(new Decimal(10).pow(-(decimals(s.amount) + 1))));
  const status = difference.abs().lessThanOrEqualTo(tolerance) ? 'match' : difference.greaterThan(0) ? 'more' : 'less';
  const value = status === 'match' ? undefined : valueAmount({ asset: s.asset, amount: difference.abs().toString() }, s.at, prices);
  const params = {
    wallet: s.wallet,
    date: berlinDateOf(s.at),
    stated: { asset: s.asset, amount: stated.toString() },
    calculated: { asset: s.asset, amount: calculated.toString() },
    difference: { asset: s.asset, amount: difference.abs().toString() },
  };
  const byFile = s.source === 'export';
  const blockchain = byFile && s.blockchain === true;
  return {
    ...s,
    calculated: calculated.toString(),
    difference: difference.toString(),
    status,
    tolerance: tolerance.toString(),
    ...(value && isPriced(value) ? { differenceEur: value.eur.toString() } : {}),
    explanation: [
      byFile ? step('fact', 'balance.fromFile', { ...params, file: s.file, blockchain }) : step('fact', 'balance.stated', { ...params, closed: s.source === 'account-closed' }),
      ...(status === 'match'
        ? [step('calculation', byFile ? 'balance.fileMatch' : 'balance.match', { tolerance: { asset: s.asset, amount: tolerance.toString() } })]
        : [
            byFile
              ? step('warning', status === 'more' ? 'balance.fileMore' : 'balance.fileLess', { ...params, blockchain })
              : step('warning', status === 'more' ? 'balance.more' : 'balance.less', params),
            ...(byFile && s.since !== undefined ? [step('fact', 'balance.since', { date: berlinDateOf(s.since) })] : []),
          ]),
    ],
  };
}

/** Digits after the decimal point of a decimal string ("0.412" → 3). */
function decimals(amount: string): number {
  const dot = amount.indexOf('.');
  return dot < 0 ? 0 : amount.length - dot - 1;
}
