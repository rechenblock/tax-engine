import { describe, expect, it } from 'vitest';
import type { TxLabel } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';

/** Coins received that are no income: a rule of their own, not the one for deposits nobody can explain. */
describe('cashback and receipts marked as not taxable', () => {
  const rulesOf = (label: TxLabel, inn: string) => {
    const r = calculate({ transactions: [tx('2024-03-01', 'Card', label, { in: inn })], prices: prices([{ asset: 'BTC', date: '2024-03-01', eur: '50000' }]) });
    expect([r.incomes, r.issues]).toEqual([[], []]);
    return [...new Set(r.neutralEvents.flatMap((n) => n.explanation.map((s) => s.rule)))];
  };

  it.each(['cashback', 'non-taxable-in'] as const)('%s in coins', (label) => {
    expect(rulesOf(label, '0.001 BTC')).toContain('DE.NON_TAXABLE_IN');
    expect(rulesOf(label, '0.001 BTC')).not.toContain('DE.UNKNOWN_DEPOSIT');
  });
});
