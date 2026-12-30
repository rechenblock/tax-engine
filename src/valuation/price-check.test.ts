import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { createFormatter, LANGUAGES, renderExplanation } from '../explain/render.js';
import { tx, ts } from '../../test/helpers.js';
import { manualPriceKey, priceChoiceKey, type Issue, type PriceBook, type PricePoint } from '../types.js';
import { createPriceBook } from './price-book.js';

/*
 * An application sends a second exchange's price with each market price. Far apart
 * (> 5 % and ≥ 1 €), the value is doubtful: an "uncertain-price" issue with both prices,
 * and the user picks one (UserOverrides.priceChoices).
 */

const fmt = createFormatter('de-DE');
const text = (steps: Parameters<typeof renderExplanation>[0], lang: (typeof LANGUAGES)[number] = 'en') => renderExplanation(steps, fmt, lang).join('\n').replace(/\u00a0/g, ' ');

/** A price from "Alpha" with "Beta"'s price as the check. */
function point(asset: string, date: string, eur: string, check?: string): PricePoint {
  const p: PricePoint = { asset, timestamp: ts(date), eur, source: { provider: 'Alpha', pair: `${asset}/EUR`, method: 'hourly-close', at: date } };
  if (check) {
    const deviation = ((Number(eur) - Number(check)) / Number(check)).toPrecision(4);
    p.check = { provider: 'Beta', pair: `${asset}-EUR`, method: 'hourly-close', at: date, eur: check, deviation };
  }
  return p;
}

const book = (...points: PricePoint[]): PriceBook => createPriceBook(points);
const doubts = (r: { issues: Issue[] }) => r.issues.filter((i) => i.code === 'uncertain-price');

/** 10 ETH bought for 10,000 €, swapped for 0.1 BTC in the same year: BTC's price is the proceeds. */
const swap = () => [
  tx('2024-01-10', 'Ex', 'trade', { out: '10000 EUR', in: '10 ETH' }),
  tx('2024-06-10', 'Ex', 'trade', { out: '10 ETH', in: '0.5 BTC' }),
];
const swapPrices = (btc: string, btcCheck?: string) => book(point('BTC', '2024-06-10', btc, btcCheck), point('ETH', '2024-06-10', '2400', '2401'));

describe('uncertain price', () => {
  it('flags a price more than 5 % away from the second exchange, with both values', () => {
    const txs = swap();
    const r = calculate({ transactions: txs, prices: swapPrices('50000', '44000') });
    const issue = doubts(r)[0]!;
    expect(issue).toMatchObject({ severity: 'warning', txIds: [txs[1]!.id], asset: 'BTC', amount: '0.5' });
    expect(issue.price).toMatchObject({ valueEur: '25000', checkValueEur: '22000', uses: [{ kind: 'proceeds', asset: 'ETH' }] });
    expect(issue.price!.point.check).toMatchObject({ provider: 'Beta', eur: '44000', deviation: '0.1364' });
    // the ETH price (0.04 % apart) is fine: no issue for the cost of the BTC
    expect(doubts(r)).toHaveLength(1);
    expect(text(issue.explanation)).toContain('Two exchanges disagree about the price of 0,5 BTC');
    // the gain of the ETH would be 3,000 € lower at the other price
    expect(issue.impact).toMatchObject({ level: 'may-change', amountEur: '3000' });
    expect(issue.impact.effects).toEqual([expect.objectContaining({ year: 2024, pot: 'private-sales', basis: 'possibility', deltaEur: '-3000', level: 'may-change' })]);
  });

  it('shows the check in every market valuation', () => {
    const r = calculate({ transactions: swap(), prices: swapPrices('50000', '49500') });
    expect(doubts(r)).toEqual([]);
    expect(text(r.disposals[0]!.explanation)).toContain('checked against BTC-EUR from Beta: 49.500,00 € (+1,01 %)');
    for (const lang of LANGUAGES) expect(text(r.disposals[0]!.explanation, lang)).toContain('Beta');
  });

  it('does not flag small differences: within 5 %, or less than 1 € of value', () => {
    expect(doubts(calculate({ transactions: swap(), prices: swapPrices('50000', '48000') }))).toEqual([]);
    const tiny = [tx('2024-01-10', 'Ex', 'trade', { out: '1 EUR', in: '0.001 ETH' }), tx('2024-06-10', 'Ex', 'trade', { out: '0.001 ETH', in: '0.00001 BTC' })];
    expect(doubts(calculate({ transactions: tiny, prices: swapPrices('50000', '40000') }))).toEqual([]);
  });

  it('uses the price the user chose: the second exchange’s, or the first one confirmed', () => {
    const txs = swap();
    const key = priceChoiceKey(txs[1]!.id, 'BTC');
    const other = calculate({ transactions: txs, prices: swapPrices('50000', '44000'), overrides: { priceChoices: { [key]: 'check' } } });
    expect(doubts(other)).toEqual([]);
    expect(other.disposals[0]!.proceedsEur).toBe('22000');
    expect(text(other.disposals[0]!.explanation)).toContain('0,5 BTC × 44.000,00 € = 22.000,00 € — price: BTC-EUR hourly close from Beta');
    expect(text(other.disposals[0]!.explanation)).toContain('chosen by you instead of BTC/EUR from Alpha (50.000,00 €)');

    const kept = calculate({ transactions: txs, prices: swapPrices('50000', '44000'), overrides: { priceChoices: { [key]: 'primary' } } });
    expect(doubts(kept)).toEqual([]);
    expect(kept.disposals[0]!.proceedsEur).toBe('25000');
    expect(text(kept.disposals[0]!.explanation)).toContain('confirmed by you although BTC-EUR from Beta showed 44.000,00 € (+13,64 %)');
  });

  it('an income: the other price changes the income and the purchase price of the coins', () => {
    const t = tx('2024-03-01', 'Ex', 'staking', { in: '10 SOL' });
    const r = calculate({ transactions: [t], prices: book(point('SOL', '2024-03-01', '150', '120')) });
    const issue = doubts(r)[0]!;
    expect(issue.price!.uses).toEqual([{ kind: 'income' }]);
    // 1,500 € income → 1,200 €: taxable either way (above the 256 € limit)
    expect(issue.impact.effects).toEqual([expect.objectContaining({ year: 2024, pot: 'other-income', deltaEur: '-300', level: 'may-change' })]);
  });

  it('one issue per transaction and coin, also when the coins are valued twice (payment and its fee)', () => {
    const txs = [tx('2024-01-10', 'Ex', 'trade', { out: '2000 EUR', in: '20 SOL' }), tx('2024-02-10', 'Ex', 'payment', { out: '10 SOL', fee: '0.1 SOL' })];
    const r = calculate({ transactions: txs, prices: book(point('SOL', '2024-02-10', '150', '120')) });
    const issues = doubts(r);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.price!.uses).toEqual([{ kind: 'proceeds', asset: 'SOL' }]);
  });

  it('a price used only for coins still held changes no tax yet', () => {
    const t = tx('2024-03-01', 'Ex', 'deposit', { in: '1 BTC' });
    const r = calculate({ transactions: [t], prices: book(point('BTC', '2024-03-01', '60000', '50000')) });
    const issue = doubts(r)[0]!;
    expect(issue.price!.uses).toEqual([{ kind: 'cost', asset: 'BTC' }]);
    expect(issue.impact).toMatchObject({ level: 'none', amountEur: '10000', effects: [] });
  });

  it('the purchase price of coins sold later: the gain of the sale changes the other way', () => {
    const txs = [tx('2024-03-01', 'Ex', 'trade', { out: '1 ETH', in: '0.05 BTC' }), tx('2024-05-01', 'Ex', 'trade', { out: '0.05 BTC', in: '4000 EUR' })];
    const r = calculate({
      transactions: [tx('2024-01-01', 'Ex', 'trade', { out: '2000 EUR', in: '1 ETH' }), ...txs],
      prices: book(point('BTC', '2024-03-01', '60000', '60010'), point('ETH', '2024-03-01', '3000', '3300')),
    });
    const issue = doubts(r)[0]!;
    expect(issue).toMatchObject({ asset: 'ETH', price: { uses: [{ kind: 'cost', asset: 'BTC' }] } });
    // BTC cost 3,000 → 3,300: the sale on 01.05. gains 300 € less
    expect(issue.impact.effects).toEqual([expect.objectContaining({ year: 2024, pot: 'private-sales', deltaEur: '-300' })]);
  });
});

/*
 * Nobody traded in the hour, so the exchange repeats the last earlier price (`source.quietSince`). With a second exchange's
 * price the two are compared as always; without one an old price is asked about ("old-price"), and nothing changes until then.
 */
describe('a price nobody had traded at for long', () => {
  const since = (p: PricePoint, quietSince: string): PricePoint => ({ ...p, source: { ...p.source, quietSince } });
  const old = (r: { issues: Issue[] }) => r.issues.filter((i) => i.code === 'old-price');
  const reward = () => tx('2024-03-05', 'Ex', 'staking', { in: '10 SOL' });
  const priced = (p: PricePoint, overrides = {}, t = reward()) => ({ t, r: calculate({ transactions: [t], prices: book(p), overrides }) });

  it('is asked about without a second price, and counts until it is answered', () => {
    const { t, r } = priced(since(point('SOL', '2024-03-05', '150'), '2024-03-01T10:00:00Z'));
    const issue = old(r)[0]!;
    expect(issue).toMatchObject({ severity: 'warning', txIds: [t.id], asset: 'SOL', amount: '10', oldPrice: { valueEur: '1500', uses: [{ kind: 'income' }] } });
    expect(issue.impact).toMatchObject({ level: 'unknown', effects: [] });
    expect(r.incomes[0]!.valueEur).toBe('1500');
    expect(r.ranges.find((y) => y.year === 2024)?.unrated).toEqual([issue.id]);
    expect(text(issue.explanation)).toContain('nobody had traded SOL/EUR on Alpha since 01.03.2024, 10:00 UTC');
    for (const lang of LANGUAGES) expect(text([...issue.explanation, ...issue.impact.explanation], lang)).not.toMatch(/undefined|null/);
    // the price itself says it, too, wherever it stands
    for (const lang of LANGUAGES) expect(text(r.incomes[0]!.explanation, lang)).toContain('01.03.2024, 10:00 UTC');
  });

  it('is an ordinary quiet hour below a day, and a trifle below 1 €', () => {
    expect(old(priced(since(point('SOL', '2024-03-05', '150'), '2024-03-04T14:00:00Z')).r)).toEqual([]);
    expect(old(priced(since(point('SOL', '2024-03-05', '0.09'), '2024-03-01T10:00:00Z')).r)).toEqual([]);
  });

  it('raises nothing where a second exchange agrees, and is the reason where it does not', () => {
    const agrees = priced(since(point('SOL', '2024-03-05', '150', '149'), '2024-03-01T10:00:00Z')).r;
    expect([...old(agrees), ...doubts(agrees)]).toEqual([]);
    const { r } = priced(since(point('SOL', '2024-03-05', '150', '120'), '2024-03-01T10:00:00Z'));
    expect(old(r)).toEqual([]);
    for (const lang of LANGUAGES) expect(text(doubts(r)[0]!.explanation, lang)).toContain('01.03.2024, 10:00 UTC');
    expect(text(doubts(r)[0]!.explanation)).not.toContain('odd candle');
  });

  it('is kept by the user, or replaced by a price of their own', () => {
    const quiet = since(point('SOL', '2024-03-05', '150'), '2024-03-01T10:00:00Z');
    const t = reward();
    const kept = priced(quiet, { priceChoices: { [priceChoiceKey(t.id, 'SOL')]: 'primary' } }, t).r;
    expect(old(kept)).toEqual([]);
    expect(kept.incomes[0]!.valueEur).toBe('1500');
    for (const lang of LANGUAGES) expect(text(kept.incomes[0]!.explanation, lang)).toMatch(/confirmed by you|von Ihnen bestätigt|подтверждён вами|siz onayladınız/);
    const own = priced(quiet, { manualPrices: { [manualPriceKey('SOL', t.timestamp)]: { eur: '140', reason: 'price list of the exchange' } } }, t).r;
    expect(old(own)).toEqual([]);
    expect(own.incomes[0]!.valueEur).toBe('1400');
  });

  it('has no effect while no taxable result rests on it: coins still held', () => {
    const t = tx('2024-03-05', 'Ex', 'deposit', { in: '1 SOL' });
    const issue = old(priced(since(point('SOL', '2024-03-05', '150'), '2024-03-01T10:00:00Z'), {}, t).r)[0]!;
    expect(issue.oldPrice!.uses).toEqual([{ kind: 'cost', asset: 'SOL' }]);
    expect(issue.impact.level).toBe('none');
  });
});
