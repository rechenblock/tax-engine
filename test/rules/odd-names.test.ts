import { describe, expect, it } from 'vitest';
import { figuresOf } from '../../src/cases/index.js';
import { readTransactions, writeTransactions } from '../../src/csv/index.js';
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

  it.each(['constructor', 'toString', '__proto__'])('%s, without any correction', (id) => {
    const buy = { ...tx('2024-01-02', 'X', 'trade', { out: '1000 EUR', in: '1 ETH' }), id };
    expect(calculate({ transactions: [...funded('X'), buy], prices: prices([]) }).issues).toEqual([]);
  });

  it.each(['constructor', '__proto__'])('%s in a table: its value is read and written, and a wallet can be called so', (name) => {
    const table = readTransactions(`id,time,wallet,type,in_amount,in_asset,out_amount,out_asset,value_eur\n${name},2024-01-02,${name},staking,1,ETH,,,500\n`);
    expect(Object.entries(table.valuesEur)).toEqual([[name, '500']]);
    expect(readTransactions(writeTransactions(table.transactions, table.valuesEur)).valuesEur).toEqual(table.valuesEur);
    const result = calculate({ transactions: table.transactions, prices: prices([]), overrides: { transactionValuesEur: table.valuesEur } });
    expect(result.years[0]!.otherIncome.totalEur).toBe('500');
    expect(Object.entries(figuresOf(result).balances)).toEqual([[name, { ETH: '1' }]]);
    expect(({} as Record<string, unknown>).ETH).toBeUndefined(); // nothing written into what every object has
  });
});
