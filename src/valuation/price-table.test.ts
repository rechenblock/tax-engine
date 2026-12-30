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

  it('refuses a time that is another moment on every computer, and one that is none', () => {
    for (const at of ['2024-03-01T12:00:00', '2024-03-01 12:00:00Z', '2024-02-30', '2024-02-30T12:00:00Z', '1.3.2024', '2024-3-1', ''])
      expect(() => createPriceTable({ ETH: { [at]: '3000' } }), at).toThrow(`ETH: "${at}" is neither a day (2024-01-15) nor a moment (2024-01-15T09:30:00Z)`);
    expect(createPriceTable({ ETH: { '2024-03-01T13:00:00+01:00': '3164.46' } }).get('ETH', Date.parse('2024-03-01T12:00:00Z'))?.eur).toBe('3164.46');
  });

  it('refuses two prices for one moment, however it is written; the same one twice is no harm', () => {
    expect(() => createPriceTable({ ETH: { '2024-03-01T12:00:00Z': '3164.46', '2024-03-01T12:00:00.000Z': '2000' } })).toThrow('ETH has another price at 2024-03-01T12:00:00.000Z already: 3164.46');
    expect(createPriceTable({ ETH: { '2024-03-01T12:00Z': '3164.46', '2024-03-01T12:00:00Z': '3164.460' } }).get('ETH', Date.parse('2024-03-01T12:00:00Z'))?.eur).toBe('3164.460');
  });
});
