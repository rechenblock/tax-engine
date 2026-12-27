import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';
import { confirmKey } from '../../src/types.js';

/**
 * What is missing between a withdrawal and its deposit counts as the network fee, a sale of those coins. More than 1 %
 * and more than 10 € is no usual fee: it may be a payment, a third wallet, a theft or two rows that do not belong
 * together. A sale is a transfer to somebody else in return for something (BMF 06.03.2025 Rz. 54), and nothing shows one:
 * these coins are not sold until the user says that they were the fee, and are asked about (Rz. 90).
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

  it('9 % of it are no usual network fee: not sold and asked about; as the fee they would bring 0.9 × (2,000 − 1,000) = 900 €', () => {
    const r = calculate({ transactions, prices: book });
    expect(r.disposals).toEqual([]);
    expect(r.neutralEvents.filter((n) => n.txIds.includes(rows[0]!.id)).map((n) => [n.kind, n.amount, n.lots?.map((l) => l.costEur)])).toEqual([['transfer', '9.1', ['9100']], ['unmatched-withdrawal', '0.9', ['900']]]);
    expect(codes(r)).toEqual(['transfer-loss']);
    const issue = r.issues[0]!;
    expect(issue).toMatchObject({ severity: 'warning', txIds: rows.map((t) => t.id), wallet: 'A', asset: 'ETH', amount: '0.9' });
    expect(issue.impact.effects).toMatchObject([{ year: 2024, pot: 'private-sales', basis: 'possibility', deltaEur: '900' }]);
    expect(r.ranges[0]!.pots).toMatchObject([{ pot: 'private-sales', lowEur: '0', highEur: '900' }]);
    expect(textOf(issue.explanation)).toContain('0.9 ETH (€1,800.00, 9 %) did not arrive in “B”');
    expect(holdings(r, 'B', 'ETH')).toMatchObject({ lots: 9.1, ledger: 9.1, cost: 9100 }); // the link stays
  });

  it('a loss is not deducted either: 0.9 × (2,000 − 3,000) = −900 € only as the fee', () => {
    const r = calculate({ transactions: [...funded('A'), buy('10', '30000'), ...rows], prices: book });
    expect(r.disposals).toEqual([]);
    expect(codes(r)).toEqual(['transfer-loss']);
    expect(r.issues[0]!.impact.effects).toMatchObject([{ deltaEur: '-900' }]);
  });

  it('without a price it is asked about as well: no sale for 0 €, no loss of what the coins cost', () => {
    const r = calculate({ transactions, prices: prices([]) });
    expect([r.disposals, codes(r)]).toEqual([[], ['transfer-loss']]);
    expect(textOf(r.issues[0]!.explanation)).toContain('0.9 ETH (9 %) did not arrive in “B”');
    expect(r.issues[0]!.impact.level).toBe('unknown');
  });

  it('linked by hand it is the same question', () => {
    const r = calculate({ transactions, prices: book, overrides: { manualTransferLinks: [{ withdrawalId: rows[0]!.id, depositId: rows[1]!.id }] } });
    expect([r.disposals, codes(r)]).toEqual([[], ['transfer-loss']]);
  });

  it('where fees in coins are no sale (setting), the answer changes nothing', () => {
    const r = calculate({ transactions, prices: book, settings: { cryptoFeeTreatment: 'neutral' } });
    expect([r.disposals, codes(r), r.issues[0]!.impact.effects]).toEqual([[], ['transfer-loss'], []]);
  });

  it('somewhere else or lost: no sale, no question, and the coins say so', () => {
    const r = calculate({ transactions, prices: book, overrides: { confirmed: { [confirmKey(rows[0]!.id, 'transfer-rest')]: true } } });
    expect([r.disposals, r.issues]).toEqual([[], []]);
    expect(textOf(r.neutralEvents.find((n) => n.kind === 'unmatched-withdrawal')!.explanation)).toContain('You confirmed: what did not arrive was no fee');
    expect(holdings(r, 'B', 'ETH')).toMatchObject({ lots: 9.1, ledger: 9.1, cost: 9100 });
  });

  it('confirmed as the fee: a sale, no question, and the sale says so', () => {
    const r = calculate({ transactions, prices: book, overrides: { confirmed: { [confirmKey(rows[0]!.id, 'transfer-loss')]: true } } });
    expect(r.disposals.map((x) => x.taxableGainEur)).toEqual(['900']);
    expect(r.issues).toEqual([]);
    expect(textOf(r.disposals[0]!.explanation)).toContain('You confirmed: the difference was the fee of this transfer.');
  });

  it('both limits must be passed: more than 1 % and more than 10 €; below them it is the fee', () => {
    const lost = (sent: string, received: string) => {
      const r = calculate({ transactions: [...funded('A'), buy('10', '10000'), ...move(sent, received)], prices: book });
      return [codes(r), r.disposals.map((x) => x.kind)];
    };
    expect(lost('10', '9.9')).toEqual([[], ['fee']]); // 200 €, exactly 1 %
    expect(lost('10', '9.89')).toEqual([['transfer-loss'], []]); // 220 €, 1.1 %
    expect(lost('0.05', '0.045')).toEqual([[], ['fee']]); // 10 %, exactly 10 €
    expect(lost('0.06', '0.0549')).toEqual([['transfer-loss'], []]); // 8.5 %, 10.20 €
  });
});
