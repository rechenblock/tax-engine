import { BASE_CURRENCY, Decimal, ZERO, type Transaction } from '../model/index.js';
import { step, type Explanation } from '../explain/explanation.js';
import type { InternalLot } from '../lots/lot-book.js';
import { valuationStep } from '../valuation/valuate.js';
import { rowOf, type Coins, type FeeInput, type Law, type Results, type Values } from './run.js';

/** Fees that are paid beside something else, from what the wallet holds. */
export class Fees {
  constructor(private readonly run: Law & Values & Coins & Results) {}

  /**
   * A fee paid separately, in euros or another asset. Coins are sold with it or leave neutrally (`Jurisdiction.feeIsSale`).
   * Returns the fee's euro value.
   */
  paid({ txId, timestamp, wallet, fee, paidFor, margin = false, more = [] }: FeeInput): Decimal {
    const { run } = this;
    if (fee.asset === BASE_CURRENCY) {
      // Euros paid for moving coins: no sale and no cost of one, but the user should not have to wonder where they went.
      if (paidFor === 'network' && !margin) {
        run.neutralEvent({ kind: 'transfer-fee', txIds: [txId], timestamp, wallet, amount: fee, valueEur: new Decimal(fee.amount), explanation: [step('rule', 'fee.euroNotDeducted', { fee }, run.m.networkFee), ...more] });
      }
      return new Decimal(fee.amount);
    }
    // A manual value on a transfer/withdrawal can only mean its fee; on trades and receipts it means the trade or the coins received.
    const sold = run.tracked(fee.asset) && run.jurisdiction.feeIsSale({ asset: fee.asset, paidFor }, run.settings);
    const v = (paidFor === 'network' ? run.manual(txId, fee) : undefined) ?? run.value(fee, timestamp, txId, sold ? [{ kind: 'proceeds', asset: fee.asset }] : []);
    if (!run.tracked(fee.asset)) return v.eur;
    if (sold) {
      run.dispose({
        txId,
        timestamp,
        wallet,
        amount: fee,
        kind: 'fee',
        proceeds: v.eur,
        fees: ZERO,
        steps: [valuationStep(v, run.m.valuation), step('fact', margin ? 'fee.margin' : paidFor === 'trade' ? 'fee.trade' : 'fee.network', {}), ...more],
        margin,
      });
    } else {
      const { slices, steps } = run.removeNeutral(wallet, fee, txId, timestamp);
      run.neutralEvent({
        kind: 'transfer-fee',
        txIds: [txId],
        timestamp,
        wallet,
        amount: fee,
        explanation: [step('rule', 'neutral.feeNeutral', { amount: fee, wallet }, run.m.networkFee), ...more, ...steps],
        valueEur: v.eur,
        slices,
      });
    }
    return v.eur;
  }

  /**
   * Network fee on the row of coins that arrive without a trade (claiming an airdrop, a reward): the fee coins leave,
   * and what they were worth is part of what the coins received cost.
   */
  ofReceipt(tx: Transaction, received: InternalLot[] = [], explanation: Explanation = []): void {
    const { run } = this;
    if (!tx.fee) return;
    const feeEur = run.feePaid({ ...rowOf(tx), fee: tx.fee, paidFor: 'receipt' });
    if (received.length === 0) return;
    run.lots.addCost(received, feeEur);
    explanation.push(step('rule', 'receipt.feeInCost', { fee: tx.fee, feeEur: feeEur.toString() }, run.m.fees));
    // a source that does not say who took the fee
    if (tx.fee.asset === tx.incoming?.asset) explanation.push(step('advice', 'advice.feeKeptBack', {}));
  }
}
