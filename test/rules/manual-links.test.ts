import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, prices, tx } from '../helpers.js';

const buy = [...funded('A'), tx('2024-01-02', 'A', 'trade', { out: '40000 EUR', in: '1 BTC' })];
const out = tx('2024-06-01', 'A', 'withdrawal', { out: '1 BTC' });
const book = prices([{ asset: 'BTC', date: '2024-06-01', eur: '60000' }, { asset: 'ETH', date: '2024-06-01', eur: '3000' }]);

describe('links made by hand', () => {
  it('between two different coins are no transfer: both ends are asked about, and no fee is made up', () => {
    const inn = tx('2024-06-01', 'B', 'deposit', { in: '0.5 ETH' });
    const r = calculate({ transactions: [...buy, out, inn], prices: book, overrides: { manualTransferLinks: [{ withdrawalId: out.id, depositId: inn.id }] } });
    expect([r.transfers, r.disposals]).toEqual([[], []]);
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['unmatched-withdrawal', 'unmatched-deposit']));
  });

  const inn = tx('2024-06-01', 'B', 'deposit', { in: '1 BTC' });

  it('give way to a type set later for one of the ends: a payment is a sale', () => {
    const links = { manualTransferLinks: [{ withdrawalId: out.id, depositId: inn.id }] };
    expect(calculate({ transactions: [...buy, out, inn], prices: book, overrides: links }).transfers).toHaveLength(1);
    const r = calculate({ transactions: [...buy, out, inn], prices: book, overrides: { ...links, labels: { [out.id]: 'payment' } } });
    expect(r.transfers).toEqual([]);
    expect(r.disposals.map((x) => [x.kind, Number(x.gainEur)])).toEqual([['payment', 20000]]);
  });

  it('the same for two rows linked as one trade', () => {
    const paid = tx('2024-06-01', 'A', 'withdrawal', { out: '1000 EUR' });
    const links = { manualTradeLinks: [{ outgoingId: paid.id, incomingId: inn.id }] };
    expect(calculate({ transactions: [...buy, paid, inn], prices: book, overrides: links }).openLots.find((l) => l.wallet === 'B')!.remainingCostEur).toBe('1000');
    const r = calculate({ transactions: [...buy, paid, inn], prices: book, overrides: { ...links, labels: { [inn.id]: 'gift-in' } } });
    expect(r.issues.map((i) => i.code)).toContain('gift-received');
  });
});
