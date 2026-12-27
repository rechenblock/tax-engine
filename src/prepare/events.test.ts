import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { funded, prices, tx } from '../../test/helpers.js';

/** Files give a second, not an order: whatever happened in one second is read so that nothing leaves before it came. */

describe('several things in the same second', () => {
  const second = '2024-03-01T12:00:00Z';
  const p = prices([{ asset: 'BTC', date: second, eur: '50000' }, { asset: 'ETH', date: second, eur: '3000' }]);
  const run = (...rows: ReturnType<typeof tx>[]) => {
    const r = calculate({ transactions: [...funded('A', 'B'), ...rows], prices: p });
    return { missing: r.issues.filter((i) => i.code === 'missing-history'), sold: r.disposals.map((d) => [d.asset, d.wallet, d.costEur]) };
  };

  it('coins come in, then they are exchanged, then spent, in whatever order the rows stand', () => {
    const spent = tx(second, 'A', 'payment', { out: '10 ETH' });
    const swapped = tx(second, 'A', 'trade', { out: '1 BTC', in: '10 ETH' });
    const received = tx(second, 'A', 'staking', { in: '1 BTC' });
    // 1 BTC of 50,000 € becomes 10 ETH of 50,000 €
    for (const rows of [[spent, swapped, received], [swapped, spent, received], [received, swapped, spent]]) {
      expect(run(...rows)).toEqual({ missing: [], sold: [['BTC', 'A', '50000'], ['ETH', 'A', '50000']] });
    }
  });

  it('a transfer between own wallets comes after what arrives and before what is sold there', () => {
    const sold = tx(second, 'B', 'trade', { out: '1 BTC', in: '50000 EUR' });
    const [sent, arrived] = [tx(second, 'A', 'withdrawal', { out: '1 BTC' }), tx(second, 'B', 'deposit', { in: '1 BTC' })];
    const received = tx(second, 'A', 'staking', { in: '1 BTC' });
    expect(run(sold, sent, arrived, received)).toEqual({ missing: [], sold: [['BTC', 'B', '50000']] });
  });
});
