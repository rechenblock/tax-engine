import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { combineImpacts } from './issue-impact.js';
import { createFormatter, LANGUAGES, renderExplanation } from '../explain/render.js';
import { prices, tx } from '../../test/helpers.js';
import type { Issue, IssueCode } from '../types.js';
import { EMPTY_PRICE_BOOK } from '../valuation/price-book.js';

const issueOf = (issues: Issue[], code: IssueCode) => issues.find((i) => i.code === code)!;

/** A confirmed taxable gain of 2,120 € in 2024 (bought and sold within the year). */
const confirmedGain = [
  tx('2024-01-10', 'Bitpanda', 'trade', { out: '4000 EUR', in: '0.1 BTC' }),
  tx('2024-06-10', 'Bitpanda', 'trade', { out: '0.1 BTC', in: '6120 EUR' }),
];

describe('missing history: coins counted as bought for 0 €', () => {
  it('changes the tax when the year is taxable', () => {
    const r = calculate({
      transactions: [...confirmedGain, tx('2024-02-01', 'Kraken', 'trade', { out: '0.05 BTC', in: '2000 EUR' })],
      prices: EMPTY_PRICE_BOOK,
    });
    const { impact } = issueOf(r.issues, 'missing-history');
    expect(impact.level).toBe('changes-tax');
    expect(impact.amountEur).toBe('2000');
    expect(impact.effects).toEqual([
      expect.objectContaining({ year: 2024, pot: 'private-sales', basis: 'assumption', deltaEur: '-2000', level: 'changes-tax', taxableBeforeEur: '4120', taxableAfterEur: '2120' }),
    ]);
  });

  it('changes nothing when the year stays below the exemption limit either way', () => {
    const r = calculate({ transactions: [tx('2024-02-01', 'Kraken', 'trade', { out: '0.005 BTC', in: '200 EUR' })], prices: EMPTY_PRICE_BOOK });
    const { impact } = issueOf(r.issues, 'missing-history');
    expect(impact.level).toBe('none');
    expect(impact.effects[0]).toMatchObject({ level: 'none', taxableBeforeEur: '0', taxableAfterEur: '0' });
  });

  it('changes the tax when the assumed gain pushes the year over the limit', () => {
    const r = calculate({
      transactions: [
        tx('2024-01-10', 'Bitpanda', 'trade', { out: '1000 EUR', in: '0.1 BTC' }),
        tx('2024-06-10', 'Bitpanda', 'trade', { out: '0.1 BTC', in: '1800 EUR' }),
        tx('2024-07-01', 'Kraken', 'trade', { out: '0.01 BTC', in: '300 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(issueOf(r.issues, 'missing-history').impact.effects[0]).toMatchObject({ level: 'changes-tax', taxableBeforeEur: '1100', taxableAfterEur: '0' });
  });

  it('a change below 1 € of the taxable amount changes nothing (whole euros on the form)', () => {
    const r = calculate({
      transactions: [
        tx('2024-01-10', 'Bitpanda', 'trade', { out: '100 EUR', in: '0.01 BTC' }),
        tx('2024-06-10', 'Bitpanda', 'trade', { out: '0.01 BTC', in: '99.6 EUR' }),
        tx('2024-07-01', 'Kraken', 'trade', { out: '0.00001 BTC', in: '0.5 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    // −0.40 € loss + 0.50 € assumed gain = +0.10 € (below the limit: 0). Without it a loss of 0.40 € — less than 1 €.
    expect(issueOf(r.issues, 'missing-history').impact.effects[0]).toMatchObject({ level: 'none', taxableBeforeEur: '0', taxableAfterEur: '-0.4' });
  });

  it('a transfer of more than held changes no result', () => {
    const r = calculate({
      transactions: [tx('2024-03-01T10:00:00Z', 'Kraken', 'withdrawal', { out: '1 BTC' }), tx('2024-03-01T10:20:00Z', 'Ledger', 'deposit', { in: '1 BTC' })],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(issueOf(r.issues, 'missing-history').impact).toMatchObject({ level: 'none', effects: [] });
  });
});

describe('unmatched deposit: counted as a purchase at market value', () => {
  it('may change the tax if it was a reward that takes other income over the limit', () => {
    const deposit = tx('2024-04-15', 'Ledger', 'deposit', { in: '0.2 ETH' });
    const r = calculate({ transactions: [deposit], prices: prices([{ asset: 'ETH', date: '2024-04-15', eur: '3000' }]) });
    const { impact } = issueOf(r.issues, 'unmatched-deposit');
    expect(impact.level).toBe('may-change');
    expect(impact.amountEur).toBe('600');
    expect(impact.effects).toEqual([expect.objectContaining({ year: 2024, pot: 'other-income', basis: 'possibility', deltaEur: '600', taxableAfterEur: '600' })]);
  });

  it('changes nothing if even as income it stays below the limit and the coins were not sold', () => {
    const r = calculate({ transactions: [tx('2024-04-15', 'Ledger', 'deposit', { in: '0.01 ETH' })], prices: prices([{ asset: 'ETH', date: '2024-04-15', eur: '3000' }]) });
    expect(issueOf(r.issues, 'unmatched-deposit').impact).toMatchObject({ level: 'none', amountEur: '30' });
  });

  it('is unknown without a price', () => {
    const r = calculate({ transactions: [tx('2024-04-15', 'Ledger', 'deposit', { in: '0.2 ETH' })], prices: EMPTY_PRICE_BOOK });
    expect(issueOf(r.issues, 'unmatched-deposit').impact.level).toBe('unknown');
    expect(issueOf(r.issues, 'missing-price').impact.level).toBe('unknown');
  });
});

describe('cross-wallet purchase', () => {
  it('the deposit is not a possible income when money left another wallet at the same moment', () => {
    const r = calculate({
      transactions: [tx('2024-05-01T10:00:00Z', 'Broker', 'withdrawal', { out: '3000 EUR' }), tx('2024-05-01T10:00:00Z', 'Ledger', 'deposit', { in: '0.05 BTC' })],
      prices: prices([{ asset: 'BTC', date: '2024-05-01T10:00:00Z', eur: '59740' }]),
    });
    expect(issueOf(r.issues, 'unmatched-deposit').impact).toMatchObject({ level: 'none', effects: [] });
    expect(issueOf(r.issues, 'possible-cross-wallet-trade').impact).toMatchObject({ level: 'may-change', amountEur: '13' });
  });

  it('the price paid would change the gain of the coins sold within a year, in the year of each sale', () => {
    const r = calculate({
      transactions: [
        tx('2024-05-01T10:00:00Z', 'Broker', 'withdrawal', { out: '3000 EUR' }),
        tx('2024-05-01T10:00:00Z', 'Ledger', 'deposit', { in: '0.05 BTC' }),
        tx('2024-08-01', 'Ledger', 'trade', { out: '0.02 BTC', in: '2400 EUR' }),
        tx('2025-02-01', 'Ledger', 'trade', { out: '0.01 BTC', in: '1200 EUR' }),
        tx('2025-06-01', 'Ledger', 'trade', { out: '0.02 BTC', in: '2400 EUR' }), // after a year: tax-free either way
      ],
      prices: prices([{ asset: 'BTC', date: '2024-05-01T10:00:00Z', eur: '59740' }]),
    });
    const { impact } = issueOf(r.issues, 'possible-cross-wallet-trade');
    expect(impact).toMatchObject({ level: 'may-change', amountEur: '5.2' });
    expect(impact.effects).toEqual([
      expect.objectContaining({ year: 2024, pot: 'private-sales', basis: 'possibility', deltaEur: '-5.2', level: 'may-change', taxableBeforeEur: '1205.2', taxableAfterEur: '1200' }),
      expect.objectContaining({ year: 2025, pot: 'private-sales', basis: 'possibility', deltaEur: '-2.6', level: 'none', taxableAfterEur: '0' }),
    ]);
  });
});

describe('the price of a linked trade and coins that count as capital income', () => {
  // a share in token form: its sales are capital income, whatever the holding period
  it('money and coins in two wallets: the price paid changes that income', () => {
    const r = calculate({
      transactions: [
        tx('2025-05-01T10:00:00Z', 'Broker', 'withdrawal', { out: '3000 EUR' }),
        tx('2025-05-01T10:00:00Z', 'Ledger', 'deposit', { in: '10 AAPLX' }),
        tx('2025-08-01', 'Ledger', 'trade', { out: '4 AAPLX', in: '2800 EUR' }),
      ],
      prices: prices([{ asset: 'AAPLX', date: '2025-05-01T10:00:00Z', eur: '290' }]),
    });
    expect(issueOf(r.issues, 'possible-cross-wallet-trade').impact.effects).toEqual([
      expect.objectContaining({ year: 2025, pot: 'capital-income', basis: 'possibility', deltaEur: '-40' }),
    ]);
  });

  it('taken on delisting and paid for later: the payment changes that income', () => {
    const r = calculate({
      transactions: [
        tx('2025-05-01', 'Kraken', 'trade', { out: '3000 EUR', in: '10 AAPLX' }),
        { ...tx('2025-08-01', 'Kraken', 'payment', { out: '10 AAPLX' }), delisting: 'taken' as const },
        { ...tx('2025-08-20', 'Kraken', 'deposit', { in: '4000 USDC' }), delisting: 'paid' as const },
      ],
      prices: prices([
        { asset: 'AAPLX', date: '2025-08-01', eur: '350' },
        { asset: 'USDC', date: '2025-08-01', eur: '0.9' },
        { asset: 'USDC', date: '2025-08-20', eur: '0.8' },
      ]),
    });
    expect(issueOf(r.issues, 'possible-delisting-trade').impact.effects).toEqual([
      expect.objectContaining({ year: 2025, pot: 'capital-income', basis: 'possibility', deltaEur: '100' }),
    ]);
  });
});

describe('unmatched withdrawal: counted as a move to an own wallet', () => {
  const p = prices([{ asset: 'BTC', date: '2024-06-01', eur: '60000' }]);

  it('may change the tax if it was a sale of coins held one year or less', () => {
    const r = calculate({
      transactions: [tx('2024-01-10', 'Kraken', 'trade', { out: '40000 EUR', in: '1 BTC' }), tx('2024-06-01', 'Kraken', 'withdrawal', { out: '0.5 BTC' })],
      prices: p,
    });
    const { impact } = issueOf(r.issues, 'unmatched-withdrawal');
    expect(impact.level).toBe('may-change');
    expect(impact.amountEur).toBe('10000');
    expect(impact.effects[0]).toMatchObject({ pot: 'private-sales', deltaEur: '10000', taxableAfterEur: '10000' });
  });

  it('changes nothing if every unit was held longer than a year', () => {
    const r = calculate({
      transactions: [tx('2022-01-10', 'Kraken', 'trade', { out: '40000 EUR', in: '1 BTC' }), tx('2024-06-01', 'Kraken', 'withdrawal', { out: '0.5 BTC' })],
      prices: p,
    });
    expect(issueOf(r.issues, 'unmatched-withdrawal').impact).toMatchObject({ level: 'none', amountEur: '30000', effects: [] });
  });
});

describe('several issues together', () => {
  it('52 small deposits stay below the income limit each, but not together', () => {
    const weekly = Array.from({ length: 52 }, (_, w) => {
      const day = new Date(Date.UTC(2024, 0, 1 + w * 7)).toISOString().slice(0, 10);
      return { deposit: tx(day, 'Kraken', 'deposit', { in: '0.003 ETH' }), price: { asset: 'ETH', date: day, eur: '2640' } };
    });
    const r = calculate({ transactions: weekly.map((w) => w.deposit), prices: prices(weekly.map((w) => w.price)) });
    const deposits = r.issues.filter((i) => i.code === 'unmatched-deposit');
    expect(deposits).toHaveLength(52);
    expect(deposits.every((i) => i.impact.level === 'none')).toBe(true);
    const together = combineImpacts(deposits, r);
    expect(together.level).toBe('may-change');
    expect(together.effects).toEqual([expect.objectContaining({ year: 2024, pot: 'other-income', basis: 'possibility', deltaEur: '411.84', taxableAfterEur: '411.84' })]);
  });
});

describe('gifts: 0 € cost until the giver’s data is entered', () => {
  const gift = tx('2024-01-05', 'Ledger', 'gift-in', { in: '0.1 BTC' });

  it('changes nothing while the coins are held', () => {
    const r = calculate({ transactions: [gift], prices: EMPTY_PRICE_BOOK });
    expect(issueOf(r.issues, 'gift-received').impact).toMatchObject({ level: 'none', effects: [] });
  });

  it('changes the tax of the year the coins are sold within a year', () => {
    const r = calculate({ transactions: [gift, tx('2024-09-01', 'Ledger', 'trade', { out: '0.1 BTC', in: '5000 EUR' })], prices: EMPTY_PRICE_BOOK });
    expect(issueOf(r.issues, 'gift-received').impact).toMatchObject({ level: 'changes-tax', amountEur: '5000' });
  });
});

describe('impact explanations', () => {
  it('render in every language', () => {
    const r = calculate({
      transactions: [
        ...confirmedGain,
        tx('2024-02-01', 'Kraken', 'trade', { out: '0.05 BTC', in: '2000 EUR' }),
        tx('2024-04-15', 'Ledger', 'deposit', { in: '0.2 ETH' }),
        tx('2024-05-01', 'Coinbase', 'withdrawal', { out: '100 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    const fmt = createFormatter('de-DE');
    for (const lang of LANGUAGES) {
      for (const i of r.issues) expect(renderExplanation(i.impact.explanation, fmt, lang).join(' ')).not.toMatch(/undefined|NaN/);
    }
  });
});
