import { describe, expect, it } from 'vitest';
import { Decimal } from '../model/index.js';
import { calculate } from '../engine.js';
import { prices, ts, tx } from '../../test/helpers.js';
import { lotPositionsAt, lotsAt } from './positions.js';

const book = prices([
  { asset: 'BTC', date: '2024-01-10', eur: '40000' },
  { asset: 'BTC', date: '2024-02-01', eur: '42000' },
  { asset: 'BTC', date: '2024-03-01', eur: '50000' },
  { asset: 'BTC', date: '2024-04-01', eur: '60000' },
]);

/** Two purchases, a transfer with a network fee, a partial sale in the second wallet. */
const result = calculate({
  transactions: [
    tx('2024-01-10', 'Ex', 'trade', { out: '4000 EUR', in: '0.1 BTC' }),
    tx('2024-02-01', 'Ex', 'trade', { out: '8400 EUR', in: '0.2 BTC' }),
    { ...tx('2024-03-01T10:00:00Z', 'Ex', 'withdrawal', { out: '0.15 BTC', fee: '0.001 BTC' }) },
    { ...tx('2024-03-01T10:20:00Z', 'Cold', 'deposit', { in: '0.15 BTC' }) },
    tx('2024-04-01', 'Cold', 'trade', { out: '0.05 BTC', in: '3000 EUR' }),
  ],
  prices: book,
});

const byKey = (positions: ReturnType<typeof lotPositionsAt>[number]) =>
  Object.fromEntries(positions.filter((p) => p.asset === 'BTC').map((p) => [p.wallet, { amount: p.amount.toString(), cost: p.costEur.toDecimalPlaces(2).toString() }]));

describe('lotPositionsAt', () => {
  it('replays amounts and cost basis per wallet at each moment', () => {
    const [jan, feb, transit, mar, now] = lotPositionsAt(result.lotHistory, [
      ts('2024-01-20'),
      ts('2024-02-15'),
      ts('2024-03-01T10:10:00Z'), // withdrawn, not yet arrived
      ts('2024-03-15'),
      ts('2025-01-01'),
    ]);
    expect(byKey(jan!)).toEqual({ Ex: { amount: '0.1', cost: '4000' } });
    expect(byKey(feb!)).toEqual({ Ex: { amount: '0.3', cost: '12400' } });
    // 0.151 BTC left Ex (0.1 of the January lot + 0.051 of the February lot): 0.149 of the February lot remain
    expect(byKey(transit!)).toEqual({ Ex: { amount: '0.149', cost: '6258' } });
    expect(byKey(mar!)).toEqual({
      Ex: { amount: '0.149', cost: '6258' },
      Cold: { amount: '0.15', cost: '6100' }, // 0.1 @ 40,000 + 0.05 @ 42,000 — the fee piece is gone
    });
    expect(byKey(now!)).toEqual({ Ex: { amount: '0.149', cost: '6258' }, Cold: { amount: '0.1', cost: '4100' } }); // FIFO: the sale took 0.05 of the January lot
  });

  it('ends exactly at the open lots', () => {
    const [end] = lotPositionsAt(result.lotHistory, [ts('2030-01-01')]);
    for (const p of end!) {
      const lots = result.openLots.filter((l) => l.wallet === p.wallet && l.asset === p.asset);
      expect(p.amount.toString()).toBe(lots.reduce((a, l) => a.plus(l.remainingAmount), new Decimal(0)).toString());
      expect(p.costEur.toString()).toBe(lots.reduce((a, l) => a.plus(l.remainingCostEur), new Decimal(0)).toString());
    }
  });

  it('returns the lists in the order of the timestamps asked for', () => {
    const [late, early] = lotPositionsAt(result.lotHistory, [ts('2024-02-15'), ts('2024-01-20')]);
    expect(byKey(late!).Ex!.amount).toBe('0.3');
    expect(byKey(early!).Ex!.amount).toBe('0.1');
    expect(lotPositionsAt(result.lotHistory, [ts('2023-01-01')])[0]).toEqual([]);
  });
});

describe('lotsAt', () => {
  it('keeps the lots apart, and per wallet they add up to the position', () => {
    const at = ts('2024-03-15');
    const lots = lotsAt(result.lotHistory, at).filter((l) => l.lot.asset === 'BTC');
    expect(lots.map((l) => [l.lot.wallet, l.lot.acquiredDate, l.amount.toString()])).toEqual([
      ['Cold', '2024-01-10', '0.1'],
      ['Cold', '2024-02-01', '0.05'],
      ['Ex', '2024-02-01', '0.149'],
    ]);
    const [positions] = lotPositionsAt(result.lotHistory, [at]);
    for (const p of positions!.filter((p) => p.asset === 'BTC')) {
      const mine = lots.filter((l) => l.lot.wallet === p.wallet);
      expect(mine.reduce((s, l) => s.plus(l.amount), new Decimal(0)).toString()).toBe(p.amount.toString());
      expect(mine.reduce((s, l) => s.plus(l.costEur), new Decimal(0)).toFixed(10)).toBe(p.costEur.toFixed(10));
    }
  });

  it('coins on their way between two wallets are in neither', () => {
    const lots = lotsAt(result.lotHistory, ts('2024-03-01T10:10:00Z')).filter((l) => l.lot.asset === 'BTC');
    expect(lots.map((l) => [l.lot.wallet, l.amount.toString()])).toEqual([['Ex', '0.149']]);
  });
});
