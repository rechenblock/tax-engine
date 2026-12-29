import { describe, expect, it } from 'vitest';
import { assessJointly, calculate, createFormatter, EMPTY_PRICE_BOOK, LANGUAGES, personFigures, renderExplanation } from '../../src/index.js';
import type { EngineSettings, TaxInputs, TaxYearReport } from '../../src/types.js';
import { tx } from '../helpers.js';

/** Rules that change a year's taxable amount and are left out are named in that year (`TaxYearReport.notCalculated`). */

const years = (taxInputs: TaxInputs['years'], transactions: Parameters<typeof calculate>[0]['transactions'] = [], settings: Partial<EngineSettings> = {}) =>
  calculate({ transactions, prices: EMPTY_PRICE_BOOK, taxInputs: { years: taxInputs ?? {} }, settings }).years;
const open = (list: TaxYearReport[]) => Object.fromEntries(list.filter((y) => y.notCalculated).map((y) => [y.year, y.notCalculated!.map((n) => [n.code, n.explanation[0]!.message.params])]));

describe('a loss from services of another year (§ 22 Nr. 3 Satz 4 EStG)', () => {
  it('is named in the later year it would reduce, with the amount', () => {
    const list = years({ 2024: { otherServicesIncomeEur: '200', servicesCostsEur: '500' }, 2025: { otherServicesIncomeEur: '1200' } });
    expect(open(list)).toEqual({ 2025: [['services-loss', { amount: '300', taxable: '1200' }]] });
    const income = list.find((y) => y.year === 2025)!.otherIncome;
    expect(income.freigrenze.taxableEur).toBe('1200'); // the figure itself stays
    expect(income.explanation.at(-1)).toMatchObject({ kind: 'warning', message: { key: 'report.income.lossOfOtherYear' } });
  });

  it('goes to the year before first, then to later years, skipping those without data or below the limit', () => {
    const list = years({ 2022: { otherServicesIncomeEur: '400' }, 2023: { servicesCostsEur: '1000' }, 2024: { otherServicesIncomeEur: '255' }, 2026: { otherServicesIncomeEur: '500' }, 2027: { otherServicesIncomeEur: '500' } });
    expect(open(list)).toEqual({
      2022: [['services-loss', { amount: '400', taxable: '400' }]],
      2026: [['services-loss', { amount: '500', taxable: '500' }]],
      2027: [['services-loss', { amount: '100', taxable: '500' }]],
    });
  });

  it('is nothing to say where no other year has taxable income of this kind', () => {
    expect(open(years({ 2024: { servicesCostsEur: '500' }, 2025: { otherServicesIncomeEur: '200' } }))).toEqual({});
  });
});

describe('losses above 1 million € (§ 10d EStG)', () => {
  it.each([
    ['999999', {}],
    ['1000000', {}],
    ['1000001', { 2025: [['loss-cap', {}]] }],
    ['2000000', { 2025: [['loss-cap', {}]] }],
  ])('%s € carried forward', (amount, expected) => {
    expect(open(years({ 2024: { otherPrivateSalesEur: `-${amount}` }, 2025: { otherPrivateSalesEur: '2000000' } }))).toEqual(expected);
  });

  it('carried back: named in both years', () => {
    expect(Object.keys(open(years({ 2024: { otherPrivateSalesEur: '2000000' }, 2025: { otherPrivateSalesEur: '-1500000' } })))).toEqual(['2024', '2025']);
  });
});

describe('losses on tokens that may be shares themselves (§ 20 Abs. 6 Satz 4 EStG)', () => {
  const trades = (asset: string, eur: string) => [
    tx('2025-01-02', 'W', 'non-taxable-in', { in: '1200 EUR' }),
    tx('2025-01-03', 'W', 'trade', { out: '1200 EUR', in: `1 ${asset}` }),
    tx('2025-01-04', 'W', 'trade', { out: `1 ${asset}`, in: `${eur} EUR` }),
  ];

  it('are named for a token the user calls a security', () => {
    const list = years({ 2025: { otherCapitalIncomeEur: '2500' } }, trades('EXSHARE', '200'), { securityTokens: { EXSHARE: true } });
    expect(open(list)).toEqual({ 2025: [['share-losses', { loss: '1000', assets: 'EXSHARE' }]] });
    expect(list[0]!.capitalIncome.explanation.at(-1)).toMatchObject({ kind: 'warning', message: { key: 'capital.shareLosses' } });
  });

  it('are named in a later year that uses them up', () => {
    const list = years({ 2026: { otherCapitalIncomeEur: '2500' } }, trades('EXSHARE', '200'), { securityTokens: { EXSHARE: true } });
    expect(Object.entries(open(list))).toEqual([['2025', [['share-losses', { loss: '1000', assets: 'EXSHARE' }]]], ['2026', [['share-losses', { used: '1000' }]]]]);
  });

  it('are no question for a known certificate, a gain or a crypto asset', () => {
    expect(open(years({}, trades('TSLAX', '200')))).toEqual({});
    expect(open(years({}, trades('EXSHARE', '1500'), { securityTokens: { EXSHARE: true } }))).toEqual({});
    expect(open(years({}, trades('EXSHARE', '200')))).toEqual({});
  });
});

describe('the joint return of spouses', () => {
  const figures = (taxInputs: TaxInputs['years'], transactions: Parameters<typeof calculate>[0]['transactions'] = [], settings: Partial<EngineSettings> = {}) =>
    personFigures(calculate({ transactions, prices: EMPTY_PRICE_BOOK, taxInputs: { years: taxInputs ?? {} }, settings }));
  const together = (a: ReturnType<typeof figures>, b: ReturnType<typeof figures>) => assessJointly({ name: 'Alex', figures: a }, { name: 'Kim', figures: b });
  const year = (list: ReturnType<typeof together>, y: number) => list.find((x) => x.year === y)!;

  it('names what the calculation of one of them left out, and whose it is', () => {
    const kim = figures({ 2024: { otherServicesIncomeEur: '200', servicesCostsEur: '500' }, 2025: { otherServicesIncomeEur: '1200' } });
    const list = together(figures({ 2025: { otherPrivateSalesEur: '3000' } }), kim);
    expect(year(list, 2024).notCalculated).toBeUndefined();
    const { notCalculated, income } = year(list, 2025);
    expect(notCalculated).toMatchObject([{ person: 'b', code: 'services-loss', pot: 'other-income' }]);
    expect(income.taxableEur).toBe('1200'); // the figure itself stays
    expect(income.explanation.at(-1)).toEqual(notCalculated![0]!.explanation[0]);
    for (const lang of LANGUAGES) expect(renderExplanation(notCalculated![0]!.explanation, createFormatter(), lang)[0]).toMatch(/Kim.*§ 22 Nr\. 3 Satz 4/);
  });

  it('a loss on tokens that may be shares', () => {
    const trades = [
      tx('2025-01-02', 'W', 'non-taxable-in', { in: '1200 EUR' }),
      tx('2025-01-03', 'W', 'trade', { out: '1200 EUR', in: '1 EXSHARE' }),
      tx('2025-01-04', 'W', 'trade', { out: '1 EXSHARE', in: '200 EUR' }),
    ];
    const list = together(figures({}, trades, { securityTokens: { EXSHARE: true } }), figures({ 2025: { otherCapitalIncomeEur: '5000' } }));
    expect(year(list, 2025).notCalculated).toMatchObject([{ person: 'a', code: 'share-losses', pot: 'capital-income' }]);
    expect(year(list, 2025).capital.explanation.at(-1)).toMatchObject({ kind: 'warning', message: { key: 'joint.notCalculated' } });
  });

  it('losses above 1 million €: of both together, once', () => {
    const list = together(figures({ 2025: { otherPrivateSalesEur: '2000000' } }), figures({ 2025: { otherPrivateSalesEur: '-1500000' } }));
    expect(year(list, 2025).notCalculated).toMatchObject([{ code: 'loss-cap', pot: 'private-sales' }]);
    expect(year(list, 2025).notCalculated![0]).not.toHaveProperty('person');
  });
});
