import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, prices, textOf, tx } from '../helpers.js';

/** Euros paid for moving coins lower no gain (no sale to deduct them from), and the explanation says so. */
describe('a fee in euros on a row that sells and buys nothing', () => {
  const buy = [...funded('A'), tx('2024-01-02', 'A', 'trade', { out: '1000 EUR', in: '1 ETH' })];

  it.each([
    ['a protocol', [tx('2024-02-01', 'A', 'defi-deposit', { out: '1 ETH', fee: '1.50 EUR' })]],
    ['a gift', [tx('2024-02-01', 'A', 'gift-out', { out: '1 ETH', fee: '1.50 EUR' })]],
    ['a transfer', [tx('2024-02-01', 'A', 'withdrawal', { out: '1 ETH', fee: '1.50 EUR' }), tx('2024-02-01', 'B', 'deposit', { in: '1 ETH' })]],
  ])('%s', (_what, rows) => {
    const r = calculate({ transactions: [...buy, ...rows], prices: prices([]) });
    expect(r.disposals).toEqual([]);
    const fees = r.neutralEvents.filter((n) => n.kind === 'transfer-fee');
    expect(fees.map((n) => [n.asset, n.valueEur])).toEqual([['EUR', '1.5']]);
    expect(textOf(fees[0]!.explanation)).toContain('belongs to no sale and no purchase');
  });

  it('of a trade it is a cost, as before', () => {
    const r = calculate({ transactions: [...buy, tx('2024-02-01', 'A', 'trade', { out: '1 ETH', in: '1200 EUR', fee: '1.50 EUR' })], prices: prices([]) });
    expect(r.disposals.map((x) => Number(x.gainEur))).toEqual([198.5]);
    expect(r.neutralEvents.filter((n) => n.kind === 'transfer-fee')).toEqual([]);
  });
});
