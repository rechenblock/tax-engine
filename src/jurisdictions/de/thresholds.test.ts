import { describe, expect, it } from 'vitest';
import { Decimal } from '../../model/index.js';
import { anlageKapLayout, anlageSoLayout } from './forms.js';
import { againstLimit } from './freigrenze.js';
import { awvThreshold, flatTax, hadDerivativeLossCap, jointSaverAllowance, otherIncomeLimit, privateSalesLimit, saverAllowance, VALUES_CHECKED_UNTIL } from './thresholds.js';

describe('values of the law that change with time', () => {
  it('hold until the last year or day they are given for', () => {
    expect([2017, 2023, 2024, 2026].map((y) => privateSalesLimit(y).toString())).toEqual(['600', '600', '1000', '1000']);
    expect([2017, 2026].map((y) => otherIncomeLimit(y).toString())).toEqual(['256', '256']);
    expect([2022, 2023].map((y) => [saverAllowance(y).toString(), jointSaverAllowance(y).toString()])).toEqual([['801', '1602'], ['1000', '2000']]);
    expect(['2024-12-31', '2025-01-01'].map((d) => awvThreshold(d).toString())).toEqual(['12500', '50000']);
    expect([2020, 2021, 2023, 2024].map(hadDerivativeLossCap)).toEqual([false, true, true, false]);
  });

  it('the forms of a year are only added after the values were compared with the law for it', () => {
    expect(anlageSoLayout(VALUES_CHECKED_UNTIL)?.provisional).toBe(false);
    expect(anlageKapLayout(VALUES_CHECKED_UNTIL)?.provisional).toBe(false);
    // red after a new form: read the law for that year, correct thresholds.ts, then raise VALUES_CHECKED_UNTIL
    expect(anlageSoLayout(VALUES_CHECKED_UNTIL + 1)?.provisional).toBe(true);
    expect(anlageKapLayout(VALUES_CHECKED_UNTIL + 1)?.provisional).toBe(true);
  });

  it('flat tax: 25 % and 5.5 % of it, in cents; of the surcharge fractions of a cent are left out (§ 4 Satz 3 SolzG)', () => {
    // 4 €: 1 € and 0.055 €; 8 €: 2 € and 0.11 €; 12 €: 3 € and 0.165 €; 3,300 €: 825 € and 45.375 €
    for (const [taxable, tax] of [['1000', '263.75'], ['4', '1.05'], ['8', '2.11'], ['12', '3.16'], ['3300', '870.37'], ['0', '0']] as const) expect(flatTax(new Decimal(taxable)).toString(), taxable).toBe(tax);
  });
});

describe('against an exemption limit', () => {
  const at = (amount: string) => {
    const { outcome, taxableGain, loss } = againstLimit(new Decimal(amount), new Decimal(1000));
    return [outcome, taxableGain.toString(), loss.toString()];
  };
  it('one cent below it nothing is taxable, at it everything is', () => {
    expect(at('999.99')).toEqual(['below', '0', '0']);
    expect(at('1000')).toEqual(['above', '1000', '0']);
  });
  it('a loss stays a loss, whatever its size', () => {
    expect(at('0')).toEqual(['none', '0', '0']);
    expect(at('-0.01')).toEqual(['loss', '0', '0.01']);
    expect(at('-5000')).toEqual(['loss', '0', '5000']);
  });
});
