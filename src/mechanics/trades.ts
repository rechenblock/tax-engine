import { BASE_CURRENCY, Decimal, ZERO, berlinDateOf, hasReferenceRate, isFiat, isManualEntry, isNft, type AssetAmount, type Transaction, type WalletId } from '../model/index.js';
import { step, type Explanation, type ExplanationStep } from '../explain/explanation.js';
import type { ExchangeSide, Treatment } from '../jurisdictions/types.js';
import type { PriceUse } from '../types.js';
import { isPriced, valuationStep, type Valuation } from '../valuation/valuate.js';
import type { Departures } from './departures.js';
import type { Loans } from './loans.js';
import { isQuote, type MarginCosts } from './margin.js';
import type { Outflows } from './outflows.js';
import { amt, feeAtPriceOf, feeOnArrival, type EngineRun } from './run.js';
import { unusualSwapPrices } from './swap-prices.js';
import type { EuroValues } from './values.js';

/** One trade as the engine calculates it: from one row, or from two linked by hand. */
interface TradeInput {
  txIds: string[];
  primaryId: string;
  timestamp: number;
  out: AssetAmount;
  outWallet: WalletId;
  inn: AssetAmount;
  inWallet: WalletId;
  /** When it came, if later than the asset given left (`timestamp`). */
  receivedAt?: number;
  /** One, or two when the trade was linked by hand from two rows; each leaves the wallet of its row. */
  fees: { amount: AssetAmount; wallet: WalletId }[];
  margin: boolean;
  /** A forced liquidation: the coins given are sold, or leave without a sale. */
  forced?: 'disposal' | 'neutral';
  /** Entered by hand: its prices were looked at before (`flagUnusualManualPrices`). */
  byHand?: boolean;
  /** Steps that come before the valuation (how the trade was put together). */
  steps?: ExplanationStep[];
}

/** Which sides are followed with lots: something is sold, something is bought. */
interface Sides {
  sold: boolean;
  bought: boolean;
}

/** What the two sides count with; the same object where one value counts for both. */
interface Worth {
  /** What the asset given was sold for. */
  proceeds: Valuation;
  /** What the asset received cost. */
  cost: Valuation;
  steps: ExplanationStep[];
}

/** The fees of a trade, and what they change about its amounts. */
interface TradeFees {
  /** Units that leave: those given, and a fee paid in the same coin. */
  given: Decimal;
  /** … and what those of the fee are worth: they are sold with the others. */
  givenEur: Decimal;
  /** Units that arrive, less a fee taken from them. */
  received: Decimal;
  /** … and what those of the fee are worth. */
  receivedEur: Decimal;
  /** All fees. */
  eur: Decimal;
  /** They reduce the gain of the sale; else they are part of what the asset received cost. */
  ofSale: boolean;
  steps: ExplanationStep[];
}

/** One asset is given for another: a purchase, a sale, or both at once. */
export class Trades {
  constructor(
    private readonly run: EngineRun,
    private readonly values: EuroValues,
    private readonly outflows: Outflows,
    private readonly departures: Departures,
    private readonly loans: Loans,
    private readonly margin: MarginCosts,
  ) {}

  /** One row that says what was given and what was received. `how` comes from the jurisdiction. */
  row(tx: Transaction, how: Pick<Extract<Treatment, { kind: 'trade' }>, 'margin' | 'forced'> = {}): void {
    const { outgoing: out, incoming: inn, wallet, timestamp } = tx;
    if (!out || !inn) {
      this.run.issue('unsupported-transaction', 'error', [tx.id], timestamp, [
        step('warning', 'issue.incompleteTrade', { wallet, date: berlinDateOf(timestamp) }),
      ]);
      return;
    }
    this.trade({
      txIds: [tx.id],
      primaryId: tx.id,
      timestamp,
      out,
      outWallet: wallet,
      inn,
      inWallet: wallet,
      fees: feesOn(tx),
      // A liquidation closes what was traded on margin in the same wallet: its interest belongs to this sale.
      margin: how.margin === true || (how.forced !== undefined && this.margin.trades(wallet)),
      ...(how.forced ? { forced: how.forced } : {}),
      byHand: isManualEntry(tx) && tx.label === 'trade',
    });
  }

  /** Two rows the user linked: what left one wallet paid for what arrived in another. */
  linked(gave: Transaction, got: Transaction, timestamp: number): void {
    const sides = { out: gave.outgoing!, outWallet: gave.wallet, inn: got.incoming!, inWallet: got.wallet };
    const [given, received] = [berlinDateOf(gave.timestamp), berlinDateOf(got.timestamp)];
    this.trade({
      ...sides,
      steps: given === received ? [] : [step('assumption', 'trade.linkedAcrossDays', { ...sides, given, received })],
      txIds: [gave.id, got.id],
      primaryId: gave.id,
      timestamp,
      ...(got.timestamp > timestamp ? { receivedAt: got.timestamp } : {}),
      fees: [...feesOn(gave), ...feesOn(got)],
      margin: false,
    });
  }

  private trade(p: TradeInput): void {
    const sides: Sides = { sold: this.run.tracked(p.out.asset), bought: this.run.tracked(p.inn.asset) };
    if (!sides.sold && !sides.bought) return this.moneyForMoney(p);
    if (p.out.asset === p.inn.asset && !p.margin && !p.forced) return this.sameCoin(p);
    const worth = this.worthOf(p, sides);
    const fees = this.feesOf(p, sides, worth);
    if (sides.sold) this.give(p, worth, fees);
    if (sides.bought) this.receive(p, sides, worth, fees);
  }

  /** Money for money that is not followed: only coins paid as the fee are sold all the same. */
  private moneyForMoney({ out, inn, txIds, primaryId, timestamp, fees, margin }: TradeInput): void {
    const { run } = this;
    if (out.asset !== inn.asset && !run.confirmed(primaryId, 'foreign-currency')) {
      run.issue('foreign-currency', 'info', txIds, timestamp, [
        step('fact', 'issue.fiatExchange', { out, inn }, run.m.foreignCurrency),
      ]);
    }
    for (const { amount, wallet } of fees) if (run.tracked(amount.asset)) run.feePaid({ txId: primaryId, timestamp, wallet, fee: amount, paidFor: 'trade', margin });
  }

  /* What both sides are worth ------------------------------------------------ */

  /** The value the user gave, else the side paid in money (euros are exact), else market prices. */
  private worthOf(p: TradeInput, sides: Sides): Worth {
    const { run } = this;
    const { out, inn } = p;
    const manual = run.manual(p.primaryId, out);
    const money = this.moneySide(p);
    const exact = manual ?? money;
    const { proceeds, cost, looked } = exact
      ? { proceeds: exact, cost: exact, looked: p.byHand && !manual && run.confirmed(p.primaryId, 'unusual-trade-price') ? [bothPricesRight()] : [] }
      : this.atMarket(p, sides);
    const steps: ExplanationStep[] = [
      ...(p.steps ?? []),
      valuationStep(proceeds, run.m.valuation),
      ...(cost !== proceeds ? [valuationStep(cost, run.m.valuation)] : []),
      ...looked,
      ...(p.forced && !exact ? [step('rule', 'liquidation.price', {}, run.m.liquidation)] : []),
      ...(!manual && (isNft(out.asset) || isNft(inn.asset)) ? [step('rule', 'trade.nft', { asset: isNft(inn.asset) ? inn.asset : out.asset }, run.m.nft)] : []),
    ];
    return { proceeds, cost, steps };
  }

  private moneySide({ out, inn, primaryId, timestamp }: TradeInput): Valuation | undefined {
    const { run } = this;
    const euros = [out, inn].find((a) => a.asset === BASE_CURRENCY);
    if (euros) return { ...run.market(euros, timestamp, primaryId), method: 'trade-eur-leg' };
    const money = [out, inn].filter((a) => isFiat(a.asset));
    const priced = money.map((a) => run.market(a, timestamp, primaryId)).find(isPriced);
    // no rate is published of it: the other side says what it was worth (atMarket)
    if (!priced && money.some((a) => !hasReferenceRate(a.asset))) return undefined;
    // all are looked at: a missing rate that could be there is asked about
    const looked = money.filter((a) => !priced || hasReferenceRate(a.asset)).map((a) => run.value(a, timestamp, primaryId));
    return priced ?? looked[0];
  }

  /** No side is money, or none whose rate is known: whose market value counts for which side is a question of law (`exchangeValues`). */
  private atMarket(p: TradeInput, sides: Sides): { proceeds: Valuation; cost: Valuation; looked: ExplanationStep[] } {
    const { run } = this;
    const { out, inn, timestamp, primaryId } = p;
    const inMarket = run.market(inn, timestamp, primaryId);
    const outMarket = run.market(out, timestamp, primaryId);
    const valueOf = (side: ExchangeSide) => {
      const [value, other] = side === 'given' ? [outMarket, inMarket] : [inMarket, outMarket];
      return isPriced(value) ? value : other;
    };
    const counts = run.jurisdiction.exchangeValues(p.forced ? { settledIn: isQuote(out.asset) && !isQuote(inn.asset) ? 'given' : 'received' } : {});
    const proceeds = valueOf(counts.proceeds);
    const cost = valueOf(counts.cost);
    if (!isPriced(proceeds)) run.value(isFiat(inn.asset) ? out : inn, timestamp, primaryId); // records the missing-price issue
    const money = [out, inn].find((a) => isFiat(a.asset));
    if (money) return { proceeds, cost, looked: isPriced(proceeds) ? [step('assumption', 'trade.noRate', { money: money.asset }, run.m.foreignCurrency)] : [] };
    for (const v of new Set([proceeds, cost])) {
      const uses: PriceUse[] = [];
      if (v === proceeds && sides.sold) uses.push({ kind: 'proceeds', asset: out.asset });
      if (v === cost && sides.bought) uses.push({ kind: 'cost', asset: inn.asset });
      this.values.doubt(v, primaryId, timestamp, uses);
    }

    if (p.byHand && run.confirmed(primaryId, 'unusual-trade-price')) return { proceeds, cost, looked: [bothPricesRight()] };
    // two exchanges that disagree about one of the coins are asked about first: the answer may settle this, too
    if (p.byHand || p.forced || [out, inn].some((a) => this.values.isDoubted(primaryId, a.asset))) return { proceeds, cost, looked: [] };
    const unusual = unusualSwapPrices(run, { txIds: p.txIds, timestamp, wallet: p.outWallet, out: outMarket, inn: inMarket });
    if (!unusual) return { proceeds, cost, looked: [] };
    if ('confirmed' in unusual) return { proceeds, cost, looked: [bothPricesRight()] };
    // the other side has no market price that can be trusted: valued by the first, like a side without any
    return unusual.counted ? { proceeds: unusual.counted, cost: unusual.counted, looked: [unusual.assumed] } : { proceeds, cost, looked: [] };
  }

  /* Fees ---------------------------------------------------------------------- */

  /**
   * The coin of the fee decides how it is paid: same asset as given → part of what was given; same asset as received →
   * fewer units received; euros or a third asset → valued separately. Who bears it is a question of law where something
   * is sold and something bought (`tradeFee`).
   */
  private feesOf(p: TradeInput, sides: Sides, worth: Worth): TradeFees {
    const { run } = this;
    const { out, inn } = p;
    const row = { txId: p.primaryId, timestamp: p.timestamp, paidFor: 'trade' as const, margin: p.margin };
    const all: TradeFees = { given: new Decimal(out.amount), givenEur: ZERO, received: new Decimal(inn.amount), receivedEur: ZERO, eur: ZERO, ofSale: sides.sold, steps: [] };
    for (const { amount: fee, wallet } of p.fees) {
      const units = new Decimal(fee.amount);
      let eur: Decimal;
      if (fee.asset === out.asset && sides.sold && wallet === p.outWallet) {
        all.given = all.given.plus(units);
        eur = feeAtPriceOf({ eur: worth.proceeds.eur, amount: out.amount }, fee, () => run.value(fee, p.timestamp, p.primaryId));
        all.givenEur = all.givenEur.plus(eur);
        all.steps.push(step('fact', 'trade.feeInGivenAsset', { fee, feeEur: eur.toString() }, run.m.fees));
      } else if (fee.asset === inn.asset && sides.bought && wallet === p.inWallet) {
        const { taken, left, rest } = feeOnArrival(all.received, units);
        all.received = left;
        eur = taken.isZero() ? ZERO : worth.cost.eur.times(taken).dividedBy(new Decimal(inn.amount));
        all.receivedEur = all.receivedEur.plus(eur);
        if (taken.greaterThan(0)) all.steps.push(step('fact', 'trade.feeInReceivedAsset', { fee: amt(fee.asset, taken), feeEur: eur.toString() }, run.m.fees));
        if (rest.greaterThan(0)) {
          const beyond = amt(fee.asset, rest);
          const note = step('fact', 'fee.beyondArrival', { fee, arrived: inn, rest: beyond }, run.m.fees);
          const restEur = run.feePaid({ ...row, wallet, fee: beyond, more: [note] });
          eur = eur.plus(restEur);
          all.steps.push(note, step('fact', 'trade.feeSeparate', { fee: beyond, feeEur: restEur.toString() }, run.m.fees));
        }
      } else {
        eur = run.feePaid({ ...row, wallet, fee });
        all.steps.push(step('fact', 'trade.feeSeparate', { fee, feeEur: eur.toString() }, run.m.fees));
      }
      all.eur = all.eur.plus(eur);
    }

    if (p.fees.length > 0 && sides.sold && sides.bought) {
      const { side, rule } = run.jurisdiction.tradeFee({ given: out.asset, received: inn.asset }, run.settings);
      all.ofSale = side === 'sale';
      all.steps.push(step('rule', all.ofSale ? 'trade.feeOfSale' : 'trade.feeOfPurchase', { asset: all.ofSale ? out.asset : inn.asset }, rule));
    }
    return all;
  }

  /* What leaves and what arrives ------------------------------------------------ */

  private give(p: TradeInput, worth: Worth, fees: TradeFees): void {
    const { inn, timestamp, primaryId, outWallet } = p;
    const amount = amt(p.out.asset, fees.given);
    if (p.forced === 'neutral') return this.departures.liquidated(primaryId, timestamp, outWallet, amount, inn);
    const disposal = this.run.dispose({
      txId: primaryId,
      timestamp,
      wallet: outWallet,
      amount,
      kind: p.forced ? 'liquidation' : isFiat(inn.asset) ? 'sale' : 'swap',
      proceeds: worth.proceeds.eur.plus(fees.givenEur),
      fees: fees.ofSale ? fees.eur : ZERO,
      counter: inn,
      receivedAt: p.receivedAt,
      steps: [...worth.steps, ...fees.steps],
      margin: p.margin,
    });
    if (p.margin) this.margin.sold(disposal);
  }

  private receive(p: TradeInput, sides: Sides, worth: Worth, fees: TradeFees): void {
    const { run } = this;
    const { out, inn, timestamp, primaryId } = p;
    const paid = worth.cost.eur;
    if (fees.received.isZero() && !sides.sold) {
      // Bought with money and gone at once: no lot and no sale would tell where the money went.
      const nothing = step('fact', 'trade.nothingLeft', { amount: inn, spent: paid.toString() }, run.m.fees);
      run.neutralEvent({ kind: 'transfer-fee', txIds: p.txIds, timestamp, wallet: p.inWallet, amount: amt(inn.asset, ZERO), explanation: [...worth.steps, ...fees.steps, nothing], valueEur: paid });
    }
    if (!fees.received.greaterThan(0)) return;
    // Fewer units arrived: they cost all that was given, or their share of it if the rest is a selling cost.
    // A fee paid beside them adds to their cost, unless it is a selling cost.
    const beside = fees.ofSale ? ZERO : fees.eur.minus(fees.receivedEur);
    const cost = fees.ofSale ? paid.times(fees.received).dividedBy(new Decimal(inn.amount)) : paid.plus(beside);
    const purchase = { txId: primaryId, timestamp, wallet: p.inWallet, amount: amt(inn.asset, fees.received), cost, fees: beside, origin: isFiat(out.asset) ? ('purchase' as const) : ('swap' as const) };
    if (!p.margin) {
      run.acquire(purchase);
      return;
    }
    const own = this.loans.coverByPurchase(purchase);
    if (own.amount.greaterThan(0)) this.margin.boughtLot(run.acquire({ ...purchase, amount: amt(inn.asset, own.amount), cost: own.cost, fees: beside.times(own.amount).dividedBy(fees.received) }));
  }

  /**
   * The same coin on both sides: an internal move recorded as a trade. No sale (nothing goes to somebody else or into
   * another coin); what is missing afterwards is the fee, what is more has an unknown source. Asked about.
   */
  private sameCoin(p: TradeInput): void {
    const { run } = this;
    const { out, inn, timestamp, primaryId } = p;
    const difference = new Decimal(out.amount).minus(inn.amount);
    const moved = amt(out.asset, Decimal.min(new Decimal(out.amount), new Decimal(inn.amount)));
    const seen = (kind: 'fact' | 'warning') => [...(p.steps ?? []), step(kind, 'issue.sameCoinTrade', { out, inn, wallet: p.outWallet, date: berlinDateOf(timestamp) })];
    const explanation: Explanation = [step('rule', 'sameCoin.noSale', {}, run.m.swap)];
    const lots = p.outWallet === p.inWallet ? undefined : run.lots.move(p.outWallet, p.inWallet, out.asset, new Decimal(moved.amount));
    if (lots?.shortfall.greaterThan(0)) explanation.push(this.outflows.movedMoreThanHeld(p.txIds, p.outWallet, amt(out.asset, lots.shortfall), timestamp));
    if (difference.greaterThan(0)) {
      const less = step('fact', 'sameCoin.less', { amount: amt(out.asset, difference) });
      explanation.push(less);
      run.feePaid({ txId: primaryId, timestamp, wallet: p.outWallet, fee: amt(out.asset, difference), paidFor: 'trade', more: [less] });
    } else if (difference.lessThan(0)) {
      const more = amt(out.asset, difference.negated());
      const v = run.value(more, timestamp, primaryId, [{ kind: 'cost', asset: more.asset }]);
      run.acquire({ txId: primaryId, timestamp, wallet: p.inWallet, amount: more, cost: v.eur, origin: 'deposit-unknown' });
      explanation.push(step('assumption', 'sameCoin.more', { amount: more, value: v.eur.toString() }, run.m.unknownDeposit));
    }
    for (const { amount, wallet } of p.fees) run.feePaid({ txId: primaryId, timestamp, wallet, fee: amount, paidFor: 'trade' });
    const confirmed = run.confirmed(primaryId, 'same-coin-trade');
    if (confirmed) explanation.push(step('fact', 'issue.confirmed', { what: 'same-coin-trade' }));
    run.neutralEvent({ kind: 'transfer', txIds: p.txIds, timestamp, wallet: p.outWallet, toWallet: p.inWallet, amount: moved, explanation: [...seen('fact'), ...explanation], ...(lots ? { slices: lots.slices } : {}) });
    if (confirmed) return;
    run.issue('same-coin-trade', 'warning', p.txIds, timestamp, [...seen('warning'), ...explanation, step('advice', 'advice.sameCoinTrade', {})], { wallet: p.outWallet, asset: out.asset, amount: out.amount });
  }
}

const feesOn = (tx: Transaction): TradeInput['fees'] => (tx.fee ? [{ amount: tx.fee, wallet: tx.wallet }] : []);

/** The user says that the two sides are right although they are worth very different amounts. */
const bothPricesRight = () => step('fact', 'issue.confirmed', { what: 'unusual-trade-price' });
