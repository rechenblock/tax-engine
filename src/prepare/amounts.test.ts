import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { TX_LABELS, compatibleLabels, type TxLabel } from '../model/index.js';
import { funded, holdings, prices, textOf, tx } from '../../test/helpers.js';

/** Importers clean signs and empty cells; the engine is the last to notice an amount no transaction can have. */
describe('amounts no transaction can have', () => {
  const run = (out: string, inn: string, fee?: string) =>
    calculate({
      transactions: [...funded('X'), tx('2024-01-10', 'X', 'trade', { out: '500 EUR', in: '1 BTC' }), tx('2024-02-01', 'X', 'trade', { out, in: inn, ...(fee ? { fee } : {}) })],
      prices: prices([]),
    });

  it.each([
    ['0 BTC', '1000 EUR'],
    ['-1 BTC', '1000 EUR'],
    ['NaN BTC', '1000 EUR'],
    ['Infinity BTC', '1000 EUR'],
    ['1,5 BTC', '1000 EUR'],
    ['1 BTC', '-1000 EUR'],
    ['1 BTC', 'NaN EUR'],
    ['1 BTC', 'Infinity EUR'],
    ['1000 EUR', '0 BTC'],
    ['1000 EUR', '-1 BTC'],
  ])('%s for %s is left out and asked about', (out, inn) => {
    const r = run(out, inn);
    expect(r.issues.map((i) => [i.code, i.severity])).toEqual([['unsupported-transaction', 'error']]);
    expect(textOf(r.issues[0]!.explanation)).toContain('has an amount no transaction can have');
    expect(r.disposals).toEqual([]);
    expect(holdings(r, 'X', 'BTC')).toEqual({ lots: 1, ledger: 1, cost: 500 });
    for (const y of r.years) expect(Number(y.privateSales.netEur)).toBe(0);
  });

  it('so is a trade with a negative fee', () => {
    expect(run('1 BTC', '1000 EUR', '-5 EUR').issues.map((i) => i.code)).toEqual(['unsupported-transaction']);
  });

  it('coins sold for nothing are a loss, and a fee of 0 is no fee', () => {
    const r = run('1 BTC', '0 EUR', '0 EUR');
    expect(r.issues).toEqual([]);
    expect(r.disposals.map((x) => Number(x.gainEur))).toEqual([-500]);
  });
});

/** Money may be 0: then the side has no price a fee in the same money could be counted with. */
describe('a fee in the money of which nothing came, or nothing was given', () => {
  const day = '2025-03-10T12:00:00Z';
  const usd = prices([{ asset: 'USD', date: day, eur: '0.9' }]);
  const had = [tx('2025-01-10', 'W', 'trade', { out: '500 EUR', in: '1 BTC' }), tx('2025-01-10', 'W', 'trade', { out: '80 EUR', in: '100 USD' })];
  const after = (label: Parameters<typeof tx>[2], sides: Parameters<typeof tx>[3]) => calculate({ transactions: [...had, tx(day, 'W', label, sides)], prices: usd });
  const left = (r: ReturnType<typeof after>) => Object.fromEntries(['BTC', 'USD'].map((asset) => [asset, r.openLots.filter((l) => l.asset === asset).reduce((sum, l) => sum + Number(l.remainingAmount), 0)]));
  const year = (r: ReturnType<typeof after>) => Number(r.years.find((y) => y.year === 2025)!.privateSales.netEur);

  it('sold for nothing: what the coins cost is lost, and the fee, paid from money held before, on top', () => {
    const r = after('trade', { out: '1 BTC', in: '0 USD', fee: '10 USD' });
    // 0 − 500 − 9; the 10 USD: worth 9 €, cost 8 €
    expect(r.disposals.map((d) => [d.asset, Number(d.gainEur)])).toEqual([['USD', 1], ['BTC', -509]]);
    expect([year(r), left(r)]).toEqual([-508, { BTC: 0, USD: 90 }]);
  });

  it('got for nothing: the coins cost the fee', () => {
    const r = after('trade', { out: '0 USD', in: '2 BTC', fee: '10 USD' });
    expect(r.disposals.map((d) => [d.asset, Number(d.gainEur)])).toEqual([['USD', 1]]);
    expect(r.openLots.filter((l) => l.asset === 'BTC').map((l) => Number(l.remainingCostEur))).toEqual([500, 9]);
    expect([year(r), left(r)]).toEqual([1, { BTC: 3, USD: 90 }]);
  });

  it('a position closed at 0: the fee is all there is', () => {
    for (const [label, sides] of [['derivative-profit', { in: '0 USD', fee: '10 USD' }], ['derivative-loss', { out: '0 USD', fee: '10 USD' }]] as const) {
      const r = after(label, sides);
      expect(r.capitalIncome.map((c) => [c.resultEur, c.feesEur, c.netEur].map(Number)), label).toEqual([[0, 9, -9]]);
      expect(left(r), label).toEqual({ BTC: 1, USD: 90 });
    }
    for (const [label, sides] of [['prediction-profit', { in: '0 USD', fee: '10 USD' }], ['prediction-loss', { out: '0 USD', fee: '10 USD' }]] as const) {
      const r = after(label, sides);
      // the position −9, the 10 USD that paid the fee +1
      expect([year(r), left(r)], label).toEqual([-8, { BTC: 1, USD: 90 }]);
    }
  });
});

describe('a row without the side its type needs', () => {
  const day = '2025-03-10T12:00:00Z';
  const had = tx('2025-01-10', 'W', 'trade', { out: '500 EUR', in: '5 BTC' });
  const book = prices([{ asset: 'BTC', date: day, eur: '100' }]);

  it('is left out and named, whatever its type; everything else is calculated', () => {
    const shapes = [{ in: '1 BTC' }, { out: '1 BTC' }, { in: '1 BTC', out: '2 BTC' }, { fee: '1 BTC' }];
    let seen = 0;
    for (const label of Object.keys(TX_LABELS) as TxLabel[]) {
      if (label === 'transfer' || label === 'unsupported' || label === 'trade') continue;
      for (const sides of shapes) {
        const row = tx(day, 'W', label, sides);
        if (compatibleLabels(row).includes(label)) continue;
        seen++;
        const r = calculate({ transactions: [had, row, tx('2025-04-10', 'W', 'trade', { out: '1 BTC', in: '300 EUR' })], prices: book });
        const about = r.issues.filter((i) => i.txIds.includes(row.id));
        expect(about.map((i) => [i.code, i.severity, i.explanation[0]!.message]), label).toEqual([
          ['unsupported-transaction', 'error', { key: 'issue.typeWithoutSide', params: { type: label, needs: TX_LABELS[label].direction, wallet: 'W', date: '2025-03-10' } }],
        ]);
        expect(r.disposals.map((d) => Number(d.gainEur)), label).toEqual([200]);
        // nothing moved in the balances either
        expect(r.ledger.filter((e) => e.asset === 'BTC').map((e) => e.balance), label).toEqual(['5', '4']);
      }
    }
    expect(seen).toBeGreaterThan(80);
  });

  it('counts as soon as the user gives it a type that fits', () => {
    const row = tx(day, 'W', 'loan-received', { out: '1 BTC' });
    const r = calculate({ transactions: [had, row], prices: book, overrides: { labels: { [row.id]: 'payment' } } });
    expect(r.issues.filter((i) => i.txIds.includes(row.id))).toEqual([]);
    expect(r.disposals.map((d) => Number(d.gainEur))).toEqual([0]);
  });
});
