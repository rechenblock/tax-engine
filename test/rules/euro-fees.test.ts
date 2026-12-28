import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { collectPriceRequests } from '../../src/index.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';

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

describe('a fee in foreign money on a movement of euros', () => {
  // 100 USD bought for 80 €; 10 € go to the bank for a fee of 10 USD: 90 USD are left, which cost 72 €
  const rows = [...funded('A'), tx('2025-01-05', 'A', 'trade', { out: '80 EUR', in: '100 USD' }), tx('2025-01-15', 'A', 'non-taxable-out', { out: '10 EUR', fee: '10 USD' })];
  const run = (settings = {}) => calculate({ transactions: rows, prices: prices([{ asset: 'USD', date: '2025-01-15', eur: '0.9' }]), settings });

  it('leaves the purchases as it leaves the balance; paid for no trade, it is no sale of the money', () => {
    for (const cryptoFeeTreatment of ['disposal', 'neutral']) {
      const r = run({ cryptoFeeTreatment });
      expect(holdings(r, 'A', 'USD')).toEqual({ lots: 90, ledger: 90, cost: 72 });
      expect(r.disposals).toEqual([]);
      expect(r.neutralEvents.filter((n) => n.kind === 'transfer-fee').map((n) => [n.asset, n.amount, n.valueEur])).toEqual([['USD', '10', '9']]);
      expect(r.issues).toEqual([]);
    }
  });

  it('needs a price, and it is asked for', () => {
    expect(collectPriceRequests({ transactions: rows })).toMatchObject([{ asset: 'USD', timestamp: rows[2]!.timestamp }]);
  });

  it('sold later, the money that is left has its own cost', () => {
    // 90 USD for 99 €: 99 − 72 = 27
    const r = calculate({ transactions: [...rows, tx('2025-03-01', 'A', 'trade', { out: '90 USD', in: '99 EUR' })], prices: prices([{ asset: 'USD', date: '2025-01-15', eur: '0.9' }]) });
    expect(r.disposals.map((x) => x.gainEur)).toEqual(['27']);
    expect(r.openLots).toEqual([]);
  });

  it('not tracked, it is not recorded', () => {
    const r = run({ trackForeignFiat: false });
    expect([r.disposals, r.openLots, r.neutralEvents]).toEqual([[], [], []]);
  });
});
