import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';
import { confirmKey } from '../../src/types.js';

/**
 * What is missing between a withdrawal and its deposit counts as the network fee, a sale of those coins. More than 1 %
 * and more than 10 € is no usual fee: it may be a payment, a third wallet, a theft or two rows that do not belong
 * together, so the assumption is asked about (BMF 06.03.2025 Rz. 90: assumptions are marked and reasoned).
 */
const at = (asset: string, date: string, eur: string) => ({ asset, date, eur });
const book = prices([at('ETH', '2024-02-01T10:00:00Z', '2000')]);
const buy = (amount: string, eur: string) => tx('2024-01-10', 'A', 'trade', { out: `${eur} EUR`, in: `${amount} ETH` });
const move = (sent: string, received: string) => [
  tx('2024-02-01T10:00:00Z', 'A', 'withdrawal', { out: `${sent} ETH` }),
  tx('2024-02-01T11:00:00Z', 'B', 'deposit', { in: `${received} ETH` }),
];
const codes = (r: ReturnType<typeof calculate>) => r.issues.map((i) => i.code);

describe('what is missing between a withdrawal and its deposit', () => {
  const rows = move('10', '9.1');
  const transactions = [...funded('A'), buy('10', '10000'), ...rows];

  it('9 % of it are no usual network fee: 0.9 × (2,000 − 1,000) = 900 € rest on an assumption and are asked about', () => {
    const r = calculate({ transactions, prices: book });
    expect(r.disposals.map((x) => [x.kind, x.amount, x.taxableGainEur])).toEqual([['fee', '0.9', '900']]);
    expect(codes(r)).toEqual(['transfer-loss']);
    const issue = r.issues[0]!;
    expect(issue).toMatchObject({ severity: 'warning', txIds: rows.map((t) => t.id), wallet: 'A', asset: 'ETH', amount: '0.9' });
    expect(issue.impact.effects).toMatchObject([{ year: 2024, pot: 'private-sales', basis: 'assumption', deltaEur: '-900' }]);
    expect(r.ranges[0]!.pots).toMatchObject([{ pot: 'private-sales', lowEur: '0', highEur: '900' }]);
    expect(textOf(issue.explanation)).toContain('0.9 ETH (€1,800.00, 9 %) did not arrive in “B”');
    expect(holdings(r, 'B', 'ETH')).toMatchObject({ lots: 9.1, ledger: 9.1, cost: 9100 }); // the link stays
  });

  it('a loss is asked about too', () => {
    const r = calculate({ transactions: [...funded('A'), buy('10', '30000'), ...rows], prices: book });
    expect(r.disposals.map((x) => x.taxableGainEur)).toEqual(['-900']);
    expect(codes(r)).toEqual(['transfer-loss']);
  });

  it('confirmed as the fee: the same figures, no question, and the sale says so', () => {
    const r = calculate({ transactions, prices: book, overrides: { confirmed: { [confirmKey(rows[0]!.id, 'transfer-loss')]: true } } });
    expect(r.disposals.map((x) => x.taxableGainEur)).toEqual(['900']);
    expect(r.issues).toEqual([]);
    expect(textOf(r.disposals[0]!.explanation)).toContain('You confirmed: the difference was the fee of this transfer.');
  });

  it('both limits must be passed: more than 1 % and more than 10 €', () => {
    const lost = (sent: string, received: string) => codes(calculate({ transactions: [...funded('A'), buy('10', '10000'), ...move(sent, received)], prices: book }));
    expect(lost('10', '9.9')).toEqual([]); // 200 €, exactly 1 %
    expect(lost('10', '9.89')).toEqual(['transfer-loss']); // 220 €, 1.1 %
    expect(lost('0.05', '0.045')).toEqual([]); // 10 %, exactly 10 €
    expect(lost('0.06', '0.0549')).toEqual(['transfer-loss']); // 8.5 %, 10.20 €
  });
});
