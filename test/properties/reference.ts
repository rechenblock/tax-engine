import { Decimal, type AssetAmount, type Transaction } from '../../src/model/index.js';
import type { EngineSettings } from '../../src/types.js';

/*
 * Test-only: the tax of a history calculated a second time, as simply as the rules allow — one queue of purchases per
 * wallet and coin, oldest first. Written from docs/rules-de.md, not from the engine, and sharing no code with it:
 * where both give the same figure, a mistake would have to be made twice. No explanations and no issues; it knows only
 * what random-history.ts and random-positions.ts generate. What is taxable of a year's result: reference-years.ts.
 *
 * A sale keeps the pieces it was made of until the end: what borrowed coins cost is known only when they are replaced,
 * and the interest of a margin position may be charged after it was closed.
 */

export interface ReferenceSale {
  /** Gain (+) or loss (−) of the coins held for a year or less. */
  taxable: Decimal;
  /** … of those held longer. */
  taxFree: Decimal;
}

export interface ReferenceYear extends ReferenceSale {
  /** Rewards at their value on the day they came in (§ 22 Nr. 3), and what protocols gave on top. */
  income: Decimal;
  /** Results of derivatives after their fees (§ 20). */
  capital: Decimal;
}

export interface Reference {
  /** By transaction: everything it sold, coins paid as a fee included. */
  sales: Map<string, ReferenceSale>;
  years: Map<number, ReferenceYear>;
  /** What is left, by "wallet|coin" (one pool for all wallets: "|coin"). */
  held: Map<string, Lot[]>;
}

export type ReferenceSettings = Pick<
  EngineSettings,
  'costBasisScope' | 'swapFees' | 'cryptoFeeTreatment' | 'airdropSaleTaxable' | 'lostCoins' | 'derivativeLossSettlement' | 'cryptoLoans' | 'receiptTokens' | 'liquidityPools' | 'forcedLiquidation'
>;

interface Lot {
  bought: number;
  amount: Decimal;
  cost: Decimal;
  /** Not bought: they belong to the lender. */
  borrowed?: true;
  /** Came for nothing: without a purchase a sale may count as none (`airdropSaleTaxable`). */
  free?: true;
  /** Its place among coins bought at the same moment: none of them is older, but an order there has to be. */
  came?: number;
  /** Bought for a margin position that is still open: the wallet of it. */
  margin?: string | undefined;
  /** On its way from another wallet: when it arrives. */
  here?: number | undefined;
  /** A receipt token: the coins given for it. */
  standsFor?: { coin: string; amount: Decimal; since: number };
}

interface Piece {
  amount: Decimal;
  cost: Decimal;
  /** Not known yet what they cost: a lender's coins, replaced when the loan is paid back, or coins an exchange lent for a margin trade, bought back there. */
  open?: 'loan' | 'margin';
  taxed: 'taxable' | 'taxFree';
}

interface Sale {
  tx: Transaction;
  coin: string;
  wallet: string;
  amount: Decimal;
  /** After the costs of selling. */
  eur: Decimal;
  pieces: Piece[];
  /** Coins paid as a fee: no position, even where the exchange lent them. */
  fee?: true;
}

const NONE = new Decimal(0);
/** Less than this is no coin: shares of a pool leave a rest in the last digits. */
const REST = '1e-15';
const sum = (xs: Decimal[]) => xs.reduce((a, x) => a.plus(x), NONE);
const isMoney = (asset: string) => asset === 'EUR' || asset === 'USD';
/** What a margin position is paid in. */
const isQuote = (asset: string) => isMoney(asset) || asset === 'USDT';
/** Coins whose price is hardly ever that of another coin, the surest first. */
const SURE = ['USDT', 'BTC', 'ETH'];
/** What the two sides of a swap count with: far apart (three times, from 10 €) one price is wrong, and the surer coin's counts for both. */
const valuesOf = (given: { coin: string; eur: Decimal }, received: { coin: string; eur: Decimal }): [Decimal, Decimal] => {
  const [low, high] = [Decimal.min(given.eur, received.eur), Decimal.max(given.eur, received.eur)];
  const surest = SURE.find((coin) => coin === given.coin || coin === received.coin);
  if (high.lessThan(10) || high.lessThan(low.times(3)) || surest === undefined) return [given.eur, received.eur];
  const eur = surest === given.coin ? given.eur : received.eur;
  return [eur, eur];
};

export function referenceCalculation(transactions: Transaction[], price: (coin: string, at: number) => Decimal, settings: ReferenceSettings): Reference {
  const allSales: Sale[] = [];
  const held: Reference['held'] = new Map();
  const years: Reference['years'] = new Map();
  const yearOf = (at: number) => {
    const year = berlinDay(at)[0];
    if (!years.has(year)) years.set(year, { taxable: NONE, taxFree: NONE, income: NONE, capital: NONE });
    return years.get(year)!;
  };
  const count = (at: number, kind: keyof ReferenceYear, eur: Decimal) => {
    const year = yearOf(at);
    year[kind] = year[kind].plus(eur);
  };
  const worth = (side: AssetAmount, at: number) => (side.asset === 'EUR' ? new Decimal(side.amount) : price(side.asset, at).times(side.amount));

  /* Queues ------------------------------------------------------------------ */

  const queueOf = (wallet: string, coin: string) => {
    const key = `${settings.costBasisScope === 'universal' ? '' : wallet}|${coin}`;
    if (!held.has(key)) held.set(key, []);
    return held.get(key)!;
  };
  let arrivals = 0;
  /** The moment of the transaction that is calculated. */
  let now = 0;
  /** Coins come in, now or when they arrive (`here`); the queue stays in the order they were bought in, wherever they were meanwhile. */
  const put = (wallet: string, coin: string, lot: Lot, here?: number) => {
    if (coin === 'EUR' || !lot.amount.greaterThan(0)) return;
    const queue = queueOf(wallet, coin);
    queue.push({ ...lot, here, came: ++arrivals, ...(settings.costBasisScope === 'per-wallet' && lot.margin !== wallet ? { margin: undefined } : {}) });
    queue.sort((a, b) => a.bought - b.bought);
  };
  const part = (lot: Lot, amount: Decimal): Lot => ({
    ...lot,
    amount,
    cost: lot.cost.times(amount).dividedBy(lot.amount),
    ...(lot.standsFor ? { standsFor: { ...lot.standsFor, amount: lot.standsFor.amount.times(amount).dividedBy(lot.amount) } } : {}),
  });
  /**
   * Coins go out in the order of the queue (`first`: these before the others); fewer than asked for where there are no more.
   * What is still on its way is not in the wallet: only what the others do not cover is taken from it.
   */
  const take = (wallet: string, coin: string, amount: Decimal, only: (l: Lot) => boolean = () => true, first?: (l: Lot) => boolean): Lot[] => {
    const queue = queueOf(wallet, coin);
    const candidates = queue.filter(only);
    const inOrder = first ? [...candidates.filter(first), ...candidates.filter((l) => !first(l))] : candidates;
    const coming = (l: Lot) => l.here !== undefined && l.here > now;
    const order = [...inOrder.filter((l) => !coming(l)), ...inOrder.filter(coming)];
    const taken: Lot[] = [];
    let missing = amount;
    for (const lot of order) {
      if (!missing.greaterThan(0)) break;
      const x = Decimal.min(lot.amount, missing);
      taken.push(part(lot, x));
      missing = missing.minus(x);
      const at = queue.indexOf(lot);
      if (lot.amount.minus(x).lessThan(REST)) queue.splice(at, 1);
      else queue[at] = part(lot, lot.amount.minus(x));
    }
    return taken;
  };

  /* Sales ------------------------------------------------------------------- */

  const taxedAs = (lot: Lot, soldAt: number): Piece['taxed'] =>
    (lot.free && !settings.airdropSaleTaxable) || heldLongerThanAYear(lot.bought, soldAt) ? 'taxFree' : 'taxable';
  /**
   * Coins are sold for `eur` (after the costs of selling), each of them for the same price. Those without a known
   * purchase count as bought on the day of the sale: coins for nothing, foreign money for what it brought.
   */
  const sellLots = (tx: Transaction, wallet: string, coin: string, lots: Lot[], amount: Decimal, eur: Decimal, margin = false): Sale => {
    const sale: Sale = { tx, coin, wallet, amount, eur, pieces: [] };
    for (const lot of lots) sale.pieces.push(lot.borrowed ? { amount: lot.amount, cost: NONE, open: 'loan', taxed: 'taxable' } : { amount: lot.amount, cost: lot.cost, taxed: taxedAs(lot, tx.timestamp) });
    const unknown = amount.minus(sum(lots.map((l) => l.amount)));
    if (unknown.greaterThan(REST)) {
      if (margin) sale.pieces.push({ amount: unknown, cost: NONE, open: 'margin', taxed: 'taxable' });
      else sale.pieces.push({ amount: unknown, cost: isMoney(coin) ? eur.times(unknown).dividedBy(amount) : NONE, taxed: 'taxable' });
    }
    allSales.push(sale);
    return sale;
  };
  const sell = (tx: Transaction, coin: string, amount: Decimal, eur: Decimal, margin = false): Sale | undefined =>
    coin === 'EUR' || !amount.greaterThan(0) ? undefined : sellLots(tx, tx.wallet, coin, take(tx.wallet, coin, amount), amount, eur, margin);
  /** Coins paid as a fee are sold at their market value, or just leave; the fee is what they were worth. */
  const payFee = (tx: Transaction, fee: AssetAmount | undefined, margin = false): Decimal => {
    if (!fee) return NONE;
    const eur = worth(fee, tx.timestamp);
    if (settings.cryptoFeeTreatment === 'neutral' && !isMoney(fee.asset)) take(tx.wallet, fee.asset, new Decimal(fee.amount));
    else {
      const sale = sell(tx, fee.asset, new Decimal(fee.amount), eur, margin);
      if (sale) sale.fee = true;
    }
    return eur;
  };
  const openIn = (sale: Sale, kind: Piece['open']) => sum(sale.pieces.filter((p) => p.open === kind && p.amount.greaterThan(REST)).map((p) => p.amount));
  /** Coins that replace borrowed ones sold before: their cost is the cost of that sale. */
  const replace = (sale: Sale, kind: Piece['open'], amount: Decimal, cost: Decimal, taxed: Piece['taxed']) => {
    let left = amount;
    for (const piece of sale.pieces.filter((p) => p.open === kind)) {
      const x = Decimal.min(piece.amount, left);
      piece.amount = piece.amount.minus(x);
      left = left.minus(x);
    }
    sale.pieces = [...sale.pieces.filter((p) => p.amount.greaterThan(REST)), { amount, cost, taxed }];
  };
  /** Sales of borrowed coins: those of this wallet first, then the oldest. An exchange lends for its own account only. */
  const shorts = (wallet: string, coin: string, kind: Piece['open']) => {
    const open = allSales.filter((s) => s.coin === coin && openIn(s, kind).greaterThan(0));
    return [...open.filter((s) => s.wallet === wallet), ...(kind === 'loan' ? open.filter((s) => s.wallet !== wallet) : [])];
  };

  /* Trades ------------------------------------------------------------------ */

  /** What a margin trade does beyond a trade; the last position sold and what waits for the next, by wallet. */
  const positions = new Map<string, { bought: Map<string, Decimal>; last?: Sale; waiting: Decimal }>();
  const positionOf = (wallet: string) => {
    if (!positions.has(wallet)) positions.set(wallet, { bought: new Map(), waiting: NONE });
    return positions.get(wallet)!;
  };

  /** More was bought on margin than sold, and some of those coins are still there. */
  const isOpen = (wallet: string) => [...positionOf(wallet).bought].some(([coin, amount]) => amount.greaterThan(REST) && queueOf(wallet, coin).some((l) => l.margin === wallet && l.amount.greaterThan(REST)));
  const change = (wallet: string, coin: string, by: Decimal) => {
    const { bought } = positionOf(wallet);
    const now = Decimal.max(0, (bought.get(coin) ?? NONE).plus(by));
    bought.set(coin, now);
    // closed: what is left of its coins belongs to no position any more
    if (now.isZero()) for (const lot of queueOf(wallet, coin)) if (lot.margin === wallet) lot.margin = undefined;
  };

  const trade = (tx: Transaction, margin = false) => {
    const [given, received] = [tx.outgoing!, tx.incoming!];
    const { wallet, timestamp: at, fee } = tx;
    let paid = new Decimal(given.amount);
    let arrived = new Decimal(received.amount);
    // what money moved says what the trade was worth, else each coin its market price
    const money = isMoney(given.asset) ? given : isMoney(received.asset) ? received : undefined;
    const [valueGiven, valueReceived] = money
      ? [worth(money, at), worth(money, at)]
      : valuesOf({ coin: given.asset, eur: worth(given, at) }, { coin: received.asset, eur: worth(received, at) });
    const buying = isMoney(given.asset);
    const costOfBuying = buying && !isMoney(received.asset) ? true : !isMoney(received.asset) && settings.swapFees === 'acquisition-cost';

    /** The fee beside the coins the trade itself moves. */
    let apart = NONE;
    let kept = NONE;
    if (fee && fee.asset === given.asset && fee.asset !== 'EUR') paid = paid.plus(fee.amount);
    else if (fee && fee.asset === received.asset && fee.asset !== 'EUR') kept = new Decimal(fee.amount);
    else apart = payFee(tx, fee);
    arrived = arrived.minus(kept);
    /** The coins given beyond the trade are sold with the others, for the same price: that is what the fee was worth. */
    const feeInGiven = paid.equals(given.amount) ? NONE : valueReceived.times(paid.minus(given.amount)).dividedBy(given.amount);

    let proceeds: Decimal;
    let cost: Decimal;
    if (costOfBuying) {
      proceeds = valueReceived.plus(feeInGiven);
      cost = valueGiven.plus(feeInGiven).plus(apart);
    } else {
      // units kept back as a fee were bought like the others, and what they cost is a cost of the sale
      const costOf = (units: Decimal) => (units.isZero() ? NONE : valueGiven.times(units).dividedBy(received.amount));
      proceeds = valueReceived.minus(apart).minus(costOf(kept));
      cost = costOf(arrived);
    }
    const sale = sell(tx, given.asset, paid, proceeds, margin);
    if (margin && sale && !isQuote(given.asset)) {
      const p = positionOf(wallet);
      p.last = sale;
      change(wallet, given.asset, paid.negated());
      sale.eur = sale.eur.minus(p.waiting);
      p.waiting = NONE;
    }
    if (margin) {
      for (const short of shorts(wallet, received.asset, 'margin')) {
        if (!arrived.greaterThan(0)) break;
        const x = Decimal.min(arrived, openIn(short, 'margin'));
        const share = cost.times(x).dividedBy(arrived);
        replace(short, 'margin', x, share, 'taxable');
        cost = cost.minus(share);
        arrived = arrived.minus(x);
      }
      if (!isQuote(received.asset)) change(wallet, received.asset, arrived);
    }
    put(wallet, received.asset, { bought: at, amount: arrived, cost, margin: margin && !isQuote(received.asset) ? wallet : undefined });
  };

  /** Coins change their place, with date and cost; with one queue for all wallets nothing changes at all. */
  const carry = (from: string, to: string, coin: string, amount: Decimal, here?: number): Lot[] => {
    const queue = queueOf(from, coin);
    const before = [...queue];
    const lots = take(from, coin, amount);
    if (settings.costBasisScope === 'universal') queue.splice(0, queue.length, ...before);
    else for (const lot of lots) put(to, coin, lot, here);
    return lots;
  };

  /** From one own wallet to another: date and cost go along; what does not arrive, and the fee, are coins paid to the network. */
  const move = (out: Transaction, into: Transaction) => {
    const coin = out.outgoing!.asset;
    const sent = new Decimal(out.outgoing!.amount);
    const received = new Decimal(into.incoming!.amount);
    const lots = carry(out.wallet, into.wallet, coin, Decimal.min(sent, received), into.timestamp);
    // a last digit more than was sent comes from rounding: coins without a cost
    const last = lots[lots.length - 1];
    if (last && received.greaterThan(sent)) put(into.wallet, coin, { ...last, amount: received.minus(sent), cost: NONE }, into.timestamp);
    if (sent.greaterThan(received)) payFee(out, { asset: coin, amount: sent.minus(received).toFixed() });
    payFee(out, out.fee);
  };

  /** Away for a while and back in the same wallet: the oldest coins leave now, what they lose on the way is paid now, and they come back later. */
  const leave = (out: Transaction, back: Transaction) => {
    const coin = out.outgoing!.asset;
    const sent = new Decimal(out.outgoing!.amount);
    const received = new Decimal(back.incoming!.amount);
    // one pool of all wallets does not notice
    const lots = settings.costBasisScope === 'universal' ? [] : take(out.wallet, coin, Decimal.min(sent, received));
    underway.set(back.id, { lots, more: Decimal.max(received.minus(sent), NONE) });
    if (sent.greaterThan(received)) payFee(out, { asset: coin, amount: sent.minus(received).toFixed() });
    payFee(out, out.fee);
  };
  const underway = new Map<string, { lots: Lot[]; more: Decimal }>();
  const arrive = (back: Transaction) => {
    const came = underway.get(back.id);
    if (!came) return;
    const coin = back.incoming!.asset;
    for (const lot of came.lots) put(back.wallet, coin, lot);
    const last = came.lots[came.lots.length - 1] ?? queueOf(back.wallet, coin)[0];
    if (last && came.more.greaterThan(0)) put(back.wallet, coin, { ...last, amount: came.more, cost: NONE });
  };

  /** Coins that count as bought when they came, for what they were worth. */
  const receive = (tx: Transaction, side: AssetAmount, eur: Decimal, income: boolean) => {
    if (income) count(tx.timestamp, 'income', eur);
    put(tx.wallet, side.asset, { bought: tx.timestamp, amount: new Decimal(side.amount), cost: eur });
  };

  /* Loans ------------------------------------------------------------------- */

  const debts = new Map<string, Decimal>();
  const repay = (tx: Transaction) => {
    const { asset: coin, amount } = tx.outgoing!;
    const { wallet } = tx;
    const key = `${wallet}|${coin}`;
    const paid = new Decimal(amount);
    const debt = Decimal.min(paid, debts.get(key) ?? NONE);
    debts.set(key, (debts.get(key) ?? NONE).minus(debt));
    // the lender's own coins go back; the others replace those that were sold: bought since then before older ones
    let open = debt.minus(sum(take(wallet, coin, debt, (l) => l.borrowed === true).map((l) => l.amount)));
    for (const short of shorts(wallet, coin, 'loan')) {
      if (!open.greaterThan(0)) break;
      const soldAt = short.tx.timestamp;
      const x = Decimal.min(open, openIn(short, 'loan'));
      for (const lot of take(wallet, coin, x, undefined, (l) => l.bought >= soldAt)) {
        replace(short, 'loan', lot.amount, lot.cost, lot.bought >= soldAt ? 'taxable' : taxedAs(lot, soldAt));
        open = open.minus(lot.amount);
      }
    }
    // borrowed coins that lie in another wallet, the oldest first, become the user's own, with the dates of those that went back for them
    const elsewhere = [...held].flatMap(([key, queue]) => (key.endsWith(`|${coin}`) ? queue.filter((l) => l.borrowed).map((lot) => ({ lot, place: key.slice(0, -coin.length - 1) })) : []));
    for (const { lot, place } of elsewhere.sort((a, b) => a.lot.bought - b.lot.bought || a.lot.came! - b.lot.came!)) {
      let left = lot;
      for (const own of take(wallet, coin, Decimal.min(open, lot.amount))) {
        const queue = queueOf(place, coin);
        const at = queue.indexOf(left);
        take(place, coin, own.amount, (l) => l === left);
        left = queue[at]!;
        put(place, coin, own);
        open = open.minus(own.amount);
      }
    }
    if (open.greaterThan(0)) take(wallet, coin, open);
    const interest = paid.minus(debt);
    sell(tx, coin, interest, worth({ asset: coin, amount: interest.toFixed() }, tx.timestamp));
  };

  /* Coins given away for a while --------------------------------------------- */

  /** Into a receipt token: dates and costs live on in it, and it remembers what was given. */
  const wrap = (tx: Transaction) => {
    const [given, token] = [tx.outgoing!, tx.incoming!];
    for (const lot of take(tx.wallet, given.asset, new Decimal(given.amount))) {
      put(tx.wallet, token.asset, {
        ...lot,
        margin: undefined,
        amount: lot.amount.times(token.amount).dividedBy(given.amount),
        standsFor: { coin: given.asset, amount: lot.amount, since: tx.timestamp },
      });
    }
  };
  /** And back, all rows of one moment together. */
  const unwrap = (rows: Transaction[], pool: boolean) => {
    const { wallet, timestamp: at } = rows[0]!;
    const token = rows[0]!.outgoing!.asset;
    // no deposit is known at all: the tokens there are become the coins that came for them, those that are not there nothing
    if (!queueOf(wallet, token).some((l) => l.standsFor)) {
      for (const { outgoing, incoming } of rows) {
        const rate = new Decimal(incoming!.amount).dividedBy(outgoing!.amount);
        for (const lot of take(wallet, token, new Decimal(outgoing!.amount))) put(wallet, incoming!.asset, { ...lot, amount: lot.amount.times(rate) });
      }
      return;
    }
    let lots: Lot[] = [];
    const sinceOf = (l: Lot) => l.standsFor?.since ?? l.bought;
    for (const row of rows) {
      let tokens = new Decimal(row.outgoing!.amount);
      if (!pool) lots = take(wallet, token, tokens);
      // the oldest deposit first, of each of its coins the same share
      else for (const since of [...new Set(queueOf(wallet, token).map(sinceOf))].sort((a, b) => a - b)) {
        const deposit = queueOf(wallet, token).filter((l) => sinceOf(l) === since);
        const there = sum(deposit.map((l) => l.amount));
        const share = Decimal.min(1, tokens.dividedBy(there));
        // pieces of one purchase at one price: none is older; here as in the engine one is used up after the other
        const same = (a: Lot, b: Lot) => a.standsFor?.coin === b.standsFor?.coin && a.bought === b.bought && a.cost.dividedBy(a.amount).minus(b.cost.dividedBy(b.amount)).abs().lessThanOrEqualTo(a.cost.dividedBy(a.amount).times('1e-7'));
        for (const kind of deposit.filter((l, i) => deposit.findIndex((m) => same(l, m)) === i)) {
          const pieces = deposit.filter((l) => same(kind, l));
          let due = sum(pieces.map((l) => l.amount)).times(share);
          for (const lot of pieces) {
            const x = Decimal.min(due, lot.amount);
            if (x.greaterThan(0)) lots.push(...take(wallet, token, x, (l) => l === lot));
            due = due.minus(x);
          }
        }
        tokens = tokens.minus(there.times(share));
        if (!tokens.greaterThan(REST)) break;
      }
    }
    // tokens earned meanwhile stand for as much as the others that go back, or that are still there
    const known = lots.some((l) => l.standsFor) ? lots.filter((l) => l.standsFor) : queueOf(wallet, token).filter((l) => l.standsFor);
    const mix = [...new Set(known.map((l) => l.standsFor!.coin))].map((coin) => ({
      coin,
      each: sum(known.filter((l) => l.standsFor!.coin === coin).map((l) => l.standsFor!.amount)).dividedBy(sum(known.map((l) => l.amount))),
    }));
    const mixWorth = mix.map(({ coin, each }) => (mix.length === 1 ? each : price(coin, at).times(each)));
    // of coins bought at one moment none is older: here as in the engine those from a deposit come first
    lots = [...lots.filter((l) => l.standsFor), ...lots.filter((l) => !l.standsFor)].flatMap((l) =>
      l.standsFor
        ? [l]
        : mix.map(({ coin, each }, i): Lot => ({ ...l, cost: l.cost.times(mixWorth[i]!).dividedBy(sum(mixWorth)), standsFor: { coin, amount: l.amount.times(each), since: at } })),
    );

    const coins = [...new Set([...lots.map((l) => l.standsFor!.coin), ...rows.map((r) => r.incoming!.asset)])].map((asset) => {
      const mine = lots.filter((l) => l.standsFor!.coin === asset);
      const due = sum(mine.map((l) => l.standsFor!.amount));
      const got = sum(rows.filter((r) => r.incoming!.asset === asset).map((r) => new Decimal(r.incoming!.amount)));
      const difference = got.minus(due);
      // the last digits of a file are rounding: as many coins as came back, for the whole cost
      const rounded = difference.abs().lessThan(due.times('1e-7'));
      return { asset, mine, due, difference: rounded ? NONE : difference, scale: rounded && !due.isZero() ? got.dividedBy(due) : new Decimal(1) };
    });
    const [less, more] = [coins.filter((c) => c.difference.isNegative() && !c.difference.isZero()), coins.filter((c) => c.difference.greaterThan(0))];
    const exchanged = less.length > 0 && more.length > 0;
    const exchangedFor: { coin: string; wallet: string; amount: Decimal; lots: Lot[] }[] = [];
    for (const { asset, mine, due, difference, scale } of coins) {
      // fewer coins than were given: the missing ones are gone with their cost
      const share = exchanged || !difference.isNegative() || difference.isZero() ? new Decimal(1) : due.plus(difference).dividedBy(due);
      const back = mine.map(({ standsFor, ...lot }): Lot => ({ ...lot, amount: standsFor!.amount.times(share).times(scale), cost: lot.cost.times(share) }));
      const sold = exchanged && difference.isNegative() ? oldest(back, difference.negated()) : undefined;
      for (const lot of sold?.rest ?? back) put(wallet, asset, lot);
      if (sold) exchangedFor.push({ coin: asset, wallet, amount: difference.negated(), lots: sold.taken });
    }
    settle(rows[0]!, exchangedFor, more.map((c) => ({ coin: c.asset, amount: c.difference })));
  };
  /** The first `amount` of these coins in the order they were bought in, and the others. */
  const oldest = (lots: Lot[], amount: Decimal): { taken: Lot[]; rest: Lot[] } => {
    const taken: Lot[] = [];
    const rest: Lot[] = [];
    let missing = amount;
    for (const lot of [...lots].sort((a, b) => a.bought - b.bought)) {
      const x = Decimal.min(lot.amount, missing);
      if (x.greaterThan(0)) taken.push(part(lot, x));
      if (x.lessThan(lot.amount)) rest.push(part(lot, lot.amount.minus(x)));
      missing = missing.minus(x);
    }
    return { taken, rest };
  };
  /** What came back on top was exchanged for what is missing of another coin; with nothing missing it is income. */
  const settle = (tx: Transaction, less: { coin: string; wallet: string; amount: Decimal; lots: Lot[] }[], more: { coin: string; amount: Decimal }[]) => {
    const values = more.map((m) => worth({ asset: m.coin, amount: m.amount.toFixed() }, tx.timestamp));
    for (const l of less) sellLots(tx, l.wallet, l.coin, l.lots, l.amount, sum(values));
    more.forEach((m, i) => receive(tx, { asset: m.coin, amount: m.amount.toFixed() }, values[i]!, less.length === 0));
  };

  /** What lies in a protocol: the coins stay the user's, in a place of its own. */
  const inside = new Map<string, Decimal>();
  const placeOf = (tx: Transaction) => `${tx.wallet} · DeFi: ${tx.protocol!}`;
  const lock = (tx: Transaction) => {
    const { asset, amount } = tx.outgoing!;
    carry(tx.wallet, placeOf(tx), asset, new Decimal(amount));
    inside.set(`${placeOf(tx)}|${asset}`, (inside.get(`${placeOf(tx)}|${asset}`) ?? NONE).plus(amount));
  };
  const unlock = (rows: Transaction[]) => {
    const place = placeOf(rows[0]!);
    const more: { tx: Transaction; coin: string; amount: Decimal }[] = [];
    for (const tx of rows) {
      const { asset, amount } = tx.incoming!;
      const there = inside.get(`${place}|${asset}`) ?? NONE;
      const back = Decimal.min(there, amount);
      if (there.isZero()) receive(tx, tx.incoming!, worth(tx.incoming!, tx.timestamp), false); // nothing of it was there: an unknown deposit
      else if (back.lessThan(amount)) more.push({ tx, coin: asset, amount: new Decimal(amount).minus(back) });
      carry(place, tx.wallet, asset, back);
      inside.set(`${place}|${asset}`, there.minus(back));
    }
    if (more.length === 0) return;
    const kept = [...new Set(rows.map((r) => r.incoming!.asset))].filter((coin) => inside.get(`${place}|${coin}`)!.greaterThan(0));
    settle(more[0]!.tx, kept.map((coin) => {
      const amount = inside.get(`${place}|${coin}`)!;
      return { coin, wallet: place, amount, lots: take(place, coin, amount) };
    }), more);
    for (const coin of kept) inside.set(`${place}|${coin}`, NONE);
  };

  /** The lender sells pledged coins: for the debt they pay, whatever the market says. */
  const liquidate = (tx: Transaction) => {
    const { asset: coin, amount } = tx.outgoing!;
    const eur = worth(tx.incoming!, tx.timestamp);
    const all = new Decimal(amount).plus(tx.fee?.amount ?? 0);
    let missing = all;
    const lots: Lot[] = [];
    for (const [key, there] of inside) {
      const [place, asset] = key.split('|') as [string, string];
      if (asset !== coin || !place.startsWith(`${tx.wallet} · `)) continue;
      const x = Decimal.min(there, missing);
      lots.push(...take(place, coin, x));
      inside.set(key, there.minus(x));
      missing = missing.minus(x);
    }
    if (missing.greaterThan(0)) lots.push(...take(tx.wallet, coin, missing));
    // the fee is a cost of selling, or of what came in (the other view of a swap's fee)
    const fee = settings.swapFees === 'acquisition-cost' ? eur.times(all.minus(amount)).dividedBy(amount) : NONE;
    if (settings.forcedLiquidation === 'disposal') sellLots(tx, tx.wallet, coin, lots, all, eur.plus(fee));
    receive(tx, tx.incoming!, eur.plus(fee), false);
  };

  /* One transaction after the other ------------------------------------------- */

  const done = new Set<string>();
  /** The rows of one moment that belong together. */
  const together = (t: Transaction, same: (x: Transaction) => boolean) => {
    const rows = transactions.filter((x) => x.timestamp === t.timestamp && x.wallet === t.wallet && x.label === t.label && same(x));
    for (const r of rows) done.add(r.id);
    return rows;
  };

  transactions.forEach((t, i) => {
    if (done.has(t.id)) return;
    now = t.timestamp;
    const { outgoing, incoming } = t;
    const out = outgoing && new Decimal(outgoing.amount);
    switch (t.label) {
      case 'non-taxable-in': // euros from the bank
        return;
      case 'deposit': // came with its withdrawal, the entry before, or was away for longer
        return arrive(t);
      case 'trade':
        return trade(t);
      case 'margin-trade':
        return trade(t, true);
      case 'margin-fee': {
        const eur = payFee(t, outgoing, true).plus(payFee(t, t.fee, true));
        const p = positionOf(t.wallet);
        const short = allSales.filter((s) => !s.fee && s.wallet === t.wallet && !isQuote(s.coin) && openIn(s, 'margin').greaterThan(0)).at(-1);
        if (short) short.eur = short.eur.minus(eur);
        else if (isOpen(t.wallet) || !p.last) p.waiting = p.waiting.plus(eur);
        else p.last.eur = p.last.eur.minus(eur);
        return;
      }
      case 'withdrawal': {
        const comes = (d?: Transaction) => d?.label === 'deposit' && d.incoming!.asset === outgoing!.asset;
        const next = transactions[i + 1];
        if (comes(next) && next!.wallet !== t.wallet) return move(t, next!);
        // the first of this coin to come back into the wallet, and not from another one
        return leave(t, transactions.find((d, j) => j > i && comes(d) && d.wallet === t.wallet && (transactions[j - 1]!.label !== 'withdrawal' || transactions[j - 1]!.wallet === t.wallet || transactions[j - 1]!.outgoing!.asset !== outgoing!.asset))!);
      }
      case 'staking':
      case 'interest':
      case 'mining':
      case 'bounty':
        return receive(t, incoming!, worth(incoming!, t.timestamp), true);
      case 'cashback':
      case 'salary':
        return receive(t, incoming!, worth(incoming!, t.timestamp), false);
      case 'airdrop':
        return put(t.wallet, incoming!.asset, { bought: t.timestamp, amount: new Decimal(incoming!.amount), cost: NONE, free: true });
      case 'payment':
        sell(t, outgoing!.asset, out!, worth(outgoing!, t.timestamp));
        return;
      case 'fee':
        payFee(t, t.fee!);
        return;
      case 'gift-out':
      case 'redeemed':
        take(t.wallet, outgoing!.asset, out!);
        return;
      case 'lost':
        if (settings.lostCoins === 'loss') sell(t, outgoing!.asset, out!, NONE);
        else take(t.wallet, outgoing!.asset, out!);
        return;
      case 'token-migration':
        for (const lot of take(t.wallet, outgoing!.asset, out!)) put(t.wallet, incoming!.asset, { ...lot, amount: lot.amount.times(incoming!.amount).dividedBy(out!) });
        return;
      case 'loan-received':
        if (settings.cryptoLoans === 'market-value') return receive(t, incoming!, worth(incoming!, t.timestamp), false);
        debts.set(`${t.wallet}|${incoming!.asset}`, (debts.get(`${t.wallet}|${incoming!.asset}`) ?? NONE).plus(incoming!.amount));
        return put(t.wallet, incoming!.asset, { bought: t.timestamp, amount: new Decimal(incoming!.amount), cost: NONE, borrowed: true });
      case 'loan-repaid':
        if (settings.cryptoLoans === 'loan') return repay(t);
        sell(t, outgoing!.asset, out!, worth(outgoing!, t.timestamp));
        return;
      case 'receipt-token':
        if (settings.receiptTokens === 'swap') return trade(t);
        return isReceipt(outgoing!.asset) ? unwrap([t], false) : wrap(t);
      case 'liquidity-pool':
        if (settings.liquidityPools === 'swap') return trade(t);
        return isReceipt(outgoing!.asset) ? unwrap(together(t, (x) => x.outgoing!.asset === outgoing!.asset), true) : wrap(t);
      case 'defi-deposit':
        return lock(t);
      case 'defi-withdrawal':
        return unlock(together(t, (x) => x.protocol === t.protocol));
      case 'liquidation':
        return liquidate(t);
      case 'derivative-profit':
      case 'derivative-loss':
      case 'derivative-fee': {
        const fee = t.fee && new Decimal(t.fee.amount);
        count(t.timestamp, 'capital', (incoming ? worth(incoming, t.timestamp) : NONE).minus(outgoing ? worth(outgoing, t.timestamp) : 0).minus(t.fee ? worth(t.fee, t.timestamp) : 0));
        // paid out less a fee in the same coin, and bought at the day's value; the rest is paid from the collateral
        const kept = incoming && t.fee?.asset === incoming.asset ? fee! : NONE;
        if (incoming) {
          const left = { asset: incoming.asset, amount: new Decimal(incoming.amount).minus(kept).toFixed() };
          receive(t, left, worth(left, t.timestamp), false);
        }
        for (const side of [outgoing, kept.isZero() ? t.fee : undefined]) {
          if (!side) continue;
          if (settings.derivativeLossSettlement === 'disposal' || isMoney(side.asset)) sell(t, side.asset, new Decimal(side.amount), worth(side, t.timestamp));
          else take(t.wallet, side.asset, new Decimal(side.amount));
        }
        return;
      }
      default:
        throw new Error(`the reference does not know "${t.label}"`);
    }
  });

  /* What the sales came to ------------------------------------------------------ */

  const sales: Reference['sales'] = new Map();
  for (const s of allSales) {
    const result = sales.get(s.tx.id) ?? { taxable: NONE, taxFree: NONE };
    yearOf(s.tx.timestamp);
    for (const p of s.pieces) {
      if (p.open) continue;
      const gain = s.eur.times(p.amount).dividedBy(s.amount).minus(p.cost);
      result[p.taxed] = result[p.taxed].plus(gain);
      count(s.tx.timestamp, p.taxed, gain);
    }
    sales.set(s.tx.id, result);
  }
  return { sales, years, held };
}

/** Tokens that stand for coins, as random-positions.ts names them. */
const isReceipt = (asset: string) => /^(AETH|WETH|CUSDT|LP)$/.test(asset);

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
