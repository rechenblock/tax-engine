import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { createFormatter, LANGUAGES, renderExplanation } from '../explain/render.js';
import { collectPriceRequests } from '../price-requests.js';
import { tx, ts } from '../../test/helpers.js';
import { manualPriceKey, parseManualPriceKey, type PricePoint } from '../types.js';
import { createPriceBook } from './price-book.js';

/*
 * Prices set by hand (UserOverrides.manualPrices, synthetic values): a price for a coin and an hour counts for every
 * transaction of that coin in that hour, in place of a source's price, and the explanation says it was set by the user.
 */

const fmt = createFormatter('de-DE');
const text = (steps: Parameters<typeof renderExplanation>[0], lang: (typeof LANGUAGES)[number] = 'en') => renderExplanation(steps, fmt, lang).join('\n').replace(/\u00a0/g, ' ');

const point = (asset: string, date: string, eur: string): PricePoint => ({ asset, timestamp: ts(date), eur, source: { provider: 'Alpha', pair: `${asset}/EUR`, method: 'hourly-close', at: date } });

/** 100 XYZ received as staking income at 10:20 and 10:40 UTC, a third reward an hour later. */
const rewards = () => [
  tx('2024-03-05T10:20:00Z', 'Ex', 'staking', { in: '100 XYZ' }),
  tx('2024-03-05T10:40:00Z', 'Ex', 'staking', { in: '100 XYZ' }),
  tx('2024-03-05T11:20:00Z', 'Ex', 'staking', { in: '100 XYZ' }),
];

describe('prices set by hand', () => {
  it('keys a price by coin and hour', () => {
    expect(manualPriceKey('xyz', ts('2024-03-05T10:40:12Z'))).toBe('XYZ|2024-03-05T10:00:00Z');
    expect(parseManualPriceKey('XYZ|2024-03-05T10:00:00Z')).toEqual({ asset: 'XYZ', hour: ts('2024-03-05T10:00:00Z') });
  });

  it('values every transaction of the coin in that hour with it, instead of the source, and says so', () => {
    const txs = rewards();
    const prices = createPriceBook(['2024-03-05T10:20:00Z', '2024-03-05T10:40:00Z', '2024-03-05T11:20:00Z'].map((d) => point('XYZ', d, '2')));
    const manualPrices = { [manualPriceKey('XYZ', ts('2024-03-05T10:00:00Z'))]: { eur: '1.5', reason: 'Close of the hour on the exchange the coins came from', evidence: 'statement March 2024' } };
    const r = calculate({ transactions: txs, prices, overrides: { manualPrices } });
    expect(r.incomes.map((i) => i.valueEur)).toEqual(['150', '150', '200']);
    const explained = text(r.incomes[0]!.explanation);
    expect(explained).toContain('100 XYZ × 1,5 € = 150,00 € — price set by you for XYZ in the hour from 05.03.2024, 10:00 UTC: Close of the hour on the exchange the coins came from (statement March 2024).');
    expect(explained).not.toContain('Alpha');
    for (const lang of LANGUAGES) expect(text(r.incomes[0]!.explanation, lang)).toContain('statement March 2024');
  });

  it('is never asked from a source', () => {
    const manualPrices = { 'XYZ|2024-03-05T10:00:00Z': { eur: '1.5', reason: 'own documents' } };
    const asked = collectPriceRequests({ transactions: rewards(), overrides: { manualPrices } });
    expect(asked).toEqual([{ asset: 'XYZ', timestamp: ts('2024-03-05T11:20:00Z') }]);
  });

  it('prices a coin no source has (no missing price any more)', () => {
    const manualPrices = { 'XYZ|2024-03-05T10:00:00Z': { eur: '1.5', reason: 'own documents' }, 'XYZ|2024-03-05T11:00:00Z': { eur: '1.6', reason: 'own documents' } };
    const r = calculate({ transactions: rewards(), prices: createPriceBook([]), overrides: { manualPrices } });
    expect(r.issues.filter((i) => i.code === 'missing-price')).toEqual([]);
    expect(r.incomes.map((i) => i.valueEur)).toEqual(['150', '150', '160']);
  });
});
