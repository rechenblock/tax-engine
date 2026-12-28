import { Decimal, type AssetAmount, type Transaction } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { Fees } from './fees.js';
import { eventOf, type Coins, type Law, type Results } from './run.js';

/** A token is replaced by its successor: the lots go on as those of the new one, with their dates and cost. */
export class Migrations {
  constructor(
    private readonly run: Law & Coins & Results,
    private readonly fees: Fees,
  ) {}

  process(tx: Transaction, out: AssetAmount, inn: AssetAmount): void {
    const { run } = this;
    if (out.asset === inn.asset) {
      // Same asset on both sides (e.g. merged transfer inside one wallet): nothing happens but the fee.
      this.fees.ofReceipt(tx);
      return;
    }
    const { slices, steps } = run.removeNeutral(tx.wallet, out, tx.id, tx.timestamp);
    const ratio = new Decimal(inn.amount).dividedBy(new Decimal(out.amount));
    for (const s of slices) run.lots.rebook(s, { asset: inn.asset, wallet: tx.wallet, amount: s.amount.times(ratio) });
    run.neutralEvent({
      ...eventOf(tx),
      kind: 'token-migration',
      amount: inn,
      explanation: [step('rule', 'neutral.migration', { from: out, to: inn, wallet: tx.wallet, lots: slices.length }, run.m.tokenMigration), ...steps],
      slices,
    });
    this.fees.ofReceipt(tx);
  }
}
