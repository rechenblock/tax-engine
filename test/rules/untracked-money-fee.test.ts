import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, tx } from '../helpers.js';

/** With foreign money not tracked (setting `trackForeignFiat: false`) an exchange of it is left out, but not its fee in coins. */
describe('USD → GBP with a fee in coins, foreign money not tracked', () => {
  const exchange = (fee: string) =>
    calculate({
      transactions: [...funded('X'), tx('2023-12-01', 'X', 'trade', { out: '400 EUR', in: '2 BNB' }), tx('2024-03-01', 'X', 'trade', { out: '1000 USD', in: '780 GBP', fee })],
      prices: prices([{ asset: 'BNB', date: '2024-03-01', eur: '600' }]),
      settings: { trackForeignFiat: false },
    });

  it('0.5 BNB are sold for it: 300 € − 100 € = 200 €', () => {
    const r = exchange('0.5 BNB');
    expect(r.disposals.map((x) => [x.asset, x.kind, Number(x.taxableGainEur)])).toEqual([['BNB', 'fee', 200]]);
    expect(holdings(r, 'X', 'BNB')).toMatchObject({ lots: 1.5, ledger: 1.5 });
  });

  it('a fee in the money itself stays out, and needs no price', () => {
    const r = exchange('5 USD');
    expect(r.disposals).toEqual([]);
    expect(r.issues.map((i) => i.code)).toEqual(['foreign-currency', 'negative-fiat-balance']); // no USD deposit, no missing price
  });
});
