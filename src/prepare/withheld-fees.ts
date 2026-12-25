import { Decimal, type AssetAmount, type Transaction, type TxLabel } from '../model/index.js';

/** A commission the platform took out of what it credited (`Transaction.feeWithheld`). */
export interface WithheldFee {
  credited: AssetAmount;
  fee: AssetAmount;
  /** What reached the wallet; undefined if the commission took all of it. */
  arrived?: AssetAmount;
}

/** What was earned or given: only here the commission makes it less. A deposit is the user's own money on its way. */
const EARNED_OR_GIVEN: ReadonlySet<TxLabel> = new Set<TxLabel>([
  'staking', 'interest', 'mining', 'masternode', 'bounty', 'cashback', 'income-other', 'salary', 'business-income', 'airdrop', 'hard-fork', 'gift-in',
]);

/**
 * The transactions with what really arrived: a commission kept back never reached the user, so it is neither received nor
 * paid with coins held before. `kept` tells per transaction what was taken off. A commission above the reward takes
 * the difference from the wallet's coins and stays as a fee.
 */
export function withoutWithheldFees(transactions: Transaction[]): { transactions: Transaction[]; kept: Map<string, WithheldFee> } {
  const kept = new Map<string, WithheldFee>();
  const net = transactions.flatMap((tx) => {
    const { incoming, fee, ...rest } = tx;
    if (!tx.feeWithheld || !incoming || !fee || tx.outgoing || fee.asset !== incoming.asset || !EARNED_OR_GIVEN.has(tx.label)) return [tx];
    const left = new Decimal(incoming.amount).minus(fee.amount);
    const side = { asset: incoming.asset, amount: left.abs().toString() };
    kept.set(tx.id, { credited: incoming, fee, ...(left.greaterThan(0) ? { arrived: side } : {}) });
    if (left.greaterThan(0)) return [{ ...rest, incoming: side }];
    return left.isZero() ? [] : [{ ...rest, label: 'fee' as const, fee: side }];
  });
  return { transactions: kept.size > 0 ? net : transactions, kept };
}
