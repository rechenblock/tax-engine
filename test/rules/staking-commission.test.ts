import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';

/**
 * A commission the platform takes out of a reward, in the same coin (`Transaction.feeWithheld`): it never reached the user.
 * § 22 Nr. 3 S. 2 EStG (the 256 € are compared with the "Einkünfte"), § 2 Abs. 2 S. 1 Nr. 2, § 9 EStG; BMF 06.03.2025 Rz. 47, 48.
 */
describe('a reward the platform keeps a commission from', () => {
  const reward = (date: string, credited: string, fee: string) => tx(date, 'Exchange', 'staking', { in: credited, fee, feeWithheld: true });
  const eth2500 = prices([{ asset: 'ETH', date: '2024-03-15', eur: '2500' }]);

  it('counts after the commission: 1 ETH, 0.2 ETH kept back, at 2,500 € = 2,000 €', () => {
    const r = calculate({ transactions: [reward('2024-03-15', '1 ETH', '0.2 ETH')], prices: eth2500 });
    // (1 − 0.2) × 2,500 = 2,000; the 0.8 ETH that arrived cost what was taxed
    expect(Number(r.years[0]!.otherIncome.freigrenze.taxableEur)).toBeCloseTo(2000, 8);
    expect(holdings(r, 'Exchange', 'ETH')).toMatchObject({ lots: 0.8, ledger: 0.8, cost: 2000 });
    expect(textOf(r.incomes[0]!.explanation)).toContain('credited 1 ETH and kept 0.2 ETH of it back as its commission: 0.8 ETH arrived');
  });

  it('decides about the limit of 256 €: twelve rewards of 0.01 ETH, 0.002 ETH kept back from each', () => {
    const months = Array.from({ length: 12 }, (_, i) => `2024-${String(i + 1).padStart(2, '0')}-15`);
    const r = calculate({
      transactions: months.map((m) => reward(m, '0.01 ETH', '0.002 ETH')),
      prices: prices(months.map((date) => ({ asset: 'ETH', date, eur: '2500' }))),
    });
    // 12 × 0.008 × 2,500 = 240 € < 256 €: nothing to tax. 12 × 0.01 × 2,500 = 300 € would tax all of it.
    expect(Number(r.years[0]!.otherIncome.freigrenze.taxableEur)).toBe(0);
    expect(holdings(r, 'Exchange', 'ETH').lots).toBeCloseTo(0.096, 12);
    expect(holdings(r, 'Exchange', 'ETH').cost).toBeCloseTo(240, 8);
  });

  it('takes nothing from coins bought earlier: the commission is no sale of them', () => {
    const r = calculate({
      transactions: [...funded('Exchange'), tx('2024-01-10', 'Exchange', 'trade', { out: '1000 EUR', in: '1 ETH' }), reward('2024-03-15', '1 ETH', '0.2 ETH')],
      prices: eth2500,
    });
    expect(r.disposals).toHaveLength(0);
    expect(Number(r.years[0]!.privateSales.netEur)).toBeCloseTo(0, 8);
    expect(r.openLots.find((l) => l.acquiredDate === '2024-01-10')?.remainingAmount).toBe('1');
  });

  it('a value entered for the reward is the value of all that was credited: 2,400 € for 1 ETH, 0.2 ETH kept back = 1,920 €', () => {
    const t = reward('2024-03-15', '1 ETH', '0.2 ETH');
    const r = calculate({ transactions: [t], prices: eth2500, overrides: { transactionValuesEur: { [t.id]: '2400' } } });
    expect(Number(r.incomes[0]!.valueEur)).toBeCloseTo(1920, 8);
  });

  it('a commission as large as the reward leaves nothing, a larger one takes the rest from the coins held', () => {
    const bought = [...funded('Exchange'), tx('2024-01-10', 'Exchange', 'trade', { out: '1000 EUR', in: '1 ETH' })];
    const all = calculate({ transactions: [...bought, reward('2024-03-15', '0.1 ETH', '0.1 ETH')], prices: eth2500 });
    expect([all.incomes.length, all.disposals.length]).toEqual([0, 0]);
    const more = calculate({ transactions: [...bought, reward('2024-03-15', '0.1 ETH', '0.3 ETH')], prices: eth2500 });
    // 0.3 − 0.1 = 0.2 ETH at 2,500 € = 500 €, bought for 200 €
    expect(more.incomes).toHaveLength(0);
    expect(more.disposals).toHaveLength(1);
    expect(Number(more.disposals[0]!.gainEur)).toBeCloseTo(300, 8);
    expect(holdings(more, 'Exchange', 'ETH')).toMatchObject({ lots: 0.8, ledger: 0.8 });
  });

  it('an airdrop, too: only what arrived is held, nothing is sold', () => {
    const r = calculate({ transactions: [tx('2024-03-15', 'Exchange', 'airdrop', { in: '10 ETH', fee: '1 ETH', feeWithheld: true })], prices: eth2500 });
    expect(holdings(r, 'Exchange', 'ETH')).toMatchObject({ lots: 9, ledger: 9, cost: 0 });
    expect(r.disposals).toHaveLength(0);
  });

  it('a fee the source does not call kept back stays a network fee, paid with coins of the wallet', () => {
    const r = calculate({ transactions: [tx('2024-03-15', 'Exchange', 'staking', { in: '1 ETH', fee: '0.2 ETH' })], prices: eth2500 });
    expect(Number(r.incomes[0]!.valueEur)).toBeCloseTo(2500, 8);
    expect(textOf(r.incomes[0]!.explanation)).toContain('If the platform kept this fee back from the reward');
  });
});
