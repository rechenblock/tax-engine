import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import type { EngineSettings, UserOverrides } from '../../src/types.js';
import { prices, tx } from '../helpers.js';

/*
 * A value the user entered for a transaction counts once. Where its coins are worth something for the tax, it is theirs: what is
 * income of a larger amount that came has its share of it, and the fee has its own price. Where only the fee is worth
 * anything (coins that are moved, given away, put into a protocol), it is the fee's; two fees on one row share it.
 */

const PRICES = prices([
  { asset: 'ETH', date: '2025-01-02', eur: '2000' },
  { asset: 'ETH', date: '2025-02-02', eur: '2000' },
  { asset: 'ETH', date: '2025-03-02', eur: '2000' },
  { asset: 'USDT', date: '2025-03-02', eur: '1' },
  { asset: 'AETH', date: '2025-03-02', eur: '2000' },
]);
const held = () => tx('2025-01-02', 'W', 'non-taxable-in', { in: '40 ETH' });

/** The rows with a value of the last one: what is income, what each sale brought, and what is asked. */
function valued(rows: Transaction[], eur: string | undefined, more: { settings?: Partial<EngineSettings>; overrides?: UserOverrides; priceless?: true } = {}) {
  const last = rows.at(-1)!;
  const r = calculate({
    transactions: rows,
    prices: more.priceless ? prices([{ asset: 'USDT', date: '2025-03-02', eur: '1' }]) : PRICES,
    settings: { ...more.settings },
    overrides: { ...more.overrides, ...(eur === undefined ? {} : { transactionValuesEur: { [last.id]: eur } }) },
  });
  return {
    income: r.incomes.filter((i) => i.txId === last.id).map((i) => Number(i.valueEur)),
    fees: r.disposals.filter((d) => d.txId === last.id && d.kind === 'fee').map((d) => Number(d.proceedsEur)),
    sales: r.disposals.filter((d) => d.txId === last.id && d.kind !== 'fee').map((d) => Number(d.proceedsEur)),
    taxable: Number(r.years.find((y) => y.year === 2025)!.privateSales.netEur),
    missing: r.issues.filter((i) => i.code === 'missing-price' && i.txIds.includes(last.id)).length,
  };
}

describe('coins that come back with a yield', () => {
  const back = (fee: string) => [held(), tx('2025-02-02', 'W', 'defi-deposit', { out: '10 ETH' }), tx('2025-03-02', 'W', 'defi-withdrawal', { in: '11 ETH', fee })];

  it('a value of all that came back is that of the yield in proportion, and the fee has its own price', () => {
    // 22,000 € for 11 ETH: the 1 ETH more is worth 2,000 €, the fee of 0.01 ETH 20 €, as without a value
    const expected = { income: [2000], fees: [20], sales: [], taxable: 0, missing: 0 };
    expect(valued(back('0.01 ETH'), undefined)).toEqual(expected);
    expect(valued(back('0.01 ETH'), '22000')).toEqual(expected);
    // half the price for all of it: half the income; the market still says what the fee was worth
    expect(valued(back('0.01 ETH'), '11000')).toEqual({ ...expected, income: [1000] });
    expect(valued(back('5 USDT'), '11000')).toMatchObject({ income: [1000], fees: [5] });
  });

  it('the same for a token that is given back', () => {
    const rows = (fee: string) => [held(), tx('2025-02-02', 'W', 'receipt-token', { out: '10 ETH', in: '10 AETH' }), tx('2025-03-02', 'W', 'receipt-token', { out: '10 AETH', in: '11 ETH', fee })];
    expect(valued(rows('0.01 ETH'), undefined)).toMatchObject({ income: [2000], fees: [20], taxable: 0 });
    expect(valued(rows('0.01 ETH'), '11000')).toMatchObject({ income: [1000], fees: [20], taxable: 0 });
    // no source has a price: the value entered is the answer
    expect(valued(rows('5 USDT'), '22000', { priceless: true })).toMatchObject({ income: [2000], fees: [5], missing: 0 });
  });

  it('nothing on top: the fee is all that is worth something', () => {
    expect(valued([held(), tx('2025-02-02', 'W', 'defi-deposit', { out: '10 ETH' }), tx('2025-03-02', 'W', 'defi-withdrawal', { in: '10 ETH', fee: '0.01 ETH' })], '30')).toMatchObject({ income: [], fees: [30], taxable: 10 });
  });
});

describe('a pool that gives back another mix', () => {
  it('a value is that of the coins received; what is more of them was got for what is missing', () => {
    // 10 ETH and 20,000 USDT in; 8 ETH and 24,000 USDT back: 2 ETH were given for 4,000 of the 24,000 USDT, which the user values at 21,600 €
    const usdt = tx('2025-01-02', 'W', 'non-taxable-in', { in: '20000 USDT' });
    const into = [tx('2025-02-02', 'W', 'defi-deposit', { out: '10 ETH' }), tx('2025-02-02', 'W', 'defi-deposit', { out: '20000 USDT' })];
    const rows = [held(), usdt, ...into, tx('2025-03-02', 'W', 'defi-withdrawal', { in: '8 ETH' }), tx('2025-03-02', 'W', 'defi-withdrawal', { in: '24000 USDT', fee: '0.01 ETH' })];
    const r = calculate({ transactions: rows, prices: PRICES, overrides: { transactionValuesEur: { [rows.at(-1)!.id]: '21600' } } });
    expect(r.disposals.map((d) => [d.kind, d.asset, Number(d.amount), Number(d.proceedsEur)])).toEqual([['fee', 'ETH', 0.01, 20], ['swap', 'ETH', 2, 3600]]);
  });
});

describe('borrowed coins', () => {
  it('a value of the coins received is not that of the fee', () => {
    expect(valued([held(), tx('2025-03-02', 'W', 'loan-received', { in: '10 ETH', fee: '0.01 ETH' })], '20000')).toMatchObject({ fees: [20], taxable: 0 });
  });

  it('a repayment with interest: the interest has its share of the value; without interest it is the fee', () => {
    const loan = (paid: string) => [held(), tx('2025-02-02', 'W', 'loan-received', { in: '10 ETH' }), tx('2025-03-02', 'W', 'loan-repaid', { out: paid, fee: '0.01 ETH' })];
    expect(valued(loan('11 ETH'), '22000')).toMatchObject({ sales: [2000], fees: [20], taxable: 0 });
    expect(valued(loan('10 ETH'), '30')).toMatchObject({ sales: [], fees: [30], taxable: 10 });
  });
});

describe('lost coins', () => {
  it('that count as a loss are worth nothing, whatever was entered, and the fee has its own price', () => {
    expect(valued([held(), tx('2025-03-02', 'W', 'lost', { out: '1 ETH', fee: '0.01 ETH' })], '2000', { settings: { lostCoins: 'loss' } })).toMatchObject({ sales: [0], fees: [20], taxable: -2000 });
  });
});

describe('two fees on one row', () => {
  it('share a value when they are of one coin', () => {
    // 1 ETH and 1 ETH, together 2,000 €: 1,000 € each, bought for 2,000 € each
    expect(valued([held(), tx('2025-03-02', 'W', 'fee', { out: '1 ETH', fee: '1 ETH' })], '2000')).toMatchObject({ fees: [1000, 1000], taxable: -2000 });
  });

  it('else it is that of what left, and the other fee has its own price', () => {
    expect(valued([held(), tx('2025-03-02', 'W', 'fee', { out: '1 ETH', fee: '5 USDT' })], '1900')).toMatchObject({ fees: [1900, 5] });
  });

  it('also what a transfer lost on its way and its fee', () => {
    const [w, d] = [tx('2025-03-02', 'W', 'withdrawal', { out: '10 ETH', fee: '0.01 ETH' }), tx('2025-03-02T12:10:00Z', 'V', 'deposit', { in: '9.99 ETH' })];
    const r = (eur: string) => calculate({ transactions: [held(), w, d], prices: PRICES, overrides: { transactionValuesEur: { [w.id]: eur } } });
    expect(r('50').disposals.map((x) => Number(x.proceedsEur))).toEqual([25, 25]);
  });
});

describe('a row that only moves coins', () => {
  it.each(['withdrawal', 'gift-out', 'redeemed', 'defi-deposit'] as const)('%s: the value is that of the fee', (label) => {
    expect(valued([held(), tx('2025-03-02', 'W', label, { out: '10 ETH', fee: '0.01 ETH' })], '30')).toMatchObject({ fees: [30], taxable: 10 });
  });

  it('nor does the question where the coins went take it for that of the coins', () => {
    // had the 10 ETH been sold for 20,000 €, bought for 20,000 €, the fee of 20 € would be the only loss
    const out = tx('2025-03-02', 'W', 'withdrawal', { out: '10 ETH', fee: '0.01 ETH' });
    const asked = (eur?: string) => calculate({ transactions: [held(), out], prices: PRICES, overrides: eur ? { transactionValuesEur: { [out.id]: eur } } : {} }).issues.find((i) => i.code === 'unmatched-withdrawal')!.impact;
    expect(asked('20')).toEqual(asked());
  });
});
