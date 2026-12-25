import { describe, expect, it } from 'vitest';
import type { TxLabel } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { prices, textOf, tx } from '../helpers.js';
import { confirmKey } from '../../src/types.js';

/**
 * Mining and a node of one's own may be a business (BMF 06.03.2025 Rz. 34–39, 50); only without repetition is it other
 * income (Rz. 45). The data do not show it: counted as private, said on the income and on the sale, asked per year.
 */
const months = Array.from({ length: 12 }, (_, i) => `2024-${String(i + 1).padStart(2, '0')}-15`);
const book = prices(months.map((date) => ({ asset: 'BTC', date, eur: '60000' })));
const rewards = (label: TxLabel) => months.map((date) => tx(date, 'Rig', label, { in: '0.002 BTC' }));
const codes = (r: ReturnType<typeof calculate>) => r.issues.map((i) => i.code);

describe('mining: private, or a business', () => {
  const mined = rewards('mining');
  const sale = tx('2026-02-10', 'Rig', 'trade', { out: '0.024 BTC', in: '2000 EUR' });
  const transactions = [...mined, sale];
  const r = calculate({ transactions, prices: book });

  it('twelve payouts of 0.002 BTC: 1,440 € of other income and 560 € tax-free, as before', () => {
    expect(r.years.find((y) => y.year === 2024)!.otherIncome.totalEur).toBe('1440');
    expect(r.disposals.map((d) => [d.gainEur, d.taxableGainEur])).toEqual([['560', '0']]);
  });

  it('is asked once for the year, with what a business would change, also in the year of the sale', () => {
    expect(codes(r)).toEqual(['business-question']);
    const issue = r.issues[0]!;
    expect(issue).toMatchObject({ severity: 'warning', txIds: mined.map((t) => t.id), amount: '1440', impact: { level: 'unknown', effects: [] } });
    expect(textOf(issue.impact.explanation)).toContain('the result of selling these coins so far (€560.00) would be taxable there in full');
    expect(r.ranges.map((x) => [x.year, x.unrated])).toEqual([[2024, [issue.id]], [2026, [issue.id]]]);
  });

  it('is said on every reward and on the sale', () => {
    for (const i of r.incomes) expect(textOf(i.explanation)).toContain('run as a business would make it business income');
    expect(textOf(r.disposals[0]!.explanation)).toContain('0.024 BTC of them were earned by mining or a node of your own');
  });

  it('confirmed as no business: the same figures, no question, and the income says who said so', () => {
    const confirmed = Object.fromEntries(mined.map((t) => [confirmKey(t.id, 'business-question'), true as const]));
    const c = calculate({ transactions, prices: book, overrides: { confirmed } });
    expect(c.issues).toEqual([]);
    expect(c.years.find((y) => y.year === 2024)!.otherIncome.totalEur).toBe('1440');
    expect(textOf(c.incomes[0]!.explanation)).toContain('You stated: done now and then, no business.');
    expect(textOf(c.disposals[0]!.explanation)).not.toContain('business');
  });

  it('as a business the rewards leave the other income (type "business income")', () => {
    const labels = Object.fromEntries(mined.map((t) => [t.id, 'business-income' as const]));
    const b = calculate({ transactions, prices: book, overrides: { labels } });
    expect(b.incomes).toEqual([]);
    expect(codes(b)).not.toContain('business-question');
  });
});

describe('who is asked', () => {
  it('a masternode or a validator of one’s own, too; staking with somebody else is not', () => {
    expect(codes(calculate({ transactions: rewards('masternode'), prices: book }))).toEqual(['business-question']);
    expect(codes(calculate({ transactions: rewards('staking'), prices: book }))).toEqual([]);
  });

  it('every year by itself', () => {
    const more = tx('2025-01-15', 'Rig', 'mining', { in: '0.002 BTC' });
    const both = calculate({ transactions: [...rewards('mining'), more], prices: prices([...months, '2025-01-15'].map((date) => ({ asset: 'BTC', date, eur: '60000' }))) });
    expect(both.issues.map((i) => [i.code, i.amount])).toEqual([['business-question', '1440'], ['business-question', '120']]);
  });
});
