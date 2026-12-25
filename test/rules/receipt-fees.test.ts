import { describe, expect, it } from 'vitest';
import type { TxLabel } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';

const p = prices([
  { asset: 'ETH', date: '2024-03-01', eur: '2000' },
  { asset: 'BCH', date: '2024-03-01', eur: '300' },
]);

/** 1 ETH bought for 1,500 €, then coins arrive without a trade and 0.01 ETH is paid for the network on the same row. */
function claim(label: TxLabel, sides: { in: string; out?: string }, manualEur?: string) {
  const row = tx('2024-03-01', 'W', label, { ...sides, fee: '0.01 ETH' });
  const r = calculate({
    transactions: [tx('2024-01-01', 'W', 'trade', { out: '1500 EUR', in: '1 ETH' }), tx('2024-01-01', 'W', 'trade', { out: '250 EUR', in: '1 BCH' }), row],
    prices: p,
    overrides: manualEur ? { transactionValuesEur: { [row.id]: manualEur } } : {},
  });
  const eth = r.openLots.filter((l) => l.asset === 'ETH').reduce((s, l) => s + Number(l.remainingAmount), 0);
  return { r, eth, fee: r.disposals.filter((d) => d.kind === 'fee') };
}

describe('a network fee on the row of coins received without a trade', () => {
  const rows: [TxLabel, { in: string; out?: string }][] = [
    ['airdrop', { in: '5 BCH' }],
    ['gift-in', { in: '5 BCH' }],
    ['hard-fork', { in: '5 BCH' }],
    ['token-migration', { out: '1 BCH', in: '10 NEW' }],
    ['staking', { in: '5 BCH' }],
    ['cashback', { in: '5 BCH' }],
    ['non-taxable-in', { in: '50 EUR' }],
  ];

  it.each(rows)('%s: the coins of the fee leave the wallet and count as sold', (label, sides) => {
    const { eth, fee } = claim(label, sides);
    expect(eth).toBeCloseTo(0.99, 10);
    expect(fee.map((f) => [f.amount, f.asset, f.proceedsEur, f.costEur])).toEqual([['0.01', 'ETH', '20', '15']]);
  });

  it('a value entered by hand belongs to what arrived, not to the fee', () => {
    const { r, fee } = claim('staking', { in: '5 BCH' }, '1234');
    expect(r.incomes[0]!.valueEur).toBe('1234');
    expect(fee[0]!.proceedsEur).toBe('20');
  });

  it('the coins received cost the fee as well', () => {
    const costOf = (label: TxLabel) => claim(label, { in: '5 BCH' }).r.lotHistory.filter((l) => l.asset === 'BCH' && l.amount === '5').map((l) => l.costEur);
    expect(costOf('airdrop')).toEqual(['20']);
    expect(costOf('gift-in')).toEqual(['20']);
    expect(costOf('staking')).toEqual(['1520']); // 5 × 300 € + 20 €
    expect(claim('staking', { in: '5 BCH' }).r.incomes[0]!.valueEur).toBe('1500');
  });
});

describe('rewards and interest paid in money', () => {
  const received = (label: TxLabel, money = '100 EUR') => calculate({ transactions: [tx('2024-03-01', 'W', label, { in: money })], prices: p });

  it.each(['staking', 'bounty', 'income-other', 'mining', 'masternode'] as const)('%s in euros is other income (§ 22 Nr. 3)', (label) => {
    const r = received(label);
    expect(r.incomes.map((i) => i.valueEur)).toEqual(['100']);
    // the only question: is the mining or the node a business?
    expect(r.issues.map((i) => i.code)).toEqual(label === 'mining' || label === 'masternode' ? ['business-question'] : []);
    expect(r.openLots.filter((l) => l.asset === 'EUR')).toEqual([]);
  });

  it('interest in euros is named with its amount, and counted nowhere', () => {
    const r = received('interest');
    expect(r.incomes).toEqual([]);
    expect(r.capitalIncome).toEqual([]);
    expect(r.issues.map((i) => [i.code, i.amount, i.asset, i.impact.amountEur])).toEqual([['money-interest', '100', 'EUR', '100']]);
  });

  it.each(['cashback', 'airdrop', 'non-taxable-in'] as const)('%s in euros changes only the balance', (label) => {
    const r = received(label);
    expect([r.incomes, r.issues]).toEqual([[], []]);
  });
});
