import { Decimal } from '../../src/model/index.js';
import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { accrualCuts } from '../../src/jurisdictions/de/accrual.js';
import { prices, ts, tx } from '../helpers.js';

/** A reward shown only when it is claimed counts, by 31 December at the latest, as received (BMF Rz. 48a). */
const claim = { ...tx('2025-03-01T12:00:00Z', 'Sui', 'staking', { in: '10 SUI' }), accruedSince: ts('2023-07-01T00:00:00Z') };
const book = prices([
  { asset: 'SUI', date: '2023-12-31T22:59:59.999Z', eur: '0.5' },
  { asset: 'SUI', date: '2024-12-31T22:59:59.999Z', eur: '3' },
  { asset: 'SUI', date: '2025-03-01T12:00:00Z', eur: '2' },
]);

describe('rewards claimed later than earned', () => {
  it('are split at each 31 December (Berlin): earned by then, received then, at its value then', () => {
    const r = calculate({ transactions: [claim], prices: book });
    expect(r.incomes.map((i) => [i.date, i.taxYear])).toEqual([
      ['2023-12-31', 2023],
      ['2024-12-31', 2024],
      ['2025-03-01', 2025],
    ]);
    const total = r.incomes.reduce((s, i) => s.plus(i.amount), new Decimal(0));
    expect(total.toString()).toBe('10');
    // a share of the time: half a year, a year, two months
    const [a, b, c] = r.incomes.map((i) => Number(i.amount));
    expect(a! / b!).toBeCloseTo(184 / 366, 2);
    expect(c).toBeLessThan(a!);
    expect(r.incomes[1]!.valueEur).toBe(new Decimal(r.incomes[1]!.amount).times(3).toString());
    const keys = r.incomes[0]!.explanation.map((s) => s.message.key);
    expect(keys.slice(0, 3)).toEqual(['income.accruedPart', 'income.accrualCut', 'income.accruedEvenly']);
    expect(r.incomes[0]!.explanation.find((s) => s.message.key === 'income.accrualCut')!.rule).toBe('DE.22.3.ACCRUAL');
  });

  it('stay one income when claimed in the year they began to grow', () => {
    const since = { ...claim, accruedSince: ts('2025-01-10T00:00:00Z') };
    expect(calculate({ transactions: [since], prices: book }).incomes).toHaveLength(1);
    const [entered, ...more] = calculate({ transactions: [since], prices: book, overrides: { transactionValuesEur: { [claim.id]: '25' } } }).incomes;
    expect([entered!.date, entered!.valueEur, more]).toEqual(['2025-03-01', '25', []]);
  });

  it('a value entered for the whole says what it was worth, not when it was received: the parts share it', () => {
    // from noon to noon in Germany: half a day in each year
    const [start, turn, end] = ['2025-12-31T11:00:00.000Z', '2025-12-31T22:59:59.999Z', '2026-01-01T11:00:00.000Z'];
    const reward = { ...tx(end, 'W', 'staking', { in: '1 ETH' }), accruedSince: ts(start) };
    const eth = (...days: [string, string][]) => prices(days.map(([date, eur]) => ({ asset: 'ETH', date, eur })));
    const both = eth([turn, '1000'], [end, '1200']);
    const run = (value: string | undefined, p = both) => calculate({ transactions: [reward], prices: p, ...(value ? { overrides: { transactionValuesEur: { [reward.id]: value } } } : {}) });
    const years = (r: ReturnType<typeof run>) => r.incomes.map((i) => [i.date, i.amount, i.valueEur]);
    // ½ × 1,000; ½ × 1,200: together 1,100, and that much entered changes nothing
    expect(years(run(undefined))).toEqual([['2025-12-31', '0.5', '500'], ['2026-01-01', '0.5', '600']]);
    expect(years(run('1100'))).toEqual(years(run(undefined)));
    // twice as much: as the market divides it, 5 : 6
    expect(years(run('2200'))).toEqual([['2025-12-31', '0.5', '1000'], ['2026-01-01', '0.5', '1200']]);
    // without a price for every part: as the coins divide it, and nothing is missing
    for (const p of [eth([end, '1200']), eth([turn, '0'], [end, '0'])]) {
      const r = run('1100', p);
      expect(years(r)).toEqual([['2025-12-31', '0.5', '550'], ['2026-01-01', '0.5', '550']]);
      expect(r.issues.map((i) => i.code)).toEqual([]);
    }
    // what was entered stays whole to the last cent, and is what the coins cost
    const third = calculate({ transactions: [claim], prices: book, overrides: { transactionValuesEur: { [claim.id]: '25' } } });
    expect(third.incomes.map((i) => i.taxYear)).toEqual([2023, 2024, 2025]);
    expect(third.incomes.reduce((s, i) => s.plus(i.valueEur), new Decimal(0)).toString()).toBe('25');
    expect(third.openLots.map((l) => [l.acquiredDate, l.remainingCostEur])).toEqual(third.incomes.map((i) => [i.date, i.valueEur]));
    // the explanation says both: what was entered, and why this much of it
    const { amount, valueEur, explanation } = third.incomes[1]!;
    expect(explanation.filter((s) => /^valuation|entered/.test(s.message.key)).map((s) => s.message)).toEqual([
      { key: 'valuation.manual', params: { amount: { asset: 'SUI', amount: '10' }, eur: '25', reason: '' } },
      { key: 'income.enteredPart', params: { entered: '25', amount: { asset: 'SUI', amount }, value: valueEur, by: 'market' } },
    ]);
  });

  it('are shared out by the stake at each time, where the source shows it', () => {
    // 10 staked from July 2023, 1,000 more from July 2024, all taken out of the stake on 1 October 2024, claimed in 2025
    const steps = [
      { from: ts('2023-07-01T00:00:00Z'), stake: '10' },
      { from: ts('2024-07-01T00:00:00Z'), stake: '1010' },
      { from: ts('2024-10-01T00:00:00Z'), stake: '0' },
    ];
    const r = calculate({ transactions: [{ ...claim, accruedOn: steps }], prices: book });
    // nothing grew in 2025, so nothing is received at the claim
    expect(r.incomes.map((i) => i.date)).toEqual(['2023-12-31', '2024-12-31']);
    const day = 86_400_000;
    const cut = Date.UTC(2023, 11, 31, 22, 59, 59, 999);
    const whole = 10 * 366 + 1010 * 92;
    expect(Number(r.incomes[0]!.amount)).toBeCloseTo((10 * 10 * (cut - steps[0]!.from)) / day / whole, 6);
    expect(r.incomes.reduce((s, i) => s.plus(i.amount), new Decimal(0)).toString()).toBe('10');
    const share = r.incomes[0]!.explanation.find((s) => s.message.key === 'income.accruedWithStake')!;
    expect(share.kind).toBe('assumption');
    expect(Number((share.message.params as { share: string }).share)).toBeCloseTo(0.0191, 3);
  });

  it('all earned in one earlier year: one income at its end', () => {
    const steps = [
      { from: ts('2023-07-01T00:00:00Z'), stake: '10' },
      { from: ts('2023-09-01T00:00:00Z'), stake: '0' },
    ];
    const r = calculate({ transactions: [{ ...claim, accruedOn: steps }], prices: book });
    expect(r.incomes.map((i) => [i.date, i.amount])).toEqual([['2023-12-31', '10']]);
    // the coins can be sold tax-free a year after they counted as received
    expect(r.openLots.map((l) => l.acquiredDate)).toEqual(['2023-12-31']);
  });

  describe('grow until midnight, to the millisecond', () => {
    const MIDNIGHT = (year: number) => new Date(Date.UTC(year - 1, 11, 31, 23)).toISOString();
    const lastMoment = (year: number) => new Date(Date.UTC(year, 11, 31, 23) - 1).toISOString();
    const eth = prices([2023, 2024, 2025].flatMap((y) => [lastMoment(y), MIDNIGHT(y + 1)]).concat('2025-01-01T23:00:00.000Z').map((date) => ({ asset: 'ETH', date, eur: '2560' })));
    const parts = (amount: string, since: string, claimed: string, accruedOn?: { from: number; stake: string }[]) =>
      calculate({ transactions: [{ ...tx(claimed, 'W', 'staking', { in: `${amount} ETH` }), accruedSince: ts(since), ...(accruedOn ? { accruedOn } : {}) }], prices: eth });
    const incomes = (r: ReturnType<typeof parts>) => r.incomes.map((i) => [i.date, i.amount]);

    it('a day in each year is half in each, and reaches the limit of 256 € in both', () => {
      // 31 December 0:00 to 2 January 0:00 in Germany: 0.1 ETH × 2,560 € = 256 €, § 22 Nr. 3 S. 2 EStG frees less than that
      const r = parts('0.2', '2024-12-30T23:00:00.000Z', '2025-01-01T23:00:00.000Z');
      expect(incomes(r)).toEqual([['2024-12-31', '0.1'], ['2025-01-02', '0.1']]);
      expect(r.years.map((y) => [y.year, y.otherIncome.freigrenze.taxableEur])).toEqual([[2024, '256'], [2025, '256']]);
    });

    it('over whole years by their days', () => {
      // 365 days of 2023, 366 of 2024, 365 of 2025, claimed as 2026 begins: nothing grew in it
      expect(incomes(parts('10.96', MIDNIGHT(2023), MIDNIGHT(2026)))).toEqual([['2023-12-31', '3.65'], ['2024-12-31', '3.66'], ['2025-12-31', '3.65']]);
    });

    it('a stake changed at midnight counts from the new year on, and for no part of the old one', () => {
      const steps = [{ from: ts(MIDNIGHT(2025)), stake: '32' }];
      expect(incomes(parts('0.2', '2024-12-30T23:00:00.000Z', '2025-01-01T23:00:00.000Z', steps))).toEqual([['2025-01-02', '0.2']]);
      const more = [{ from: ts('2024-12-30T23:00:00.000Z'), stake: '10' }, { from: ts(MIDNIGHT(2025)), stake: '30' }];
      expect(incomes(parts('0.4', '2024-12-30T23:00:00.000Z', '2025-01-01T23:00:00.000Z', more))).toEqual([['2024-12-31', '0.1'], ['2025-01-02', '0.3']]);
    });

    it('with all the places the coin has', () => {
      expect(incomes(parts('0.000000000000000002', '2024-12-30T23:00:00.000Z', '2025-01-01T23:00:00.000Z'))).toEqual([['2024-12-31', '0.000000000000000001'], ['2025-01-02', '0.000000000000000001']]);
    });

    it('and the next part begins with the new year', () => {
      const [first, second] = parts('0.2', '2024-12-30T23:00:00.000Z', '2025-01-01T23:00:00.000Z').incomes.map((i) => i.explanation.find((s) => s.message.key === 'income.accruedPart')!.message.params);
      expect([first, second]).toMatchObject([{ from: '2024-12-31', to: '2024-12-31' }, { from: '2025-01-01', to: '2025-01-02' }]);
    });
  });

  it('cut at the end of 31 December in Germany', () => {
    expect(accrualCuts(ts('2024-12-31T22:59:59Z'), ts('2025-01-02T00:00:00Z'))).toEqual([Date.UTC(2024, 11, 31, 22, 59, 59, 999)]);
    expect(accrualCuts(ts('2025-01-01T00:00:00Z'), ts('2025-12-31T12:00:00Z'))).toEqual([]);
  });
});
