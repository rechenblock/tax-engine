import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import type { Transaction } from '../model/index.js';
import { collectPriceRequests } from '../price-requests.js';
import { combineImpacts } from './issue-impact.js';
import { createFormatter, LANGUAGES, renderExplanation } from '../explain/render.js';
import { funded, prices, tx } from '../../test/helpers.js';
import type { EngineResult, Issue, IssueCode } from '../types.js';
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

  it('below the exemption limit the assumed gain changes nothing, but nobody knows what the coins had cost: bought for more, they give a loss', () => {
    const sold = tx('2024-02-01', 'Kraken', 'trade', { out: '0.005 BTC', in: '200 EUR' });
    const r = calculate({ transactions: [sold], prices: EMPTY_PRICE_BOOK });
    const { impact } = issueOf(r.issues, 'missing-history');
    expect(impact.level).toBe('unknown');
    expect(impact.effects[0]).toMatchObject({ level: 'none', taxableBeforeEur: '0', taxableAfterEur: '0' });
    expect(impact.explanation.map((s) => s.message.key)).toContain('impact.costOpen');
    // § 23 Abs. 3 S. 7, 8 EStG: a loss is offset in its year or carried to another one, however small it is
    const bought = calculate({ transactions: [tx('2024-01-10', 'Kraken', 'trade', { out: '350 EUR', in: '0.005 BTC' }), sold], prices: EMPTY_PRICE_BOOK });
    expect(bought.years[0]!.privateSales.netEur).toBe('-150');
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

  it('a transfer of more than held changes no result now; as a reward the missing coins would be income', () => {
    const moved = [tx('2024-03-01T10:00:00Z', 'Kraken', 'withdrawal', { out: '1 ETH' }), tx('2024-03-01T10:20:00Z', 'Ledger', 'deposit', { in: '1 ETH' })];
    const rated = (eur: string) => issueOf(calculate({ transactions: moved, prices: prices([{ asset: 'ETH', date: '2024-03-01T10:00:00Z', eur }]) }).issues, 'missing-history').impact;
    expect(rated('1200')).toMatchObject({ level: 'may-change', amountEur: '1200', effects: [{ year: 2024, pot: 'other-income', basis: 'possibility', deltaEur: '1200', level: 'may-change' }] });
    expect(rated('200')).toMatchObject({ level: 'none', effects: [{ deltaEur: '200', level: 'none' }] });
    // nobody knows what they were worth: then nobody knows what they would change
    expect(issueOf(calculate({ transactions: moved, prices: EMPTY_PRICE_BOOK }).issues, 'missing-history').impact).toMatchObject({ level: 'unknown', effects: [] });
  });

  it('sold below the limit: the assumed gain changes nothing, the same coins as a reward would', () => {
    const r = calculate({ transactions: [tx('2024-02-01', 'Kraken', 'trade', { out: '0.02 BTC', in: '800 EUR' })], prices: prices([{ asset: 'BTC', date: '2024-02-01', eur: '40000' }]) });
    const { impact } = issueOf(r.issues, 'missing-history');
    expect(impact.level).toBe('may-change');
    expect(impact.effects.map((e) => [e.pot, e.basis, e.deltaEur, e.level])).toEqual([['private-sales', 'assumption', '-800', 'none'], ['other-income', 'possibility', '800', 'may-change']]);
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
  it('the deposit is probably that purchase, and may be an income all the same: the answer is still open', () => {
    const r = calculate({
      transactions: [tx('2024-05-01T10:00:00Z', 'Broker', 'withdrawal', { out: '3000 EUR' }), tx('2024-05-01T10:00:00Z', 'Ledger', 'deposit', { in: '0.05 BTC' })],
      prices: prices([{ asset: 'BTC', date: '2024-05-01T10:00:00Z', eur: '59740' }]),
    });
    const { impact } = issueOf(r.issues, 'unmatched-deposit');
    expect(impact).toMatchObject({ level: 'may-change', effects: [{ year: 2024, pot: 'other-income', deltaEur: '2987' }] });
    expect(impact.explanation.map((s) => s.message.key).slice(0, 2)).toEqual(['impact.purchasedElsewhere', 'impact.possibleIncome']);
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

  it('counts the fee as a sale would: it lowers the gain, also where there is none', () => {
    const [bought, other, left] = [tx('2024-01-10', 'Kraken', 'trade', { out: '61000 EUR', in: '1.01 BTC' }), tx('2024-02-01', 'Kraken', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx('2024-06-01', 'Kraken', 'withdrawal', { out: '1 BTC', fee: '0.001 BTC' })];
    const sold = tx('2024-06-02', 'Kraken', 'trade', { out: '1 ETH', in: '4000 EUR' });
    const run = (label: 'withdrawal' | 'payment') => calculate({ transactions: [bought, other, { ...left, label }, sold], prices: p });
    const year = (r: EngineResult) => Number(r.years[0]!.privateSales.netEur);
    const { impact } = issueOf(run('withdrawal').issues, 'unmatched-withdrawal');
    expect(Number(impact.effects[0]!.deltaEur)).toBeCloseTo(year(run('payment')) - year(run('withdrawal')), 6);
    // worth what they had cost: only the fee is left to count
    const even = calculate({ transactions: [bought, other, left, sold], prices: prices([{ asset: 'BTC', date: '2024-06-01', eur: '60396.0396039604' }]) });
    expect(issueOf(even.issues, 'unmatched-withdrawal').impact.level).toBe('may-change');
  });

  it('changes nothing if every unit was held longer than a year', () => {
    const r = calculate({
      transactions: [tx('2022-01-10', 'Kraken', 'trade', { out: '40000 EUR', in: '1 BTC' }), tx('2024-06-01', 'Kraken', 'withdrawal', { out: '0.5 BTC' })],
      prices: p,
    });
    expect(issueOf(r.issues, 'unmatched-withdrawal').impact).toMatchObject({ level: 'none', amountEur: '30000', effects: [] });
  });
});

describe('units the wallet did not hold', () => {
  const p = prices([{ asset: 'BTC', date: '2024-06-01', eur: '60000' }]);
  const old = tx('2022-01-10', 'Kraken', 'trade', { out: '4000 EUR', in: '0.1 BTC' });
  const run = (label: 'withdrawal' | 'payment') => calculate({ transactions: [old, { ...tx('2024-06-01', 'Kraken', 'withdrawal', { out: '0.5 BTC' }), label }], prices: p });

  it('of a withdrawal, had it been a sale, count as bought for 0 €: the units held longer than a year do not answer for them', () => {
    const { impact } = issueOf(run('withdrawal').issues, 'unmatched-withdrawal');
    expect(impact).toMatchObject({ level: 'may-change', effects: [{ pot: 'private-sales', deltaEur: '24000' }] });
    expect(run('payment').years.at(-1)!.privateSales.netEur).toBe('24000');
    const keys = impact.explanation.map((s) => s.message.key);
    expect(keys).toContain('impact.possibleSaleUnheld');
    expect(keys).not.toContain('impact.possibleSaleTaxFree');
  });
});

describe('foreign money whose purchase is missing', () => {
  it('counts without a gain, and what it really cost may give one: nobody can say that no tax depends on it', () => {
    const p = prices([{ asset: 'USD', date: '2024-06-01', eur: '0.92' }, { asset: 'BTC', date: '2024-06-01', eur: '60000' }]);
    const spent = tx('2024-06-01', 'Kraken', 'trade', { out: '3000 USD', in: '0.046 BTC' });
    const r = calculate({ transactions: [spent], prices: p });
    expect(issueOf(r.issues, 'missing-history').impact).toMatchObject({ level: 'unknown', effects: [] });
    const cheap = calculate({ transactions: [tx('2024-02-01', 'Kraken', 'trade', { out: '1500 EUR', in: '3000 USD' }), spent], prices: p });
    expect(Number(cheap.years.at(-1)!.privateSales.netEur)).toBeGreaterThan(1000);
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
    // each of them says that it matters with the others, though its own amount changes nothing
    expect(new Set(deposits.map((i) => i.impact.level))).toEqual(new Set(['may-change']));
    expect(deposits[0]!.impact.effects).toEqual([expect.objectContaining({ level: 'may-change', together: true, taxableAfterEur: '0' })]);
    const together = combineImpacts(deposits, r);
    expect(together.level).toBe('may-change');
    expect(together.effects).toEqual([expect.objectContaining({ year: 2024, pot: 'other-income', basis: 'possibility', deltaEur: '411.84', taxableAfterEur: '411.84' })]);
  });
});

describe('questions of one year that only together reach a limit', () => {
  const bought = tx('2024-01-10', 'Kraken', 'trade', { out: '3000 EUR', in: '3 ETH' });
  const sent = (n: number) => ['2024-05-01', '2024-05-02', '2024-05-03'].slice(0, n).map((day) => tx(day, 'Kraken', 'withdrawal', { out: '1 ETH' }));
  const market = prices(['2024-05-01', '2024-05-02', '2024-05-03'].map((date) => ({ asset: 'ETH', date, eur: '1400' })));
  const rated = (n: number, ...more: Transaction[]) => calculate({ transactions: [bought, ...sent(n), ...more], prices: market });
  const levels = (r: EngineResult) => r.issues.filter((i) => i.code === 'unmatched-withdrawal').map((i) => i.impact.level);

  it('three withdrawals of 400 € gain each: none is without effect, two are', () => {
    expect(levels(rated(2))).toEqual(['none', 'none']);
    const three = rated(3);
    expect(levels(three)).toEqual(['may-change', 'may-change', 'may-change']);
    expect(three.issues.find((i) => i.code === 'unmatched-withdrawal')!.impact.explanation.at(-1)!.message.key).toBe('impact.together');
  });

  it('a bundle that stays below the limit alone still matters with the rest of the year', () => {
    const r = rated(3);
    const [first, second] = r.issues.filter((i) => i.code === 'unmatched-withdrawal');
    expect(combineImpacts([first!, second!], r)).toMatchObject({ level: 'may-change', effects: [{ deltaEur: '800', level: 'may-change', together: true, taxableAfterEur: '0' }] });
  });

  it('one that moves nothing at either end stays without effect', () => {
    // held for more than a year: no answer gives a gain
    const old = [tx('2022-01-10', 'Ledger', 'trade', { out: '500 EUR', in: '1 ETH' }), tx('2024-05-03', 'Ledger', 'withdrawal', { out: '1 ETH' })];
    const r = rated(3, ...old);
    expect(r.issues.find((i) => i.txIds[0] === old[1]!.id)!.impact.level).toBe('none');
  });
});

describe('currency exchanged while foreign money is not counted', () => {
  const day = ['2024-01-05', '2024-06-03', '2024-07-01'];
  const usd = prices([{ asset: 'USD', date: day[0]!, eur: '0.8' }, { asset: 'USD', date: day[1]!, eur: '0.95' }, { asset: 'USD', date: day[2]!, eur: '0.95' }]);
  const history = (amount: number) => [
    tx(day[0]!, 'Kraken', 'trade', { out: `${amount * 0.8} EUR`, in: `${amount} USD` }),
    tx(day[1]!, 'Kraken', 'trade', { out: `${amount / 2} USD`, in: `${amount * 0.475} EUR` }),
    tx(day[2]!, 'Kraken', 'trade', { out: `${amount / 2} USD`, in: `${amount * 0.475} EUR` }),
  ];
  const run = (amount: number, p = usd) => calculate({ transactions: [...funded('Kraken'), ...history(amount)], prices: p, settings: { trackForeignFiat: false } });
  const exchanges = (r: EngineResult) => r.issues.filter((i) => i.code === 'foreign-currency');

  it('says what counting it would change: once for all exchanges, not once for each', () => {
    const r = run(10000);
    expect(exchanges(r)).toHaveLength(3);
    for (const { impact } of exchanges(r)) expect(impact).toMatchObject({ level: 'may-change', amountEur: '1500', effects: [{ year: 2024, pot: 'private-sales', deltaEur: '1500', shared: 'foreign-currency' }] });
    expect(r.ranges[0]!.pots[0]).toMatchObject({ pot: 'private-sales', lowEur: '0', highEur: '1500' });
    expect(combineImpacts(exchanges(r), r)).toMatchObject({ level: 'may-change', amountEur: '1500', effects: [{ deltaEur: '1500' }] });
  });

  it('is without effect where counting it changes no tax either', () => {
    expect(exchanges(run(2000)).map((i) => i.impact.level)).toEqual(['none', 'none', 'none']);
  });

  it('nobody can say without the prices of that money, and the prices are asked for', () => {
    // paid in as dollars: what they were worth that day is their cost
    const input = { transactions: [tx(day[0]!, 'Kraken', 'non-taxable-in', { in: '10000 USD' }), tx(day[1]!, 'Kraken', 'trade', { out: '10000 USD', in: '9500 EUR' })], settings: { trackForeignFiat: false } };
    expect(exchanges(calculate({ ...input, prices: usd })).map((i) => [i.impact.level, i.impact.amountEur])).toEqual([['may-change', '1500']]);
    expect(exchanges(calculate({ ...input, prices: EMPTY_PRICE_BOOK })).map((i) => i.impact.level)).toEqual(['unknown']);
    expect(collectPriceRequests(input).map((r) => r.asset)).toContain('USD');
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
