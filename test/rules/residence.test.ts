import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import type { EngineSettings, PriceBook } from '../../src/types.js';
import { prices, ts, tx } from '../helpers.js';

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

  it('counts share tokens as capital income there as well, and not what the settings leave untaxed', () => {
    const before = (transactions: ReturnType<typeof tx>[], settings: Partial<EngineSettings> = {}) =>
      calculate({ transactions: [tx('2020-01-01', 'A', 'non-taxable-in', { in: '100000 EUR' }), ...transactions], prices: prices([]), settings: { residentSince: '2024-08-01', ...settings } }).years.find((y) => y.year === 2024)!.beforeResidence;
    const sold = tx('2024-05-01', 'A', 'trade', { out: '10 TSLAX', in: '2000 EUR' });
    // 2,000 − 1,000, whether held for three months or two years, or sold before it was bought
    const capital = { privateSalesNetEur: '0', otherIncomeEur: '0', capitalIncomeEur: '1000' };
    expect(before([tx('2024-02-01', 'A', 'trade', { out: '1000 EUR', in: '10 TSLAX' }), sold])).toMatchObject(capital);
    expect(before([tx('2022-05-01', 'A', 'trade', { out: '1000 EUR', in: '10 TSLAX' }), sold])).toMatchObject(capital);
    const short = [tx('2024-04-01', 'A', 'loan-received', { in: '10 TSLAX' }), sold, tx('2024-06-01', 'A', 'trade', { out: '1000 EUR', in: '10 TSLAX' }), tx('2024-06-02', 'A', 'loan-repaid', { out: '10 TSLAX' })];
    expect(before(short)).toMatchObject(capital);
    const airdrop = [tx('2024-02-01', 'A', 'airdrop', { in: '10 AIRX' }), tx('2024-03-01', 'A', 'trade', { out: '10 AIRX', in: '500 EUR' })];
    expect(before(airdrop)).toMatchObject({ privateSalesNetEur: '500' });
    expect(before(airdrop, { airdropSaleTaxable: false })).toMatchObject({ privateSalesNetEur: '0' });
  });

  it('no answer to a question about the time before the day moves the year', () => {
    const start = tx('2020-01-01', 'A', 'non-taxable-in', { in: '100000 EUR' });
    const reward = tx('2024-09-01', 'A', 'staking', { in: '0.1 ETH' });
    const days = ['2024-02-01', '2024-03-01', '2024-04-01', '2024-09-01'];
    const eth = prices(days.map((date) => ({ asset: 'ETH', date, eur: '2000' })));
    // another exchange said 3,000 € in March
    const doubted: PriceBook = {
      get: (asset, when) => {
        const point = eth.get(asset, when);
        return point && when === ts('2024-03-01') ? { ...point, check: { provider: 'other', pair: 'ETH/EUR', method: 'fixed', at: '2024-03-01', eur: '3000', deviation: '-0.3333' } } : point;
      },
    };
    const buy = tx('2024-02-01', 'A', 'trade', { out: '500 EUR', in: '1 ETH' });
    const histories: [string, ReturnType<typeof tx>[], PriceBook][] = [
      ['airdrop-question', [tx('2024-03-01', 'A', 'airdrop', { in: '1 ETH' })], eth],
      ['protocol-surplus', [buy, tx('2024-02-01T13:00:00Z', 'A', 'defi-deposit', { out: '1 ETH' }), tx('2024-04-01', 'A', 'defi-withdrawal', { in: '3 ETH' })], eth],
      ['uncertain-price', [tx('2024-03-01', 'A', 'staking', { in: '1 ETH' })], doubted],
      ['unmatched-withdrawal', [buy, tx('2024-03-01', 'A', 'withdrawal', { out: '1 ETH' })], eth],
      ['lost-coins', [buy, tx('2024-03-01', 'A', 'lost', { out: '1 ETH' })], eth],
      ['open-short-sale', [tx('2024-02-01', 'A', 'loan-received', { in: '1 ETH' }), tx('2024-03-01', 'A', 'trade', { out: '1 ETH', in: '2000 EUR' })], eth],
    ];
    for (const [code, history, book] of histories) {
      const r = calculate({ transactions: [start, ...history, reward], prices: book, settings: { residentSince: '2024-08-01' } });
      const issue = r.issues.find((i) => i.code === code);
      // coins lost before the move: nothing to ask, no loss would count here
      if (code === 'lost-coins') expect(issue).toBeUndefined();
      else expect(issue?.impact, code).toMatchObject({ level: 'none', effects: [] });
      expect(r.ranges, code).toEqual([]);
      // the same question about the time after it does
      const here = calculate({ transactions: [start, ...history, reward], prices: book, settings: { residentSince: '2024-01-01' } }).issues.find((i) => i.code === code);
      // what an open sale will bring nobody knows yet
      if (code === 'open-short-sale') expect(here?.impact.level).toBe('unknown');
      else expect(here?.impact.effects.length, code).toBeGreaterThan(0);
    }
  });
});
