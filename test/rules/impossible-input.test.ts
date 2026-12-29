import { describe, expect, it } from 'vitest';
import { calculate, createPriceTable, type EngineInput } from '../../src/index.js';
import { funded, prices, tx } from '../helpers.js';

/** What is no price, no day and no amount is never calculated with: a gap is named, a mistake of the program is thrown. */
const reward = (eur: string) => calculate({ transactions: [tx('2025-03-10', 'W', 'staking', { in: '1 ETH' })], prices: createPriceTable({ ETH: { '2025-03-10': eur } }) });
const given = (more: Partial<EngineInput>) => () =>
  calculate({
    transactions: [...funded('A'), tx('2024-06-01', 'A', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx('2025-03-01', 'A', 'trade', { out: '1 ETH', in: '3000 EUR' })],
    prices: prices([]),
    ...more,
  });

describe('a price that is none', () => {
  it.each(['-500', 'NaN', 'Infinity', 'abc', ''])('"%s" counts as missing and is asked for', (eur) => {
    const r = reward(eur);
    expect(r.issues.map((i) => i.code)).toContain('missing-price');
    expect(r.incomes[0]).toMatchObject({ valueEur: '0' });
  });

  it('0 € is a price: a coin nobody pays anything for', () => {
    expect(reward('0').issues.map((i) => i.code)).not.toContain('missing-price');
  });

  it('a second price that is none raises no doubt and cannot be chosen', () => {
    const transactions = [tx('2025-03-10', 'W', 'staking', { in: '1 ETH' })];
    const book = (check: string) => ({
      get: (asset: string, timestamp: number) => ({
        asset,
        timestamp,
        eur: '2000',
        source: { provider: 'a', pair: 'ETH/EUR', method: 'hourly-close', at: '' },
        check: { provider: 'b', pair: 'ETH/EUR', method: 'hourly-close', at: '', eur: check, deviation: '-1.5' },
      }),
    });
    const chosen = (check: string) => calculate({ transactions, prices: book(check), overrides: { priceChoices: { [`${transactions[0]!.id}|ETH`]: 'check' } } }).incomes[0]!.valueEur;
    expect(chosen('1000')).toBe('1000');
    expect(chosen('-1000')).toBe('2000');
  });
});

describe('a day or an amount that is none', () => {
  it('the day of moving here: thrown, not compared as text', () => {
    // 2,000 € of a sale in 2025, the coins held 273 days: with a day written otherwise it was "before moving", 0 €
    expect(given({ settings: { residentSince: '2025-01-01' } })().years.find((y) => y.year === 2025)!.privateSales.netEur).toBe('2000');
    for (const residentSince of ['2025-1-1', '01.01.2025', '2025-02-31', '']) expect(given({ settings: { residentSince } }), residentSince).toThrow(`settings.residentSince: "${residentSince}" is no day (2025-01-31)`);
  });

  it('figures of the year: thrown with the name of the field', () => {
    expect(given({ taxInputs: { years: { 2025: { otherPrivateSalesEur: 'NaN' } } } })).toThrow('taxInputs.years.2025.otherPrivateSalesEur: "NaN" is no amount of euros (1234.56)');
    expect(given({ taxInputs: { years: { 2025: { otherCapitalIncomeEur: '1,5' } } } })).toThrow('taxInputs.years.2025.otherCapitalIncomeEur: "1,5"');
    expect(given({ taxInputs: { lossCarryForward: { year: 2023, amountEur: 'Infinity' } } })).toThrow('taxInputs.lossCarryForward.amountEur: "Infinity"');
    expect(given({ taxInputs: { years: { 2025: { otherPrivateSalesEur: '-100', servicesCostsEur: '0' } }, lossCarryForward: { year: 2023, amountEur: '50.5' } } })).not.toThrow();
  });

  it('costs, a loss and an allowance have no sign: below zero they would add to the income what is meant to lower it', () => {
    const figure = (name: string, eur: string) => given({ taxInputs: { years: { 2025: { [name]: eur } } } });
    for (const name of ['servicesCostsEur', 'allowanceUsedElsewhereEur']) {
      expect(figure(name, '-100'), name).toThrow(`taxInputs.years.2025.${name}: "-100" is below 0 €: it is entered without a sign`);
      expect(figure(name, '0'), name).not.toThrow();
    }
    expect(given({ taxInputs: { lossCarryForward: { year: 2024, amountEur: '-600' } } })).toThrow('taxInputs.lossCarryForward.amountEur: "-600" is below 0 €');
    // a net result may be a loss
    for (const name of ['otherPrivateSalesEur', 'otherCapitalIncomeEur']) expect(figure(name, '-100'), name).not.toThrow();
  });

  it('a year written otherwise is none: what stands there would be lost', () => {
    for (const year of [' 2025', '2025.0', '25', 'all']) expect(given({ taxInputs: { years: { [year]: { otherPrivateSalesEur: '-100' } } } }), year).toThrow(`taxInputs.years.${year} is no year`);
    expect(given({ taxInputs: { lossCarryForward: { year: '2024' as never, amountEur: '600' } } })).toThrow('taxInputs.lossCarryForward.year: "2024" is no year');
  });

  it('a purchase of the giver on a day no calendar has is not applied, like any other that does not fit', () => {
    const gift = tx('2025-03-05', 'A', 'gift-in', { in: '1 ETH' });
    const sale = tx('2025-06-05', 'A', 'trade', { out: '1 ETH', in: '3000 EUR' });
    const run = (acquiredDate: string) =>
      calculate({
        transactions: [gift, sale],
        prices: prices([{ asset: 'ETH', date: '2025-03-05', eur: '2000' }]),
        overrides: { giftOrigins: { [gift.id]: [{ amount: '1', acquiredDate, costEur: '1000' }] } },
      });
    expect(run('2024-02-29').disposals[0]!.matches[0]!.acquiredDate).toBe('2024-02-29');
    expect(run('2025-02-29').disposals[0]!.matches[0]!.acquiredDate).toBe('2025-03-05');
    expect(run('2025-02-29').issues.find((i) => i.code === 'gift-received')!.explanation.map((s) => s.message.key)).toContain('issue.giftOriginNotApplied');
  });
});
