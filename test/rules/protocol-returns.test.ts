import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';
import { confirmKey } from '../../src/types.js';

/**
 * Coins that come back from a protocol without a deposit in the data, or far more than went in. Income needs something
 * given and paid for (§ 22 Nr. 3 EStG); the BMF letter of 06.03.2025 asks for the lent coins, the times and the terms
 * (Rz. 65, 102): where the data do not even know the deposit, the coins are a question and no income.
 */
const buy = [...funded('MM'), tx('2022-01-01', 'MM', 'trade', { out: '6000 EUR', in: '2 ETH' })];
const book = prices([{ asset: 'ETH', date: '2024-06-01', eur: '3000' }]);
const codes = (r: ReturnType<typeof calculate>) => r.issues.map((i) => i.code);

describe('coins from a protocol without a deposit in the data', () => {
  const back = tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '2 ETH' });

  it('are asked about', () => {
    const r = calculate({ transactions: [...buy, back], prices: book });
    expect(r.incomes).toEqual([]);
    expect(codes(r)).toContain('unmatched-deposit');
  });

  it('are asked about also after an earlier deposit that came back in full', () => {
    const r = calculate({
      transactions: [...buy, tx('2022-02-10', 'MM', 'defi-deposit', { out: '1 ETH' }), tx('2022-03-10', 'MM', 'defi-withdrawal', { in: '1 ETH' }), back],
      prices: book,
    });
    expect(r.incomes).toEqual([]);
    expect(codes(r)).toContain('unmatched-deposit');
  });

  it('are asked about when only a rounding remainder of the earlier deposit is left', () => {
    const r = calculate({
      transactions: [...buy, tx('2022-02-10', 'MM', 'defi-deposit', { out: '1 ETH' }), tx('2022-03-10', 'MM', 'defi-withdrawal', { in: '0.99999999 ETH' }), back],
      prices: book,
    });
    expect(r.incomes).toEqual([]);
    expect(codes(r)).toContain('unmatched-deposit');
  });
});

describe('far more from a protocol than went in', () => {
  const back = tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '2 ETH' });
  const transactions = [...buy, tx('2024-05-01', 'MM', 'defi-deposit', { out: '0.1 ETH' }), back];

  it('counts as its yield, 1.9 × 3,000 = 5,700 €, and is asked about: without the assumption nothing is taxable', () => {
    const r = calculate({ transactions, prices: book });
    expect(r.incomes.map((i) => i.valueEur)).toEqual(['5700']);
    const issue = r.issues.find((i) => i.code === 'protocol-surplus')!;
    expect(issue).toMatchObject({ severity: 'warning', txIds: [back.id], asset: 'ETH', amount: '1.9' });
    expect(issue.impact.effects).toMatchObject([{ year: 2024, pot: 'other-income', basis: 'assumption', deltaEur: '-5700', level: 'changes-tax', taxableAfterEur: '0' }]);
    expect(r.ranges.find((x) => x.year === 2024)!.pots).toMatchObject([{ pot: 'other-income', lowEur: '0', highEur: '5700' }]);
    expect(textOf(issue.explanation)).toContain('At most 0.1 ETH had been there');
  });

  it('confirmed: the same figure, no question, and the explanation says so', () => {
    const r = calculate({ transactions, prices: book, overrides: { confirmed: { [confirmKey(back.id, 'protocol-surplus')]: true } } });
    expect(r.incomes.map((i) => i.valueEur)).toEqual(['5700']);
    expect(codes(r)).not.toContain('protocol-surplus');
    expect(textOf(r.incomes[0]!.explanation)).toContain('You confirmed: this is the yield of the protocol');
  });

  it('with the missing deposit of 1.9 ETH added: the own coins come back, no income', () => {
    const r = calculate({ transactions: [...transactions, tx('2024-05-02', 'MM', 'defi-deposit', { out: '1.9 ETH' })], prices: book });
    expect(r.incomes).toEqual([]);
    expect(r.issues).toEqual([]);
    expect(holdings(r, 'MM', 'ETH')).toMatchObject({ lots: 2, ledger: 2, cost: 6000 });
  });

  it('a usual yield raises no question, in one row or in two of the same moment', () => {
    const deposit = tx('2023-06-01', 'MM', 'defi-deposit', { out: '1 ETH' });
    const one = calculate({ transactions: [...buy, deposit, tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '1.05 ETH' })], prices: book });
    const two = calculate({ transactions: [...buy, deposit, tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '1 ETH' }), tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '0.05 ETH' })], prices: book });
    for (const r of [one, two]) {
      expect(r.incomes.map((i) => Number(i.valueEur))).toEqual([150]);
      expect(r.issues).toEqual([]);
    }
  });

  it('a few euros raise none either', () => {
    const r = calculate({
      transactions: [...buy, tx('2024-05-01', 'MM', 'defi-deposit', { out: '0.001 ETH' }), tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '0.004 ETH' })],
      prices: book,
    });
    expect(r.incomes.map((i) => Number(i.valueEur))).toEqual([9]);
    expect(r.issues).toEqual([]);
  });
});
