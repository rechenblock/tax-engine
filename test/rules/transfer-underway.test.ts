import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import type { EngineSettings } from '../../src/types.js';
import { funded, prices, textOf, tx } from '../helpers.js';

/*
 * What leaves a wallet is the oldest of what is in it (BMF 06.03.2025 Rz. 61, 62). Coins on their way to it are not in it yet: a sale
 * before they arrive takes the wallet's own coins, however old the coming ones are. Only where the wallet has no others do
 * the coming coins count as arrived: then the clocks of the two records say less than the sale itself.
 */

const PRICES = prices([{ asset: 'BTC', date: '2025-06-01', eur: '42000' }]);
const HASH = `0x${'ab'.repeat(32)}`;
/** 1 BTC bought in 2022 for 20,000 € on A, sent to B at noon, there 90 minutes later. */
const old = tx('2022-01-10', 'A', 'trade', { out: '20000 EUR', in: '1 BTC' });
const sent = tx('2025-06-01T10:00:00Z', 'A', 'withdrawal', { out: '1 BTC' });
const came = tx('2025-06-01T11:30:00Z', 'B', 'deposit', { in: '1 BTC' });
/** 1 BTC bought in 2025 for 40,000 € on B. */
const own = tx('2025-01-02', 'B', 'trade', { out: '40000 EUR', in: '1 BTC' });
const sale = (amount = '1', at = '2025-06-01T10:45:00Z') => tx(at, 'B', 'trade', { out: `${amount} BTC`, in: `${42000 * Number(amount)} EUR` });

function sold(rows: Transaction[], settings: Partial<EngineSettings> = {}) {
  const r = calculate({ transactions: [...funded('A', 'B', 'C'), ...rows], prices: PRICES, settings });
  return {
    r,
    lots: r.disposals.flatMap((d) => d.matches.map((m) => `${m.amount} of ${m.acquiredDate}`)),
    taxable: r.disposals.reduce((s, d) => s + Number(d.taxableGainEur), 0),
    issues: r.issues.map((i) => i.code),
  };
}

describe('a sale while coins are on their way to the wallet', () => {
  it('takes the coins that are there: 42,000 − 40,000 € are taxable, the old coin arrives and stays', () => {
    const { r, ...figures } = sold([old, own, sent, sale(), came]);
    expect(figures).toEqual({ lots: ['1 of 2025-01-02'], taxable: 2000, issues: [] });
    expect(r.openLots.map((l) => [l.wallet, l.acquiredDate, l.remainingAmount])).toEqual([['B', '2022-01-10', '1']]);
  });

  it('nor does the coming coin make the tax too high: 2,000 € and not 12,000 €', () => {
    const cheap = tx('2024-12-20', 'A', 'trade', { out: '30000 EUR', in: '1 BTC' });
    expect(sold([cheap, own, sent, sale(), came])).toMatchObject({ lots: ['1 of 2025-01-02'], taxable: 2000, issues: [] });
  });

  it('takes the coming coins only for what the wallet lacks, and says so', () => {
    const { r, ...figures } = sold([old, tx('2025-01-02', 'B', 'trade', { out: '16000 EUR', in: '0.4 BTC' }), sent, sale(), came]);
    // 0.4 × 42,000 − 16,000 € are taxable
    expect(figures).toEqual({ lots: ['0.4 of 2025-01-02', '0.6 of 2022-01-10'], taxable: 800, issues: [] });
    const step = r.disposals[0]!.explanation.find((s) => s.message.key === 'transfer.stillUnderway')!;
    expect(step.kind).toBe('assumption');
    expect(textOf([step])).toContain('0.6 BTC of them were still on their way: by the records of the transfer they arrived in “B” 45 minutes later.');
  });

  it('a wallet with nothing else sells the coming coins: no purchase is missing', () => {
    expect(sold([old, sent, sale(), came])).toMatchObject({ lots: ['1 of 2022-01-10'], taxable: 0, issues: [] });
  });

  it('the same for one blockchain transaction whose two records are a day apart', () => {
    const [w, d] = [{ ...sent, externalId: HASH }, { ...tx('2025-06-02T16:00:00Z', 'B', 'deposit', { in: '1 BTC' }), externalId: HASH }];
    expect(sold([old, own, w, sale('1', '2025-06-02T10:00:00Z'), d])).toMatchObject({ lots: ['1 of 2025-01-02'], taxable: 2000, issues: [] });
    expect(sold([old, w, sale('1', '2025-06-02T10:00:00Z'), d])).toMatchObject({ lots: ['1 of 2022-01-10'], taxable: 0, issues: [] });
  });

  it('once they have arrived the oldest is first again', () => {
    expect(sold([old, own, sent, came, sale('1', '2025-06-01T11:30:00Z')])).toMatchObject({ lots: ['1 of 2022-01-10'], taxable: 0 });
  });

  it('coins sent on before the others arrive are the wallet’s own, too', () => {
    const on = [tx('2025-06-01T10:45:00Z', 'B', 'withdrawal', { out: '1 BTC' }), tx('2025-06-01T10:50:00Z', 'C', 'deposit', { in: '1 BTC' })];
    const { r } = sold([old, own, sent, ...on, came]);
    expect(r.openLots.map((l) => [l.wallet, l.acquiredDate]).sort()).toEqual([['B', '2022-01-10'], ['C', '2025-01-02']]);
  });

  it('one queue for all wallets knows no way between them', () => {
    expect(sold([old, own, sent, sale(), came], { costBasisScope: 'universal' })).toMatchObject({ lots: ['1 of 2022-01-10'], taxable: 0 });
  });
});
