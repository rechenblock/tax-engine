import { Decimal, ZERO, berlinDateOf, isFiat, isNft, sum, yearOf, type AssetSymbol, type LocalDate } from '../model/index.js';
import { divideEuros } from '../model/euros.js';
import { step, type Explanation, type ExplanationStep } from '../explain/explanation.js';
import type { LotSlice } from '../lots/lot-book.js';
import { onlyRounding } from '../prepare/transfers.js';
import type { Disposal, LotMatch } from '../types.js';
import { openShortCost, resultOf } from './disposal-result.js';
import type { Loans } from './loans.js';
import type { Outflows } from './outflows.js';
import { amt, type Coins, type DisposalInput, type Law, type Questions, type Results } from './run.js';
import type { Arrivals } from './shortfall.js';
import type { EuroValues } from './values.js';

/** Coins are sold, swapped, paid with or lost: the lots that leave, what each of them cost, and the gain of each part. */
export class Disposals {
  readonly records: Disposal[] = [];

  constructor(
    private readonly run: Law & Questions & Pick<Coins, 'lots'> & Pick<Results, 'nextId'>,
    private readonly values: Pick<EuroValues, 'isUnknown'>,
    private readonly outflows: Outflows,
    private readonly arrivals: Arrivals,
    private readonly loans: Loans,
  ) {}

  dispose(p: DisposalInput): Disposal {
    const { run } = this;
    const date = berlinDateOf(p.timestamp);
    const qty = new Decimal(p.amount.amount);
    const asset = p.amount.asset;
    const { slices, shortfall: lacking, steps: source } = p.position
      ? { slices: [this.unboughtSlice(p, qty, p.position.cost, 'position')], shortfall: ZERO, steps: [] }
      : this.outflows.take(p.wallet, asset, qty, p.txId, { select: p.select, pledgedFirst: p.kind === 'liquidation' && !p.margin });
    const explanation: Explanation = [];

    const whatKey = ({ sale: 'disposal.sale', swap: 'disposal.swap', payment: 'disposal.payment', fee: 'disposal.fee', settlement: 'disposal.settlement', liquidation: 'disposal.liquidation', lost: 'disposal.lost', position: 'disposal.position' } as const)[p.kind];
    explanation.push(step('fact', whatKey, { amount: p.amount, wallet: p.wallet, date, received: p.counter ?? null }));
    explanation.push(...p.steps);
    explanation.push(
      p.kind === 'swap'
        ? step('rule', 'disposal.swapRule', { received: p.counter ?? null }, run.m.swap)
        : p.kind === 'fee'
          ? step('rule', 'disposal.feeRule', {}, run.m.networkFee)
          : p.kind === 'settlement'
            ? step('rule', 'disposal.settlementRule', {}, run.m.derivativeSettlement)
            : p.kind === 'liquidation'
              ? step('rule', 'disposal.liquidationRule', {}, run.m.liquidation)
              : p.kind === 'lost'
                ? step('assumption', 'disposal.lostRule', {}, run.m.lost)
                : p.kind === 'position'
                  ? step('rule', 'prediction.asSale', {}, run.m.prediction)
                  : step('rule', 'disposal.saleRule', {}, run.m.disposal),
    );
    const paidLater =
      p.receivedAt !== undefined && p.counter ? run.jurisdiction.yearOfReceipt?.({ sold: date, received: berlinDateOf(p.receivedAt), proceeds: p.counter }, run.settings) : undefined;
    if (paidLater) explanation.push(paidLater.explanation);
    if (p.margin && p.kind !== 'fee') explanation.push(step('rule', 'margin.rule', {}, run.m.margin));
    if (p.fees.greaterThan(0)) explanation.push(step('calculation', 'disposal.fees', { fees: p.fees.toString() }, run.m.fees));
    explanation.push(...source);

    // Money nobody knows the rate of when it came: a cost of 0 € would make all of it a gain.
    const noRate = (s: LotSlice) => isFiat(asset) && this.values.isUnknown(s.lot.originTxId, asset);
    const parts: LotSlice[] = slices.map((s) => (noRate(s) ? { ...s, cost: p.proceeds.times(s.amount).dividedBy(qty) } : s));
    const unrated = sum(slices.filter(noRate).map((s) => s.amount));
    if (unrated.greaterThan(0)) explanation.push(step('assumption', 'disposal.noRate', { amount: amt(asset, unrated) }, run.m.foreignCurrency));
    // A difference of rounding belongs to the last coins sold; with none there at all it stays an assumption, but no error.
    const rounding = lacking.greaterThan(0) && onlyRounding(lacking, p.proceeds.times(lacking).dividedBy(qty));
    const last = rounding ? parts.pop() : undefined;
    const shortfall = last ? ZERO : lacking;
    if (last) {
      parts.push({ ...last, amount: last.amount.plus(lacking) });
      explanation.push(step('fact', 'disposal.heldLess', { amount: amt(asset, lacking), wallet: p.wallet }, run.m.missingHistory));
    }
    // Margin: what the wallet does not have was lent by the exchange. Otherwise its purchase is missing:
    // crypto counts as bought today for 0 € (conservative), fiat without a gain.
    const lent = p.margin === true && shortfall.greaterThan(0);
    const outside = !lent && shortfall.greaterThan(0);
    // Money the user says was theirs, from outside the accounts in the data: nothing is missing.
    const own = outside && isFiat(asset) && run.confirmed(p.txId, 'own-money');
    const missing = outside && !own;
    if (shortfall.greaterThan(0)) {
      const cost = outside && isFiat(asset) ? p.proceeds.times(shortfall).dividedBy(qty) : ZERO;
      parts.push(this.unboughtSlice(p, shortfall, cost, lent ? 'loan' : own ? 'own-money' : 'missing-history'));
    }
    if (own) {
      explanation.push(
        step('assumption', 'disposal.ownMoney', { amount: amt(asset, shortfall), wallet: p.wallet }, run.m.foreignCurrency),
        step('fact', 'issue.confirmed', { what: 'own-money' }),
      );
    }
    if (missing) {
      const fiat = isFiat(asset);
      const later = fiat ? { steps: [] } : this.arrivals.after(p.wallet, asset, p.timestamp, shortfall);
      explanation.push(
        ...later.steps,
        step('assumption', fiat ? 'disposal.missingHistoryFiat' : 'disposal.missingHistory', { amount: amt(asset, shortfall), wallet: p.wallet }, run.m.missingHistory),
      );
      run.issue('missing-history', rounding ? 'info' : fiat ? 'warning' : 'error', [p.txId], p.timestamp, [
        step('warning', 'issue.missingHistory', { amount: amt(asset, shortfall), wallet: p.wallet, date, ...(p.kind === 'fee' ? { fee: true } : {}) }, run.m.missingHistory),
        ...later.steps,
        step('assumption', fiat ? 'issue.assumedNoCurrencyGain' : 'issue.assumedZeroCost', {}, run.m.missingHistory),
      ], { wallet: p.wallet, asset, amount: shortfall.toString(), ...(later.laterArrival ? { laterArrival: later.laterArrival } : {}) });
    }

    const amounts = parts.map((s) => s.amount);
    const [proceeds, fees] = [divideEuros(p.proceeds, amounts), divideEuros(p.fees, amounts)];
    const matches = parts.map((s, i) => this.match(p, date, s, proceeds[i]!, fees[i]!));
    const borrowed = matches.filter((x) => x.short === 'open');
    if (borrowed.length > 0) {
      const amount = amt(asset, borrowed.reduce((acc, x) => acc.plus(x.amount), ZERO));
      explanation.push(step('rule', 'short.sold', { amount, wallet: p.wallet, lender: lent ? 'exchange' : 'loan' }, run.m.shortSale));
    }
    if (isNft(asset)) explanation.push(step('rule', 'disposal.nft', { asset }, run.m.nft));
    else if (!p.position && slices.length > 1 && run.lots.isPoolShare(asset)) explanation.push(step('rule', 'disposal.poolShare', { asset }, run.m.liquidityPool));
    else if (!p.position && slices.length > 0 && matches.some((x) => !x.short)) {
      explanation.push(
        step('rule', 'disposal.fifo', {
          lots: slices.length,
          wallet: run.settings.costBasisScope === 'per-wallet' ? p.wallet : null,
        }, run.m.costBasisOrder),
      );
    }

    explanation.push(...this.forkedCostSteps(asset, slices));

    const { result, steps } = resultOf(p.proceeds, p.fees, matches, run.m);
    explanation.push(...steps);
    const disposal: Disposal = {
      id: run.nextId('D'),
      txId: p.txId,
      timestamp: p.timestamp,
      date,
      taxYear: paidLater?.taxYear ?? yearOf(date),
      ...(paidLater ? { receivedOn: berlinDateOf(p.receivedAt!) } : {}),
      wallet: p.wallet,
      asset,
      amount: p.amount.amount,
      kind: p.kind,
      ...(p.counter ? { counterAsset: p.counter.asset, counterAmount: p.counter.amount } : {}),
      proceedsEur: p.proceeds.toString(),
      feesEur: p.fees.toString(),
      ...result,
      matches,
      hasMissingHistory: missing,
      ...(run.jurisdiction.outsideLiability?.(date, run.settings) ? { outsideLiability: true as const } : {}),
      explanation,
    };
    this.records.push(disposal);
    for (const x of borrowed) this.loans.soldShort(disposal, x, lent && x.originTxId === p.txId);
    return disposal;
  }

  /** Coins that cost less than when they were bought, because a hard fork took part of the cost: each fork named once. */
  private forkedCostSteps(asset: AssetSymbol, slices: readonly LotSlice[]): ExplanationStep[] {
    const { run } = this;
    const forks = new Map(slices.flatMap((s) => s.lot.splits ?? []).map((f) => [`${f.asset} ${f.date}`, f]));
    return [...forks.values()].map((f) => step('fact', 'disposal.forkedCost', { asset, coin: f.asset, date: f.date, share: f.share.toString() }, run.m.hardFork));
  }

  /** One lot's part of a disposal, with its part of the proceeds and fees. */
  private match(p: DisposalInput, date: LocalDate, s: LotSlice, proceeds: Decimal, fees: Decimal): LotMatch {
    const { run } = this;
    const asset = p.amount.asset;
    const base = {
      lotId: s.lot.id,
      asset,
      amount: s.amount.toString(),
      acquiredIn: s.lot.acquiredIn,
      acquiredAt: s.lot.acquiredAt,
      acquiredDate: s.lot.acquiredDate,
      origin: s.lot.origin,
      originTxId: s.lot.originTxId,
      proceedsEur: proceeds.toString(),
      feesEur: fees.toString(),
    };
    if (s.lot.origin === 'loan') {
      // Borrowed units: what they cost is known when they are replaced (see mechanics/loans.ts).
      const holding = run.jurisdiction.assessShortSale({ acquiredDate: date, asset }, date, run.settings);
      return {
        ...base,
        costEur: openShortCost(base).toString(),
        gainEur: '0',
        daysHeld: 0,
        taxFreeFrom: null,
        taxable: holding.taxable,
        ...(holding.regime ? { regime: holding.regime } : {}),
        short: 'open',
        holding: step('assumption', 'holding.shortOpen', { sold: date }, run.m.shortSale),
      };
    }
    const holding = run.jurisdiction.assessHolding({ acquiredDate: s.lot.acquiredDate, origin: s.lot.origin, asset }, date, run.settings);
    return {
      ...base,
      costEur: s.cost.toString(),
      gainEur: proceeds.minus(s.cost).minus(fees).toString(),
      daysHeld: holding.daysHeld,
      taxFreeFrom: holding.taxFreeFrom,
      taxable: holding.taxable,
      ...(holding.regime ? { regime: holding.regime } : {}),
      holding: holding.explanation,
    };
  }

  /** Units sold without a lot: their purchase is missing in the data, an exchange lent them, or it was money from outside the data. */
  private unboughtSlice(p: DisposalInput, amount: Decimal, cost: Decimal, origin: 'missing-history' | 'own-money' | 'loan' | 'position'): LotSlice {
    const { run } = this;
    return {
      amount,
      cost,
      outflow: { timestamp: p.timestamp, txId: p.txId, amount },
      lot: {
        id: run.nextId('M'),
        asset: p.amount.asset,
        wallet: p.wallet,
        acquiredIn: p.wallet,
        acquiredAt: p.timestamp,
        acquiredDate: berlinDateOf(p.timestamp),
        originalAmount: amount,
        remaining: ZERO,
        remainingCost: ZERO,
        origin,
        originTxId: p.txId,
        seq: 0,
        amount,
        cost,
        fees: ZERO,
        since: p.timestamp,
        sinceTxId: p.txId,
        outflows: [],
        costMoves: [],
      },
    };
  }
}
