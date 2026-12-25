import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, tx } from '../helpers.js';

/** Ids and names come from files: none of them may be mistaken for something the program knows by that name. */
describe('transactions called like a property every object has', () => {
  it.each(['constructor', 'toString', '__proto__'])('%s, with corrections for other rows', (id) => {
    const buy = { ...tx('2024-01-02', 'X', 'trade', { out: '1000 EUR', in: '1 ETH' }), id };
    const sell = tx('2024-02-01', 'X', 'trade', { out: '1 ETH', in: '1500 EUR' });
    const other = { other: '1' };
    const r = calculate({
      transactions: [...funded('X'), buy, sell],
      prices: prices([]),
      overrides: { transactionValuesEur: other, manualPrices: {}, timestamps: { other: 1 }, labels: { other: 'payment' }, giftOrigins: { other: [] }, airdropAnswers: { other: 'nothing' } },
    });
    expect(r.disposals.map((x) => x.gainEur)).toEqual(['500']);
    expect(r.issues).toEqual([]);
    expect(holdings(r, 'X', 'ETH')).toMatchObject({ lots: 0, ledger: 0 });
  });
});
