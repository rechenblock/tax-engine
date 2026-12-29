import { describe, expect, it } from 'vitest';
import type { Transaction } from '../model/index.js';
import { calculate } from '../engine.js';
import { LANGUAGES, createFormatter, renderExplanation } from '../explain/render.js';
import { germany } from '../jurisdictions/de/index.js';
import { prices, ts, tx } from '../../test/helpers.js';
import { history, priceOf, random } from '../../test/properties/random-history.js';
import type { EngineInput, EngineResult, EngineSettings, PriceBook, UserOverrides } from '../types.js';
import { coinsLeftAt } from './coins-left.js';
import { figuresOfYear, salesOfYear } from './figures.js';
import { compareOwnFigures } from './search.js';
import { figureKey, type FigureComparison, type OwnFigures, type WayId } from './types.js';
import { waysFor, type Way } from './ways.js';

const PRICES = prices([
  { asset: 'BTC', date: '2024-02-01', eur: '40000' },
  { asset: 'BTC', date: '2024-03-01', eur: '50000' },
  { asset: 'BTC', date: '2024-04-01', eur: '60000' },
  { asset: 'ETH', date: '2024-03-01', eur: '2500' },
  { asset: 'ETH', date: '2024-02-01', eur: '2000' },
]);

const input = (transactions: Transaction[], settings: Partial<EngineSettings> = {}): EngineInput => ({ transactions, prices: PRICES, settings });
const found = (c: FigureComparison) => c.best?.reasons.map((r) => r.way) ?? [];

/** Bought for 30,000 €, moved to a wallet at a price of 50,000 €, sold there for 60,000 €. */
const MOVED = () => [
  tx('2024-01-10', 'Exchange', 'trade', { out: '30000 EUR', in: '1 BTC' }),
  tx('2024-03-01', 'Exchange', 'withdrawal', { out: '1 BTC' }),
  tx('2024-03-01', 'Ledger', 'deposit', { in: '1 BTC' }),
  tx('2024-04-01', 'Ledger', 'trade', { out: '1 BTC', in: '60000 EUR' }),
];

describe('what another calculation does differently', () => {
  it('nothing to explain when the figures are the same but for rounding', () => {
    const c = compareOwnFigures(input(MOVED()), { year: '29999.6' }, 2024);
    expect(c).toMatchObject({ entered: 1, differing: 0, alternatives: [] });
    expect(c.best).toBeUndefined();
  });

  it('a move counted as a new purchase: the sale after it gives less, and nothing is left to explain', () => {
    const c = compareOwnFigures(input(MOVED()), { year: '10000' }, 2024);
    expect(c.best).toMatchObject({ fits: true, oursEur: '30000.00', yoursEur: '10000.00', restEur: '0.00' });
    expect(found(c)).toEqual(['transfers-new-purchase']);
    expect(c.best!.reasons[0]!.changeEur).toBe('-20000.00');
    expect(c.best!.explains).toEqual(['year']);
    expect(c.best!.reasons[0]!.explanation.map((s) => s.rule)).toContain('DE.TRANSFER');
  });

  it('two reasons at once: each with what it changes, together the whole difference', () => {
    const t = [
      tx('2022-01-10', 'Exchange', 'trade', { out: '10000 EUR', in: '1 BTC' }),
      tx('2024-02-01', 'Exchange', 'trade', { out: '40000 EUR', in: '1 BTC', fee: '100 EUR' }),
      tx('2024-03-01', 'Exchange', 'trade', { out: '1.5 BTC', in: '75000 EUR', fee: '300 EUR' }),
      tx('2024-04-01', 'Exchange', 'trade', { out: '0.5 BTC', in: '30000 EUR', fee: '50 EUR' }),
    ];
    // the last bought first, without fees: 1 BTC of 2024 with 10,000 €; the rest is of 2022
    const c = compareOwnFigures(input(t), { year: '10000', [figureKey.sale('BTC', t[2]!.id)]: '10000', [figureKey.sale('BTC', t[3]!.id)]: '0' }, 2024);
    expect(found(c).sort()).toEqual(['fees-left-out', 'last-in-first-out']);
    const { oursEur, reasons, restEur, yoursEur } = c.best!;
    expect(reasons.reduce((s, r) => s + Number(r.changeEur), Number(oursEur) + Number(restEur))).toBeCloseTo(Number(yoursEur), 2);
  });

  it('one figure is met by more than one way: the others are named, a second figure tells them apart', () => {
    // 1 BTC each at 30,000 and 40,000 €, one sold: LIFO and "one wallet missing" both give 10,000 less
    const t = [
      tx('2024-01-10', 'A', 'trade', { out: '30000 EUR', in: '1 BTC' }),
      tx('2024-02-01', 'A', 'trade', { out: '40000 EUR', in: '1 BTC' }),
      tx('2024-03-01', 'A', 'trade', { out: '1 BTC', in: '50000 EUR' }),
      tx('2024-02-01', 'B', 'trade', { out: '2000 EUR', in: '1 ETH' }),
      tx('2024-03-01', 'B', 'trade', { out: '1 ETH', in: '12000 EUR' }),
    ];
    const one = compareOwnFigures(input(t), { year: '20000' }, 2024);
    expect([one.best!, ...one.alternatives].map((w) => w.reasons.map((r) => r.way).join()).sort()).toEqual(['last-in-first-out', 'wallet-left-out']);
    const two = compareOwnFigures(input(t), { year: '20000', [figureKey.coin('BTC')]: '10000' }, 2024);
    expect(found(two)).toEqual(['last-in-first-out']);
    expect(two.alternatives).toEqual([]);
  });

  it('a figure no known way leads to has no reason', () => {
    const c = compareOwnFigures(input(MOVED()), { year: '-123456' }, 2024);
    expect(c.differing).toBe(1);
    expect(c.best).toBeUndefined();
  });

  it('one figure half explained is a guess, not a reason; with a second figure met it is one', () => {
    // moves as new purchases give 10,000 instead of 30,000: 18,000 is on the way there, but not it
    expect(compareOwnFigures(input(MOVED()), { year: '18000' }, 2024).best).toBeUndefined();
    const t = [...MOVED(), tx('2024-02-01', 'Other', 'trade', { out: '2000 EUR', in: '1 ETH' }), tx('2024-03-01', 'Other', 'trade', { out: '1 ETH', in: '2500 EUR' })];
    const c = compareOwnFigures(input(t), { [figureKey.coin('BTC')]: '10000', [figureKey.coin('ETH')]: '-7000' }, 2024);
    expect(found(c)).toEqual(['transfers-new-purchase']);
    expect(c.best).toMatchObject({ fits: false, explains: [figureKey.coin('BTC')], restEur: '-7500.00' });
  });

  it('says when other prices alone can make the difference', () => {
    const t = [tx('2024-02-01', 'A', 'trade', { out: '40000 EUR', in: '1 BTC' }), tx('2024-03-01', 'A', 'trade', { out: '1 BTC', in: '20 ETH' })];
    expect(compareOwnFigures(input(t), { year: '10200' }, 2024).pricesMayExplain).toBe(true);
    expect(compareOwnFigures(input(t), { year: '15000' }, 2024).pricesMayExplain).toBe(false);
  });

  it('a reward of the next year moved into this one by a corrected time counts for its ways', () => {
    const reward = tx('2025-01-01', 'A', 'staking', { in: '1 ETH' });
    const ids = (overrides: UserOverrides) => {
      const i = { ...input([reward]), overrides };
      return waysFor(i, calculate(i), 2024).map((w) => w.id);
    };
    expect(ids({})).not.toContain('rewards-added');
    expect(ids({ timestamps: { [reward.id]: ts('2024-12-31') } })).toContain('rewards-added');
  });

  it('follows the settings: with one queue for all wallets the other view is the queue per wallet', () => {
    const base = (settings: Partial<EngineSettings>) => {
      const i = input(MOVED(), settings);
      return waysFor(i, calculate(i), 2024).map((w) => w.id);
    };
    expect(base({})).toContain('one-queue');
    expect(base({ costBasisScope: 'universal' })).toContain('queue-per-wallet');
    expect(base({ cryptoFeeTreatment: 'neutral' })).not.toContain('fee-coins-not-sold');
  });

  it('keeps to the number of calculations allowed, and answers a second question from those made before', () => {
    const t = history(5000, { wide: true });
    const i: EngineInput = { transactions: t, prices: MARKET };
    const year = yearOf(i);
    let asked = 0;
    const counting: EngineInput = { ...i, prices: { get: (a, at) => (at === t.find((x) => x.label === 'staking')?.timestamp && asked++, MARKET.get(a, at)) } };
    const cache = new Map();
    compareOwnFigures(counting, { year: '1' }, year, { cache });
    const first = asked;
    compareOwnFigures(counting, { year: '2' }, year, { cache });
    expect(asked - first).toBeLessThan(first / 5);
    asked = 0;
    compareOwnFigures(counting, { year: '1' }, year, { maxRuns: 3 });
    expect(asked).toBeLessThanOrEqual(8);
  });

  it('every way is explained in every language', () => {
    const f = createFormatter();
    const ways: WayId[] = ['transfers-sold', 'transfers-new-purchase', 'one-queue', 'queue-per-wallet', 'last-in-first-out', 'average-cost', 'fees-left-out', 'fee-coins-not-sold', 'swap-fee-in-cost', 'swap-fee-in-sale', 'swaps-not-sold', 'rewards-cost-nothing', 'rewards-left-out', 'tax-free-too', 'rewards-added', 'wallet-left-out'];
    for (const way of ways) for (const l of LANGUAGES) expect(renderExplanation(germany.explainWay(way, 'Ledger'), f, l).every((s) => s.length > 5 && !s.includes('undefined')), `${way} ${l}`).toBe(true);
  });
});

/** Any price at any time (random histories). */
const MARKET: PriceBook = { get: (asset, timestamp) => (asset === 'EUR' ? undefined : { asset, timestamp, eur: priceOf(asset, timestamp).toFixed(), source: { provider: 'test', pair: `${asset}/EUR`, method: 'curve', at: '' } }) };
/** The same market seen by somebody else: every day's price up to half a percent off. */
const otherPrices = (seed: number): PriceBook => {
  const rnd = random(seed);
  const days = new Map<string, number>();
  return {
    get(asset, timestamp) {
      const p = MARKET.get(asset, timestamp);
      if (!p) return p;
      const day = `${asset}|${Math.floor(timestamp / 86_400_000)}`;
      if (!days.has(day)) days.set(day, 0.995 + 0.01 * rnd());
      return { ...p, eur: priceOf(asset, timestamp).times(days.get(day)!).toFixed(6) };
    },
  };
};
function yearOf(i: EngineInput): number {
  const years = [...new Set(calculate(i).disposals.map((d) => d.taxYear))].sort();
  return years[Math.floor(years.length / 2)]!;
}

describe('on random histories', () => {
  const SEEDS = Array.from({ length: 4 }, (_, i) => 9000 + i * 7717);

  /** The table somebody would have who calculates in these ways: the year, the coins and every sale. */
  const tableOf = (i: EngineInput, base: EngineResult, ways: Way[], year: number, book: PriceBook): OwnFigures => {
    const theirs = calculate(ways.reduce((x, w) => w.change?.(x, base) ?? x, { ...i, prices: book }));
    const figures = figuresOfYear(theirs, year, ways.reduce((r, w) => ({ ...r, ...w.reading }), {}));
    const sales = salesOfYear(base, year).filter((s) => !s.onlyFee);
    return Object.fromEntries([figureKey.year, ...sales.flatMap((s) => [figureKey.coin(s.asset), s.key])].map((k) => [k, (figures.get(k) ?? 0).toFixed(2)]));
  };

  it('finds the one way another table differs in, also when its prices are others', () => {
    const wrong: string[] = [];
    let asked = 0;
    for (const seed of SEEDS) {
      const i: EngineInput = { transactions: history(seed, { wide: true }), prices: MARKET };
      const base = calculate(i);
      const year = yearOf(i);
      const cache = new Map();
      const ours = tableOf(i, base, [], year, MARKET);
      for (const way of waysFor(i, base, year)) {
        const change = tableOf(i, base, [way], year, MARKET);
        const effect = Object.keys(change).reduce((s, k) => s + Math.abs(Number(change[k]) - Number(ours[k])), 0);
        for (const book of [MARKET, otherPrices(seed)]) {
          // an effect smaller than what the prices make cannot be told from them
          if (effect < (book === MARKET ? 100 : 2000)) continue;
          asked++;
          const c = compareOwnFigures(i, tableOf(i, base, [way], year, book), year, { cache });
          if (c.best?.reasons[0]!.way !== way.id || c.best.reasons.length > (book === MARKET ? 1 : 2)) wrong.push(`${seed} ${way.key}: ${found(c).join(' + ')}`);
        }
      }
    }
    expect(asked).toBeGreaterThan(50);
    // two ways that do the same to a history cannot be told apart
    expect(wrong.length, wrong.join('\n')).toBeLessThanOrEqual(asked * 0.05);
  });

  it('the changes of the reasons always add up from our figure to the other one', () => {
    for (const seed of SEEDS) {
      const i: EngineInput = { transactions: history(seed, { wide: true }), prices: MARKET };
      const year = yearOf(i);
      const base = calculate(i);
      const ways = waysFor(i, base, year).filter((w) => ['transfers-sold', 'average-cost', 'fees-left-out'].includes(w.id));
      const { best } = compareOwnFigures(i, tableOf(i, base, ways, year, otherPrices(seed)), year);
      expect(best).toBeDefined();
      const sum = best!.reasons.reduce((s, r) => s + Number(r.changeEur), Number(best!.oursEur) + Number(best!.restEur));
      expect(sum).toBeCloseTo(Number(best!.yoursEur), 1);
    }
  });
});

describe('coins left at the end of the year', () => {
  const t = () => [
    tx('2024-01-10', 'Exchange', 'trade', { out: '30000 EUR', in: '1 BTC', fee: '0.001 BTC' }),
    tx('2024-03-01', 'Ledger', 'deposit', { in: '0.25 BTC' }),
    tx('2024-04-01', 'Exchange', 'trade', { out: '0.4 BTC', in: '24000 EUR' }),
    tx('2025-04-01', 'Exchange', 'trade', { out: '0.1 BTC', in: '6000 EUR' }),
  ];
  const check = (stated: string) => {
    const transactions = t();
    return { transactions, left: coinsLeftAt(calculate(input(transactions)), transactions, 'BTC', 2024, stated) };
  };

  it('counts up to 31 December, whatever came later; a rounded amount is the same', () => {
    expect(check('0.849').left).toMatchObject({ ours: '0.849', same: true, hints: [] });
    expect(check('0.849001').left.same).toBe(true);
  });

  it('names what has the size of the difference: a transaction, a wallet, the fees', () => {
    const sale = check('1.249');
    expect(sale.left).toMatchObject({ same: false, difference: '0.4', hints: [{ kind: 'transaction', txId: sale.transactions[2]!.id }] });
    expect(check('0.599').left.hints).toContainEqual({ kind: 'wallet', wallet: 'Ledger' });
    expect(check('0.85').left.hints).toEqual([{ kind: 'fees' }]);
    expect(check('0.7').left.hints).toEqual([]);
  });
});
