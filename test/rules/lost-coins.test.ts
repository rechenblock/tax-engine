import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';
import { confirmKey, type EngineSettings } from '../../src/types.js';

/**
 * Lost or stolen coins (DE.LOST): by default no sale and no loss, with a question when coins of the holding period
 * were among them; under the other view (`lostCoins: 'loss'`) a disposal for 0 €.
 */

const PRICES = prices([
  { asset: 'ETH', date: '2024-03-01', eur: '3000' },
  { asset: 'ETH', date: '2025-02-01', eur: '2500' },
  { asset: 'ETH', date: '2025-06-01', eur: '2000' },
  { asset: 'ETH', date: '2025-09-01', eur: '2200' },
]);
// 1 ETH from 2024 (held more than a year when lost), 1 ETH from 2025 (held less), then both stolen, then a later sale
const old = tx('2024-03-01', 'Ledger', 'trade', { out: '3000 EUR', in: '1 ETH' });
const recent = tx('2025-02-01', 'Ledger', 'trade', { out: '2500 EUR', in: '1 ETH' });
const stolen = tx('2025-06-01', 'Ledger', 'lost', { out: '2 ETH' });
const later = tx('2025-06-01', 'Kraken', 'trade', { out: '4000 EUR', in: '2 ETH' });
const sold = tx('2025-09-01', 'Kraken', 'trade', { out: '2 ETH', in: '4400 EUR' });
const history = [old, recent, stolen, later, sold];

const run = (settings: Partial<EngineSettings> = {}, transactions = history) => calculate({ transactions, prices: PRICES, settings });

describe('lost coins, the prevailing view (default)', () => {
  it('no sale, no loss: the coins just leave; the year has only the later sale', () => {
    const r = run();
    expect(r.disposals.map((d) => d.txId)).toEqual([sold.id]);
    expect(r.neutralEvents.find((n) => n.kind === 'lost')).toMatchObject({ amount: '2', asset: 'ETH' });
    expect(r.years.find((y) => y.year === 2025)!.privateSales).toMatchObject({ netEur: '400' });
  });

  it('asks once, naming the part of the holding period and its cost; the other view would deduct 2,500 €', () => {
    const issues = run().issues.filter((i) => i.code === 'lost-coins');
    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue).toMatchObject({ severity: 'info', txIds: [stolen.id], wallet: 'Ledger', asset: 'ETH' });
    expect(issue!.explanation.map((s) => [s.kind, s.message.key])).toEqual([
      ['fact', 'issue.lostCoins'],
      ['assumption', 'issue.lostAssumed'],
      ['advice', 'advice.lostCoins'],
    ]);
    expect(issue!.explanation[0]!.message.params).toMatchObject({ inPeriod: { asset: 'ETH', amount: '1' }, costEur: '2500' });
    expect(issue!.impact.effects.map((e) => [e.year, e.pot, e.deltaEur, e.basis])).toEqual([[2025, 'private-sales', '-2500', 'possibility']]);
    expect(issue!.impact.amountEur).toBe('2500');
  });

  it('the answer "they are lost" settles the question and changes no figure', () => {
    const r = calculate({ transactions: history, prices: PRICES, overrides: { confirmed: { [confirmKey(stolen.id, 'lost-coins')]: true } } });
    expect(r.issues.filter((i) => i.code === 'lost-coins')).toEqual([]);
    expect(r.neutralEvents.find((n) => n.kind === 'lost')!.explanation.at(-1)).toMatchObject({ kind: 'fact', message: { key: 'issue.confirmed', params: { what: 'lost-coins' } } });
    // the same years, but for the question they no longer name
    const figures = (result: typeof r) => result.years.map((y) => ({ ...y, issueIds: [] }));
    expect(figures(r)).toEqual(figures(run()));
  });

  it('no question when every lost coin was held more than a year: no view deducts that loss', () => {
    const r = run({}, [old, tx('2025-06-01', 'Ledger', 'lost', { out: '1 ETH' })]);
    expect(r.issues.filter((i) => i.code === 'lost-coins')).toEqual([]);
  });
});

describe('lost coins, the other view (lostCoins: loss)', () => {
  it('a disposal for 0 €: the coin of the holding period leaves a loss, the older one is tax-free', () => {
    const r = run({ lostCoins: 'loss' });
    const lost = r.disposals.find((d) => d.txId === stolen.id)!;
    expect(lost).toMatchObject({ kind: 'lost', proceedsEur: '0', taxableGainEur: '-2500', taxFreeGainEur: '-3000' });
    expect(lost.explanation.map((s) => s.message.key)).toEqual(expect.arrayContaining(['disposal.lost', 'disposal.lostRule']));
    expect(lost.explanation.find((s) => s.message.key === 'disposal.lostRule')).toMatchObject({ kind: 'assumption', rule: 'DE.LOST' });
    // the year: −2,500 € loss + 400 € gain of the later sale
    expect(r.years.find((y) => y.year === 2025)!.privateSales).toMatchObject({ netEur: '-2100' });
    expect(r.issues.filter((i) => i.code === 'lost-coins')).toEqual([]);
    expect(r.neutralEvents.filter((n) => n.kind === 'lost')).toEqual([]);
  });

  it('other coins move as before: the later sale and the final balances are the same under both views', () => {
    const [a, b] = [run(), run({ lostCoins: 'loss' })];
    const saleOf = (r: typeof a) => r.disposals.find((d) => d.txId === sold.id)!;
    expect(saleOf(b).taxableGainEur).toBe(saleOf(a).taxableGainEur);
    expect(b.openLots).toEqual(a.openLots);
  });
});
