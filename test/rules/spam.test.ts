import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { createFormatter, renderExplanation } from '../../src/explain/render.js';
import { prices, tx } from '../helpers.js';

const p = prices([{ asset: 'ETH', date: '2024-03-01', eur: '2000' }]);

/** 1 ETH bought; a spam token arrives, is sent on (gas in ETH), and once was given away for ETH. */
const buy = tx('2024-01-01', 'W', 'trade', { out: '1500 EUR', in: '1 ETH' });
const arrives = tx('2024-03-01', 'W', 'deposit', { in: '1000000 VISIT-CLAIM.XYZ' });
const sentOn = tx('2024-03-01', 'W', 'withdrawal', { out: '10 VISIT-CLAIM.XYZ', fee: '0.01 ETH' });
const noFee = tx('2024-03-01', 'W', 'withdrawal', { out: '5 VISIT-CLAIM.XYZ' });

describe('coins the user called spam', () => {
  const run = (spamAssets?: string[]) => calculate({ transactions: [buy, arrives, sentOn, noFee], prices: p, overrides: spamAssets ? { spamAssets } : {} });

  it('ask for a price and an origin until they are called spam', () => {
    const codes = run().issues.map((i) => i.code);
    expect(codes).toContain('missing-price');
    expect(codes).toContain('unmatched-deposit');
  });

  it('then leave the calculation; a fee paid in another coin still counts, and says why it is alone', () => {
    const r = run(['VISIT-CLAIM.XYZ']);
    expect(r.issues.filter((i) => i.code === 'missing-price' || i.code === 'unmatched-deposit' || i.code === 'unmatched-withdrawal')).toEqual([]);
    const fee = r.disposals.filter((d) => d.kind === 'fee');
    expect(fee.map((d) => [d.txId, d.amount, d.asset, d.proceedsEur])).toEqual([[sentOn.id, '0.01', 'ETH', '20']]);
    const text = renderExplanation(fee[0]!.explanation, createFormatter('en-GB')).join(' ');
    expect(text).toContain('a coin you called spam');
    expect(r.ledger.some((e) => e.asset === 'VISIT-CLAIM.XYZ')).toBe(false);
  });
});
