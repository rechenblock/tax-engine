import { describe, expect, it } from 'vitest';
import { Decimal } from '../../model/index.js';
import { anlageKapLayout, anlageSoLayout, wholeEuros } from './forms.js';

describe('Anlage SO layouts', () => {
  it('2023 has the crypto section with the lines of 2024; until 2022 there is none', () => {
    expect(anlageSoLayout(2023)).toMatchObject({ provisional: false, servicesCryptoIncome: '11', salesGain: '47', salesAllocation: '54', salesDates: '43' });
    expect(anlageSoLayout(2024)).toMatchObject({ provisional: false, servicesCryptoIncome: '11', salesGain: '47' });
    expect(anlageSoLayout(2022)).toBeUndefined();
  });

  it('from 2026 it asks per coin and platform; later years take its lines until their form is there', () => {
    expect(anlageSoLayout(2025)).toMatchObject({ crypto: 'summary', provisional: false, basedOn: 2025 });
    expect(anlageSoLayout(2026)).toMatchObject({ crypto: 'per-coin', provisional: false, basedOn: 2026, salesCoin: '44', salesAfterHoldingPeriod: '49' });
    expect(anlageSoLayout(2027)).toMatchObject({ crypto: 'per-coin', provisional: true, year: 2027, basedOn: 2026, salesCoin: '44' });
  });
});

describe('Anlage KAP layouts', () => {
  const lines = (year: number) => {
    const l = anlageKapLayout(year)!;
    return [l.favourableTest.line, l.allowanceUsedElsewhere.line, l.foreignIncome.line, l.derivativeLosses.mode === 'netted' ? l.derivativeLosses.contained.line : undefined, l.provisional];
  };

  it('the lines moved up in 2026', () => {
    expect(lines(2025)).toEqual(['4', '17', '19', '22', false]);
    expect(lines(2026)).toEqual(['4', '14', '16', '18', false]);
    expect(lines(2027)).toEqual(['4', '14', '16', '18', true]);
  });
});

describe('form entries in whole euros', () => {
  it('rounds income down and costs up, also below zero', () => {
    expect(wholeEuros('2099.57', 'income').toString()).toBe('2099');
    expect(wholeEuros('1500.01', 'cost').toString()).toBe('1501');
    expect(wholeEuros(new Decimal('-755.10'), 'income').toString()).toBe('-756');
    expect(wholeEuros('12', 'cost').toString()).toBe('12');
  });
});
