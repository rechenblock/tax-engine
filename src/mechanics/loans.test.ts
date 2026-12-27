import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { funded, holdings, prices, textOf, tx } from '../../test/helpers.js';

/**
 * Crypto loans and short sales.
 */

const eth = (date: string, eur: string) => ({ asset: 'ETH', date, eur });
const p = prices([eth('2024-02-01', '2099.29'), eth('2024-02-10', '2308.33'), eth('2024-06-01', '3497.68'), { asset: 'USDT', date: '2024-02-01', eur: '0.92434' }, { asset: 'USDT', date: '2024-07-02', eur: '0.9309' }]);

describe('borrowed coins that are sold and bought back (LabLoan1)', () => {
  const sale = tx('2024-02-05', 'Nexo', 'trade', { out: '1 ETH', in: '2200 EUR' });
  const transactions = [
    ...funded('Nexo'),
    tx('2024-02-01', 'Nexo', 'loan-received', { in: '1 ETH' }),
    sale,
    tx('2024-05-20', 'Nexo', 'trade', { out: '3570 EUR', in: '1.02 ETH' }),
    tx('2024-06-01', 'Nexo', 'loan-repaid', { out: '1.02 ETH' }),
  ];
  const r = calculate({ transactions, prices: p });

  it('the sale is a short sale: its cost is what replacing the coins cost', () => {
    const d = r.disposals.find((x) => x.txId === sale.id)!;
    expect(d).toMatchObject({ proceedsEur: '2200', costEur: '3500', gainEur: '-1300', taxableGainEur: '-1300', taxYear: 2024 });
    expect(d.matches).toHaveLength(1);
    expect(d.matches[0]).toMatchObject({ short: 'covered', taxable: true, acquiredDate: '2024-05-20', daysHeld: 0, taxFreeFrom: null });
    expect(textOf(d.explanation)).toContain('replaced by units bought on 2024-05-20');
    expect(d.explanation.map((s) => s.rule)).toContain('DE.23.SHORT_SALE');
  });

  it('receiving and repaying are neutral; only the interest is disposed of', () => {
    expect(r.incomes).toEqual([]);
    expect(r.neutralEvents.map((n) => [n.kind, n.amount])).toEqual([['loan-received', '1'], ['loan-repaid', '1']]);
    const interest = r.disposals.find((x) => x.kind === 'payment')!;
    expect(interest.amount).toBe('0.02');
    expect(Number(interest.gainEur)).toBeCloseTo(0.02 * 3497.68 - 70, 8);
    expect(r.loans).toMatchObject([{ amount: '1', outstanding: '0', repayments: [{ amount: '1' }] }]);
    expect(r.issues.map((i) => i.code)).toEqual(['loan-view']);
  });

  it('lots and ledger agree, nothing is left', () => {
    expect(holdings(r, 'Nexo', 'ETH')).toEqual({ lots: 0, ledger: 0, cost: 0 });
  });

  it('setting "market-value": borrowing is a purchase, paying back a sale', () => {
    const b = calculate({ transactions, prices: p, settings: { cryptoLoans: 'market-value' } });
    expect(b.disposals.map((d) => [d.kind, Number(Number(d.gainEur).toFixed(2))])).toEqual([
      ['sale', 100.71],
      ['payment', -2.37], // −2.32 for the loan, −0.05 for the interest
    ]);
    expect(b.loans).toEqual([]);
  });
});

describe('order in which a loan is paid back', () => {
  const own = tx('2023-03-02', 'W', 'trade', { out: '1500 EUR', in: '1 ETH' });
  const loan = tx('2024-02-01', 'W', 'loan-received', { in: '1 ETH' });

  it('borrowed units still there go back first; own ones keep their date (LabLoan3)', () => {
    const r = calculate({
      transactions: [...funded('W'), own, loan, tx('2024-02-10', 'W', 'loan-repaid', { out: '1 ETH' }), tx('2024-06-10', 'W', 'trade', { out: '1 ETH', in: '3400 EUR' })],
      prices: p,
    });
    expect(r.disposals).toHaveLength(1);
    expect(r.disposals[0]).toMatchObject({ costEur: '1500', gainEur: '1900', taxableGainEur: '0', taxFreeGainEur: '1900' });
  });

  it('an own coin sold first leaves the borrowed one to go back', () => {
    const r = calculate({ transactions: [...funded('W', 'B', 'Nexo', 'Aave'), own, loan, tx('2024-02-05', 'W', 'trade', { out: '1 ETH', in: '2200 EUR' }), tx('2024-02-10', 'W', 'loan-repaid', { out: '1 ETH' })], prices: p });
    expect(r.disposals[0]).toMatchObject({ gainEur: '700', taxableGainEur: '700' });
    expect(r.disposals[0]!.matches[0]!.short).toBeUndefined();
    expect(holdings(r, 'W', 'ETH').lots).toBe(0);
  });

  it('own units bought before the sale count with their own holding period', () => {
    // the borrowed coin is sold in another wallet, the own (old) one pays the loan back
    const r = calculate({
      transactions: [
        ...funded('W', 'B'),
        own,
        tx('2024-06-01', 'B', 'loan-received', { in: '1 ETH' }),
        tx('2024-06-02', 'B', 'trade', { out: '1 ETH', in: '3000 EUR' }),
        tx('2024-07-01', 'W', 'loan-repaid', { out: '1 ETH' }),
      ],
      prices: p,
    });
    expect(r.disposals[0]).toMatchObject({ costEur: '1500', gainEur: '1500', taxFreeGainEur: '1500', taxableGainEur: '0' });
    expect(r.disposals[0]!.matches[0]!.short).toBeUndefined();
    expect(textOf(r.disposals[0]!.explanation)).toContain('you already owned before the sale');
  });

  it('paid back with own units while the borrowed ones lie elsewhere: date and cost continue there', () => {
    const out = tx('2024-02-02T12:00:00Z', 'B', 'withdrawal', { out: '1 ETH' });
    const into = tx('2024-02-02T12:05:00Z', 'Cold', 'deposit', { in: '1 ETH' });
    const r = calculate({
      transactions: [...funded('W'), own, tx('2024-02-01', 'B', 'loan-received', { in: '1 ETH' }), out, into, tx('2024-02-10', 'W', 'loan-repaid', { out: '1 ETH' })],
      prices: p,
    });
    expect(r.openLots).toMatchObject([{ wallet: 'Cold', acquiredDate: '2023-03-02', remainingCostEur: '1500', origin: 'purchase', taxFreeFrom: '2024-03-03' }]);
    expect(r.disposals).toEqual([]);
  });

  it('partly sold, partly returned, partly paid back', () => {
    const sale = tx('2024-02-05', 'W', 'trade', { out: '0.6 ETH', in: '1320 EUR' });
    const r = calculate({
      transactions: [...funded('W'), loan, sale, tx('2024-03-01', 'W', 'trade', { out: '900 EUR', in: '0.3 ETH' }), tx('2024-03-02', 'W', 'loan-repaid', { out: '0.7 ETH' })],
      prices: p,
    });
    const d = r.disposals[0]!;
    // 0.4 borrowed units went back, 0.3 bought ones replace half of the 0.6 sold
    expect(d.matches.map((m) => [m.short, m.amount, m.proceedsEur, m.costEur, m.gainEur])).toEqual([
      ['covered', '0.3', '660', '900', '-240'],
      ['open', '0.3', '660', '660', '0'],
    ]);
    expect(d).toMatchObject({ gainEur: '-240', taxableGainEur: '-240', costEur: '1560' });
    expect(r.loans[0]).toMatchObject({ outstanding: '0.3' });
    expect(r.issues).toMatchObject([{ code: 'open-short-sale', amount: '0.3', impact: { level: 'unknown', amountEur: '660' } }]);
  });
});

describe('a short sale across years', () => {
  it('belongs to the year of the sale, not of the repayment', () => {
    const transactions = [
      ...funded('W'),
      tx('2023-11-01', 'W', 'loan-received', { in: '1 ETH' }),
      tx('2023-11-02', 'W', 'trade', { out: '1 ETH', in: '3000 EUR' }),
      tx('2025-03-01', 'W', 'trade', { out: '1000 EUR', in: '1 ETH' }),
      tx('2025-03-02', 'W', 'loan-repaid', { out: '1 ETH' }),
    ];
    const r = calculate({ transactions, prices: p });
    expect(r.years.find((y) => y.year === 2023)!.privateSales.netEur).toBe('2000');
    expect(r.years.find((y) => y.year === 2025)?.privateSales.netEur ?? '0').toBe('0');
  });
});

describe('special repayments', () => {
  it('without a loan in the data: like a payment, with an issue that says what it changes', () => {
    const r = calculate({ transactions: [...funded('W', 'B', 'Nexo', 'Aave'), tx('2024-01-11', 'W', 'trade', { out: '2400 EUR', in: '1 ETH' }), tx('2024-06-01', 'W', 'loan-repaid', { out: '1 ETH' })], prices: p });
    expect(r.disposals[0]).toMatchObject({ kind: 'payment', proceedsEur: '3497.68', taxableGainEur: '1097.68' });
    expect(r.issues).toMatchObject([{ code: 'unknown-loan', severity: 'warning', impact: { level: 'changes-tax', amountEur: '1097.68' } }]);
  });

  it('euro loans leave no coins behind, only the facts', () => {
    const r = calculate({ transactions: [...funded('W', 'B', 'Nexo', 'Aave'), tx('2024-01-11', 'Nexo', 'loan-received', { in: '5000 EUR' }), tx('2024-06-01', 'Nexo', 'loan-repaid', { out: '5200 EUR' })], prices: p });
    expect(r.disposals).toEqual([]);
    expect(r.openLots).toEqual([]);
    expect(r.neutralEvents.map((n) => [n.kind, n.asset, n.amount])).toEqual([['loan-received', 'EUR', '5000'], ['loan-repaid', 'EUR', '5000']]);
    expect(r.loans[0]).toMatchObject({ asset: 'EUR', outstanding: '0' });
  });

  it('a loan without a price needs none', () => {
    const r = calculate({ transactions: [...funded('W', 'B', 'Nexo', 'Aave'), tx('2024-01-11', 'W', 'loan-received', { in: '10 XYZ' }), tx('2024-06-01', 'W', 'loan-repaid', { out: '10 XYZ' })], prices: p });
    expect(r.issues).toEqual([]);
    expect(r.openLots).toEqual([]);
  });

  it('collateral sold by the platform pays the debt (liquidation)', () => {
    const r = calculate({
      transactions: [
        ...funded('Aave'),
        tx('2024-01-11', 'Aave', 'trade', { out: '2400 EUR', in: '1 ETH' }),
        tx('2024-01-12', 'Aave', 'defi-deposit', { out: '1 ETH' }),
        tx('2024-02-01', 'Aave', 'loan-received', { in: '1000 USDT' }),
        tx('2024-02-01T13:00:00Z', 'Aave', 'trade', { out: '1000 USDT', in: '920 EUR' }),
        tx('2024-06-01', 'Aave', 'trade', { out: '0.5 ETH', in: '1000 USDT' }),
        tx('2024-06-01', 'Aave', 'loan-repaid', { out: '1000 USDT' }),
      ],
      prices: prices([eth('2024-06-01', '1900'), { asset: 'USDT', date: '2024-02-01', eur: '0.92' }, { asset: 'USDT', date: '2024-06-01', eur: '0.93' }]),
    });
    const liquidation = r.disposals.find((d) => d.asset === 'ETH')!;
    expect(liquidation).toMatchObject({ proceedsEur: '930', costEur: '1200', gainEur: '-270' });
    expect(textOf(liquidation.explanation)).toContain('Assumption: they came from there');
    // USDT: sold for 920, replaced by the 1000 USDT the collateral brought (worth what was given for them)
    expect(r.disposals.find((d) => d.asset === 'USDT')).toMatchObject({ proceedsEur: '920', costEur: '950' });
    expect(holdings(r, 'Aave', 'ETH')).toMatchObject({ lots: 0, ledger: 0 });
    expect(holdings(r, 'Aave · DeFi', 'ETH')).toMatchObject({ lots: 0.5, ledger: 0.5, cost: 1200 });
    expect(r.issues).toEqual([]);
  });
});

describe('the same coin borrowed at two platforms', () => {
  const usdt = (date: string, eur: string) => ({ asset: 'USDT', date, eur });
  const transactions = [
    ...funded('Nexo'),
    ...funded('Binance'),
    tx('2024-02-01', 'Nexo', 'loan-received', { in: '10000 USDT' }),
    tx('2024-02-02', 'Nexo', 'trade', { out: '10000 USDT', in: '9200 EUR' }),
    tx('2024-03-01', 'Binance', 'loan-received', { in: '1000 USDT' }),
    tx('2024-03-05', 'Binance', 'trade', { out: '45 EUR', in: '50 USDT' }),
  ];
  const p2 = prices([usdt('2024-02-01', '0.92'), usdt('2024-03-01', '0.92'), usdt('2024-03-10', '0.93')]);

  it('what goes beyond the debt of the platform that is paid is its interest, not a part of the other loan', () => {
    const r = calculate({ transactions: [...transactions, tx('2024-03-10', 'Binance', 'loan-repaid', { out: '1040 USDT' })], prices: p2 });
    expect(r.loans.map((l) => [l.wallet, l.outstanding])).toEqual([['Nexo', '10000'], ['Binance', '0']]);
    expect(r.disposals.find((d) => d.kind === 'payment')).toMatchObject({ wallet: 'Binance', amount: '40', proceedsEur: '37.2', costEur: '36' });
  });

  it('far more than was borrowed there: the other loan is paid back from this wallet', () => {
    const bought = tx('2024-03-06', 'Binance', 'trade', { out: '9300 EUR', in: '10000 USDT' });
    const r = calculate({ transactions: [...transactions, bought, tx('2024-03-10', 'Binance', 'loan-repaid', { out: '11000 USDT' })], prices: p2 });
    expect(r.loans.map((l) => [l.wallet, l.outstanding])).toEqual([['Nexo', '0'], ['Binance', '0']]);
    expect(r.disposals.filter((d) => d.kind === 'payment')).toEqual([]);
  });
});

describe('two coins borrowed on one platform', () => {
  it('each debt is its own: what goes beyond the borrowed ether is interest, though dollars are still owed', () => {
    const r = calculate({
      transactions: [
        ...funded('Nexo'),
        tx('2024-02-01', 'Nexo', 'loan-received', { in: '1 ETH' }),
        tx('2024-02-01', 'Nexo', 'loan-received', { in: '1000 USDT' }),
        tx('2024-05-20', 'Nexo', 'trade', { out: '40 EUR', in: '0.02 ETH' }),
        tx('2024-06-01', 'Nexo', 'loan-repaid', { out: '1.02 ETH' }),
      ],
      prices: p,
    });
    // 0.02 × 3,497.68 = 69.9536 €, bought for 40 €
    expect(r.disposals.map((d) => [d.kind, d.amount, d.proceedsEur, d.gainEur])).toEqual([['payment', '0.02', '69.9536', '29.9536']]);
    expect(r.loans.map((l) => [l.asset, l.outstanding])).toEqual([['ETH', '0'], ['USDT', '1000']]);
  });
});
