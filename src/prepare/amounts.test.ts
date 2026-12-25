import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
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
