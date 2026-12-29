import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { assessJointly, germany, personFigures } from '../../src/jurisdictions/de/index.js';
import { prices, textOf, tx } from '../helpers.js';
import type { TaxYearInput } from '../../src/types.js';
import { Decimal } from '../../src/model/index.js';

/**
 * § 22 Nr. 3 EStG: the exemption limit of 256 € is tested on the "Einkünfte", what is left after costs (§ 2 Abs. 2 Satz 1
 * Nr. 2, § 9 EStG; BMF Rz. 47), of all services together (Rz. 45). Costs and other income are entered per year.
 */
const reward = (eur: string) => ({ transactions: [tx('2024-03-01', 'W', 'staking', { in: '1 ETH' })], prices: prices([{ asset: 'ETH', date: '2024-03-01', eur }]) });
const year2024 = (eur: string, input: TaxYearInput = {}) => calculate({ ...reward(eur), taxInputs: { years: { 2024: input } } }).years.find((y) => y.year === 2024)!;
const lines = (y: ReturnType<typeof year2024>) => Object.fromEntries(y.formLines.map((l) => [l.line, l.entryEur]));

describe('costs and other income of the year', () => {
  it('rewards of 400 €, costs of 180 €: 220 € are below the limit, nothing is taxable', () => {
    const { otherIncome: i } = year2024('400', { servicesCostsEur: '180' });
    expect(i).toMatchObject({ totalEur: '400', costsEur: '180', netEur: '220' });
    expect(i.freigrenze).toMatchObject({ belowLimit: true, taxableEur: '0' });
    expect(textOf(i.explanation)).toContain('crypto €400.00 + other €0.00 − costs €180.00 = €220.00');
  });

  it('rewards of 200 € and 100 € of other income: together 300 €, all of it taxable', () => {
    const { otherIncome: i } = year2024('200', { otherServicesIncomeEur: '100' });
    expect(i.freigrenze).toMatchObject({ amountEur: '300', belowLimit: false, taxableEur: '300' });
  });

  it('at exactly 256 € after costs the whole amount is taxable, one cent less is free', () => {
    expect(year2024('300', { servicesCostsEur: '44' }).otherIncome.freigrenze.taxableEur).toBe('256');
    expect(year2024('300', { servicesCostsEur: '44.01' }).otherIncome.freigrenze.taxableEur).toBe('0');
  });

  it('costs above the income: nothing taxable, the loss counts against nothing else of the year', () => {
    const { otherIncome: i } = year2024('100', { servicesCostsEur: '500' });
    expect(i).toMatchObject({ netEur: '-400', freigrenze: { taxableEur: '0' } });
    expect(textOf(i.explanation)).toContain('This loss reduces no other income');
  });

  it('without an entry the figures stay, and the user is told where to enter them', () => {
    const { otherIncome: i } = year2024('400');
    expect(i).toMatchObject({ totalEur: '400', otherEur: '0', costsEur: '0', netEur: '400', freigrenze: { taxableEur: '400' } });
    expect(i.explanation.find((s) => s.message.key === 'advice.servicesCosts')?.kind).toBe('advice');
  });

  it('a year with an entry only is a year of the result', () => {
    const r = calculate({ ...reward('400'), taxInputs: { years: { 2023: { servicesCostsEur: '90' } } } });
    expect(r.years.map((y) => [y.year, y.otherIncome.netEur])).toEqual([[2023, '-90'], [2024, '400']]);
  });
});

describe('Anlage SO', () => {
  it('2024: receipts in lines 11, 12 and 14, costs in 15, the rest in 16; in whole euros in the user’s favour', () => {
    const y = year2024('400.90', { servicesCostsEur: '79.10', otherServicesIncomeEur: '50.50' });
    expect(lines(y)).toEqual({ 'Zeile 11': '400', 'Zeile 12': '50', 'Zeile 14': '450', 'Zeile 15': '80', 'Zeile 16': '370' });
  });

  it('without an entry only the crypto line, which names the lines for costs and result', () => {
    const y = year2024('400');
    expect(lines(y)).toEqual({ 'Zeile 11': '400' });
    expect(textOf(y.formLines[0]!.explanation)).toContain('go into line 15, what is left of it into line 16');
  });
});

describe('figures entered with more places than a cent has', () => {
  it('a year ends at the same place for one person and for two: a rest in the sixteenth decides no limit', () => {
    const taxInputs = { years: { 2025: { otherPrivateSalesEur: '999.9999999999999999', otherServicesIncomeEur: '255.9999999999999999', otherCapitalIncomeEur: '1000.0000000000000001' } } };
    const r = calculate({ transactions: [], prices: prices([]), taxInputs });
    const { privateSales, otherIncome, capitalIncome } = r.years[0]!;
    expect(privateSales).toMatchObject({ totalNetEur: '1000', freigrenze: { taxableEur: '1000' } });
    expect(otherIncome).toMatchObject({ netEur: '256', freigrenze: { taxableEur: '256' } });
    expect(capitalIncome).toMatchObject({ totalNetEur: '1000', taxableEur: '0' });
    const [both] = assessJointly({ name: 'A', figures: personFigures(r) }, { name: 'B', figures: { years: [] } });
    expect(both).toMatchObject({ sales: { taxableEur: '1000' }, income: { taxableEur: '256' }, capital: { taxableEur: '0' } });
  });
});

describe('what follows from the net amount', () => {
  it('the effect of a data question on the tax', () => {
    const report = year2024('400', { servicesCostsEur: '180' });
    expect(germany.taxEffect(2024, report, 'other-income', new Decimal(20))).toMatchObject({ changes: false });
    const above = germany.taxEffect(2024, report, 'other-income', new Decimal(40));
    expect([above.taxableBefore.toString(), above.taxableAfter.toString()]).toEqual(['0', '260']);
    // a loss from services is no loss anywhere else
    expect(germany.taxEffect(2024, report, 'other-income', new Decimal(-300))).toMatchObject({ changes: false });
  });

  it('a joint return: each limit on the own net amount, and the lines of both', () => {
    const of = (eur: string, input: TaxYearInput) => personFigures(calculate({ ...reward(eur), taxInputs: { years: { 2024: input } } }));
    const [y] = assessJointly({ name: 'A', figures: of('400', { servicesCostsEur: '180' }) }, { name: 'B', figures: of('200', { otherServicesIncomeEur: '100' }) });
    expect([y!.income.a.taxableEur, y!.income.b.taxableEur, y!.income.taxableEur]).toEqual(['0', '300', '300']);
    expect(Object.fromEntries(y!.formLines.map((l) => [l.line, l.entry]))).toEqual({
      'Zeile 11': { a: '400', b: '200' },
      'Zeile 12': { b: '100' },
      'Zeile 14': { a: '400', b: '300' },
      'Zeile 15': { a: '180' },
      'Zeile 16': { a: '220', b: '300' },
    });
  });
});
