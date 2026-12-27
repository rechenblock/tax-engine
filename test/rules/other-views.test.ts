import { describe, expect, it } from 'vitest';
import { calculate, calculateOnce } from '../../src/engine.js';
import { collectPriceRequests } from '../../src/price-requests.js';
import { funded, prices, textOf, ts, tx } from '../helpers.js';
import type { EngineResult, EngineSettings } from '../../src/types.js';

/**
 * Loans in coins and liquidity pools are disputed (docs/rules-de.md, "What is asked about loans and pools"): where the
 * other view would noticeably change a year's tax, one question says by how much, from a second calculation.
 */

const at = (asset: string, date: string, eur: string) => ({ asset, date, eur });

/** One own ether of 2023, one borrowed and paid back in kind: as a purchase and a sale the own one would go first. */
const own = tx('2023-03-02', 'Nexo', 'trade', { out: '1500 EUR', in: '1 ETH' });
const borrowed = tx('2024-02-01', 'Nexo', 'loan-received', { in: '1 ETH' });
const repaid = tx('2024-02-10', 'Nexo', 'loan-repaid', { out: '1 ETH' });
const sale = tx('2024-05-02', 'Nexo', 'trade', { out: '1 ETH', in: '3400 EUR' });
const loan = [...funded('Nexo'), own, borrowed, repaid, sale];
const p = prices([at('ETH', '2024-02-01', '2100'), at('ETH', '2024-02-10', '2300')]);

const asked = (r: EngineResult, code: 'loan-view' | 'pool-view') => r.issues.filter((i) => i.code === code);
const sales = (r: EngineResult, year: number) => Number(r.years.find((y) => y.year === year)?.privateSales.totalNetEur ?? 0);

describe('a loan in coins whose other view changes the tax', () => {
  const r = calculate({ transactions: loan, prices: p });
  const other = calculate({ transactions: loan, prices: p, settings: { cryptoLoans: 'market-value' } });

  it('is asked about once, with what the other setting really gives', () => {
    const [q, ...more] = asked(r, 'loan-view');
    expect(more).toEqual([]);
    expect(q).toMatchObject({ severity: 'info', txIds: [borrowed.id, repaid.id], timestamp: repaid.timestamp });
    // 2,300 − 1,500 € for the coin paid back, 3,400 − 2,100 € for the one sold later
    expect(q!.impact).toMatchObject({
      level: 'may-change',
      amountEur: '2100',
      effects: [{ year: 2024, pot: 'private-sales', deltaEur: '2100', basis: 'possibility', taxableBeforeEur: '0', taxableAfterEur: '2100' }],
    });
    expect(sales(other, 2024) - sales(r, 2024)).toBe(2100);
    expect(q!.explanation[0]).toMatchObject({ kind: 'assumption', rule: 'DE.LOAN' });
    expect(textOf(q!.impact.explanation)).toContain('borrowing as a purchase and paying back as a sale');
  });

  it('changes no figure, and the range of the year shows it', () => {
    const plain = calculateOnce({ transactions: loan, prices: p });
    expect([r.disposals, r.incomes, r.openLots]).toEqual([plain.disposals, plain.incomes, plain.openLots]);
    expect(sales(r, 2024)).toBe(0);
    expect(r.years.find((y) => y.year === 2024)!.issueIds).toEqual([asked(r, 'loan-view')[0]!.id]);
    expect(r.ranges).toMatchObject([{ year: 2024, pots: [{ pot: 'private-sales', lowEur: '0', highEur: '2100', taxableHighEur: '2100', changesTax: true }] }]);
  });

  it('is not asked again once the other view is chosen', () => {
    expect(other.issues).toEqual([]);
  });

  it('is asked in the year whose tax changes most, also when the loan is older', () => {
    const later = calculate({ transactions: [...funded('Nexo'), own, borrowed, repaid, tx('2025-01-15', 'Nexo', 'trade', { out: '1 ETH', in: '9000 EUR' })], prices: p });
    const [q] = asked(later, 'loan-view');
    expect(q!.impact.effects.map((e) => [e.year, e.deltaEur])).toEqual([[2024, '800'], [2025, '6900']]);
    expect(q!.timestamp).toBe(repaid.timestamp); // the last of the loan's transactions up to 2025
  });

  it('its prices are among those a calculation asks for', () => {
    const requests = collectPriceRequests({ transactions: loan });
    expect(requests.filter((x) => x.asset === 'ETH').map((x) => x.timestamp)).toEqual([ts('2024-02-01'), ts('2024-02-10')]);
  });
});

describe('no question', () => {
  const codes = (r: EngineResult) => r.issues.map((i) => i.code);

  it('when the other view changes less than 100 € of what is taxable', () => {
    // sold tax-free in both views; the repayment would be a gain of 90 €, far below the exemption limit
    const small = [...funded('Nexo'), tx('2024-01-20', 'Nexo', 'trade', { out: '2210 EUR', in: '1 ETH' }), borrowed, repaid];
    expect(codes(calculate({ transactions: small, prices: p }))).toEqual([]);
    expect(sales(calculate({ transactions: small, prices: p, settings: { cryptoLoans: 'market-value' } }), 2024)).toBe(90);
  });

  it('for a loan in euros, which is the same in both views', () => {
    const euros = [own, tx('2024-02-01', 'Nexo', 'loan-received', { in: '1000 EUR' }), sale, tx('2024-06-01', 'Nexo', 'loan-repaid', { out: '1000 EUR' })];
    expect(codes(calculate({ transactions: [...funded('Nexo'), ...euros], prices: p }))).toEqual([]);
  });

  it('when only the other view needs a price that nobody has: its figures would be wrong', () => {
    const r = calculate({ transactions: loan, prices: prices([at('ETH', '2024-02-01', '2100')]) });
    expect(codes(r)).toEqual([]);
    expect(codes(calculate({ transactions: loan, prices: prices([at('ETH', '2024-02-01', '2100')]), settings: { cryptoLoans: 'market-value' } }))).toContain('missing-price');
  });
});

describe('a liquidity pool whose other view changes the tax', () => {
  const transactions = [
    ...funded('Wallet'),
    tx('2023-01-11', 'Wallet', 'trade', { out: '1500 EUR', in: '1 ETH' }),
    tx('2024-01-12', 'Wallet', 'trade', { out: '2000 EUR', in: '2000 USDC' }),
    tx('2024-02-01', 'Wallet', 'liquidity-pool', { out: '1 ETH', in: '25 UNIV2' }),
    tx('2024-02-01', 'Wallet', 'liquidity-pool', { out: '2000 USDC', in: '25 UNIV2' }),
    tx('2024-06-01', 'Wallet', 'liquidity-pool', { out: '25 UNIV2', in: '1 ETH' }),
    tx('2024-06-01', 'Wallet', 'liquidity-pool', { out: '25 UNIV2', in: '2000 USDC' }),
  ];
  const book = prices([at('ETH', '2024-02-01', '2000'), at('USDC', '2024-02-01', '1'), at('ETH', '2024-06-01', '3500'), at('USDC', '2024-06-01', '1')]);
  const run = (settings: Partial<EngineSettings> = {}) => calculate({ transactions, prices: book, settings });

  it('is asked about once, with what the other setting really gives', () => {
    const r = run();
    const [q, ...more] = asked(r, 'pool-view');
    expect(more).toEqual([]);
    expect(r.disposals).toEqual([]);
    expect(q!.txIds).toHaveLength(4);
    const change = sales(run({ liquidityPools: 'swap' }), 2024) - sales(r, 2024);
    expect(change).toBe(1500); // 5,500 € of coins back for tokens that cost 4,000 €
    expect(q!.impact.effects).toMatchObject([{ year: 2024, pot: 'private-sales', deltaEur: '1500', taxableAfterEur: '1500' }]);
    expect(q!.explanation[0]).toMatchObject({ kind: 'assumption', rule: 'DE.LIQUIDITY_POOL' });
  });

  it('is not asked again once the other view is chosen', () => {
    expect(asked(run({ liquidityPools: 'swap' }), 'pool-view')).toEqual([]);
  });
});
