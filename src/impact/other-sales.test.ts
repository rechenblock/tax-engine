import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { combineImpacts } from './issue-impact.js';
import { funded, prices, tx } from '../../test/helpers.js';
import type { EngineResult, Issue, IssueCode, UserOverrides } from '../types.js';
import type { Transaction } from '../model/index.js';

/*
 * "No tax amount depends on it" holds for every sale, not only for that of the coins asked about: the oldest coins of a wallet are
 * sold first, and another answer gives them another place there. What a question says is compared with what its answer really gives.
 */

const coin = (asset: string) => (date: string, eur: string) => ({ asset, date, eur });
const btc = coin('BTC');
const book = prices([
  btc('2024-01-10', '30000'), btc('2024-02-01', '34000'), btc('2024-02-03', '35000'), btc('2024-03-01', '40000'), btc('2024-03-02', '40000'), btc('2024-06-01', '50000'), btc('2024-07-01', '52000'),
]);
const calc = (transactions: Transaction[], overrides: UserOverrides = {}, p = book) => calculate({ transactions, prices: p, overrides });
const rated = (r: EngineResult, code: IssueCode) => r.issues.find((i) => i.code === code)!;
const sales = (r: EngineResult, year = 2024) => Number(r.years.find((y) => y.year === year)?.privateSales.netEur ?? 0);
const keys = (i: Pick<Issue, 'impact'>) => i.impact.explanation.map((s) => s.message.key);
const effect = (i: Pick<Issue, 'impact'>) => i.impact.effects.map((e) => [e.year, e.pot, Number(e.deltaEur), e.level]);

describe('a gift that is still there', () => {
  const own = tx('2024-01-10', 'Ledger', 'trade', { out: '3000 EUR', in: '0.1 BTC' });
  const gift = tx('2024-03-01', 'Ledger', 'gift-in', { in: '0.1 BTC' });
  const sold = (wallet = 'Ledger') => tx('2024-06-01', wallet, 'trade', { out: '0.1 BTC', in: '5000 EUR' });
  const bought = (acquiredDate: string, costEur: string): UserOverrides => ({ giftOrigins: { [gift.id]: [{ amount: '0.1', acquiredDate, costEur }] } });

  it('may have been bought before the user’s own coins: then it is what was sold, and tax-free', () => {
    const rows = [own, gift, sold()];
    const r = calc(rows);
    const asked = rated(r, 'gift-received');
    expect(effect(asked)).toEqual([[2024, 'private-sales', -2000, 'may-change']]);
    expect(asked.impact.level).toBe('may-change');
    expect(keys(asked)).toContain('impact.olderFirst');
    expect(sales(calc(rows, bought('2019-05-01', '400'))) - sales(r)).toBe(-2000);
  });

  it('also in the wallet it was moved to', () => {
    const moved = [tx('2024-03-02T10:00:00Z', 'Ledger', 'withdrawal', { out: '0.2 BTC' }), tx('2024-03-02T10:20:00Z', 'Kraken', 'deposit', { in: '0.2 BTC' })];
    const rows = [own, gift, ...moved, sold('Kraken')];
    expect(effect(rated(calc(rows), 'gift-received'))).toEqual([[2024, 'private-sales', -2000, 'may-change']]);
    expect(sales(calc(rows, bought('2019-05-01', '400')))).toBe(0);
  });

  it('changes nothing where nothing else was sold after it came', () => {
    const before = tx('2024-02-01', 'Ledger', 'trade', { out: '0.05 BTC', in: '4000 EUR' });
    expect(rated(calc([own, before, gift]), 'gift-received').impact).toMatchObject({ level: 'none', effects: [] });
    // another wallet has a queue of its own
    const elsewhere = [tx('2024-01-10', 'Kraken', 'trade', { out: '3000 EUR', in: '0.1 BTC' }), gift, sold('Kraken')];
    expect(rated(calc(elsewhere), 'gift-received').impact).toMatchObject({ level: 'none', effects: [] });
    expect(sales(calc(elsewhere, bought('2019-05-01', '400')))).toBe(sales(calc(elsewhere)));
  });
});

describe('coins that left and came back, if they were others', () => {
  const own = [tx('2022-05-01', 'Kraken', 'trade', { out: '2000 EUR', in: '0.1 BTC' }), tx('2024-01-10', 'Kraken', 'trade', { out: '3000 EUR', in: '0.1 BTC' })];
  const [left, back] = [tx('2024-02-01', 'Kraken', 'withdrawal', { out: '0.1 BTC' }), tx('2024-02-03', 'Kraken', 'deposit', { in: '0.1 BTC' })];
  const others: UserOverrides = { rejectedTransferLinks: [{ withdrawalId: left.id, depositId: back.id }] };

  it('the next sale takes younger ones: the question says by how much', () => {
    const rows = [...own, left, back, tx('2024-06-01', 'Kraken', 'trade', { out: '0.1 BTC', in: '5000 EUR' })];
    const r = calc(rows);
    const asked = rated(r, 'came-back');
    const now = calc(rows, others);
    expect([sales(r), sales(now)]).toEqual([0, 2000]);
    expect(asked.impact.level).toBe('may-change');
    expect(effect(asked)).toContainEqual([2024, 'private-sales', 2000, 'may-change']);
  });

  it('nothing sold since: each end is a question of its own, and an income there may count', () => {
    const asked = rated(calc([...own, left, back]), 'came-back');
    expect(effect(asked)).toContainEqual([2024, 'other-income', 3500, 'may-change']);
    expect(keys(asked)).toContain('impact.asTwo');
  });
});

describe('more sold than there was, below the exemption limit', () => {
  it('as an older purchase the missing coins would have gone first, and other sales with them', () => {
    // 0.02 BTC left for a wallet although only 0.01 BTC were there, and its sale takes what is known
    const rows = [
      tx('2024-01-10', 'Kraken', 'trade', { out: '3000 EUR', in: '0.1 BTC' }),
      tx('2024-02-01', 'Kraken', 'trade', { out: '0.09 BTC', in: '4500 EUR' }),
      tx('2024-03-01', 'Kraken', 'gift-out', { out: '0.05 BTC' }),
    ];
    const r = calc(rows);
    const asked = rated(r, 'missing-history');
    expect(asked).toMatchObject({ amount: '0.04' });
    expect(asked.impact.level).toBe('may-change');
    const older = tx('2019-05-01', 'Kraken', 'trade', { out: '200 EUR', in: '0.04 BTC' });
    const change = sales(calc([older, ...rows])) - sales(r);
    expect(change).toBe(-800);
    expect(effect(asked)).toContainEqual([2024, 'private-sales', change, 'may-change']);
  });
});

describe('money below zero', () => {
  it('dollars: what the missing ones had cost is not known, so no answer is without effect', () => {
    const usd = prices([{ asset: 'USD', date: '2024-02-01', eur: '0.92' }, { asset: 'USD', date: '2024-03-01', eur: '0.93' }, btc('2024-02-01', '34000')]);
    const r = calc([tx('2024-02-01', 'Kraken', 'trade', { out: '3400 USD', in: '0.1 BTC' })], {}, usd);
    const asked = r.issues.filter((i) => i.asset === 'USD');
    expect(asked.map((i) => i.impact.level)).not.toContain('none');
  });

  it('euros: a payment in changes nothing, a sale of coins would, and the question says so', () => {
    const r = calc([tx('2024-02-01', 'Kraken', 'trade', { out: '3400 EUR', in: '0.1 BTC' })]);
    const asked = rated(r, 'negative-fiat-balance');
    expect([asked.impact.level, keys(asked)]).toEqual(['none', ['impact.missingMoneyIn']]);
  });
});

describe('a withdrawal without a counterpart whose sale at the market would change nothing', () => {
  it('says on what this rests: another price, or a loss, gives another result', () => {
    const r = calc([...funded('Kraken'), tx('2024-02-01', 'Kraken', 'trade', { out: '3400 EUR', in: '0.1 BTC' }), tx('2024-03-01', 'Kraken', 'withdrawal', { out: '0.1 BTC' })]);
    const asked = rated(r, 'unmatched-withdrawal');
    expect([asked.impact.level, keys(asked)]).toEqual(['none', expect.arrayContaining(['impact.otherSalePrice'])]);
  });

  it('coins held longer than a year are tax-free at any price', () => {
    const r = calc([...funded('Kraken'), tx('2022-02-01', 'Kraken', 'trade', { out: '3400 EUR', in: '0.1 BTC' }), tx('2024-03-01', 'Kraken', 'withdrawal', { out: '0.1 BTC' })]);
    expect(keys(rated(r, 'unmatched-withdrawal'))).toEqual(['impact.possibleSaleTaxFree']);
  });
});

describe('several questions as one', () => {
  const gain = (id: string, deltaEur: string): Pick<Issue, 'impact'> => ({ impact: { level: 'may-change', effects: [{ year: 2024, pot: 'private-sales', basis: 'possibility', deltaEur, level: 'may-change', taxableBeforeEur: '0', taxableAfterEur: deltaEur, explanation: [] }], explanation: [] } });
  const nobodyKnows: Pick<Issue, 'impact'> = { impact: { level: 'unknown', amountEur: '2000', effects: [], explanation: [] } };
  const harmless: Pick<Issue, 'impact'> = { impact: { level: 'none', amountEur: '10', effects: [], explanation: [] } };
  const result = calc([]);

  it('one whose amount nobody knows does not vanish among those without effect', () => {
    expect(combineImpacts([harmless, nobodyKnows, harmless], result)).toMatchObject({ level: 'unknown', amountEur: '2000' });
    expect(combineImpacts([harmless, harmless], result)).toMatchObject({ level: 'none', amountEur: '20' });
  });

  it('two whose amounts cancel each other out still may change something, each alone', () => {
    expect(combineImpacts([gain('a', '1500'), gain('b', '-1500')], result)).toMatchObject({ level: 'may-change', effects: [] });
  });
});
