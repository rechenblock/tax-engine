import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { acceptedQuestion } from '../../src/checks/accepted.js';
import type { EngineResult, IssueCode, UserOverrides } from '../../src/types.js';
import { inputProblems } from '../../src/csv/input-file.js';
import { prices, tx } from '../helpers.js';

/**
 * "Leave it as calculated" (`UserOverrides.accepted`): nobody knows better, or it does not matter. No figure changes, the question
 * stays in the result and says who left it so, but it is open no more. About something else it is open again.
 */

const p = prices([{ asset: 'BTC', date: '2024-03-01', eur: '50000' }, { asset: 'BTC', date: '2024-05-01', eur: '60000' }]);
const run = (transactions: ReturnType<typeof tx>[], overrides: UserOverrides = {}) => calculate({ transactions, prices: p, overrides });
const about = (r: EngineResult, code: IssueCode) => r.issues.filter((i) => i.code === code);
const leaving = (r: EngineResult, code: IssueCode): UserOverrides => ({ accepted: about(r, code).map(acceptedQuestion) });
const figures = (r: EngineResult) => JSON.stringify([r.years.map((y) => ({ ...y, issueIds: [] })), r.disposals, r.incomes, r.openLots, r.ledger]);

const sold = tx('2024-05-01', 'Kraken', 'trade', { out: '0.1 BTC', in: '6000 EUR' });
const bought = tx('2024-01-02', 'Kraken', 'trade', { out: '1500 EUR', in: '0.05 BTC' });
const arrived = tx('2024-03-01', 'Ledger', 'deposit', { in: '0.02 BTC' });

describe('a question left as calculated', () => {
  it.each<[IssueCode, ReturnType<typeof tx>[]]>([
    ['missing-history', [bought, sold]],
    ['unmatched-deposit', [arrived]],
    ['unmatched-withdrawal', [bought, tx('2024-05-01', 'Kraken', 'withdrawal', { out: '0.05 BTC' })]],
    ['missing-price', [tx('2024-03-01', 'Kraken', 'staking', { in: '5 FOO' })]],
    ['gift-received', [tx('2024-03-01', 'Kraken', 'gift-in', { in: '0.01 BTC' }), tx('2024-05-01', 'Kraken', 'trade', { out: '0.01 BTC', in: '600 EUR' })]],
  ])('%s: no figure changes; it stays, says so, and moves no result any more', (code, transactions) => {
    const before = run(transactions);
    const after = run(transactions, leaving(before, code));
    expect(about(before, code).length).toBeGreaterThan(0);
    expect(about(before, code).every((i) => i.accepted === undefined)).toBe(true);
    expect(figures(after)).toBe(figures(before));
    expect(about(after, code).map((i) => i.accepted)).toEqual(about(before, code).map(() => true));
    expect(about(after, code).every((i) => i.explanation.some((s) => s.message.key === 'issue.accepted'))).toBe(true);
    const ids = new Set(about(after, code).map((i) => i.id));
    expect(after.ranges.flatMap((r) => [...r.unrated, ...r.pots.flatMap((x) => x.questions.map((q) => q.issueId))]).filter((id) => ids.has(id))).toEqual([]);
  });

  it('a balance that differs: by the wallet, the coin and the difference', () => {
    const stated = (amount: string): UserOverrides => ({ statedBalances: [{ wallet: 'Kraken', asset: 'BTC', at: Date.parse('2024-12-31T12:00:00Z'), amount, source: 'entered' }] });
    const accepted = leaving(run([bought], stated('0.04')), 'balance-mismatch').accepted!;
    expect(accepted).toEqual([{ code: 'balance-mismatch', txIds: [], wallet: 'Kraken', asset: 'BTC', amount: '0.01' }]);
    expect(about(run([bought], { ...stated('0.04'), accepted }), 'balance-mismatch')[0]!.accepted).toBe(true);
    expect(about(run([bought], { ...stated('0.03'), accepted }), 'balance-mismatch')[0]!.accepted).toBeUndefined();
  });

  it('can stand in the file of the command line, whichever way a balance differs', () => {
    const stated = (amount: string): UserOverrides => ({ statedBalances: [{ wallet: 'Kraken', asset: 'BTC', at: Date.parse('2024-12-31T12:00:00Z'), amount, source: 'entered' }] });
    for (const amount of ['0', '0.04', '0.07']) expect(inputProblems({ overrides: leaving(run([bought], stated(amount)), 'balance-mismatch') }), amount).toEqual([]);
    expect(inputProblems({ overrides: leaving(run([bought, sold, arrived]), 'missing-history') })).toEqual([]);
    expect(inputProblems({ overrides: { accepted: [{ code: 'missing-history' }] } })).toEqual(['overrides.accepted[0].txIds is missing']);
  });

  it('is open again when more is missing than was looked at', () => {
    const overrides = leaving(run([bought, sold]), 'missing-history');
    expect(about(run([bought, sold], overrides), 'missing-history')[0]!.accepted).toBe(true);
    expect(about(run([sold], overrides), 'missing-history')[0]!.accepted).toBeUndefined();
  });

  it('three small withdrawals: the two that are left stay below the limit together, so they have no effect', () => {
    const wallets = ['Kraken', 'Bitvavo', 'Coinbase'];
    const transactions = wallets.flatMap((w) => [tx('2024-01-02', w, 'trade', { out: '400 EUR', in: '0.0133 BTC' }), tx('2024-05-01', w, 'withdrawal', { out: '0.0133 BTC' })]);
    const before = run(transactions);
    expect(about(before, 'unmatched-withdrawal').map((i) => i.impact.level)).toEqual(['may-change', 'may-change', 'may-change']);
    const [first] = about(before, 'unmatched-withdrawal');
    expect(about(run(transactions, { accepted: [acceptedQuestion(first!)] }), 'unmatched-withdrawal').map((i) => i.impact.level)).toEqual(['none', 'none', 'none']);
  });

  it('names nobody’s question: a code or a transaction that is not there changes nothing', () => {
    const before = run([bought, sold]);
    const after = run([bought, sold], { accepted: [{ code: 'missing-history', txIds: ['gone'], asset: 'BTC', amount: '0.05' }] });
    expect(after.issues).toEqual(before.issues);
  });
});
