import { Decimal, ZERO, berlinDateOf, min, type AssetAmount, type AssetSymbol, type LocalDate, type Transaction, type WalletId } from '../model/index.js';
import { euroPart } from '../model/euros.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import { LoanBook, type OpenShort } from '../lots/loan-book.js';
import type { LotSlice } from '../lots/lot-book.js';
import type { Disposal, LoanRecord, LotMatch } from '../types.js';
import { isPriced, valuationStep } from '../valuation/valuate.js';
import { openShortCost, refreshResult } from './disposal-result.js';
import { amt, type EngineRun } from './run.js';

/**
 * Borrowed assets. Receiving them is no purchase: they enter the wallet as lots of origin "loan".
 * Sold, they are a short sale whose cost is the price of the units that replace them — found when
 * the loan is paid back (or, for a margin trade without a loan in the data, when the position is
 * bought back). Paying back takes, in this order:
 *
 *   1. borrowed units still in the wallet,
 *   2. units that replace borrowed units sold before: those bought after the sale first,
 *   3. own units in exchange for borrowed ones that are in another wallet: date and cost of the
 *      own units continue there.
 *
 * Units beyond the debt are interest: they are disposed of at market value. The debt is that of the wallet that pays,
 * if it has one: interest at one platform does not pay back a loan of another.
 */
export class Loans {
  private readonly book = new LoanBook();

  constructor(private readonly run: EngineRun) {}

  records(): LoanRecord[] {
    return this.book.records();
  }

  received(tx: Transaction): void {
    const { run } = this;
    const inn = tx.incoming!;
    const base = { txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet };
    this.book.borrow({ ...base, date: berlinDateOf(tx.timestamp), asset: inn.asset, amount: inn.amount });
    // The value is only information (a missing one changes no tax amount): the coins are owed, not bought.
    const v = run.manual(tx.id, inn) ?? run.market(inn, tx.timestamp, tx.id);
    if (run.tracked(inn.asset)) run.acquire({ ...base, amount: inn, cost: v.eur, origin: 'loan' });
    run.neutralEvent({
      ...base,
      kind: 'loan-received',
      txIds: [tx.id],
      amount: inn,
      explanation: [
        step('fact', 'loan.received', { amount: inn, wallet: tx.wallet }),
        ...(isPriced(v) ? [valuationStep(v, run.m.valuation)] : []),
        step('rule', 'loan.receivedRule', {}, run.m.loan),
      ],
      valueEur: isPriced(v) ? v.eur : undefined,
    });
    if (tx.fee) run.feePaid(tx.fee, tx.wallet, tx.timestamp, tx.id, 'network');
  }

  repaid(tx: Transaction): void {
    const { run } = this;
    const out = tx.outgoing!;
    const paid = new Decimal(out.amount);
    const debt = this.book.payable(out.asset, tx.wallet, paid);
    if (debt.greaterThan(0)) this.payBack(tx, amt(out.asset, debt));
    const extra = paid.minus(debt);
    if (extra.greaterThan(0) && run.tracked(out.asset)) this.payExtra(tx, amt(out.asset, extra), debt.isZero());
    if (tx.fee) run.feePaid(tx.fee, tx.wallet, tx.timestamp, tx.id, 'network');
  }

  private payBack(tx: Transaction, debt: AssetAmount): void {
    const { run } = this;
    const { wallet, timestamp } = tx;
    const steps: ExplanationStep[] = [];
    const slices: LotSlice[] = [];
    if (run.tracked(debt.asset)) {
      // 1. borrowed units still here
      const borrowed = run.lots.consume(wallet, debt.asset, new Decimal(debt.amount), { only: (l) => l.origin === 'loan' });
      slices.push(...borrowed.slices);
      let open = borrowed.shortfall;
      if (borrowed.slices.length > 0) steps.push(step('fact', 'loan.returnedBorrowed', { amount: amt(debt.asset, new Decimal(debt.amount).minus(open)) }));
      // 2. units that replace sold ones
      for (const short of this.book.openShorts(debt.asset, wallet, false)) {
        if (!open.greaterThan(0)) break;
        const soldAt = short.disposal.timestamp;
        const taken = run.lots.consume(wallet, debt.asset, min(open, short.amount), { rank: (l) => (l.acquiredAt >= soldAt ? 0 : 1) });
        for (const s of taken.slices) {
          const cover = { amount: s.amount, cost: s.cost, lotId: s.lot.id, acquiredIn: s.lot.acquiredIn, acquiredAt: s.lot.acquiredAt, acquiredDate: s.lot.acquiredDate, origin: s.lot.origin, originTxId: s.lot.originTxId };
          this.cover(short, cover);
          steps.push(step('fact', 'loan.replaced', { amount: amt(debt.asset, s.amount), sold: short.disposal.date, cost: s.cost.toString() }, run.m.shortSale));
          slices.push(s);
          open = open.minus(s.amount);
        }
        if (taken.shortfall.greaterThan(0)) break;
      }
      // 3. own units in exchange for borrowed ones elsewhere
      for (const lot of run.lots.find((l) => l.asset === debt.asset && l.origin === 'loan')) {
        if (!open.greaterThan(0)) break;
        const own = run.lots.consume(wallet, debt.asset, min(open, lot.remaining));
        for (const s of own.slices) {
          run.lots.consume(lot.wallet, debt.asset, s.amount, { only: (l) => l.id === lot.id });
          run.lots.rebook(s, { asset: debt.asset, wallet: lot.wallet, amount: s.amount, wraps: s.lot.wraps });
          steps.push(step('fact', 'loan.exchanged', { amount: amt(debt.asset, s.amount), wallet: lot.wallet, acquired: s.lot.acquiredDate }));
          open = open.minus(s.amount);
        }
        slices.push(...own.slices);
        if (own.shortfall.greaterThan(0)) break;
      }
      // what is left: own units for borrowed ones that are gone (given away, lost), or nothing at all
      if (open.greaterThan(0)) {
        const rest = run.removeNeutral(wallet, amt(debt.asset, open), tx.id, timestamp);
        slices.push(...rest.slices);
        steps.push(...rest.steps);
      }
    }
    this.book.repay(debt.asset, wallet, new Decimal(debt.amount), { txId: tx.id, timestamp });
    run.neutralEvent({
      kind: 'loan-repaid',
      txIds: [tx.id],
      timestamp,
      wallet,
      amount: debt,
      explanation: [
        step('fact', 'loan.repaid', { amount: debt, wallet, owed: amt(debt.asset, this.book.owed(debt.asset)) }),
        ...steps,
        step('rule', 'loan.repaidRule', {}, run.m.loan),
      ],
      slices,
    });
  }

  /** More than was borrowed: interest — or, without any loan in the data, a repayment nothing is known about. */
  private payExtra(tx: Transaction, extra: AssetAmount, unknownLoan: boolean): void {
    const { run } = this;
    const out = tx.outgoing!;
    const total = run.manual(tx.id, out);
    const part = new Decimal(extra.amount).dividedBy(out.amount);
    const v = total ? { ...total, amount: extra, eur: total.eur.times(part) } : run.value(extra, tx.timestamp, tx.id, [{ kind: 'proceeds', asset: extra.asset }]);
    run.dispose({
      txId: tx.id,
      timestamp: tx.timestamp,
      wallet: tx.wallet,
      amount: extra,
      kind: 'payment',
      proceeds: v.eur,
      fees: ZERO,
      steps: [valuationStep(v, run.m.valuation), step(unknownLoan ? 'assumption' : 'fact', unknownLoan ? 'loan.unknown' : 'loan.interest', { amount: extra }, run.m.loan)],
    });
    if (unknownLoan) {
      run.issue('unknown-loan', 'warning', [tx.id], tx.timestamp, [
        step('warning', 'issue.unknownLoan', { amount: extra, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }, run.m.loan),
        step('advice', 'advice.unknownLoan', {}),
      ], { wallet: tx.wallet, asset: extra.asset, amount: extra.amount });
    }
  }

  /* -- short sales --------------------------------------------------------- */

  /** Registers the parts of a disposal that sold borrowed units; `implicit`: lent by the exchange for a margin trade. */
  soldShort(disposal: Disposal, match: LotMatch, implicit: boolean): void {
    this.book.addShort({ disposal, match, asset: disposal.asset, wallet: disposal.wallet, amount: new Decimal(match.amount), implicit });
  }

  /** The latest short sale of a margin position still open in a wallet (`isPosition`: not borrowed money). */
  openPosition(wallet: WalletId, isPosition: (asset: AssetSymbol) => boolean): Disposal | undefined {
    return this.book.allShorts().filter((s) => s.implicit && s.wallet === wallet && s.disposal.kind !== 'fee' && isPosition(s.asset)).at(-1)?.disposal;
  }

  /**
   * A margin purchase first replaces units of the same asset sold short in this wallet. Returns
   * what is left of the purchase — the part that really becomes the user's.
   */
  coverByPurchase(p: { txId: string; timestamp: number; wallet: WalletId; amount: AssetAmount; cost: Decimal }): { amount: Decimal; cost: Decimal } {
    const { run } = this;
    const bought = new Decimal(p.amount.amount);
    const date = berlinDateOf(p.timestamp);
    let left = bought;
    const sold: LocalDate[] = [];
    for (const short of this.book.openShorts(p.amount.asset, p.wallet, true)) {
      if (!left.greaterThan(0)) break;
      const amount = min(left, short.amount);
      const cost = euroPart(p.cost, amount, bought);
      sold.push(short.disposal.date);
      this.cover(short, { amount, cost, lotId: run.nextId('S'), acquiredIn: p.wallet, acquiredAt: p.timestamp, acquiredDate: date, origin: 'purchase', originTxId: p.txId });
      left = left.minus(amount);
    }
    const covered = bought.minus(left);
    const coveredCost = euroPart(p.cost, covered, bought);
    if (covered.greaterThan(0)) {
      const amount = amt(p.amount.asset, covered);
      run.neutralEvent({
        kind: 'short-cover',
        txIds: [p.txId],
        timestamp: p.timestamp,
        wallet: p.wallet,
        amount,
        explanation: [step('rule', 'short.cover', { amount, cost: coveredCost.toString(), sold: sold[0]!, sales: new Set(sold).size }, run.m.shortSale)],
        valueEur: coveredCost,
      });
    }
    return { amount: left, cost: p.cost.minus(coveredCost) };
  }

  /** Replaces (a part of) the open match by one with the units that cover it. */
  private cover(
    short: OpenShort,
    by: { amount: Decimal; cost: Decimal } & Pick<LotMatch, 'lotId' | 'acquiredIn' | 'acquiredAt' | 'acquiredDate' | 'origin' | 'originTxId'>,
  ): void {
    const { jurisdiction: j, settings, m } = this.run;
    const { disposal, match } = short;
    const { amount, cost, ...lot } = by;
    const proceeds = euroPart(new Decimal(match.proceedsEur), amount, new Decimal(match.amount));
    const fees = euroPart(new Decimal(match.feesEur), amount, new Decimal(match.amount));
    const after = by.acquiredAt >= disposal.timestamp;
    const asset = disposal.asset;
    // Own units bought before the sale: the seller owned the coins, it was no short sale after all.
    const holding = after
      ? j.assessShortSale({ acquiredDate: by.acquiredDate, asset }, disposal.date, settings)
      : j.assessHolding({ acquiredDate: by.acquiredDate, origin: by.origin, asset }, disposal.date, settings);
    const covered: LotMatch = {
      ...lot,
      asset,
      amount: amount.toString(),
      costEur: cost.toString(),
      proceedsEur: proceeds.toString(),
      feesEur: fees.toString(),
      gainEur: proceeds.minus(cost).minus(fees).toString(),
      daysHeld: holding.daysHeld,
      taxFreeFrom: holding.taxFreeFrom,
      taxable: holding.taxable,
      ...(holding.regime ? { regime: holding.regime } : {}),
      ...(after ? { short: 'covered' as const } : {}),
      holding: holding.explanation,
    };
    const rest = new Decimal(match.amount).minus(amount);
    const at = disposal.matches.indexOf(match);
    if (rest.greaterThan(0)) {
      match.amount = rest.toString();
      match.proceedsEur = new Decimal(match.proceedsEur).minus(proceeds).toString();
      match.feesEur = new Decimal(match.feesEur).minus(fees).toString();
      match.costEur = openShortCost(match).toString();
      disposal.matches.splice(at, 0, covered);
    } else disposal.matches.splice(at, 1, covered);
    this.book.close(short, amount);
    refreshResult(disposal, m, [
      step('fact', after ? 'short.covered' : 'short.coveredByOwn', { amount: amt(asset, amount), acquired: by.acquiredDate, wallet: by.acquiredIn, cost: cost.toString() }, m.shortSale),
    ]);
  }

  /** Borrowed units sold and not replaced when the data ends: the result of the sale is open. */
  finish(): void {
    for (const s of this.book.allShorts()) {
      const { disposal: d } = s;
      this.run.issue('open-short-sale', 'warning', [d.txId], d.timestamp, [
        step('warning', s.implicit ? 'issue.openMarginShort' : 'issue.openShortSale', { amount: amt(s.asset, s.amount), wallet: s.wallet, date: d.date, proceeds: s.match.proceedsEur }, this.run.m.shortSale),
        ...(s.implicit ? [step('advice', 'advice.openMarginShort', {})] : []),
      ], { wallet: s.wallet, asset: s.asset, amount: s.amount.toString() });
    }
  }
}
