import { describe, expect, it } from 'vitest';
import { MANUAL_ENTRY, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { moneyTrades } from '../../src/checks/market.js';
import { confirmKey, manualPriceKey, priceChoiceKey, type EngineInput, type PricePoint } from '../../src/types.js';
import { funded, prices, textOf, ts, tx } from '../helpers.js';

const p = prices([
  { asset: 'BTC', date: '2024-03-01', eur: '60000' },
  { asset: 'ETH', date: '2024-03-01', eur: '3000' },
]);

const byHand = (t: Transaction): Transaction => ({ ...t, source: { ...t.source, importer: MANUAL_ENTRY } });
const issuesOf = (transactions: Transaction[], overrides = {}) =>
  calculate({ transactions, prices: p, overrides }).issues.filter((i) => i.code === 'unusual-trade-price');

describe('a trade entered by hand far from the market price', () => {
  it('is asked about: 0.5 BTC for 1,000 € (a misplaced decimal point)', () => {
    const entry = byHand(tx('2024-03-01', 'Cash', 'trade', { out: '1000 EUR', in: '0.5 BTC' }));
    const [issue] = issuesOf([entry]);
    expect(issue).toMatchObject({ severity: 'warning', txIds: [entry.id], wallet: 'Cash', asset: 'BTC', amount: '29000' });
    expect(issue!.explanation.find((s) => s.kind === 'warning')!.message).toMatchObject({ key: 'issue.unusualTradePrice', params: { times: 30 } });
    // what is at stake: the gap between the two sides
    expect(issue!.impact).toMatchObject({ level: 'may-change', amountEur: '29000' });
  });

  it('a swap is compared by what both sides are worth', () => {
    expect(issuesOf([byHand(tx('2024-03-01', 'W', 'trade', { out: '2 ETH', in: '1 BTC' }))])).toHaveLength(1);
    expect(issuesOf([byHand(tx('2024-03-01', 'W', 'trade', { out: '20 ETH', in: '1 BTC' }))])).toHaveLength(0);
  });

  it('not for a usual price, a small value, an import, a confirmed value or without a market price', () => {
    expect(issuesOf([byHand(tx('2024-03-01', 'Cash', 'trade', { out: '33000 EUR', in: '0.5 BTC' }))])).toHaveLength(0);
    expect(issuesOf([byHand(tx('2024-03-01', 'Cash', 'trade', { out: '1 EUR', in: '0.0001 BTC' }))])).toHaveLength(0);
    expect(issuesOf([tx('2024-03-01', 'Ex', 'trade', { out: '1000 EUR', in: '0.5 BTC' })])).toHaveLength(0);
    const entry = byHand(tx('2024-03-01', 'Cash', 'trade', { out: '1000 EUR', in: '0.5 BTC' }));
    expect(issuesOf([entry], { transactionValuesEur: { [entry.id]: '1000' } })).toHaveLength(0);
    expect(issuesOf([byHand(tx('2024-03-01', 'Cash', 'trade', { out: '1000 EUR', in: '5 XYZ' }))])).toHaveLength(0);
  });
});

/**
 * The amounts of a swap from a file or a wallet are what happened; its values are prices. The figures here are worked out from
 * BMF 06.03.2025 Rz. 58, 59: what was given is sold for the market value of what came, or, where that cannot be determined, for
 * its own (sentence 3); what came costs the value of what was given. A price that makes one side worth many times the other is
 * hardly that of these coins (Rz. 91): then the coin with the more reliable price gives the value of both.
 */
describe('a swap from a file or a wallet whose two sides are worth very different amounts', () => {
  const book = prices([
    { asset: 'USDC', date: '2024-03-01', eur: '0.95' },
    { asset: 'ABC', date: '2024-03-01', eur: '10' }, // the price of another coin called ABC
  ]);
  const paid = tx('2024-02-01', 'W', 'trade', { out: '900 EUR', in: '1000 USDC' });
  const swap = (sides: Parameters<typeof tx>[3] = { out: '1000 USDC', in: '1000 ABC' }) => tx('2024-03-01', 'W', 'trade', sides);
  const run = (t: Transaction, overrides = {}) => calculate({ transactions: [...funded('W'), paid, t], prices: book, overrides });
  const asked = (r: ReturnType<typeof run>) => r.issues.filter((i) => i.code === 'unusual-trade-price');

  it('is asked about: 950 € given, 10,000 € received; until answered the dollars count, a gain of 50 € and not of 9,100 €', () => {
    const t = swap();
    const r = run(t);
    expect(r.disposals.map((d) => [d.asset, Number(d.proceedsEur), Number(d.gainEur)])).toEqual([['USDC', 950, 50]]);
    expect(r.openLots.filter((l) => l.asset === 'ABC').map((l) => Number(l.remainingCostEur))).toEqual([950]);
    const [issue] = asked(r);
    expect(issue).toMatchObject({ severity: 'warning', txIds: [t.id], wallet: 'W', asset: 'ABC', amount: '9050', sides: { givenEur: '950', receivedEur: '10000', counted: 'given' }, impact: { level: 'may-change', amountEur: '9050' } });
    const text = textOf(issue!.explanation);
    expect(text).toContain('One side is worth 11 times the other');
    expect(text).toContain('Assumed: the price of USDC is right');
    expect(textOf(r.disposals[0]!.explanation)).toContain('Assumed: the price of USDC is right');
  });

  describe('which price is relied on', () => {
    const market = prices([
      { asset: 'USDC', date: '2024-03-01', eur: '0.95' },
      { asset: 'EURC', date: '2024-03-01', eur: '1' },
      { asset: 'BTC', date: '2024-03-01', eur: '60000' },
      { asset: 'ETH', date: '2024-03-01', eur: '3000' },
      { asset: 'ABC', date: '2024-03-01', eur: '10' },
      { asset: 'DEF', date: '2024-03-01', eur: '100' },
    ]);
    /** What was given counts as sold for, what came as bought for; the side taken for both. */
    const values = (out: string, inn: string, overrides = {}) => {
      const t = tx('2024-03-01', 'W', 'trade', { out, in: inn });
      const r = calculate({ transactions: [...funded('W'), t], prices: market, overrides });
      const sold = r.disposals.find((d) => d.txId === t.id)!;
      const [got] = inn.split(' ').slice(1);
      return [Number(sold.proceedsEur), Number(r.openLots.find((l) => l.asset === got)!.remainingCostEur), asked(r)[0]?.sides?.counted];
    };

    it('a stablecoin before BTC, BTC before ETH, ETH before the others, on whichever side it stands', () => {
      expect(values('1 ETH', '1000 ABC')).toEqual([3000, 3000, 'given']);
      expect(values('1000 ABC', '1 ETH')).toEqual([3000, 3000, 'received']);
      expect(values('0.1 BTC', '10 ETH')).toEqual([6000, 6000, 'given']);
      expect(values('10 ETH', '0.1 BTC')).toEqual([6000, 6000, 'received']);
      expect(values('1000 USDC', '1 BTC')).toEqual([950, 950, 'given']);
      expect(values('1 ETH', '100 USDC')).toEqual([95, 95, 'received']);
    });

    it('neither: both prices stay, what was given is sold for the value of what came', () => {
      expect(values('100 ABC', '100 DEF')).toEqual([10000, 1000, undefined]);
      expect(values('1000 USDC', '10000 EURC')).toEqual([10000, 950, undefined]);
    });

    it('a usual difference: each side keeps its own price', () => {
      expect(values('1 ETH', '250 ABC')).toEqual([2500, 3000, undefined]);
    });

    it('a price the user set by hand is that of the coin: both stay', () => {
      const manualPrices = { [manualPriceKey('ABC', ts('2024-03-01'))]: { eur: '12', reason: 'statement of the exchange' } };
      expect(values('1000 USDC', '1000 ABC', { manualPrices })).toEqual([12000, 950, undefined]);
    });
  });

  it('valued by what was given: 1,000 USDC sold for 950 €, a gain of 50 €, and ABC cost 950 €', () => {
    const t = swap();
    const r = run(t, { transactionValuesEur: { [t.id]: '950' } });
    expect(asked(r)).toEqual([]);
    expect(r.disposals.map((d) => Number(d.gainEur))).toEqual([50]);
    expect(r.openLots.filter((l) => l.asset === 'ABC').map((l) => Number(l.remainingCostEur))).toEqual([950]);
  });

  it('confirmed: the question goes, both prices count, the sale names it', () => {
    const t = swap();
    const after = run(t, { confirmed: { [confirmKey(t.id, 'unusual-trade-price')]: true } });
    expect(asked(after)).toEqual([]);
    expect(after.disposals.map((d) => [Number(d.proceedsEur), Number(d.gainEur)])).toEqual([[10000, 9100]]);
    expect(after.openLots.filter((l) => l.asset === 'ABC').map((l) => Number(l.remainingCostEur))).toEqual([950]);
    expect(textOf(after.disposals[0]!.explanation)).toContain('You confirmed: the two sides are right');
  });

  it('not for a usual difference, a small value, a side without a price or a side in money', () => {
    expect(asked(run(swap({ out: '1000 USDC', in: '250 ABC' })))).toEqual([]); // 950 € for 2,500 €
    expect(asked(run(swap({ out: '1 USDC', in: '0.9 ABC' })))).toEqual([]); // 0.95 € for 9 €
    expect(asked(run(swap({ out: '1000 USDC', in: '1000 XYZ' })))).toEqual([]);
    expect(asked(run(swap({ out: '1000 USDC', in: '50 EUR' })))).toEqual([]); // the money is the price
  });

  it('two exchanges that disagree about a coin of it are asked about first; the second price settles both', () => {
    const doubted = prices([{ asset: 'USDC', date: '2024-03-01', eur: '0.95' }, { asset: 'ABC', date: '2024-03-01', eur: '10' }]);
    const checked: typeof doubted = {
      get: (asset, timestamp) => {
        const found = doubted.get(asset, timestamp);
        return found && asset === 'ABC' ? { ...found, check: { provider: 'Other', pair: 'ABC/EUR', method: 'close', at: found.source.at, eur: '0.95', deviation: '9.526' } } : found;
      },
    };
    const t = swap();
    const codes = (overrides = {}) => calculate({ transactions: [...funded('W'), paid, t], prices: checked, overrides }).issues.map((i) => i.code);
    expect(codes()).toEqual(['uncertain-price']);
    expect(codes({ priceChoices: { [priceChoiceKey(t.id, 'ABC')]: 'check' } })).toEqual([]);
    expect(codes({ priceChoices: { [priceChoiceKey(t.id, 'ABC')]: 'primary' } })).toEqual(['unusual-trade-price']);
  });

  it('a trade entered by hand is asked about once, and can be confirmed as well', () => {
    const t = byHand(swap());
    expect(asked(run(t)).map((i) => i.explanation.find((x) => x.kind === 'warning')!.message.key)).toEqual(['issue.unusualTradePrice']);
    const after = run(t, { confirmed: { [confirmKey(t.id, 'unusual-trade-price')]: true } });
    expect(asked(after)).toEqual([]);
    expect(textOf(after.disposals[0]!.explanation)).toContain('You confirmed: the two sides are right');
  });
});

/** The money paid is the price of a trade, so nothing is valued at the market: 1 BTC for 400 € and sold for 40,000 € is a gain of 39,600 €. Asked about all the same. */
describe('coins bought or sold for money far from the market', () => {
  const bought = tx('2024-02-01', 'W', 'trade', { out: '400 EUR', in: '1 BTC' });
  const sold = tx('2024-03-01', 'W', 'trade', { out: '1 BTC', in: '40000 EUR' });
  const point = (date: string, asset: string, eur: string): PricePoint => ({ asset, timestamp: ts(date), eur, source: { provider: 'Exchange', pair: `${asset}/EUR`, method: 'hourly-close', at: `${date}T12:00:00Z` } });
  const market = [point('2024-02-01', 'BTC', '40000'), point('2024-03-01', 'BTC', '41000')];
  const run = (transactions: Transaction[], more: Partial<EngineInput> = {}) => calculate({ transactions: [...funded('W'), ...transactions], prices: prices([]), marketPrices: market, ...more });
  const asked = (r: ReturnType<typeof run>) => r.issues.filter((i) => i.code === 'unusual-trade-price');

  it('is asked about, with the amounts and what may be wrong; the calculation keeps what was paid', () => {
    const r = run([bought, sold]);
    expect(Number(r.disposals[0]!.gainEur)).toBe(39600);
    expect(asked(r)).toMatchObject([
      { severity: 'warning', txIds: [bought.id], wallet: 'W', asset: 'BTC', amount: '39600', sides: { givenEur: '400', receivedEur: '40000' }, impact: { level: 'may-change', amountEur: '39600' } },
    ]);
    expect(textOf(asked(r)[0]!.explanation)).toContain('Bought in “W” on 2024-02-01: 1 BTC for €400.00, at the market €40,000.00 (Exchange BTC/EUR). One of the two amounts is 100 times the other');
  });

  it('a sale the other way round: 1 BTC for 400,000 €', () => {
    const r = run([{ ...bought, outgoing: { asset: 'EUR', amount: '40000' } }, { ...sold, incoming: { asset: 'EUR', amount: '400000' } }]);
    expect(asked(r)).toMatchObject([{ txIds: [sold.id], sides: { givenEur: '41000', receivedEur: '400000' } }]);
  });

  it('dollars count at their rate; without it nobody knows', () => {
    const paid = { ...bought, outgoing: { asset: 'USD', amount: '400' } };
    const rate = prices([{ asset: 'USD', date: '2024-02-01', eur: '0.9' }]);
    expect(asked(run([paid], { prices: rate }))).toMatchObject([{ sides: { givenEur: '360', receivedEur: '40000' } }]);
    expect(asked(run([paid]))).toEqual([]);
  });

  it('not for a usual price, a small value, without a market price, nor once the numbers were confirmed or corrected', () => {
    expect(asked(run([{ ...bought, outgoing: { asset: 'EUR', amount: '20000' } }]))).toEqual([]);
    expect(asked(run([{ ...bought, incoming: { asset: 'BTC', amount: '0.0002' }, outgoing: { asset: 'EUR', amount: '0.08' } }]))).toEqual([]);
    expect(asked(run([bought], { marketPrices: [] }))).toEqual([]);
    expect(asked(run([bought], { overrides: { confirmed: { [confirmKey(bought.id, 'unusual-trade-price')]: true } } }))).toEqual([]);
    const right = byHand(tx('2024-02-01', 'W', 'trade', { out: '40000 EUR', in: '1 BTC' }));
    expect(asked(run([bought, right], { overrides: { replacements: { [bought.id]: right.id } } }))).toEqual([]);
  });

  it('names the trades to look up, at the time they are calculated with', () => {
    const entry = byHand(tx('2024-02-02', 'W', 'trade', { out: '500 EUR', in: '1 ETH' }));
    const swap = tx('2024-02-03', 'W', 'trade', { out: '1 BTC', in: '15 ETH' });
    const at = ts('2024-03-01');
    expect(moneyTrades({ transactions: [bought, sold, entry, swap], overrides: { timestamps: { [bought.id]: at } } })).toEqual([
      { txId: bought.id, timestamp: at, coin: bought.incoming, money: bought.outgoing },
      { txId: sold.id, timestamp: sold.timestamp, coin: sold.outgoing, money: sold.incoming },
    ]);
  });
});
