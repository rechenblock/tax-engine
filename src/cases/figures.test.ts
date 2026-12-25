import { describe, expect, it } from 'vitest';
import { differences, runCase, type TaxCase } from './index.js';

const CSV = 'time,wallet,type,in_amount,in_asset,out_amount,out_asset,id\n2024-01-10,A,buy,2,ETH,4000,EUR,buy\n2024-03-01,A,staking,0.1,ETH,,,reward\n2024-06-03,A,sell,3400.005,EUR,1,ETH,sell\n';
const base: TaxCase = { title: 'A case', about: 'For the tests of the runner.', rules: ['DE.23.GAIN'], prices: { ETH: { '2024-03-01': '3000' } }, expect: {} };

describe('running a case', () => {
  it('gives every figure a case can state', () => {
    const { runs, problems } = runCase(base, CSV);
    expect(problems).toEqual([]);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.missingPrices).toEqual([]);
    expect(runs[0]!.figures).toEqual({
      years: {
        '2024': {
          privateSalesEur: '1400.01',
          privateSalesTaxableEur: '1400.01',
          taxFreeGainEur: '0',
          otherIncomeEur: '300',
          otherIncomeTaxableEur: '300',
          capitalIncomeEur: '0',
          capitalIncomeTaxableEur: '0',
          lossCarriedForwardEur: '0',
        },
      },
      sales: { sell: { asset: 'ETH', amount: '1', proceedsEur: '3400.01', costEur: '2000', feesEur: '0', gainEur: '1400.01', taxableGainEur: '1400.01', lots: [{ amount: '1', acquired: '2024-01-10' }] } },
      income: { reward: { asset: 'ETH', amount: '0.1', valueEur: '300', category: 'staking' } },
      balances: { A: { ETH: '1.1', EUR: '-599.995' } },
      issues: ['negative-fiat-balance'],
    });
  });

  it('compares only what the case states, amounts by value, and says where they part', () => {
    const { figures } = runCase(base, CSV).runs[0]!;
    expect(differences({ years: { '2024': { privateSalesEur: '1400.010', otherIncomeEur: '300.00' } }, issues: ['negative-fiat-balance'] }, figures)).toEqual([]);
    expect(differences({ years: { '2023': { otherIncomeEur: '1' }, '2024': { otherIncomeEur: '299.99' } }, sales: { sell: { lots: [] } }, issues: [] }, figures)).toEqual([
      { at: 'years.2023', expected: { otherIncomeEur: '1' }, actual: undefined },
      { at: 'years.2024.otherIncomeEur', expected: '299.99', actual: '300' },
      { at: 'sales.sell.lots', expected: [], actual: [{ amount: '1', acquired: '2024-01-10' }] },
      { at: 'issues', expected: [], actual: ['negative-fiat-balance'] },
    ]);
  });

  it('a view replaces corrections and other figures of the case and adds to its settings', () => {
    const { runs } = runCase(
      { ...base, settings: { residentSince: '2024-02-01' }, taxInputs: { years: { 2024: { servicesCostsEur: '100' } } }, views: [{ title: 'Without the costs', taxInputs: {}, expect: { years: { '2024': { otherIncomeEur: '300' } } } }] },
      CSV,
    );
    expect(runs.map((r) => [r.title, r.figures.years['2024']!.otherIncomeEur, r.result.settings.residentSince, r.differences])).toEqual([
      ['A case', '200', '2024-02-01', []],
      ['Without the costs', '300', '2024-02-01', []],
    ]);
  });
});
