import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { compatibleLabels } from '../../src/model/index.js';
import { prices, tx } from '../helpers.js';

/** Utility tokens given back for what they were issued for (DE.UTILITY_TOKEN; BMF 06.03.2025, Rz. 79, 80). */
const money = tx('2024-01-31', 'Wallet', 'non-taxable-in', { in: '5000 EUR' });
const first = tx('2024-02-01', 'Wallet', 'trade', { out: '1000 EUR', in: '100 HALL' });
const second = tx('2024-03-01', 'Wallet', 'trade', { out: '2000 EUR', in: '100 HALL' });
const redeemed = tx('2024-06-01', 'Wallet', 'redeemed', { out: '120 HALL' });
const run = () => calculate({ transactions: [money, first, second, redeemed], prices: prices([]) });

describe('a utility token redeemed', () => {
  it('is no sale: the oldest tokens leave with their cost, and no price is needed', () => {
    const r = run();
    expect(r.disposals).toEqual([]);
    expect(r.issues).toEqual([]);
    const event = r.neutralEvents.find((n) => n.kind === 'redeemed')!;
    expect(event).toMatchObject({ asset: 'HALL', amount: '120', lots: [{ amount: '100', costEur: '1000' }, { amount: '20', costEur: '400' }] });
  });

  it('names what it rests on: only the person knows what a token was issued for', () => {
    const { explanation } = run().neutralEvents.find((n) => n.kind === 'redeemed')!;
    expect(explanation.map((s) => [s.kind, s.message.key, s.rule])).toEqual([
      ['rule', 'neutral.redeemed', 'DE.UTILITY_TOKEN'],
      ['assumption', 'neutral.redeemedBasis', 'DE.UTILITY_TOKEN'],
    ]);
  });

  it('can be said of coins that left, not of coins that came or were exchanged', () => {
    expect(compatibleLabels({ outgoing: {} })).toContain('redeemed');
    expect(compatibleLabels({ incoming: {} })).not.toContain('redeemed');
    expect(compatibleLabels({ outgoing: {}, incoming: {} })).not.toContain('redeemed');
  });
});
