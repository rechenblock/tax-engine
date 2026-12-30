import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { funded, prices, tx } from '../helpers.js';
import { confirmKey, type ConfirmedAssumption, type EngineResult, type EngineSettings, type UserOverrides } from '../../src/types.js';

/**
 * A question whose assumption is right has an answer that says so (`UserOverrides.confirmed`): it is asked no more, no
 * figure changes, and the record it is about says who said it. The next transaction of the kind is asked about again.
 */

const p = prices([
  { asset: 'ETH', date: '2024-02-01', eur: '2100' },
  { asset: 'ETH', date: '2024-02-10', eur: '2300' },
  { asset: 'ETH', date: '2024-03-01', eur: '2000' },
  { asset: 'ETH', date: '2024-06-01', eur: '3500' },
  { asset: 'USDC', date: '2024-03-01', eur: '1' },
  { asset: 'USDC', date: '2024-04-01', eur: '1' },
  { asset: 'BCH', date: '2024-03-01', eur: '300' },
  { asset: 'BTC', date: '2024-05-02', eur: '55000' },
]);
const said = (what: ConfirmedAssumption, ...txs: Transaction[]): UserOverrides => ({ confirmed: Object.fromEntries(txs.map((t) => [confirmKey(t.id, what), true as const])) });
/** Everything calculated, without the questions and the explanations. */
const figures = (r: EngineResult) =>
  JSON.stringify([r.years.map((y) => ({ ...y, issueIds: [] })), r.disposals, r.incomes, r.capitalIncome, r.neutralEvents, r.openLots, r.ledger], (key, value: unknown) => (key === 'explanation' ? undefined : value));
const recordsOf = (r: EngineResult, t: Transaction) =>
  [...r.disposals.filter((d) => d.txId === t.id), ...r.capitalIncome.filter((c) => c.txId === t.id), ...r.neutralEvents.filter((n) => n.txIds.includes(t.id))];
/** The records of a transaction that say the user confirmed it. */
const saying = (r: EngineResult, t: Transaction, what: ConfirmedAssumption) =>
  recordsOf(r, t).filter((x) => x.explanation.some((s) => s.message.key === 'issue.confirmed' && (s.message.params as { what: string }).what === what));

interface Case {
  what: ConfirmedAssumption;
  history: Transaction[];
  about: Transaction[];
  /** One more of the kind. */
  another: Transaction;
  /** Nothing is calculated for it, so there is nothing that could explain itself. */
  outside?: true;
  settings?: Partial<EngineSettings>;
}

const eth = tx('2023-03-02', 'Nexo', 'trade', { out: '4000 EUR', in: '4 ETH' });
const recent = tx('2024-01-02', 'Lender', 'trade', { out: '3000 EUR', in: '2 ETH' });
const forced = tx('2024-02-10', 'Lender', 'liquidation', { out: '1 ETH', in: '2300 EUR' });
const borrowed = tx('2024-02-01', 'Nexo', 'loan-received', { in: '1 ETH' });
const repaid = tx('2024-02-10', 'Nexo', 'loan-repaid', { out: '1 ETH' });
const poolCoins = tx('2024-01-12', 'Wallet', 'trade', { out: '1500 EUR', in: '1 ETH' });
const joined = tx('2024-02-01', 'Wallet', 'liquidity-pool', { out: '1 ETH', in: '1 LPT' });
const left = tx('2024-06-01', 'Wallet', 'liquidity-pool', { out: '1 LPT', in: '1 ETH' });
const won = tx('2024-03-01', 'Market', 'prediction-profit', { in: '200 USDC' });
const lost = tx('2024-04-01', 'Market', 'prediction-loss', { out: '50 USDC' });
const forked = tx('2024-03-01', 'Ledger', 'hard-fork', { in: '1 BCH' });
const interest = tx('2024-03-01', 'Kraken', 'interest', { in: '100 EUR' });
const exchanged = tx('2024-03-01', 'Kraken', 'trade', { out: '100 USD', in: '92 EUR' });
const bought = tx('2024-01-02', 'Bitvavo', 'trade', { out: '3000 EUR', in: '2 ETH' });
const sent = tx('2024-02-10', 'Bitvavo', 'withdrawal', { out: '1 ETH' });
const large = tx('2024-05-02', 'Kraken', 'trade', { out: '13000 EUR', in: '0.23636 BTC' });

const CASES: Case[] = [
  { what: 'unmatched-withdrawal', history: [bought, sent], about: [sent], another: tx('2024-03-01', 'Bitvavo', 'withdrawal', { out: '0.5 ETH' }) },
  { what: 'forced-liquidation', history: [recent, forced], about: [forced], another: tx('2024-03-01', 'Lender', 'liquidation', { out: '0.5 ETH', in: '1000 EUR' }) },
  { what: 'loan-view', history: [eth, borrowed, repaid], about: [borrowed, repaid], another: tx('2024-03-01', 'Nexo', 'loan-received', { in: '1 ETH' }) },
  { what: 'pool-view', history: [poolCoins, joined, left], about: [joined, left], another: tx('2024-06-01', 'Wallet', 'liquidity-pool', { out: '1 ETH', in: '1 LPT' }) },
  { what: 'prediction-market', history: [won, lost], about: [won, lost], another: tx('2024-04-01', 'Market', 'prediction-profit', { in: '10 USDC' }) },
  { what: 'hard-fork-simplified', history: [forked], about: [forked], another: tx('2024-03-01', 'Trezor', 'hard-fork', { in: '2 BCH' }) },
  { what: 'money-interest', history: [interest], about: [interest], another: tx('2024-04-01', 'Kraken', 'interest', { in: '50 EUR' }), outside: true },
  { what: 'foreign-currency', history: [tx('2024-02-01', 'Kraken', 'non-taxable-in', { in: '500 USD' }), exchanged], about: [exchanged], another: tx('2024-04-01', 'Kraken', 'trade', { out: '50 USD', in: '46 EUR' }), outside: true, settings: { trackForeignFiat: false } },
  { what: 'reportable-trade', history: [large], about: [large], another: tx('2024-05-02', 'Kraken', 'trade', { out: '14000 EUR', in: '0.25 BTC' }), outside: true },
];

describe.each(CASES)('$what: the user says that it is right', ({ what, history, about, another, outside, settings = {} }) => {
  const wallets = [...new Set(history.map((t) => t.wallet))];
  const all = [...wallets.flatMap((w) => funded(w)), ...history].sort((a, b) => a.timestamp - b.timestamp);
  const run = (transactions: Transaction[], overrides?: UserOverrides) => calculate({ transactions, prices: p, settings, ...(overrides ? { overrides } : {}) });
  const asked = (r: EngineResult) => r.issues.filter((i) => i.code === what);
  const [before, after] = [run(all), run(all, said(what, ...about))];

  it('is asked about first, and no more afterwards; no other question comes in its place', () => {
    expect(asked(before)).toHaveLength(1);
    expect(asked(before)[0]!.txIds).toEqual(about.map((t) => t.id));
    expect(after.issues.map((i) => i.code)).toEqual(before.issues.filter((i) => i.code !== what).map((i) => i.code));
  });

  it('changes no figure', () => {
    expect(figures(after)).toBe(figures(before));
  });

  it(outside ? 'has no record in the calculation' : 'says on each record who said so', () => {
    for (const t of about) {
      if (outside) expect(recordsOf(after, t).filter((r) => r.explanation.some((s) => s.message.key === 'issue.confirmed'))).toEqual([]);
      else expect(saying(after, t, what).length).toBeGreaterThan(0);
      expect(saying(before, t, what)).toEqual([]);
    }
  });

  it('asks about the next one', () => {
    const more = [...all, another].sort((a, b) => a.timestamp - b.timestamp);
    const [question, ...others] = asked(run(more, said(what, ...about)));
    expect(others).toEqual([]);
    expect(question!.txIds).toContain(another.id);
  });
});

it('positions of a prediction market the user has decided on are left out of the question about the others', () => {
  const r = calculate({ transactions: [...funded('Market'), won, lost], prices: p, overrides: said('prediction-market', won) });
  const [question] = r.issues.filter((i) => i.code === 'prediction-market');
  expect(question).toMatchObject({ txIds: [lost.id], amount: '-50' });
});

it('a liquidation whose proceeds nobody knows is still asked about: the answer is about the sale, not about the amount', () => {
  const unknown = tx('2024-02-10', 'Lender', 'liquidation', { out: '1 ETH' });
  const r = calculate({ transactions: [...funded('Lender'), recent, unknown], prices: p, overrides: said('forced-liquidation', unknown) });
  expect(r.issues.map((i) => [i.code, i.severity])).toEqual([['forced-liquidation', 'warning']]);
});

it('under the other view the answer has nothing to say', () => {
  const transactions = [...funded('Nexo'), eth, borrowed, repaid];
  const r = calculate({ transactions, prices: p, settings: { cryptoLoans: 'market-value' }, overrides: said('loan-view', borrowed, repaid) });
  expect(figures(r)).toBe(figures(calculate({ transactions, prices: p, settings: { cryptoLoans: 'market-value' } })));
  for (const t of [borrowed, repaid]) expect(saying(r, t, 'loan-view')).toEqual([]);
});
