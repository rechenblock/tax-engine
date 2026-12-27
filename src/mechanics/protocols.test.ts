import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { funded, holdings, prices, textOf, tx } from '../../test/helpers.js';

/** Coins locked in a protocol without a token for them. Whole histories with the same mechanics: cases/. */

const at = (asset: string, date: string, eur: string) => ({ asset, date, eur });

describe('into a protocol and back (LabDefi1)', () => {
  const transactions = [
    ...funded('MM'),
    tx('2023-03-02', 'MM', 'trade', { out: '1500 EUR', in: '1 ETH' }),
    tx('2024-01-11', 'MM', 'trade', { out: '2400 EUR', in: '1 ETH' }),
    tx('2024-02-01', 'MM', 'defi-deposit', { out: '1.5 ETH' }),
    tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '1.5 ETH' }),
    tx('2024-06-10', 'MM', 'trade', { out: '1 ETH', in: '3400 EUR' }),
  ];

  it('moves lots with date and cost', () => {
    const inside = calculate({ transactions: transactions.slice(0, 4), prices: prices([]) });
    expect(holdings(inside, 'MM', 'ETH')).toEqual({ lots: 0.5, ledger: 0.5, cost: 1200 });
    expect(holdings(inside, 'MM · DeFi', 'ETH')).toEqual({ lots: 1.5, ledger: 1.5, cost: 2700 });
    const r = calculate({ transactions, prices: prices([]) });
    expect(r.disposals).toHaveLength(1);
    expect(r.disposals[0]).toMatchObject({ costEur: '1500', gainEur: '1900', taxFreeGainEur: '1900' });
    expect(holdings(r, 'MM · DeFi', 'ETH')).toEqual({ lots: 0, ledger: 0, cost: 0 });
    expect(r.neutralEvents.map((n) => [n.kind, n.wallet, n.toWallet])).toEqual([
      ['defi-deposit', 'MM', 'MM · DeFi'],
      ['defi-withdrawal', 'MM · DeFi', 'MM'],
    ]);
    expect(r.issues).toEqual([]);
  });

  it('works with a pooled cost basis, too', () => {
    const r = calculate({ transactions, prices: prices([]), settings: { costBasisScope: 'universal' } });
    expect(r.disposals[0]).toMatchObject({ costEur: '1500' });
    expect(r.issues).toEqual([]);
  });
});

describe('more comes back than went in (LabStake)', () => {
  const p = prices([at('ETH', '2024-06-01', '3497.68')]);
  const base = [...funded('MM'), tx('2024-01-11', 'MM', 'trade', { out: '2400 EUR', in: '1 ETH' }), tx('2024-02-01', 'MM', 'defi-deposit', { out: '1 ETH' })];

  it('the surplus is income at market value', () => {
    const r = calculate({ transactions: [...base, tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '1.01 ETH' })], prices: p });
    expect(r.incomes).toMatchObject([{ category: 'defi', amount: '0.01', valueEur: '34.9768' }]);
    expect(textOf(r.incomes[0]!.explanation)).toContain('0.01 ETH more came back from “MM · DeFi”');
    expect(holdings(r, 'MM', 'ETH')).toMatchObject({ lots: 1.01, ledger: 1.01 });
    expect(r.issues).toEqual([]);
  });

  it('coins the protocol never got are a deposit of unknown origin, not income', () => {
    const r = calculate({ transactions: [tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '32 ETH' })], prices: p });
    expect(r.incomes).toEqual([]);
    expect(r.issues.map((i) => i.code)).toEqual(['unmatched-deposit']);
  });

  it('a withdrawal from the protocol straight to another own wallet', () => {
    const r = calculate({ transactions: [...base, tx('2024-06-01T12:00:00Z', 'MM', 'withdrawal', { out: '1 ETH' }), tx('2024-06-01T12:10:00Z', 'Ledger', 'deposit', { in: '1 ETH' })], prices: p });
    expect(r.openLots).toMatchObject([{ wallet: 'Ledger', acquiredDate: '2024-01-11', remainingCostEur: '2400' }]);
    expect(r.issues).toEqual([]);
  });
});

describe('a pool without pool tokens (LabDefi2)', () => {
  const when = '2024-06-01';
  const p = prices([at('USDC', when, '0.92'), at('USDC', '2024-06-01T12:01:00Z', '0.92'), at('ETH', when, '3497.68')]);
  const base = [
    ...funded('MM'),
    tx('2024-01-11', 'MM', 'trade', { out: '2400 EUR', in: '1 ETH' }),
    tx('2024-01-12', 'MM', 'trade', { out: '2300 EUR', in: '2500 USDC' }),
    tx('2024-02-01', 'MM', 'defi-deposit', { out: '1 ETH' }),
    tx('2024-02-01', 'MM', 'defi-deposit', { out: '2500 USDC' }),
  ];

  it('less of one coin and more of another at the same moment: exchanged by the pool', () => {
    const r = calculate({ transactions: [...base, tx(when, 'MM', 'defi-withdrawal', { in: '0.8 ETH' }), tx(when, 'MM', 'defi-withdrawal', { in: '3100 USDC' })], prices: p });
    expect(r.disposals).toHaveLength(1);
    expect(r.disposals[0]).toMatchObject({ asset: 'ETH', amount: '0.2', wallet: 'MM · DeFi', proceedsEur: '552', costEur: '480', taxableGainEur: '72' });
    expect(textOf(r.disposals[0]!.explanation)).toContain('Assumption: this was a liquidity pool');
    expect(r.incomes).toEqual([]);
    expect(holdings(r, 'MM · DeFi', 'ETH')).toEqual({ lots: 0, ledger: 0, cost: 0 });
    expect(holdings(r, 'MM', 'USDC')).toMatchObject({ lots: 3100, ledger: 3100, cost: 2852 });
  });

  it('at different moments nothing connects them: the surplus is income, the rest stays in the protocol', () => {
    const r = calculate({ transactions: [...base, tx(when, 'MM', 'defi-withdrawal', { in: '0.8 ETH' }), tx('2024-06-01T12:01:00Z', 'MM', 'defi-withdrawal', { in: '3100 USDC' })], prices: p });
    expect(r.incomes).toMatchObject([{ amount: '600', valueEur: '552' }]);
    expect(holdings(r, 'MM · DeFi', 'ETH')).toMatchObject({ lots: 0.2, ledger: 0.2 });
  });
});

describe('several coins back at once', () => {
  it('the network fee of every row is spent', () => {
    const day = '2024-06-01';
    const r = calculate({
      transactions: [
        ...funded('MM'),
        tx('2024-01-01', 'MM', 'trade', { out: '2020 EUR', in: '1.01 ETH' }),
        tx('2024-01-02', 'MM', 'trade', { out: '900 EUR', in: '1000 USDC' }),
        tx('2024-02-01', 'MM', 'defi-deposit', { out: '1 ETH' }),
        tx('2024-02-01', 'MM', 'defi-deposit', { out: '1000 USDC' }),
        tx(day, 'MM', 'defi-withdrawal', { in: '1 ETH', fee: '0.001 ETH' }),
        tx(day, 'MM', 'defi-withdrawal', { in: '1000 USDC', fee: '0.002 ETH' }),
      ],
      prices: prices([at('ETH', day, '3000'), at('USDC', day, '0.9')]),
    });
    // 3 − 2 = 1 € and 6 − 4 = 2 €
    expect(r.disposals.map((d) => [d.kind, d.asset, d.amount, d.gainEur])).toEqual([['fee', 'ETH', '0.001', '1'], ['fee', 'ETH', '0.002', '2']]);
    expect([r.incomes, r.issues]).toEqual([[], []]);
  });
});
