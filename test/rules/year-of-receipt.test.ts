import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { createFormatter, issueYears, LANGUAGES, renderExplanation } from '../../src/index.js';
import type { Transaction } from '../../src/model/index.js';
import type { EngineInput, EngineResult } from '../../src/types.js';
import { funded, prices, tx } from '../helpers.js';

/**
 * A sale counts in the year its proceeds are received (§ 11 Abs. 1 Satz 1 EStG): BFH X R 6/91 (the gain, with the costs), IX R 57/08,
 * IX R 18/16 (a loss as well). Coins that left and their payment are two rows, linked as one trade.
 */
const buy = (cost: string, day = '2024-05-02') => [...funded('P'), tx(day, 'P', 'trade', { out: `${cost} EUR`, in: '10 XYZ' })];
const taken = (at: string, fee?: string) => tx(at, 'P', 'withdrawal', { out: '10 XYZ', ...(fee ? { fee } : {}) });
const paid = (at: string, what = '5000 EUR') => tx(at, 'P', 'deposit', { in: what });
const linked = (transactions: Transaction[], out: Transaction, inn: Transaction, more: Partial<EngineInput> = {}) =>
  calculate({ transactions: [...transactions, out, inn], prices: prices([]), ...more, overrides: { manualTradeLinks: [{ outgoingId: out.id, incomingId: inn.id }] } });
const net = (r: EngineResult, year: number) => Number(r.years.find((y) => y.year === year)?.privateSales.totalNetEur ?? 0);
const keys = (r: EngineResult) => r.disposals.flatMap((d) => d.explanation.map((s) => s.message.key));

describe('sold in one year, paid for in a later one', () => {
  it.each([
    ['a gain', '2000', 2990],
    ['a loss', '9000', -4010],
  ])('%s counts in the year of the payment, with its cost and fees', (_, cost, result) => {
    // 5,000 € − cost − 10 € fee, taken from the money that came with the coins that left
    const [out, inn] = [taken('2024-12-20', '10 EUR'), paid('2025-01-15')];
    const r = linked(buy(cost), out, inn);
    expect([net(r, 2024), net(r, 2025)]).toEqual([0, result]);
    expect(r.disposals).toMatchObject([{ date: '2024-12-20', receivedOn: '2025-01-15', taxYear: 2025, feesEur: '10' }]);
    expect(r.years.find((y) => y.year === 2025)!.privateSales.disposalIds).toEqual([r.disposals[0]!.id]);
    const said = r.disposals[0]!.explanation.find((s) => s.message.key === 'disposal.yearOfReceipt')!;
    expect(said).toMatchObject({ kind: 'rule', rule: 'DE.23.YEAR', message: { params: { taxYear: 2025, soldYear: 2024, received: '2025-01-15' } } });
    for (const lang of LANGUAGES) expect(renderExplanation([said], createFormatter(), lang).join(' ')).toMatch(/2025.*2024|2024.*2025/);
  });

  it('two years later as well', () => {
    const r = linked(buy('2000'), taken('2024-12-20'), paid('2026-03-01'));
    expect([net(r, 2024), net(r, 2025), net(r, 2026)]).toEqual([0, 0, 3000]);
  });

  it('within one year nothing is said, and nothing is different', () => {
    const r = linked(buy('2000'), taken('2024-06-20'), paid('2024-12-30'));
    expect(net(r, 2024)).toBe(3000);
    expect(r.disposals[0]).not.toHaveProperty('receivedOn');
    expect(keys(r)).not.toContain('disposal.yearOfReceipt');
  });

  it('the year ends at midnight in Berlin', () => {
    const at = (time: string) => linked(buy('2000'), taken('2024-12-31T20:00:00Z'), paid(time)).disposals[0]!.taxYear;
    expect([at('2024-12-31T22:59:59Z'), at('2024-12-31T23:00:00Z')]).toEqual([2024, 2025]);
  });

  it('paid before the coins left: there is no sale yet, it counts when they leave', () => {
    const r = linked(buy('2000'), taken('2025-01-15'), paid('2024-12-20'));
    expect([net(r, 2024), net(r, 2025)]).toEqual([0, 3000]);
    expect(keys(r)).not.toContain('disposal.yearOfReceipt');
  });

  it('the holding period ends on the day of the sale', () => {
    const bought = '2023-12-30';
    // sold after 360 days, paid after more than a year: taxable
    expect(linked(buy('2000', bought), taken('2024-12-24'), paid('2025-02-01')).disposals[0]).toMatchObject({ taxYear: 2025, taxableGainEur: '3000', taxFreeGainEur: '0' });
    // sold after a year and a day: tax-free, listed in the year of the payment
    const free = linked(buy('2000', bought), taken('2024-12-31'), paid('2025-02-01'));
    expect(free.years.map((y) => [y.year, Number(y.privateSales.taxFreeGainEur)])).toEqual([[2025, 3000]]);
  });

  it('paid in another coin: that is when it is received, too', () => {
    const r = linked(buy('2000'), taken('2024-12-20'), paid('2025-01-15', '2 ETH'), { prices: prices([{ asset: 'ETH', date: '2024-12-20', eur: '3000' }, { asset: 'XYZ', date: '2024-12-20', eur: '590' }]) });
    expect([net(r, 2024), net(r, 2025)]).toEqual([0, 4000]);
  });

  it('a share in token form: capital income of the year of the payment', () => {
    const [out, inn] = [tx('2024-12-20', 'P', 'withdrawal', { out: '10 AAPLX' }), paid('2025-01-15')];
    const r = linked([...funded('P'), tx('2024-05-02', 'P', 'trade', { out: '2000 EUR', in: '10 AAPLX' })], out, inn);
    expect(r.years.map((y) => [y.year, Number(y.capitalIncome.totalNetEur)])).toEqual([[2025, 3000]]);
  });

  it('sold before the move to Germany and paid after it: no German income, in the year of the sale', () => {
    const r = linked(buy('2000'), taken('2024-12-20'), paid('2025-02-01'), { settings: { residentSince: '2025-01-10' } });
    expect(r.disposals[0]).toMatchObject({ outsideLiability: true, taxYear: 2024 });
    expect([net(r, 2024), net(r, 2025)]).toEqual([0, 0]);
  });
});

describe('questions about such a sale', () => {
  it('belong to the year it counts in', () => {
    // nothing was bought: 10 XYZ sold for 5,000 € count as bought for 0 €
    const r = linked(funded('P'), taken('2024-12-20'), paid('2025-01-15'));
    const issue = r.issues.find((i) => i.code === 'missing-history')!;
    expect(r.years.map((y) => [y.year, y.issueIds])).toEqual([[2025, [issue.id]]]);
    expect(issueYears(r.disposals)(issue)).toBe(2025);
    expect(issue.impact.effects.map((e) => e.year)).toEqual([2025]);
  });

  it('a value nobody knows is open in that year, not in the year of the sale', () => {
    const r = linked(buy('2000'), taken('2024-12-20'), paid('2025-01-15', '2 ETH'));
    const issue = r.issues.find((i) => i.code === 'missing-price')!;
    expect(r.ranges.map((x) => [x.year, x.unrated])).toEqual([[2025, [issue.id]]]);
  });

  it.each([
    ['a gain within a year', '2000', '2024-05-02'],
    ['a loss within a year', '9000', '2024-05-02'],
    ['coins held for longer', '2000', '2022-05-02'],
  ])('a delisting not linked yet, %s: what linking would change is what it changes, in both years', (_, cost, day) => {
    const out = { ...tx('2024-12-20', 'P', 'payment', { out: '10 XYZ' }), delisting: 'taken' as const };
    const inn = { ...paid('2025-01-15', '5000 USDC'), delisting: 'paid' as const };
    const book = prices([{ asset: 'XYZ', date: '2024-12-20', eur: '400' }, { asset: 'USDC', date: '2024-12-20', eur: '0.96' }, { asset: 'USDC', date: '2025-01-15', eur: '0.97' }]);
    const alone = calculate({ transactions: [...buy(cost, day), out, inn], prices: book });
    const together = linked(buy(cost, day), out, inn, { prices: book });
    const { impact } = alone.issues.find((i) => i.code === 'possible-delisting-trade')!;
    const moved = [2024, 2025].map((y) => [y, net(together, y) - net(alone, y)]).filter(([, by]) => by !== 0);
    expect(impact.effects.map((e) => [e.year, Number(e.deltaEur)])).toEqual(moved);
    for (const e of impact.effects) expect(Number(e.taxableAfterEur)).toBe(Number(together.years.find((y) => y.year === e.year)?.privateSales.freigrenze.taxableEur ?? 0));
    expect(impact.explanation.map((s) => s.message.key)).toContain('impact.delistingYear');
    for (const lang of LANGUAGES) expect(renderExplanation(impact.explanation, createFormatter(), lang).join(' ')).not.toContain('undefined');
  });
});
