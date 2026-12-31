import { Decimal, ZERO, type Transaction, type TxLabel } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { collectPriceRequests } from '../../src/price-requests.js';
import { createPriceBook } from '../../src/valuation/price-book.js';
import type { CostBasisScope, EngineResult, EngineSettings, PricePoint, UserOverrides } from '../../src/types.js';

/*
 * Test-only: random histories (seeded, so that a failure repeats with its seed) of purchases, sales, swaps, transfers
 * between own wallets (with network fees, fees of their own and amounts rounded differently at the two ends), staking
 * rewards and sales of more than was held. The deposit of a transfer always follows its withdrawal in the list; coins that
 * leave a wallet and come back to it (`returns`) are on their way for days, with other steps in between.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const START = Date.parse('2020-01-06T09:00:00Z');
export const SEEDS = Array.from({ length: 24 }, (_, i) => 1000 + i * 7919);
export const SCOPES: CostBasisScope[] = ['per-wallet', 'universal'];

type Coin = 'BTC' | 'ETH';
const COINS: Coin[] = ['BTC', 'ETH'];
/** The coin fees are paid in that belongs to neither side of a trade (only in wide histories). */
const FEE_COIN = 'BNB';
/** An account that only buys and sells what it bought about a year later (only in wide histories). */
const SAVINGS = 'Savings plan';
const EXCHANGES = ['Exchange A', 'Exchange B'];
const WALLETS = [...EXCHANGES, 'Ledger'];
/** Used only by a round trip: it holds nothing else, so what goes in comes back out. */
export const COLD = 'Cold storage';

/** Deterministic PRNG (mulberry32). */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Euro price of a coin: a smooth curve, to the cent. */
export function priceOf(asset: string, at: number): Decimal {
  const days = (at - START) / DAY;
  if (asset === 'EUR') return new Decimal(1);
  // money and what follows it moves little
  if (asset === 'USD' || asset === 'USDT') return new Decimal(0.9 + 0.05 * Math.sin(days / 110) + (asset === 'USDT' ? 0.004 * Math.sin(days / 7) : 0)).toDecimalPlaces(5);
  // tokens for coins, and shares of a pool
  if (asset === 'WETH' || asset === 'AETH') return priceOf('ETH', at);
  if (asset === 'CUSDT') return priceOf('USDT', at).times(0.02);
  const base = asset === 'BTC' ? 30000 : asset === 'ETH' ? 2000 : asset === 'LP' ? 100 : 300;
  return new Decimal(base * (1 + 0.6 * Math.sin(days / 97) + 0.2 * Math.sin(days / 13))).toDecimalPlaces(2);
}

/** How a history is changed for a property that compares two of them. */
export interface Variant {
  /** Every amount (coins and euros) times this. */
  scale?: number;
  /** Coins sent to an empty wallet and back, in the first quiet day from this step on. */
  roundTripFrom?: number;
  /** The first purchase as two purchases of half the amount, at the same moment. */
  splitFirstBuy?: boolean;
  /**
   * More kinds of steps: trades with a fee in the coin given, the coin received or a third one, payments, gifts to
   * others, airdrops, network fees paid alone; half of the steps around midnight in Berlin; coins sold one year after a
   * purchase, on the last day of the holding period or the day after; the histories start in 2020 … 2023.
   */
  wide?: boolean;
  /** Coins that leave a wallet and come back to it within a week, less a fee or rounded differently; no two of one coin at a time. */
  returns?: boolean;
  /**
   * Transfers that take their time: up to two hours, with something leaving the receiving wallet meanwhile, or up to three days,
   * known by the hash of their blockchain transaction. The deposit still follows its withdrawal in the list.
   */
  slow?: boolean;
}

export function history(seed: number, variant: Variant = {}): Transaction[] {
  const rnd = random(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const k = new Decimal(variant.scale ?? 1);
  const held = new Map<string, Decimal>();
  const holding = (wallet: string, coin: string) => held.get(`${wallet}|${coin}`) ?? ZERO;
  const change = (wallet: string, coin: string, by: Decimal) => held.set(`${wallet}|${coin}`, holding(wallet, coin).plus(by));
  const txs: Transaction[] = [];
  /** Coins on their way back, by coin. */
  const underway = new Map<string, { at: number; wallet: string; amount: Decimal }>();
  const comeBack = (until: number) => {
    for (const [coin, back] of [...underway].sort((a, b) => a[1].at - b[1].at)) {
      if (back.at >= until) continue;
      underway.delete(coin);
      add(back.at, back.wallet, 'deposit', { in: [back.amount, coin] });
      change(back.wallet, coin, back.amount);
    }
  };
  const add = (at: number, wallet: string, label: TxLabel, sides: { out?: [Decimal, string]; in?: [Decimal, string]; fee?: [Decimal, string]; hash?: string | undefined }) => {
    // in order of time; the two rows of a transfer stay together
    if (label !== 'deposit') comeBack(at);
    const n = txs.length + 1;
    const side = ([amount, asset]: [Decimal, string]) => ({ amount: amount.times(k).toFixed(), asset });
    txs.push({
      id: `s${seed}-${n}`,
      timestamp: at,
      wallet,
      label,
      source: { importer: 'test', fileName: 'random.csv', line: n, rawLabel: label },
      ...(sides.out ? { outgoing: side(sides.out) } : {}),
      ...(sides.in ? { incoming: side(sides.in) } : {}),
      ...(sides.fee ? { fee: side(sides.fee) } : {}),
      ...(sides.hash ? { externalId: sides.hash } : {}),
    });
  };
  const holders = (wallets: string[]) => wallets.flatMap((w) => COINS.filter((c) => holding(w, c).greaterThan('0.0001')).map((c) => [w, c] as const));
  const part = (amount: Decimal) => (rnd() < 0.25 ? amount : amount.times(0.1 + 0.85 * rnd()).toDecimalPlaces(8, Decimal.ROUND_DOWN));
  const market = (coin: string, at: number) => priceOf(coin, at).times(0.99 + 0.02 * rnd());

  const start = START + (variant.wide ? (seed % 4) * 365 * DAY : 0);
  EXCHANGES.forEach((w, i) => add(start - DAY + i * MINUTE, w, 'non-taxable-in', { in: [new Decimal(10_000_000), 'EUR'] }));
  let at = start;
  /** Purchases on the savings account, sold about a year later: on the last day of the holding period or the day after. */
  const savings: { at: number; coin: Coin; amount: Decimal }[] = [];
  /** The oldest savings a year after their purchase, with a little of the next ones, once that day has come near. */
  const sellSavings = (): boolean => {
    const oldest = savings[0];
    if (!oldest || oldest.at + 365 * DAY > at + 10 * DAY) return false;
    savings.shift();
    const { coin } = oldest;
    const amount = Decimal.min(oldest.amount.times('1.1').toDecimalPlaces(8), holding(SAVINGS, coin));
    at = nearMidnight(Math.max(at, oldest.at + (365 + (rnd() < 0.5 ? 0 : 1)) * DAY), rnd);
    if (!amount.greaterThan(0)) return false;
    add(at, SAVINGS, 'trade', { out: [amount, coin], in: [amount.times(market(coin, at)).toDecimalPlaces(2), 'EUR'] });
    change(SAVINGS, coin, amount.negated());
    return true;
  };
  /** One step of a wide history that the usual ones do not have. */
  const wideStep = () => {
    const op = rnd();
    const wallet = pick(EXCHANGES);
    if (op < 0.12) {
      const coin = pick(COINS);
      const eur = new Decimal(50 + rnd() * 450).toDecimalPlaces(2);
      const amount = eur.dividedBy(market(coin, at)).toDecimalPlaces(8, Decimal.ROUND_DOWN);
      add(at, SAVINGS, 'trade', { out: [eur, 'EUR'], in: [amount, coin] });
      change(SAVINGS, coin, amount);
      savings.push({ at, coin, amount });
    } else if (op < 0.22) {
      // some of the third coin, for later fees
      const eur = new Decimal(20 + rnd() * 200).toDecimalPlaces(2);
      const amount = eur.dividedBy(market(FEE_COIN, at)).toDecimalPlaces(8, Decimal.ROUND_DOWN);
      add(at, wallet, 'trade', { out: [eur, 'EUR'], in: [amount, FEE_COIN] });
      change(wallet, FEE_COIN, amount);
    } else if (op < 0.4) {
      // a purchase, its fee kept back from the coins bought or paid in a third coin
      const coin = pick(COINS);
      const eur = new Decimal(50 + rnd() * 4950).toDecimalPlaces(2);
      const amount = eur.dividedBy(market(coin, at)).toDecimalPlaces(8, Decimal.ROUND_DOWN);
      const fee = coinFee(wallet, rnd() < 0.5 ? coin : FEE_COIN, amount);
      add(at, wallet, 'trade', { out: [eur, 'EUR'], in: [amount, coin], ...(fee ? { fee } : {}) });
      change(wallet, coin, amount);
      if (fee) change(wallet, fee[1], fee[0].negated());
    } else if (op < 0.68) {
      // a sale or a swap, its fee in the coin given, the coin received or a third one
      const [from, coin] = pick(holders(EXCHANGES).concat([[wallet, 'BTC']]));
      const amount = part(holding(from, coin).times('0.99'));
      if (!amount.greaterThan(0)) return;
      const other = coin === 'BTC' ? 'ETH' : 'BTC';
      const swap = rnd() < 0.6;
      const got = swap
        ? amount.times(market(coin, at)).dividedBy(priceOf(other, at)).toDecimalPlaces(8, Decimal.ROUND_DOWN)
        : amount.times(market(coin, at)).toDecimalPlaces(2);
      const kind = rnd();
      const fee = kind < 0.35 ? coinFee(from, coin, amount) : kind < 0.7 && swap ? coinFee(from, other, got) : coinFee(from, FEE_COIN, amount);
      add(at, from, 'trade', { out: [amount, coin], in: [got, swap ? other : 'EUR'], ...(fee ? { fee } : {}) });
      change(from, coin, amount.negated());
      if (swap) change(from, other, got);
      if (fee) change(from, fee[1], fee[0].negated());
    } else if (op < 0.92) {
      // paid with coins, given away, or a network fee alone
      const choice = holders(WALLETS);
      if (choice.length === 0) return;
      const [from, coin] = pick(choice);
      const label = pick(['payment', 'gift-out', 'redeemed', 'fee'] as const);
      const amount = label === 'fee' ? new Decimal('0.0001') : part(holding(from, coin));
      add(at, from, label, label === 'fee' ? { fee: [amount, coin] } : { out: [amount, coin] });
      change(from, coin, amount.negated());
    } else {
      const amount = new Decimal(0.01 + rnd() * 0.2).toDecimalPlaces(8);
      add(at, 'Ledger', 'airdrop', { in: [amount, 'ETH'] });
      change('Ledger', 'ETH', amount);
    }
  };
  /** 0.1 % of a trade's amount in one of its coins, or a little of a third coin; none if the wallet has too little. */
  const coinFee = (wallet: string, coin: string, amount: Decimal): [Decimal, string] | undefined => {
    const fee = coin === FEE_COIN ? new Decimal('0.005') : amount.times('0.001').toDecimalPlaces(8);
    return fee.greaterThan(0) && (coin !== FEE_COIN || holding(wallet, coin).greaterThan(fee)) ? [fee, coin] : undefined;
  };

  const goAway = () => {
    const choice = holders(WALLETS).filter(([, coin]) => !underway.has(coin));
    if (choice.length === 0) return;
    const [from, coin] = pick(choice);
    // some of them stay, to be sold meanwhile
    const amount = holding(from, coin).times(0.2 + 0.5 * rnd()).toDecimalPlaces(8, Decimal.ROUND_DOWN);
    if (!amount.greaterThan(0)) return;
    const kind = rnd();
    const received = kind < 0.4 ? amount.minus(amount.times('0.0005').toDecimalPlaces(8)) : kind < 0.6 ? amount.plus('0.000000001234') : amount;
    add(at, from, 'withdrawal', { out: [amount, coin] });
    change(from, coin, amount.negated());
    underway.set(coin, { at: at + 3 * HOUR + Math.floor(rnd() * 6.8 * DAY), wallet: from, amount: received });
  };

  let firstBuy = true;
  let roundTrip = false;
  const steps = 120 + Math.floor(rnd() * 80);
  for (let i = 0; i < steps; i++) {
    const gap = HOUR + Math.floor(rnd() * 10 * DAY);
    if (variant.roundTripFrom !== undefined && !roundTrip && i >= variant.roundTripFrom && gap >= DAY) {
      const [from, coin] = holders(WALLETS)[0] ?? [];
      if (from && coin) {
        roundTrip = true;
        const amount = holding(from, coin).dividedBy(2).toDecimalPlaces(8, Decimal.ROUND_DOWN);
        const t = at + gap / 2;
        add(t, from, 'withdrawal', { out: [amount, coin] });
        add(t + 10 * MINUTE, COLD, 'deposit', { in: [amount, coin] });
        add(t + 20 * MINUTE, COLD, 'withdrawal', { out: [amount, coin] });
        add(t + 30 * MINUTE, from, 'deposit', { in: [amount, coin] });
      }
    }
    at += gap;
    if (variant.returns && rnd() < 0.2) {
      goAway();
      continue;
    }
    if (variant.wide) {
      if (sellSavings()) continue;
      if (rnd() < 0.5) at = nearMidnight(at, rnd);
      if (rnd() < 0.4) {
        wideStep();
        continue;
      }
    }
    const op = rnd();
    if (op < 0.3) {
      // a purchase for euros, sometimes with a euro fee
      const [wallet, coin] = [pick(EXCHANGES), pick(COINS)];
      const eur = new Decimal(50 + rnd() * 4950).toDecimalPlaces(2);
      const amount = eur.dividedBy(market(coin, at)).toDecimalPlaces(8, Decimal.ROUND_DOWN);
      const fee = rnd() < 0.5 ? eur.times('0.005').toDecimalPlaces(2) : undefined;
      if (variant.splitFirstBuy && firstBuy) {
        const [a, e, f] = [amount.dividedBy(2), eur.dividedBy(2), fee?.dividedBy(2)];
        add(at, wallet, 'trade', { out: [e, 'EUR'], in: [a, coin], ...(f ? { fee: [f, 'EUR'] } : {}) });
        add(at, wallet, 'trade', { out: [eur.minus(e), 'EUR'], in: [amount.minus(a), coin], ...(f && fee ? { fee: [fee.minus(f), 'EUR'] } : {}) });
      } else add(at, wallet, 'trade', { out: [eur, 'EUR'], in: [amount, coin], ...(fee ? { fee: [fee, 'EUR'] } : {}) });
      firstBuy = false;
      change(wallet, coin, amount);
    } else if (op < 0.48) {
      // a sale for euros
      const choice = holders(EXCHANGES);
      if (choice.length === 0) continue;
      const [wallet, coin] = pick(choice);
      const amount = part(holding(wallet, coin));
      add(at, wallet, 'trade', { out: [amount, coin], in: [amount.times(market(coin, at)).toDecimalPlaces(2), 'EUR'], ...(rnd() < 0.3 ? { fee: [new Decimal('1.5'), 'EUR'] } : {}) });
      change(wallet, coin, amount.negated());
    } else if (op < 0.56) {
      // a swap of one coin for the other
      const choice = holders(EXCHANGES);
      if (choice.length === 0) continue;
      const [wallet, coin] = pick(choice);
      const other = coin === 'BTC' ? 'ETH' : 'BTC';
      const amount = part(holding(wallet, coin));
      const got = amount.times(market(coin, at)).dividedBy(priceOf(other, at)).toDecimalPlaces(8, Decimal.ROUND_DOWN);
      add(at, wallet, 'trade', { out: [amount, coin], in: [got, other] });
      change(wallet, coin, amount.negated());
      change(wallet, other, got);
    } else if (op < 0.8) {
      // a transfer to another own wallet: a network fee kept back, a fee of its own, or more digits at the arrival
      const choice = holders(WALLETS);
      if (choice.length === 0) continue;
      const [from, coin] = pick(choice);
      const to = pick(WALLETS.filter((w) => w !== from));
      const kind = rnd();
      const fee = kind < 0.3 ? new Decimal('0.0001') : undefined;
      const amount = part(holding(from, coin).minus(fee ?? 0));
      if (!amount.greaterThan(0)) continue;
      const received = kind < 0.3 ? amount : kind < 0.6 ? amount.minus(amount.times('0.0005').toDecimalPlaces(8)) : kind < 0.75 ? amount.plus('0.000000001234') : amount;
      const own = holding(to, coin);
      const hash = variant.slow && rnd() < 0.5 ? `0x${(seed * 1000 + txs.length).toString(16).padStart(64, '0')}` : undefined;
      const takes = hash ? Math.floor(rnd() * 3 * DAY) : variant.slow ? (30 + Math.floor(rnd() * 85)) * MINUTE : (1 + Math.floor(rnd() * 30)) * MINUTE;
      add(at, from, 'withdrawal', { out: [amount, coin], ...(fee ? { fee: [fee, coin] } : {}), hash });
      add(at + takes, to, 'deposit', { in: [received, coin], hash });
      change(from, coin, amount.plus(fee ?? 0).negated());
      change(to, coin, received);
      if (variant.slow && !hash && rnd() < 0.8) {
        // mostly no more than the wallet has of its own, sometimes also of the coins that are coming
        const leaves = rnd() < 0.7 ? part(own) : own.plus(part(received));
        const then = at + 20 * MINUTE;
        if (!leaves.greaterThan(0)) continue;
        if (to === 'Ledger' || rnd() < 0.3) add(then, to, pick(['payment', 'gift-out'] as const), { out: [leaves, coin] });
        else add(then, to, 'trade', { out: [leaves, coin], in: [leaves.times(market(coin, then)).toDecimalPlaces(2), 'EUR'] });
        change(to, coin, leaves.negated());
      }
    } else if (op < 0.93) {
      // a staking reward
      const amount = new Decimal(0.001 + rnd() * 0.05).toDecimalPlaces(8);
      add(at, 'Ledger', 'staking', { in: [amount, 'ETH'] });
      change('Ledger', 'ETH', amount);
    } else {
      // more sold than was held: the history before is missing
      const [wallet, coin] = [pick(EXCHANGES), pick(COINS)];
      const amount = holding(wallet, coin).plus(new Decimal(0.01 + rnd()).toDecimalPlaces(8));
      add(at, wallet, 'trade', { out: [amount, coin], in: [amount.times(market(coin, at)).toDecimalPlaces(2), 'EUR'] });
      held.set(`${wallet}|${coin}`, ZERO);
    }
  }
  comeBack(Infinity);
  return txs;
}

/** 22:30 or 23:30 UTC of a day, never before `at`: in Berlin before or after midnight, depending on the season. */
function nearMidnight(at: number, rnd: () => number): number {
  const t = Math.floor(at / DAY) * DAY + (rnd() < 0.5 ? 22.5 : 23.5) * HOUR;
  return t < at ? t + DAY : t;
}

/** The engine with the prices it asks for, from the same curve. */
export function run(transactions: Transaction[], costBasisScope: CostBasisScope = 'per-wallet', settings: Partial<EngineSettings> = {}, overrides: UserOverrides = {}): EngineResult {
  const input = { transactions, settings: { ...settings, costBasisScope }, overrides };
  const points: PricePoint[] = collectPriceRequests(input).map((r) => ({
    asset: r.asset,
    timestamp: r.timestamp,
    eur: priceOf(r.asset, r.timestamp).toString(),
    source: { provider: 'test', pair: `${r.asset}/EUR`, method: 'fixed', at: new Date(r.timestamp).toISOString() },
  }));
  return calculate({ ...input, prices: createPriceBook(points) });
}
