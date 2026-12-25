import { describe, expect, it } from 'vitest';
import { createPriceTable } from './price-table.js';

describe('a price table', () => {
  const book = createPriceTable({ ETH: { '2024-03-01': '3100', '2024-03-01T12:00:00Z': '3164.46' } }, { provider: 'my list', note: 'typed in' });

  it('answers for a moment first, else for the German day', () => {
    expect(book.get('ETH', Date.parse('2024-03-01T12:00:00Z'))?.eur).toBe('3164.46');
    expect(book.get('ETH', Date.parse('2024-03-01T09:00:00Z'))?.eur).toBe('3100');
    expect(book.get('ETH', Date.parse('2024-02-29T23:30:00Z'))?.eur).toBe('3100'); // 1 March in Germany
  });

  it('names its source, and knows nothing it was not given', () => {
    expect(book.get('ETH', Date.parse('2024-03-01T09:00:00Z'))?.source).toEqual({ provider: 'my list', pair: 'ETH/EUR', method: 'daily-close', at: '2024-03-01', note: 'typed in' });
    expect(book.get('ETH', Date.parse('2024-03-02T09:00:00Z'))).toBeUndefined();
    expect(book.get('BTC', Date.parse('2024-03-01T09:00:00Z'))).toBeUndefined();
    expect(createPriceTable({}).get('constructor', 0)).toBeUndefined();
  });
});
