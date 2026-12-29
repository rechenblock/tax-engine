import { describe, expect, it } from 'vitest';
import { berlinDateOf } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';

/** A token bought, taken away by the platform when it was delisted, and paid for in USDC half a year later. */
describe('a delisting booked in two parts', () => {
  const bought = tx('2024-01-10', 'Binance', 'trade', { out: '100 EUR', in: '1000 XYZ' });
  const taken = { ...tx('2024-03-10', 'Binance', 'payment', { out: '1000 XYZ' }), delisting: 'taken' as const };
  const paid = { ...tx('2024-09-15', 'Binance', 'deposit', { in: '80 USDC' }), delisting: 'paid' as const };
  const p = prices([
    { asset: 'XYZ', date: '2024-03-10', eur: '0.05' },
    { asset: 'USDC', date: '2024-03-10', eur: '0.92' },
    { asset: 'USDC', date: '2024-09-15', eur: '0.9' },
  ]);

  it('is offered as one trade, with what linking would change', () => {
    const r = calculate({ transactions: [bought, taken, paid], prices: p });
    const issue = r.issues.find((i) => i.code === 'possible-delisting-trade')!;
    expect(issue).toMatchObject({ txIds: [taken.id, paid.id], wallet: 'Binance', asset: 'XYZ' });
    expect(issue.explanation.map((s) => s.message.key)).toEqual(['issue.delistingTrade', 'advice.delistingTrade']);
    // sold at 50 € market value now; linked, for the USDC paid: 73.60 € on the day the coins were taken
    expect(issue.impact).toMatchObject({ level: 'may-change', amountEur: '23.6' });
  });

  it.each([
    ['0.9', '0.05'], // the price of what was paid moves until it comes
    ['0.625', '0.05'], // … to exactly what the coins were worth when they were taken
    ['0.92', '0.0736'], // nothing would change
  ])('what linking would change is what it changes (USDC %s € when paid, XYZ %s € when taken)', (usdc, xyz) => {
    const book = prices([{ asset: 'XYZ', date: '2024-03-10', eur: xyz }, { asset: 'USDC', date: '2024-03-10', eur: '0.92' }, { asset: 'USDC', date: '2024-09-15', eur: usdc }]);
    const run = (linked: boolean) => calculate({ transactions: [bought, taken, paid], prices: book, overrides: linked ? { manualTradeLinks: [{ outgoingId: taken.id, incomingId: paid.id }] } : {} });
    const soldFor = (linked: boolean) => Number(run(linked).disposals.find((d) => d.txId === taken.id)!.proceedsEur);
    const { impact } = run(false).issues.find((i) => i.code === 'possible-delisting-trade')!;
    expect(Number(impact!.amountEur)).toBeCloseTo(soldFor(true) - soldFor(false), 9);
    expect(impact!.level).toBe(soldFor(true) === soldFor(false) ? 'none' : 'may-change');
  });

  it('linked: the token counts as sold for the payment on the day it was taken', () => {
    const r = calculate({ transactions: [bought, taken, paid], prices: p, overrides: { manualTradeLinks: [{ outgoingId: taken.id, incomingId: paid.id }] } });
    expect(r.issues.map((i) => i.code)).not.toContain('possible-delisting-trade');
    const sale = r.disposals.find((d) => d.txId === taken.id)!;
    expect(berlinDateOf(sale.timestamp)).toBe('2024-03-10');
    expect(sale.proceedsEur).toBe('73.6');
    expect(sale.explanation.map((s) => s.message.key)).toContain('trade.linkedAcrossDays');
  });

  it('a payout of the same coin, in another wallet or after more than 400 days is not offered', () => {
    const late = { ...tx('2025-05-01', 'Binance', 'deposit', { in: '80 USDC' }), delisting: 'paid' as const };
    const elsewhere = { ...tx('2024-09-15', 'Kraken', 'deposit', { in: '80 USDC' }), delisting: 'paid' as const };
    for (const other of [late, elsewhere]) {
      const r = calculate({ transactions: [bought, taken, other], prices: p });
      expect(r.issues.map((i) => i.code)).not.toContain('possible-delisting-trade');
    }
  });
});
