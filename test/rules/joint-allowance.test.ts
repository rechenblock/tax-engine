import { describe, expect, it } from 'vitest';
import { assessJointly, calculate, personFigures, type TaxYearInput } from '../../src/index.js';
import { prices } from '../helpers.js';

/**
 * From what each spouse enters to the joint return. § 20 Abs. 9 Satz 2, 3 EStG: one allowance for both, half each, what one
 * does not need goes to the other. A joint exemption order also covers accounts in the name of one of them (BMF
 * 14.05.2025, Rn. 231), so the banks of one can have used more than that one's half.
 */
const taxable = (year: number, a: TaxYearInput, b: TaxYearInput) => {
  const person = (name: string, entered: TaxYearInput) => ({ name, figures: personFigures(calculate({ transactions: [], prices: prices([]), taxInputs: { years: { [year]: entered } } })) });
  return [
    [person('A', a), person('B', b)],
    [person('B', b), person('A', a)],
  ].map(([first, second]) => assessJointly(first!, second!).find((y) => y.year === year)!.capital.taxableEur);
};

describe('the allowance banks used, from the figures each spouse enters', () => {
  it('counts for the couple when it is the only thing one of them entered', () => {
    // 2,000 − 900 = 1,100 left: 3,000 − 1,100
    expect(taxable(2025, { allowanceUsedElsewhereEur: '900' }, { otherCapitalIncomeEur: '3000' })).toEqual(['1900', '1900']);
    // the same, whatever else that one has: here income from services
    expect(taxable(2025, { allowanceUsedElsewhereEur: '900', otherServicesIncomeEur: '1' }, { otherCapitalIncomeEur: '3000' })).toEqual(['1900', '1900']);
  });

  it('beyond the half of one it comes off the half of the other', () => {
    // 2,000 − 1,500 = 500 left: 3,000 − 500
    expect(taxable(2025, { allowanceUsedElsewhereEur: '1500' }, { otherCapitalIncomeEur: '3000' })).toEqual(['2500', '2500']);
    expect(taxable(2025, { allowanceUsedElsewhereEur: '2000' }, { otherCapitalIncomeEur: '3000' })).toEqual(['3000', '3000']);
    // 1,602 € until 2022: 1,602 − 900 = 702 left; from 2023 2,000 − 900 = 1,100
    expect(taxable(2022, { allowanceUsedElsewhereEur: '900' }, { otherCapitalIncomeEur: '3000' })).toEqual(['2298', '2298']);
    expect(taxable(2023, { allowanceUsedElsewhereEur: '900' }, { otherCapitalIncomeEur: '3000' })).toEqual(['1900', '1900']);
  });

  it('of one person alone it is still no more than all of the allowance', () => {
    const { capitalIncome } = calculate({ transactions: [], prices: prices([]), taxInputs: { years: { 2025: { otherCapitalIncomeEur: '3000', allowanceUsedElsewhereEur: '1500' } } } }).years[0]!;
    expect(capitalIncome).toMatchObject({ allowanceUsedElsewhereEur: '1000', allowanceUsedEur: '0', taxableEur: '3000' });
  });
});
