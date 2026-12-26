import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';

/** Someone who bought and traded coins abroad and moved to Germany on 01.07.2024. */
const buy = tx('2023-11-01T10:00:00Z', 'Exchange', 'trade', { in: '1 BTC', out: '30000 EUR' });
const sellAbroad = tx('2024-03-01T10:00:00Z', 'Exchange', 'trade', { in: '12000 EUR', out: '0.25 BTC' });
const rewardAbroad = tx('2024-05-01T10:00:00Z', 'Exchange', 'staking', { in: '10 SOL' });
const sellHere = tx('2024-09-01T10:00:00Z', 'Exchange', 'trade', { in: '13000 EUR', out: '0.25 BTC' });
const sellLater = tx('2024-11-02T10:00:00Z', 'Exchange', 'trade', { in: '15000 EUR', out: '0.25 BTC' });
const rewardHere = tx('2024-10-01T10:00:00Z', 'Exchange', 'staking', { in: '10 SOL' });
const book = prices([
  { asset: 'SOL', date: '2024-05-01T10:00:00Z', eur: '130' },
  { asset: 'SOL', date: '2024-10-01T10:00:00Z', eur: '140' },
]);
const transactions = [buy, sellAbroad, rewardAbroad, sellHere, rewardHere, sellLater];
const run = (residentSince?: string) => calculate({ transactions, prices: book, ...(residentSince ? { settings: { residentSince } } : {}) });

describe('moving to Germany', () => {
  it('leaves sales and income before the day out of every total, and gives them for the tax rate', () => {
    const y = run('2024-07-01').years.find((r) => r.year === 2024)!;
    // here: 13,000 − 7,500 = 5,500 € within the holding period; 15,000 € on 02.11.2024 is a year and a day after 01.11.2023
    expect(y.privateSales.netEur).toBe('5500');
    expect(y.privateSales.taxFreeGainEur).toBe('7500');
    expect(y.otherIncome.totalEur).toBe('1400');
    expect(y.beforeResidence).toMatchObject({ residentSince: '2024-07-01', moveYear: true, privateSalesNetEur: '4500', otherIncomeEur: '1300' });
    expect(y.beforeResidence!.explanation.map((s) => s.message.key)).toEqual(['report.beforeResidence', 'report.beforeResidenceRate']);
  });

  it('keeps the date and cost of coins bought abroad (no new value on arrival)', () => {
    const r = run('2024-07-01');
    const here = r.disposals.find((d) => d.txId === sellHere.id)!;
    expect(here.matches[0]).toMatchObject({ acquiredDate: '2023-11-01', costEur: '7500', taxable: true });
    const abroad = r.disposals.find((d) => d.txId === sellAbroad.id)!;
    expect(abroad.outsideLiability).toBe(true);
    expect(abroad.matches[0]!.taxable).toBe(false);
    expect(abroad.matches[0]!.holding).toMatchObject({ rule: 'DE.RESIDENCE', message: { key: 'holding.beforeResidence' } });
    expect(r.incomes.find((i) => i.txId === rewardAbroad.id)!.explanation.at(-1)!.rule).toBe('DE.RESIDENCE');
  });

  it('says of a year spent wholly abroad that it is not taxed here', () => {
    const y = run('2025-02-01').years.find((r) => r.year === 2024)!;
    expect(y.privateSales.netEur).toBe('0');
    expect(y.otherIncome.totalEur).toBe('0');
    expect(y.beforeResidence).toMatchObject({ moveYear: false, privateSalesNetEur: '10000' });
    expect(y.beforeResidence!.explanation[1]!.message.key).toBe('report.beforeResidenceEarlier');
  });

  it('counts a short sale before the day as little as any other sale, also while it is open', () => {
    const history = [
      tx('2024-01-10', 'Margin', 'non-taxable-in', { in: '10000 EUR' }),
      tx('2024-04-01', 'Margin', 'margin-trade', { in: '3000 EUR', out: '1 ETH' }),
      tx('2024-04-20', 'Margin', 'margin-trade', { in: '1 ETH', out: '2600 EUR' }),
      tx('2024-06-01', 'Margin', 'margin-trade', { in: '3100 EUR', out: '1 ETH' }),
    ];
    const [closed, open] = calculate({ transactions: history, prices: prices([]), settings: { residentSince: '2024-07-01' } }).disposals;
    expect(closed).toMatchObject({ gainEur: '400', taxableGainEur: '0', outsideLiability: true });
    expect(closed!.matches).toMatchObject([{ short: 'covered', taxable: false, holding: { rule: 'DE.RESIDENCE', message: { key: 'holding.beforeResidence' } } }]);
    expect(open!.matches).toMatchObject([{ short: 'open', taxable: false }]);
    // the day of the sale counts: moved before it, it is taxable without a holding period
    const here = calculate({ transactions: history, prices: prices([]), settings: { residentSince: '2024-04-01' } }).disposals[0]!;
    expect(here).toMatchObject({ gainEur: '400', taxableGainEur: '400' });
    expect(here.matches[0]!.holding.message.key).toBe('holding.short');
  });

  it('changes nothing without the day', () => {
    const y = run().years.find((r) => r.year === 2024)!;
    expect(y.privateSales.netEur).toBe('10000');
    expect(y.beforeResidence).toBeUndefined();
  });
});
