import type { Transaction } from '../../src/model/index.js';
import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';
import { confirmKey, type UserOverrides } from '../../src/types.js';

/**
 * Coins of one wallet in several protocols. A yield is received when the protocol pays it (§ 11 Abs. 1, § 22 Nr. 3 EStG):
 * with all protocols in one pot it would count only when the last of them has paid back.
 */
const inside = (t: Transaction, protocol: string): Transaction => ({ ...t, protocol });
const buy = [...funded('MM'), tx('2022-01-01', 'MM', 'trade', { out: '6000 EUR', in: '2 ETH' })];
const [inX, inY] = [tx('2023-02-01', 'MM', 'defi-deposit', { out: '1 ETH' }), tx('2023-02-02', 'MM', 'defi-deposit', { out: '1 ETH' })];
const [fromX, fromY] = [tx('2023-12-01', 'MM', 'defi-withdrawal', { in: '1.1 ETH' }), tx('2024-12-01', 'MM', 'defi-withdrawal', { in: '1 ETH' })];
const book = prices([{ asset: 'ETH', date: '2023-12-01', eur: '2000' }, { asset: 'ETH', date: '2024-12-01', eur: '3000' }]);
const incomes = (r: ReturnType<typeof calculate>) => r.incomes.map((i) => [i.taxYear, i.valueEur]);
const codes = (r: ReturnType<typeof calculate>) => r.issues.map((i) => i.code);

describe('two protocols the data name', () => {
  it('the yield of the first belongs to 2023: 0.1 × 2,000 = 200 €, nothing in 2024', () => {
    const r = calculate({ transactions: [...buy, inside(inX, 'X'), inside(inY, 'Y'), inside(fromX, 'X'), inside(fromY, 'Y')], prices: book });
    expect(incomes(r)).toEqual([[2023, '200']]);
    expect(codes(r)).toEqual([]);
  });

  it('each has a place of its own; a contract is shown by a short address, however it is written', () => {
    const [a, b] = ['0x00000000000000000000000000000000000000aA', '0x00000000000000000000000000000000000000Bb'];
    const r = calculate({ transactions: [...buy, inside(inX, a), inside(inY, b), inside(tx('2023-12-01', 'MM', 'defi-withdrawal', { in: '1 ETH' }), a.toLowerCase())], prices: book });
    expect(holdings(r, 'MM · DeFi: 0x0000…00aA', 'ETH')).toMatchObject({ lots: 0, ledger: 0 });
    expect(holdings(r, 'MM · DeFi: 0x0000…00Bb', 'ETH')).toMatchObject({ lots: 1, ledger: 1, cost: 3000 });
  });

  it('two contracts whose short addresses look the same stay apart', () => {
    const [a, b] = ['0x0000111111111111111111111111111111110000', '0x0000222222222222222222222222222222220000'];
    const r = calculate({ transactions: [...buy, inside(inX, a), inside(inY, b), inside(fromX, a), inside(fromY, b)], prices: book });
    expect(incomes(r)).toEqual([[2023, '200']]);
    expect(new Set(r.neutralEvents.filter((e) => e.kind === 'defi-deposit').map((e) => e.toWallet)).size).toBe(2);
  });

  it('a single address on the other side is the protocol', () => {
    const to = (t: Transaction, address: string): Transaction => ({ ...t, counterparties: [address] });
    const r = calculate({ transactions: [...buy, to(inX, 'poolX'), to(inY, 'poolY'), to(fromX, 'poolX'), to(fromY, 'poolY')], prices: book });
    expect(incomes(r)).toEqual([[2023, '200']]);
  });

  it('a pool exchanges only its own coins', () => {
    const p = prices([{ asset: 'USDC', date: '2024-06-01', eur: '0.92' }]);
    const r = calculate({
      transactions: [
        ...buy,
        tx('2022-01-02', 'MM', 'trade', { out: '2300 EUR', in: '2500 USDC' }),
        inside(inX, 'Lending'),
        inside(tx('2024-02-01', 'MM', 'defi-deposit', { out: '1 ETH' }), 'Pool'),
        inside(tx('2024-02-01', 'MM', 'defi-deposit', { out: '2500 USDC' }), 'Pool'),
        inside(tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '0.8 ETH' }), 'Pool'),
        inside(tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '3100 USDC' }), 'Pool'),
      ],
      prices: p,
    });
    expect(r.disposals).toMatchObject([{ asset: 'ETH', amount: '0.2', wallet: 'MM · DeFi: Pool' }]);
    expect(holdings(r, 'MM · DeFi: Lending', 'ETH')).toMatchObject({ lots: 1, ledger: 1 });
  });
});

describe('where returned coins are looked for', () => {
  it('in deposits without a name, when the protocol of the return is not known there — and the explanation says so', () => {
    const r = calculate({ transactions: [...buy, inX, inside(tx('2023-12-01', 'MM', 'defi-withdrawal', { in: '1 ETH' }), 'X')], prices: book });
    expect(r.incomes).toEqual([]);
    expect(codes(r)).toEqual([]);
    expect(textOf(r.neutralEvents.at(-1)!.explanation)).toContain('The data name “X” for this return, but show no deposit there. Assumption: the coins come from “MM · DeFi”, which still held some.');
  });

  it('in another protocol, when the row names none', () => {
    const r = calculate({ transactions: [...buy, inside(inX, 'X'), tx('2023-12-01', 'MM', 'defi-withdrawal', { in: '1 ETH' })], prices: book });
    expect(codes(r)).toEqual([]);
    expect(textOf(r.neutralEvents.at(-1)!.explanation)).toContain('The data do not name the protocol of this return. Assumption: the coins come from “MM · DeFi: X”, which still held some.');
  });

  it('in both, when far more comes back than the named one ever held (a deposit added by hand)', () => {
    const r = calculate({ transactions: [...buy, inside(tx('2023-02-01', 'MM', 'defi-deposit', { out: '0.1 ETH' }), 'X'), tx('2023-02-02', 'MM', 'defi-deposit', { out: '1.9 ETH' }), inside(tx('2023-12-01', 'MM', 'defi-withdrawal', { in: '2 ETH' }), 'X')], prices: book });
    expect(r.incomes).toEqual([]);
    expect(codes(r)).toEqual([]);
    expect(holdings(r, 'MM', 'ETH')).toMatchObject({ lots: 2, ledger: 2, cost: 6000 });
  });
});

describe('two deposits whose protocols the data do not name', () => {
  const transactions = [...buy, inX, inY, fromX, fromY];
  const run = (overrides: UserOverrides = {}) => calculate({ transactions, prices: book, overrides });

  it('count as one protocol, and it is asked which deposit came back: up to 200 € of 2023 depend on it', () => {
    const r = run();
    expect(incomes(r)).toEqual([[2024, '300']]);
    const issue = r.issues.find((i) => i.code === 'protocol-mix')!;
    expect(issue).toMatchObject({ severity: 'warning', txIds: [fromX.id], wallet: 'MM', asset: 'ETH', amount: '1.1', deposits: [{ txIds: [inX.id], amount: '1' }, { txIds: [inY.id], amount: '1' }] });
    expect(issue.impact.effects).toMatchObject([{ year: 2023, pot: 'other-income', basis: 'possibility', deltaEur: '200' }]);
    expect(textOf(issue.explanation)).toContain('That is one of them and 0.1 ETH (€200.00) more.');
  });

  it('named by the user: the yield counts in 2023, and the explanation says whose word it is', () => {
    const r = run({ protocols: { [inX.id]: '01.02.2023', [fromX.id]: '01.02.2023' } });
    expect(incomes(r)).toEqual([[2023, '200']]);
    expect(codes(r)).toEqual([]);
    expect(textOf(r.neutralEvents.find((e) => e.txIds[0] === fromX.id)!.explanation)).toContain('You named the protocol: “01.02.2023”.');
  });

  it('confirmed as one protocol: the figures stay, no question', () => {
    const r = run({ confirmed: { [confirmKey(fromX.id, 'protocol-mix')]: true } });
    expect(incomes(r)).toEqual([[2024, '300']]);
    expect(codes(r)).toEqual([]);
    expect(textOf(r.neutralEvents.find((e) => e.txIds[0] === fromX.id)!.explanation)).toContain('You confirmed: all these deposits are in one protocol.');
  });

  it('no question when exactly one of them, a part of one, or all of it comes back', () => {
    for (const back of ['1 ETH', '0.6 ETH', '2 ETH']) {
      const r = calculate({ transactions: [...buy, inX, inY, tx('2023-12-01', 'MM', 'defi-withdrawal', { in: back })], prices: book });
      expect(codes(r)).not.toContain('protocol-mix');
    }
  });

  it('no question about a few euros', () => {
    const r = calculate({ transactions: [...buy, inX, inY, tx('2023-12-01', 'MM', 'defi-withdrawal', { in: '1.004 ETH' })], prices: book });
    expect(codes(r)).not.toContain('protocol-mix');
  });

  it('a pool that kept coins of another deposit is asked about', () => {
    const p = prices([{ asset: 'USDC', date: '2024-06-01', eur: '0.92' }]);
    const pool = [tx('2024-02-01', 'MM', 'defi-deposit', { out: '1 ETH' }), tx('2024-02-01', 'MM', 'defi-deposit', { out: '2500 USDC' })];
    const back = [tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '0.8 ETH' }), tx('2024-06-01', 'MM', 'defi-withdrawal', { in: '3100 USDC' })];
    const transactions = [...buy, tx('2022-01-02', 'MM', 'trade', { out: '2300 EUR', in: '2500 USDC' }), inX, ...pool, ...back];
    const issue = calculate({ transactions, prices: p }).issues.find((i) => i.code === 'protocol-mix')!;
    expect(issue.impact.level).toBe('unknown');
    expect(issue.deposits!.map((o) => o.txIds)).toEqual([[inX.id], pool.map((t) => t.id)]);
    const named = calculate({ transactions, prices: p, overrides: { protocols: Object.fromEntries([...issue.deposits![1]!.txIds, ...issue.txIds].map((id) => [id, '01.02.2024'])) } });
    expect(named.disposals).toMatchObject([{ asset: 'ETH', amount: '0.2' }]);
    expect(codes(named)).toEqual([]);
  });
});

describe('less comes back from a protocol than went in', () => {
  const back = tx('2024-02-01', 'MM', 'defi-withdrawal', { in: '0.9 ETH' });
  const run = (overrides: UserOverrides = {}, settings = {}) => calculate({ transactions: [...buy, inX, back], prices: prices([]), overrides, settings });

  it('the rest does not stay "held" in the protocol for ever without a word', () => {
    const issue = run().issues.find((i) => i.code === 'protocol-rest')!;
    expect(issue).toMatchObject({ severity: 'info', txIds: [back.id], asset: 'ETH', amount: '0.1', impact: { level: 'none' } });
    expect(textOf(issue.explanation)).toContain('At most 1 ETH had been in “MM · DeFi”. After the last return on 2024-02-01, 0.1 ETH is still open there (bought for €300.00)');
  });

  it('still there: it stays among the holdings, no question', () => {
    const r = run({ confirmed: { [confirmKey(back.id, 'protocol-rest')]: true } });
    expect(codes(r)).toEqual([]);
    expect(holdings(r, 'MM · DeFi', 'ETH')).toMatchObject({ lots: 0.1, ledger: 0.1, cost: 300 });
    expect(textOf(r.neutralEvents.at(-1)!.explanation)).toContain('You confirmed: the rest is still in the protocol.');
  });

  it('gone: it leaves the holdings as lost, without a loss that can be deducted', () => {
    const r = run({ confirmed: { [confirmKey(back.id, 'protocol-gone')]: true } });
    expect(codes(r)).not.toContain('protocol-rest');
    expect(holdings(r, 'MM · DeFi', 'ETH')).toEqual({ lots: 0, ledger: 0, cost: 0 });
    expect(r.disposals).toEqual([]);
    expect(r.neutralEvents.at(-1)).toMatchObject({ kind: 'lost', wallet: 'MM · DeFi', amount: '0.1' });
  });

  it('gone, under the other view of lost coins: a disposal for 0 €', () => {
    const r = run({ confirmed: { [confirmKey(back.id, 'protocol-gone')]: true } }, { lostCoins: 'loss' });
    expect(r.disposals).toMatchObject([{ kind: 'lost', amount: '0.1', proceedsEur: '0', costEur: '300' }]);
    expect(holdings(r, 'MM · DeFi', 'ETH')).toEqual({ lots: 0, ledger: 0, cost: 0 });
  });

  it('no question while most of the deposit is still there, nor about a few euros', () => {
    for (const amount of ['0.4 ETH', '0.998 ETH']) {
      const r = calculate({ transactions: [...buy, inX, tx('2024-02-01', 'MM', 'defi-withdrawal', { in: amount })], prices: prices([]) });
      expect(codes(r)).toEqual([]);
    }
  });
});

describe('a wallet the user called like a protocol place', () => {
  it('does not mix with the place of the other wallet', () => {
    const own = [...funded('MM · DeFi'), tx('2022-01-01', 'MM · DeFi', 'trade', { out: '1000 EUR', in: '1 ETH' })];
    const r = calculate({ transactions: [...buy, ...own, inX], prices: prices([]) });
    expect(holdings(r, 'MM · DeFi', 'ETH')).toMatchObject({ lots: 1, ledger: 1, cost: 1000 });
    expect(holdings(r, 'MM · DeFi (2)', 'ETH')).toMatchObject({ lots: 1, ledger: 1, cost: 3000 });
  });
});
