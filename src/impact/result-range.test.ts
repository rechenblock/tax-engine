import { describe, expect, it } from 'vitest';
import type { Transaction } from '../model/index.js';
import { calculate } from '../engine.js';
import { createFormatter, LANGUAGES, renderExplanation } from '../explain/render.js';
import { funded, prices, textOf, ts, tx } from '../../test/helpers.js';
import { priceChoiceKey, type EngineInput, type EngineResult, type IssueCode, type PricePoint, type TaxPot } from '../types.js';
import { createPriceBook, EMPTY_PRICE_BOOK } from '../valuation/price-book.js';

const rangeOf = (r: EngineResult, year: number, pot: TaxPot = 'private-sales') => r.ranges.find((x) => x.year === year)?.pots.find((p) => p.pot === pot);
const unrated = (r: EngineResult, year: number): IssueCode[] => (r.ranges.find((x) => x.year === year)?.unrated ?? []).map((id) => r.issues.find((i) => i.id === id)!.code);
/** Two exchanges far apart on the price of a coin on a day. */
const doubtful = (asset: string, date: string, eur: string, other: string): PricePoint => ({
  asset,
  timestamp: ts(date),
  eur,
  source: { provider: 'Alpha', pair: `${asset}/EUR`, method: 'hourly-close', at: date },
  check: { provider: 'Beta', pair: `${asset}-EUR`, method: 'hourly-close', at: date, eur: other, deviation: '0.1' },
});

/** A confirmed taxable gain of 2,120 € in 2024 (bought and sold within the year). */
const confirmedGain = () => [
  ...funded('Bitpanda'),
  tx('2024-01-10', 'Bitpanda', 'trade', { out: '4000 EUR', in: '0.1 BTC' }),
  tx('2024-06-10', 'Bitpanda', 'trade', { out: '0.1 BTC', in: '6120 EUR' }),
];

describe('the range of a year’s result', () => {
  it('is absent while no question is open', () => {
    expect(calculate({ transactions: confirmedGain(), prices: EMPTY_PRICE_BOOK }).ranges).toEqual([]);
  });

  it('goes from the lowest to the highest result the answers can give, and says what each question moves', () => {
    const r = calculate({
      transactions: [
        ...confirmedGain(),
        // sold without a purchase: 2,000 € of the gain are assumed
        tx('2024-02-01', 'Kraken', 'trade', { out: '0.05 BTC', in: '2000 EUR' }),
        // left the wallet: 1,500 € more if it was a sale
        tx('2024-03-01', 'Bitpanda', 'trade', { out: '1500 EUR', in: '1 ETH' }),
        tx('2024-07-01', 'Bitpanda', 'withdrawal', { out: '1 ETH' }),
      ],
      prices: prices([{ asset: 'ETH', date: '2024-07-01', eur: '3000' }]),
    });
    const range = rangeOf(r, 2024)!;
    expect(range).toMatchObject({ resultEur: '4120', lowEur: '2120', highEur: '5620', taxableLowEur: '2120', taxableHighEur: '5620', changesTax: true });
    expect(range.questions.map((q) => [r.issues.find((i) => i.id === q.issueId)!.code, q.lowerEur, q.higherEur])).toEqual([
      ['missing-history', '-2000', '0'],
      ['unmatched-withdrawal', '0', '1500'],
    ]);
    expect(textOf(range.explanation).replace(/\u00a0/g, ' ')).toContain('Private sales 2024: €4,120.00 as calculated; with other answers to the open questions between €2,120.00 and €5,620.00.');
  });

  it('says when no answer changes the tax: below the exemption limit at both ends', () => {
    const r = calculate({ transactions: [tx('2024-04-15', 'Ledger', 'deposit', { in: '0.01 ETH' })], prices: prices([{ asset: 'ETH', date: '2024-04-15', eur: '3000' }]) });
    expect(rangeOf(r, 2024, 'other-income')).toMatchObject({ resultEur: '0', lowEur: '0', highEur: '30', taxableLowEur: '0', taxableHighEur: '0', changesTax: false });
  });

  it('adds up small questions that only together reach a limit', () => {
    const weekly = Array.from({ length: 52 }, (_, w) => new Date(Date.UTC(2024, 0, 1 + w * 7)).toISOString().slice(0, 10));
    const r = calculate({ transactions: weekly.map((d) => tx(d, 'Kraken', 'deposit', { in: '0.003 ETH' })), prices: prices(weekly.map((date) => ({ asset: 'ETH', date, eur: '2640' }))) });
    expect(r.issues.every((i) => i.impact.effects.every((e) => e.taxableAfterEur === '0' && e.together))).toBe(true);
    const range = rangeOf(r, 2024, 'other-income')!;
    expect(range).toMatchObject({ lowEur: '0', highEur: '411.84', taxableHighEur: '411.84', changesTax: true });
    expect(range.questions).toHaveLength(52);
  });

  it('renders in every language', () => {
    const r = calculate({ transactions: [...confirmedGain(), tx('2024-02-01', 'Kraken', 'trade', { out: '0.05 BTC', in: '2000 EUR' })], prices: EMPTY_PRICE_BOOK });
    for (const lang of LANGUAGES) expect(renderExplanation(rangeOf(r, 2024)!.explanation, createFormatter('de-DE'), lang).join(' ')).not.toMatch(/undefined|NaN/);
  });
});

describe('two questions about the same part of the result', () => {
  it('coins paid back for an unknown loan, their purchase missing too: the gain falls away once', () => {
    const r = calculate({ transactions: [...confirmedGain(), tx('2024-06-01', 'W', 'loan-repaid', { out: '1 ETH' })], prices: prices([{ asset: 'ETH', date: '2024-06-01', eur: '3000' }]) });
    expect(r.issues.map((i) => i.code).sort()).toEqual(['missing-history', 'unknown-loan']);
    expect(r.issues.every((i) => i.impact.effects[0]!.deltaEur === '-3000')).toBe(true);
    expect(rangeOf(r, 2024)).toMatchObject({ resultEur: '5120', lowEur: '2120', highEur: '5120' });
  });

  it('a doubtful price of a sale whose purchase is missing: lower only once, higher by the price alone', () => {
    const at = (check: string) =>
      calculate({
        transactions: [...confirmedGain(), tx('2024-02-01', 'Kraken', 'trade', { out: '1 ETH', in: '0.05 BTC' })],
        prices: createPriceBook([doubtful('BTC', '2024-02-01', '40000', check), { ...doubtful('ETH', '2024-02-01', '2000', '2000') }]),
      });
    // without the assumed gain nothing is left for the lower price to change
    expect(rangeOf(at('36000'), 2024)).toMatchObject({ resultEur: '4120', lowEur: '2120', highEur: '4120' });
    expect(rangeOf(at('44000'), 2024)).toMatchObject({ resultEur: '4120', lowEur: '2120', highEur: '4320' });
  });
});

describe('both ends are results that answers give', () => {
  const net = (r: EngineResult, year: number, pot: TaxPot) => {
    const y = r.years.find((x) => x.year === year);
    return Number({ 'private-sales': y?.privateSales.totalNetEur, 'other-income': y?.otherIncome.totalEur, 'capital-income': y?.capitalIncome.totalNetEur }[pot] ?? 0);
  };
  const ends = (r: EngineResult, year: number, pot: TaxPot) => [Number(rangeOf(r, year, pot)!.lowEur), Number(rangeOf(r, year, pot)!.highEur)];
  /** The result as asked, and as answered: the answer moves each pot from one end of its range to the other. */
  function expectAnswer(transactions: Transaction[], input: Omit<EngineInput, 'transactions'>, answer: Partial<EngineInput>, pots: TaxPot[], year = 2024): void {
    const open = calculate({ transactions, ...input });
    const answered = calculate({ transactions, ...input, ...answer });
    for (const pot of pots) expect([net(open, year, pot), net(answered, year, pot)].sort((a, b) => a - b), pot).toEqual(ends(open, year, pot));
    expect(answered.ranges.flatMap((y) => y.pots)).toEqual([]);
  }

  it('an airdrop received for a service: income, and that much less gain when sold', () => {
    const airdrop = tx('2024-04-15', 'Ledger', 'airdrop', { in: '100 XYZ' });
    const input = { prices: prices([{ asset: 'XYZ', date: '2024-04-15', eur: '4' }]) };
    const sold = [airdrop, tx('2024-06-15', 'Ledger', 'trade', { out: '50 XYZ', in: '500 EUR' })];
    expectAnswer(sold, input, { overrides: { airdropAnswers: { [airdrop.id]: 'service' } } }, ['other-income', 'private-sales']);
    // where the sale of an airdrop is not taxed, that of a reward is
    const settings = { airdropSaleTaxable: false };
    expectAnswer(sold, { ...input, settings }, { overrides: { airdropAnswers: { [airdrop.id]: 'service' } } }, ['other-income', 'private-sales']);
  });

  it('lost coins as a loss', () => {
    const transactions = [...confirmedGain(), tx('2024-07-01', 'Bitpanda', 'trade', { out: '900 EUR', in: '1 ETH' }), tx('2024-08-01', 'Bitpanda', 'lost', { out: '1 ETH' })];
    expectAnswer(transactions, { prices: EMPTY_PRICE_BOOK }, { settings: { lostCoins: 'loss' } }, ['private-sales']);
  });

  it('the other exchange’s price of an income, sold later', () => {
    const reward = tx('2024-02-01', 'Kraken', 'staking', { in: '1 ETH' });
    const transactions = [...confirmedGain(), reward, tx('2024-05-01', 'Kraken', 'trade', { out: '1 ETH', in: '3000 EUR' })];
    expectAnswer(transactions, { prices: createPriceBook([doubtful('ETH', '2024-02-01', '2500', '2000')]) }, { overrides: { priceChoices: { [priceChoiceKey(reward.id, 'ETH')]: 'check' } } }, ['private-sales', 'other-income']);
  });

  it('a token share that is a crypto asset after all', () => {
    const transactions = [...funded('Kraken'), tx('2024-02-01', 'Kraken', 'trade', { out: '1000 EUR', in: '10 TSLAX' }), tx('2024-05-01', 'Kraken', 'trade', { out: '10 TSLAX', in: '3000 EUR' })];
    expectAnswer(transactions, { prices: EMPTY_PRICE_BOOK }, { settings: { securityTokens: { TSLAX: false } } }, ['private-sales', 'capital-income']);
  });

  it('a prediction market’s result as capital income', () => {
    const transactions = [...confirmedGain(), tx('2024-05-01', 'Polymarket', 'prediction-profit', { in: '700 EUR' })];
    const open = calculate({ transactions, prices: EMPTY_PRICE_BOOK });
    const other = calculate({ transactions, prices: EMPTY_PRICE_BOOK, settings: { predictionMarkets: 'derivative' } });
    for (const pot of ['private-sales', 'capital-income'] as const) expect([net(open, 2024, pot), net(other, 2024, pot)].sort((a, b) => a - b)).toEqual(ends(open, 2024, pot));
  });
});

describe('questions no amount is known for', () => {
  it('are named for their year and for the years the coins were sold in', () => {
    const r = calculate({
      transactions: [...funded('Kraken'), tx('2023-11-01', 'Kraken', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx('2023-12-01', 'Kraken', 'trade', { out: '1 ETH', in: '500 NOPRICE' }), tx('2024-02-01', 'Kraken', 'trade', { out: '500 NOPRICE', in: '1500 EUR' })],
      prices: EMPTY_PRICE_BOOK,
    });
    expect(unrated(r, 2023)).toContain('missing-price');
    expect(unrated(r, 2024)).toContain('missing-price');
  });

  it('a balance that differs concerns every year up to its day', () => {
    const r = calculate({ transactions: confirmedGain(), prices: EMPTY_PRICE_BOOK, overrides: { statedBalances: [{ wallet: 'Bitpanda', asset: 'BTC', at: ts('2025-12-31'), amount: '1', source: 'entered' }] } });
    expect([2024, 2025].map((y) => unrated(r, y))).toEqual([['balance-mismatch'], ['balance-mismatch']]);
  });
});

describe('before the user lived in Germany', () => {
  it('a deposit is no possible income: the year is outside German tax', () => {
    const r = calculate({ transactions: [tx('2022-04-15', 'Ledger', 'deposit', { in: '0.2 ETH' })], prices: prices([{ asset: 'ETH', date: '2022-04-15', eur: '3000' }]), settings: { residentSince: '2023-01-01' } });
    const { impact } = r.issues.find((i) => i.code === 'unmatched-deposit')!;
    expect(impact).toMatchObject({ level: 'none', effects: [] });
    expect(textOf(impact.explanation)).toContain('2023');
    expect(r.ranges).toEqual([]);
  });
});
