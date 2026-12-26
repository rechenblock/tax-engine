import { describe, expect, it } from 'vitest';
import { MANUAL_ENTRY, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { confirmKey, priceChoiceKey } from '../../src/types.js';
import { funded, prices, textOf, tx } from '../helpers.js';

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
 * BMF 06.03.2025 Rz. 58, 59: what was given is sold for the market value of what came, what came costs that of what was given.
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

  it('is asked about: 950 € given, 10,000 € received, a gain of 9,100 € that hardly was one', () => {
    const t = swap();
    const r = run(t);
    expect(r.disposals.map((d) => [d.asset, Number(d.proceedsEur), Number(d.gainEur)])).toEqual([['USDC', 10000, 9100]]);
    const [issue] = asked(r);
    expect(issue).toMatchObject({ severity: 'warning', txIds: [t.id], wallet: 'W', asset: 'ABC', amount: '9050', sides: { givenEur: '950', receivedEur: '10000' }, impact: { level: 'may-change', amountEur: '9050' } });
    const text = textOf(issue!.explanation);
    expect(text).toContain('One side is worth 11 times the other');
    expect(text).toContain('Assumed: both prices are right');
  });

  it('valued by what was given: 1,000 USDC sold for 950 €, a gain of 50 €, and ABC cost 950 €', () => {
    const t = swap();
    const r = run(t, { transactionValuesEur: { [t.id]: '950' } });
    expect(asked(r)).toEqual([]);
    expect(r.disposals.map((d) => Number(d.gainEur))).toEqual([50]);
    expect(r.openLots.filter((l) => l.asset === 'ABC').map((l) => Number(l.remainingCostEur))).toEqual([950]);
  });

  it('confirmed: the question goes, the figures stay, the sale names it', () => {
    const t = swap();
    const [before, after] = [run(t), run(t, { confirmed: { [confirmKey(t.id, 'unusual-trade-price')]: true } })];
    expect(asked(after)).toEqual([]);
    const figures = (r: ReturnType<typeof run>) => [r.years.map((y) => y.privateSales.totalNetEur), r.disposals.map((d) => [d.proceedsEur, d.costEur, d.gainEur]), r.openLots.map((l) => [l.asset, l.remainingAmount, l.remainingCostEur])];
    expect(figures(after)).toEqual(figures(before));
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
