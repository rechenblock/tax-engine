import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { createFormatter, renderExplanation } from '../../src/explain/render.js';
import { EMPTY_PRICE_BOOK } from '../../src/valuation/price-book.js';
import { funded, tx } from '../helpers.js';
import type { Transaction } from '../../src/model/index.js';

const fmt = createFormatter('de-DE');
const text = (e: Parameters<typeof renderExplanation>[0]) => renderExplanation(e, fmt).join('\n');
const run = (...transactions: Transaction[]) => calculate({ transactions: [...funded('Exchange'), ...transactions], prices: EMPTY_PRICE_BOOK });
const missing = (r: ReturnType<typeof run>) => r.issues.filter((i) => i.code === 'missing-history').map((i) => [i.severity, i.amount]);

/** 1,000 DOGE bought for 100 €, and what a sale of `amount` for `eur` says about the coins that are not there. */
const afterBuying = (amount: string, eur: string, label: 'trade' | 'margin-trade' = 'trade') =>
  run(tx('2023-01-10', 'Exchange', 'trade', { out: '100 EUR', in: '1000 DOGE' }), tx('2024-03-01', 'Exchange', label, { out: `${amount} DOGE`, in: `${eur} EUR` }));

describe('a wallet that lacks no more than two records round differently (DE.MISSING_HISTORY)', () => {
  it('a sale of a hundred-millionth more: it belongs to the last coins, nothing is asked and the sale stays tax-free', () => {
    const r = afterBuying('1000.00000001', '300');
    const [d] = r.disposals;
    expect(d).toMatchObject({ amount: '1000.00000001', costEur: '100', gainEur: '200', taxableGainEur: '0', taxFreeGainEur: '200', hasMissingHistory: false });
    expect(d!.matches).toHaveLength(1);
    expect(d!.matches[0]).toMatchObject({ amount: '1000.00000001', origin: 'purchase', acquiredDate: '2023-01-10' });
    expect(text(d!.explanation)).toContain('“Exchange” held 0,00000001 DOGE less than was sold');
    expect(r.issues).toEqual([]);
  });

  it('more units count too as long as they are worth less than a cent', () => {
    // 0.03 DOGE for 0.3 cents each … 0.9 cents; one more cent is a purchase that is missing
    expect(missing(afterBuying('1000.03', '300'))).toEqual([]);
    expect(missing(afterBuying('1000.04', '300'))).toEqual([['error', '0.04']]);
  });

  it('a value nobody knows is no small one', () => {
    const r = run(tx('2023-01-10', 'Exchange', 'trade', { out: '100 EUR', in: '1000 DOGE' }), tx('2024-03-01', 'Exchange', 'trade', { out: '1500 DOGE', in: '3 XYZ' }));
    expect(missing(r)).toEqual([['error', '500']]);
  });

  it('with no coins at all in the wallet it stays an assumption, but no error', () => {
    const r = run(tx('2024-03-01', 'Exchange', 'trade', { out: '0.02 DOGE', in: '0.006 EUR' }));
    expect(missing(r)).toEqual([['info', '0.02']]);
    expect(r.disposals[0]).toMatchObject({ gainEur: '0.006', hasMissingHistory: true });
  });

  it('is no short sale on margin', () => {
    const r = afterBuying('1000.00000001', '300', 'margin-trade');
    expect(r.disposals[0]!.matches.map((m) => m.short)).toEqual([undefined]);
    expect(r.issues).toEqual([]);
  });

  it('moved, given away or sent out: said in the explanation, not asked about', () => {
    const buy = tx('2024-01-10', 'Exchange', 'trade', { out: '3000 EUR', in: '1 ETH' });
    const moved = (amount: string) => run(buy, tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: `${amount} ETH` }), tx('2024-02-01T10:05:00Z', 'Ledger', 'deposit', { in: `${amount} ETH` }));
    const given = (amount: string) => run(buy, tx('2024-02-01', 'Exchange', 'gift-out', { out: `${amount} ETH` }));
    for (const way of [moved, given]) {
      const r = way('1.00000001');
      expect(missing(r)).toEqual([]);
      expect(r.neutralEvents.some((n) => text(n.explanation).includes('“Exchange” held 0,00000001 ETH less than left it'))).toBe(true);
      expect(missing(way('1.00000002'))).toEqual([['warning', '0.00000002']]);
    }
  });
});
