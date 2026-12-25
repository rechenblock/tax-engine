import { Decimal, isFiat, type AssetAmount, type Transaction } from '../model/index.js';

/** A transaction with an amount none can have; `amount` is that amount as the source gave it. */
export interface UnusableRow {
  tx: Transaction;
  amount: AssetAmount;
}

/**
 * The last check before the calculation: amounts are numbers above zero. Importers take care of signs and empty cells
 * themselves; whatever gets past them must not reach the figures of a year. Money may be 0 (coins sold for nothing, or got
 * for nothing), coins may not; a fee of 0 is no fee.
 */
export function usableAmounts(transactions: Transaction[]): { usable: Transaction[]; unusable: UnusableRow[] } {
  const unusable: UnusableRow[] = [];
  const usable = transactions.flatMap((tx) => {
    const wrong = [tx.outgoing, tx.incoming, tx.fee].find((a, i) => a && !isUsable(a, i === 2 || isFiat(a.asset)));
    if (wrong) {
      unusable.push({ tx, amount: wrong });
      return [];
    }
    if (!tx.fee || !new Decimal(tx.fee.amount).isZero()) return [tx];
    const { fee: _none, ...rest } = tx;
    return [rest];
  });
  return { usable, unusable };
}

function isUsable({ amount }: AssetAmount, zeroIsFine: boolean): boolean {
  let value: Decimal;
  try {
    value = new Decimal(amount);
  } catch {
    return false;
  }
  return value.isFinite() && (value.greaterThan(0) || (zeroIsFine && value.isZero()));
}
