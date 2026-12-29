import { berlinDateOf, yearOf, type Decimal, type Transaction } from '../model/index.js';
import { divideEuros } from '../model/euros.js';
import { step, type Explanation } from '../explain/explanation.js';
import type { InternalLot } from '../lots/lot-book.js';
import type { IncomeCategory, IncomeRecord } from '../types.js';
import { isPriced, valuationStep, type Valuation } from '../valuation/valuate.js';
import { accruedParts, type AccruedPart } from './accrued.js';
import type { Fees } from './fees.js';
import { rowOf, type EngineRun, type IncomeInput } from './run.js';

/** Coins that are income when they arrive (rewards, interest, services): recorded at their value, and bought for it. */
export class Income {
  readonly records: IncomeRecord[] = [];

  constructor(
    private readonly run: EngineRun,
    private readonly fees: Fees,
  ) {}

  received(tx: Transaction, category: IncomeCategory, regime?: 'capital'): void {
    const { run } = this;
    const inn = tx.incoming!;
    // a reward claimed after cut-offs of the law
    const cuts = tx.accruedSince !== undefined ? (run.jurisdiction.accrualCuts?.(tx.accruedSince, tx.timestamp) ?? []) : [];
    if (cuts.length > 0) return this.accrued(tx, category, cuts);
    const { lot, explanation } = this.earn({
      ...rowOf(tx),
      amount: inn,
      category,
      regime,
      fact: step('fact', 'income.received', { category, amount: inn, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }),
      valuation: run.manual(tx.id, inn) ?? run.value(inn, tx.timestamp, tx.id, [{ kind: 'income' }]),
    });
    this.fees.ofReceipt(tx, lot ? [lot] : [], explanation);
  }

  /**
   * A reward that grew past cut-offs of the law before it was claimed: the part earned up to each cut-off counts as
   * received then, at its value and by the law of that day, as a lot of its own; the claim takes the rest (`accruedParts`).
   * A value the user entered is what the whole reward was worth, not when it was received: the parts share it.
   */
  private accrued(tx: Transaction, category: IncomeCategory, cuts: number[]): void {
    const { run } = this;
    const inn = tx.incoming!;
    const parts = accruedParts(tx, cuts);
    const entered = run.manual(tx.id, inn);
    const shared = entered && this.shareEntered(entered, tx, parts);
    const lots: InternalLot[] = [];
    let last: Explanation = [];
    for (const [i, part] of parts.entries()) {
      const amount = { asset: inn.asset, amount: part.amount.toString() };
      const [from, to] = [berlinDateOf(part.from), berlinDateOf(part.to)];
      const then = run.jurisdiction.treatment({ ...tx, timestamp: part.to }, run.settings);
      const value = shared?.values[i];
      const { lot, explanation } = this.earn({
        txId: tx.id,
        timestamp: part.to,
        wallet: tx.wallet,
        amount,
        category,
        regime: then.kind === 'income' ? then.regime : undefined,
        fact: step('fact', 'income.accruedPart', { amount, wallet: tx.wallet, from, to }),
        more: [
          step('rule', 'income.accrualCut', { total: inn, since: berlinDateOf(tx.accruedSince!), claimed: berlinDateOf(tx.timestamp), parts: parts.length }, run.m.accrual),
          tx.accruedOn ? step('assumption', 'income.accruedWithStake', { share: part.share.toString(), from, to }) : step('assumption', 'income.accruedEvenly', {}),
        ],
        ...(entered && value
          ? { valuation: { ...entered, eur: value }, valued: [valuationStep(entered, run.m.valuation), step('calculation', 'income.enteredPart', { entered: entered.eur.toString(), amount, value: value.toString(), by: shared.by })] }
          : { valuation: run.value(amount, part.to, tx.id, [{ kind: 'income' }]) }),
      });
      if (lot) lots.push(lot);
      last = explanation;
    }
    this.fees.ofReceipt(tx, lots, last);
  }

  /** An entered value by parts: as the market values them, or as many coins as they are where a price is missing. */
  private shareEntered(entered: Valuation, tx: Transaction, parts: readonly AccruedPart[]): { values: Decimal[]; by: 'market' | 'coins' } {
    const atMarket = parts.map((p) => this.run.market({ asset: tx.incoming!.asset, amount: p.amount.toString() }, p.to, tx.id));
    const by = atMarket.every((v) => isPriced(v) && v.eur.greaterThan(0)) ? 'market' : 'coins';
    return { values: divideEuros(entered.eur, by === 'market' ? atMarket.map((v) => v.eur) : parts.map((p) => p.amount)), by };
  }

  earn({ txId, timestamp, wallet, amount, category, regime, fact, more = [], rule, valuation, valued = [valuationStep(valuation, this.run.m.valuation)] }: IncomeInput): { lot?: InternalLot; explanation: Explanation } {
    const { run } = this;
    const date = berlinDateOf(timestamp);
    const value = valuation.eur.toString();
    // A reward paid in euros is income, but there is nothing to sell later.
    const lot = run.tracked(amount.asset) ? run.acquire({ txId, timestamp, wallet, amount, cost: valuation.eur, origin: 'income' }) : undefined;
    const explanation: Explanation = [
      fact,
      ...more,
      ...valued,
      regime === 'capital'
        ? step('rule', 'income.ruleCapital', { value }, run.m.newHoldings)
        : step('rule', 'income.rule', { value }, rule ?? run.m.incomeOf?.[category] ?? run.m.income),
    ];
    if (lot) explanation.push(step('rule', 'income.newLot', { taxFreeFrom: run.jurisdiction.taxFreeFrom(lot, run.settings), value }, run.m.incomeAcquisition));
    const outside = run.jurisdiction.outsideLiability?.(date, run.settings);
    if (outside) explanation.push(outside);
    this.records.push({
      id: run.nextId('R'),
      txId,
      timestamp,
      date,
      taxYear: yearOf(date),
      wallet,
      asset: amount.asset,
      amount: amount.amount,
      category,
      valueEur: value,
      ...(regime ? { regime } : {}),
      ...(outside ? { outsideLiability: true as const } : {}),
      explanation,
    });
    return { ...(lot ? { lot } : {}), explanation };
  }

  /** Interest on euros or dollars is no business of this calculation, but the user must know that it is missing. */
  moneyInterest(tx: Transaction): void {
    const { run } = this;
    const inn = tx.incoming!;
    const v = run.manual(tx.id, inn) ?? run.value(inn, tx.timestamp, tx.id, []);
    const lot = run.tracked(inn.asset) ? run.acquire({ ...rowOf(tx), amount: inn, cost: v.eur, origin: 'non-taxable-in' }) : undefined;
    this.fees.ofReceipt(tx, lot ? [lot] : []);
    if (run.confirmed(tx.id, 'money-interest')) return;
    run.issue('money-interest', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.moneyInterest', { amount: inn, value: v.eur.toString(), wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }, run.m.moneyInterest),
      step('advice', 'advice.moneyInterest', {}),
    ], { wallet: tx.wallet, asset: inn.asset, amount: inn.amount });
  }
}
