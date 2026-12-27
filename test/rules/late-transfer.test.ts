import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { traceFunds } from '../../src/funds/trace.js';
import type { UserOverrides } from '../../src/types.js';
import { funded, prices, textOf, tx } from '../helpers.js';

/**
 * Coins that arrive in another own wallet later than two hours after they left, up to 48 hours: the same coins if at least 99 %
 * arrived and nothing else fits. Nobody gave or got them on the way (BMF 06.03.2025 Rz. 32, 54), so they keep date and cost.
 */
const book = prices([
  { asset: 'BTC', date: '2024-02-01T10:00:00Z', eur: '40000' },
  { asset: 'BTC', date: '2024-02-02T16:00:00Z', eur: '41000' },
]);
const bought = [...funded('Exchange'), tx('2022-05-01', 'Exchange', 'trade', { out: '30000 EUR', in: '1 BTC' })];
const left = tx('2024-02-01T10:00:00Z', 'Exchange', 'withdrawal', { out: '1 BTC' });
const arrived = tx('2024-02-02T16:00:00Z', 'Ledger', 'deposit', { in: '0.9995 BTC' });
const calc = (rows: ReturnType<typeof tx>[], overrides: UserOverrides = {}) => calculate({ transactions: [...bought, ...rows], prices: book, overrides });

describe('coins that arrive in another own wallet a day later', () => {
  const sold = tx('2024-03-01T10:00:00Z', 'Ledger', 'trade', { out: '0.9995 BTC', in: '50000 EUR' });

  it('keep their purchase date and cost, and the transfer says what it rests on', () => {
    const r = calc([left, arrived, sold]);
    expect(r.issues).toEqual([]);
    // 0.0005 BTC to the network: 20 − 15 €; the sale: 50,000 − 29,985 €
    expect(r.disposals.map((d) => [d.kind, d.gainEur, d.taxableGainEur])).toEqual([['fee', '5', '0'], ['sale', '20015', '0']]);
    const move = r.neutralEvents.find((n) => n.kind === 'transfer')!;
    expect(textOf(move.explanation)).toContain('The coins arrived 30 hours after they had left. Assumed to be the same');
    expect(move.explanation.find((s) => s.message.key === 'transfer.late')!.kind).toBe('assumption');
  });

  it('are other coins if the user says so: bought at the market on arrival', () => {
    const r = calc([left, arrived, sold], { rejectedTransferLinks: [{ withdrawalId: left.id, depositId: arrived.id }] });
    // 50,000 − 0.9995 × 41,000
    expect(r.disposals.map((d) => d.taxableGainEur)).toEqual(['9020.5']);
    expect(r.issues.map((i) => i.code).sort()).toEqual(['unmatched-deposit', 'unmatched-withdrawal']);
  });

  it('are in neither wallet on the way: what is sold there meanwhile are other coins', () => {
    const own = tx('2024-01-15T10:00:00Z', 'Ledger', 'trade', { out: '4000 EUR', in: '0.1 BTC' });
    const meanwhile = tx('2024-02-02T10:00:00Z', 'Ledger', 'trade', { out: '0.1 BTC', in: '4100 EUR' });
    const r = calc([...funded('Ledger'), own, left, meanwhile, arrived]);
    const sale = r.disposals.find((d) => d.txId === meanwhile.id)!;
    expect(sale.matches.map((m) => [m.acquiredDate, m.gainEur])).toEqual([['2024-01-15', '100']]);
  });

  it('the source of funds follows them to their purchase', () => {
    const paid = tx('2024-04-01T10:00:00Z', 'Ledger', 'withdrawal', { out: '0.9995 BTC' });
    const transactions = [...bought, left, arrived, paid];
    const result = calculate({ transactions, prices: book });
    const trace = traceFunds({ result, transactions, prices: book }, { kind: 'transaction', txId: paid.id });
    if (trace.status !== 'ok') throw new Error(trace.status);
    expect(trace.nodes.some((n) => n.kind === 'crypto-deposit')).toBe(false);
    expect(trace.nodes.some((n) => n.txIds.includes(left.id))).toBe(true);
  });
});
