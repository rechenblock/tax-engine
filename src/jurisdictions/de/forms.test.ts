import { describe, expect, it } from 'vitest';
import { Decimal } from '../../model/index.js';
import { anlageSoLayout, wholeEuros } from './forms.js';

describe('Anlage SO layouts', () => {
  it('2023 has the crypto section with the lines of 2024; until 2022 there is none; from 2026 it is provisional', () => {
    expect(anlageSoLayout(2023)).toMatchObject({ provisional: false, servicesCryptoIncome: '11', salesGain: '47', salesAllocation: '54', salesDates: '43' });
    expect(anlageSoLayout(2024)).toMatchObject({ provisional: false, servicesCryptoIncome: '11', salesGain: '47' });
    expect(anlageSoLayout(2022)).toBeUndefined();
    expect(anlageSoLayout(2026)).toMatchObject({ provisional: true, salesGain: '51' });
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
