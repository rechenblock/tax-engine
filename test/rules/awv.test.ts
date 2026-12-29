import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';
import { awvThreshold } from '../../src/jurisdictions/de/thresholds.js';

const book = prices([
  { asset: 'BTC', date: '2024-05-02', eur: '55000' },
  { asset: 'BTC', date: '2025-05-02', eur: '90000' },
]);

const awv = (r: ReturnType<typeof calculate>) => r.issues.filter((i) => i.code === 'reportable-trade');

describe('a hint on reporting to the Bundesbank (AWV)', () => {
  it('names a large trade on a platform abroad, at the threshold of its date, and leaves the tax alone', () => {
    const r = calculate({
      transactions: [
        tx('2024-05-01', 'Kraken', 'non-taxable-in', { in: '20000 EUR' }),
        tx('2024-05-02', 'Kraken', 'trade', { out: '13000 EUR', in: '0.23636 BTC' }), // > 12,500 € in 2024
        tx('2025-05-01', 'Kraken', 'non-taxable-in', { in: '60000 EUR' }),
        tx('2025-05-02', 'Kraken', 'trade', { out: '40000 EUR', in: '0.4444 BTC' }), // < 50,000 € from 2025
        tx('2025-05-02', 'Kraken', 'trade', { out: '0.6 BTC', in: '54000 EUR' }), // > 50,000 €
      ],
      prices: book,
    });
    const hints = awv(r);
    expect(hints).toHaveLength(2);
    expect(hints.map((h) => h.explanation[0]!.message.params)).toMatchObject([
      { value: '13000', threshold: '12500' },
      { value: '54000', threshold: '50000' },
    ]);
    expect(hints.every((h) => h.severity === 'info' && h.explanation[0]!.rule === 'DE.AWV')).toBe(true);
    expect(hints.every((h) => h.impact?.level === 'none')).toBe(true);
  });

  it('says nothing for a platform in Germany, a wallet of unknown place or a move between own wallets', () => {
    const r = calculate({
      transactions: [
        tx('2024-05-02', 'BISON', 'trade', { out: '20000 EUR', in: '0.36 BTC' }),
        tx('2024-05-02', 'My wallet', 'trade', { out: '20000 EUR', in: '0.36 BTC' }),
        tx('2024-05-02', 'Kraken', 'withdrawal', { out: '1 BTC' }),
        tx('2024-05-02', 'Ledger', 'deposit', { in: '1 BTC' }),
      ],
      prices: book,
    });
    expect(awv(r)).toHaveLength(0);
  });

  it('goes by the value the user gave the trade, as the calculation does', () => {
    const swap = tx('2024-05-02', 'Kraken', 'trade', { out: '3 ETH', in: '0.2 BTC' }); // 11,000 € at the market
    const small = tx('2024-05-02', 'Kraken', 'trade', { out: '4 ETH', in: '0.25 BTC' }); // 13,750 €
    const value = (id: string, eur: string) => ({ overrides: { transactionValuesEur: { [id]: eur } } });
    expect(awv(calculate({ transactions: [swap], prices: book }))).toHaveLength(0);
    expect(awv(calculate({ transactions: [swap], prices: book, ...value(swap.id, '13000') })).map((h) => h.explanation[0]!.message.params)).toMatchObject([{ value: '13000' }]);
    expect(awv(calculate({ transactions: [small], prices: book }))).toHaveLength(1);
    expect(awv(calculate({ transactions: [small], prices: book, ...value(small.id, '12000') }))).toHaveLength(0);
  });

  it('raised its threshold with the reporting month January 2025', () => {
    expect(awvThreshold('2024-12-31').toString()).toBe('12500');
    expect(awvThreshold('2025-01-01').toString()).toBe('50000');
  });
});
