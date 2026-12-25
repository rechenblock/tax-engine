import { Decimal, type AssetAmount, type Transaction } from '../../src/model/index.js';

/*
 * Test-only: the tax of a history calculated a second time, as simply as the rules allow — one queue of purchases per
 * wallet and coin, oldest first. Written from docs/rules-de.md, not from the engine, and sharing no code with it:
 * where both give the same figure, a mistake would have to be made twice. No explanations, no issues, no settings but
 * the scope of the queue; it knows only what random-history.ts generates.
 */

export interface ReferenceSale {
  /** Gain (+) or loss (−) of the coins held for a year or less. */
  taxable: Decimal;
  /** … of those held longer. */
  taxFree: Decimal;
}

export interface ReferenceYear extends ReferenceSale {
  /** Rewards at their value on the day they came in (§ 22 Nr. 3). */
  income: Decimal;
}

export interface Reference {
  /** By transaction: everything it sold, coins paid as a fee included. */
  sales: Map<string, ReferenceSale>;
  years: Map<number, ReferenceYear>;
  /** What is left, by "wallet|coin" (one pool for all wallets: "|coin"). */
  held: Map<string, Lot[]>;
}

interface Lot {
  bought: number;
  amount: Decimal;
  cost: Decimal;
}

const NONE = new Decimal(0);

export function referenceCalculation(transactions: Transaction[], price: (coin: string, at: number) => Decimal, onePool: boolean): Reference {
  const sales: Reference['sales'] = new Map();
  const years: Reference['years'] = new Map();
  const held: Reference['held'] = new Map();
  const queueOf = (wallet: string, coin: string) => {
    const key = `${onePool ? '' : wallet}|${coin}`;
    if (!held.has(key)) held.set(key, []);
    return held.get(key)!;
  };
  const yearOf = (at: number) => {
    const year = berlinDay(at)[0];
    if (!years.has(year)) years.set(year, { taxable: NONE, taxFree: NONE, income: NONE });
    return years.get(year)!;
  };

  /** Coins come in; the queue stays in the order they were bought in, wherever they were meanwhile. */
  const put = (wallet: string, coin: string, lot: Lot) => {
    const queue = queueOf(wallet, coin);
    queue.push(lot);
    queue.sort((a, b) => a.bought - b.bought);
  };
  /** Coins go out, the oldest first; fewer than asked for where no purchase of them is known. */
  const take = (wallet: string, coin: string, amount: Decimal): Lot[] => {
    const queue = queueOf(wallet, coin);
    const taken: Lot[] = [];
    let missing = amount;
    while (missing.greaterThan(0) && queue.length > 0) {
      const lot = queue[0]!;
      const part = Decimal.min(lot.amount, missing);
      const cost = lot.cost.times(part).dividedBy(lot.amount);
      taken.push({ bought: lot.bought, amount: part, cost });
      missing = missing.minus(part);
      if (part.equals(lot.amount)) queue.shift();
      else queue[0] = { bought: lot.bought, amount: lot.amount.minus(part), cost: lot.cost.minus(cost) };
    }
    return taken;
  };
  /**
   * Coins are sold for `eur` (after the costs of selling), each of them for the same price. Those without a known
   * purchase count as bought on the day of the sale for nothing.
   */
  const sell = (t: Transaction, coin: string, amount: Decimal, eur: Decimal) => {
    const sale = sales.get(t.id) ?? { taxable: NONE, taxFree: NONE };
    const year = yearOf(t.timestamp);
    const lots = take(t.wallet, coin, amount);
    const unknown = lots.reduce((rest, lot) => rest.minus(lot.amount), amount);
    if (unknown.greaterThan(0)) lots.push({ bought: t.timestamp, amount: unknown, cost: NONE });
    for (const lot of lots) {
      const gain = eur.times(lot.amount).dividedBy(amount).minus(lot.cost);
      const kind = heldLongerThanAYear(lot.bought, t.timestamp) ? 'taxFree' : 'taxable';
      sale[kind] = sale[kind].plus(gain);
      year[kind] = year[kind].plus(gain);
    }
    sales.set(t.id, sale);
  };
  const sellAtMarket = (t: Transaction, coin: string, amount: Decimal) => sell(t, coin, amount, price(coin, t.timestamp).times(amount));

  const trade = (t: Transaction, given: AssetAmount, received: AssetAmount) => {
    const at = t.timestamp;
    const value = (side: { amount: string; asset: string }) => (side.asset === 'EUR' ? new Decimal(side.amount) : price(side.asset, at).times(side.amount));
    let paid = new Decimal(given.amount);
    let arrived = new Decimal(received.amount);
    /** What the fee cost beyond the coins the trade itself moves. */
    let feeEur = NONE;
    if (t.fee) {
      if (t.fee.asset !== 'EUR' && t.fee.asset === given.asset) paid = paid.plus(t.fee.amount);
      else if (t.fee.asset !== 'EUR' && t.fee.asset === received.asset) arrived = arrived.minus(t.fee.amount);
      else {
        feeEur = value(t.fee);
        if (t.fee.asset !== 'EUR') sellAtMarket(t, t.fee.asset, new Decimal(t.fee.amount));
      }
    }
    if (given.asset === 'EUR') {
      // bought: the price and the fee are the cost of what arrived
      put(t.wallet, received.asset, { bought: at, amount: arrived, cost: paid.plus(feeEur) });
      return;
    }
    if (received.asset === 'EUR') {
      sell(t, given.asset, paid, value(received).minus(feeEur));
      return;
    }
    // swapped: sold at the market value of the new coin, which costs what the coins given for it were worth; the units
    // kept back as a fee were bought like the others, and what they cost is a cost of the sale
    const costOf = (units: Decimal) => value(given).times(units).dividedBy(received.amount);
    sell(t, given.asset, paid, value(received).minus(feeEur).minus(costOf(new Decimal(received.amount).minus(arrived))));
    put(t.wallet, received.asset, { bought: at, amount: arrived, cost: costOf(arrived) });
  };

  /** From one own wallet to another: date and cost go along; what does not arrive, and the fee, are coins paid to the network. */
  const move = (out: Transaction, into: Transaction) => {
    const coin = out.outgoing!.asset;
    const sent = new Decimal(out.outgoing!.amount);
    const received = new Decimal(into.incoming!.amount);
    const lots = take(out.wallet, coin, Decimal.min(sent, received));
    for (const lot of lots) put(into.wallet, coin, lot);
    // a last digit more than was sent comes from rounding: coins without a cost
    const last = lots[lots.length - 1];
    if (last && received.greaterThan(sent)) put(into.wallet, coin, { bought: last.bought, amount: received.minus(sent), cost: NONE });
    if (sent.greaterThan(received)) sellAtMarket(out, coin, sent.minus(received));
    if (out.fee) sellAtMarket(out, coin, new Decimal(out.fee.amount));
  };

  transactions.forEach((t, i) => {
    const { outgoing, incoming } = t;
    switch (t.label) {
      case 'non-taxable-in': // euros from the bank
      case 'deposit': // came with its withdrawal, the entry before
        return;
      case 'trade':
        return trade(t, outgoing!, incoming!);
      case 'withdrawal':
        return move(t, transactions[i + 1]!);
      case 'staking': {
        const eur = price(incoming!.asset, t.timestamp).times(incoming!.amount);
        const year = yearOf(t.timestamp);
        year.income = year.income.plus(eur);
        return put(t.wallet, incoming!.asset, { bought: t.timestamp, amount: new Decimal(incoming!.amount), cost: eur });
      }
      case 'airdrop':
        return put(t.wallet, incoming!.asset, { bought: t.timestamp, amount: new Decimal(incoming!.amount), cost: NONE });
      case 'payment':
        return sellAtMarket(t, outgoing!.asset, new Decimal(outgoing!.amount));
      case 'fee':
        return sellAtMarket(t, t.fee!.asset, new Decimal(t.fee!.amount));
      case 'gift-out':
        take(t.wallet, outgoing!.asset, new Decimal(outgoing!.amount));
        return;
      default:
        throw new Error(`the reference does not know "${t.label}"`);
    }
  });
  return { sales, years, held };
}

const BERLIN = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', year: 'numeric', month: 'numeric', day: 'numeric' });

/** Year, month and day of the calendar in Berlin. */
function berlinDay(at: number): [number, number, number] {
  const part = (type: string) => Number(BERLIN.formatToParts(at).find((p) => p.type === type)!.value);
  return [part('year'), part('month'), part('day')];
}

/** The day of the purchase does not count; the year ends with the same day of the next year (§§ 187, 188 BGB). */
function heldLongerThanAYear(bought: number, sold: number): boolean {
  const [y, m, d] = berlinDay(bought);
  const [ys, ms, ds] = berlinDay(sold);
  return ys * 10000 + ms * 100 + ds > (y + 1) * 10000 + m * 100 + d;
}
