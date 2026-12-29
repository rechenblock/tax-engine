import { describe, expect, it } from 'vitest';
import { Decimal, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { awvThreshold } from '../../src/jurisdictions/de/thresholds.js';
import { germanTaxEffect } from '../../src/jurisdictions/de/impact.js';
import { saleDates } from '../../src/jurisdictions/de/sales.js';
import { thresholdHeadroom } from '../../src/planning/schedule.js';
import { simulateSale } from '../../src/planning/simulate.js';
import { funded, holdings, prices, ts, tx } from '../helpers.js';

/**
 * Guards: each of these tests fails on a plausible mistake in the engine (a review put it in on purpose) that no other test
 * noticed. All figures are calculated by hand.
 */
const at = (asset: string, date: string, eur: string) => ({ asset, date, eur });

describe('§ 20: losses of earlier years (BMF 14.05.2025 Rn. 118, 119b)', () => {
  const usdt = (dates: string[]) => prices(dates.map((d) => at('USDT', d, '1')));
  const total = (r: ReturnType<typeof calculate>, year: number) => r.years.find((y) => y.year === year)!.capitalIncome;

  it('are used in full before the allowance, which takes only what is left', () => {
    const big = calculate({ transactions: [tx('2023-05-01', 'F', 'derivative-loss', { out: '3000 USDT' }), tx('2024-05-01', 'F', 'derivative-profit', { in: '2500 USDT' })], prices: usdt(['2023-05-01', '2024-05-01']) });
    // 2,500 − 2,500 of 3,000: nothing left for the allowance, 500 carried on
    expect(total(big, 2024)).toMatchObject({ lossUsedEur: '2500', lossRemainingEur: '500', allowanceUsedEur: '0', taxableEur: '0' });
    const small = calculate({ transactions: [tx('2023-05-01', 'F', 'derivative-loss', { out: '2000 USDT' }), tx('2024-05-01', 'F', 'derivative-profit', { in: '2500 USDT' })], prices: usdt(['2023-05-01', '2024-05-01']) });
    // 2,500 − 2,000 = 500, all of it within the allowance of 1,000
    expect(total(small, 2024)).toMatchObject({ lossUsedEur: '2000', lossRemainingEur: '0', allowanceUsedEur: '500', taxableEur: '0' });
  });

  it('of two years add up', () => {
    const r = calculate({
      transactions: [tx('2022-05-01', 'F', 'derivative-loss', { out: '1000 USDT' }), tx('2023-05-01', 'F', 'derivative-loss', { out: '500 USDT' }), tx('2024-05-01', 'F', 'derivative-profit', { in: '3000 USDT' })],
      prices: usdt(['2022-05-01', '2023-05-01', '2024-05-01']),
    });
    expect(total(r, 2023).lossRemainingEur).toBe('1500');
    // 3,000 − 1,500 − 1,000 = 500
    expect(total(r, 2024).taxableEur).toBe('500');
  });

  it('a result at 00:30 on 1 January in Germany belongs to the new year', () => {
    const r = calculate({ transactions: [tx('2024-12-31T23:30:00Z', 'F', 'derivative-profit', { in: '2000 USDT' })], prices: usdt(['2024-12-31T23:30:00Z']) });
    expect(r.capitalIncome[0]).toMatchObject({ date: '2025-01-01', taxYear: 2025 });
  });
});

describe('the day of the move to Germany (§ 1 Abs. 1 EStG)', () => {
  it('is a German day; derivative results before it are not taxed here', () => {
    const r = calculate({
      transactions: [
        ...funded('X'),
        tx('2024-02-01', 'F', 'derivative-profit', { in: '5000 USDT' }),
        tx('2024-05-01', 'X', 'trade', { out: '2000 EUR', in: '1 ETH' }),
        tx('2024-07-01', 'X', 'trade', { out: '1 ETH', in: '3500 EUR' }),
        tx('2024-07-01T18:00:00Z', 'X', 'staking', { in: '0.2 ETH' }),
        tx('2024-09-01', 'F', 'derivative-profit', { in: '3000 USDT' }),
      ],
      prices: prices([at('USDT', '2024-02-01', '1'), at('USDT', '2024-09-01', '1'), at('ETH', '2024-07-01T18:00:00Z', '3000')]),
      settings: { residentSince: '2024-07-01' },
    });
    const y = r.years.find((x) => x.year === 2024)!;
    expect(y.privateSales.netEur).toBe('1500'); // 3,500 − 2,000
    expect(y.otherIncome.totalEur).toBe('600'); // 0.2 × 3,000
    expect(y.capitalIncome).toMatchObject({ netEur: '3000', taxableEur: '2000' }); // without the 5,000 of February
  });
});

describe('a fee in coins beside any kind of transaction (BMF Rz. 54, 60)', () => {
  // 1 BNB bought for 200 €; the fee of 0.1 BNB is worth 30 €: gain 10 €, 0.9 BNB left
  const book = prices([at('BNB', '2024-02-01', '300'), at('ETH', '2024-02-01', '2500'), at('USDC', '2024-02-01', '1')]);
  const start = [...funded('W'), tx('2024-01-02', 'W', 'trade', { out: '200 EUR', in: '1 BNB' }), tx('2024-01-02', 'W', 'trade', { out: '2000 EUR', in: '1 ETH' })];
  const fee = '0.1 BNB';
  const cases: [string, Transaction[], object?][] = [
    ['the deposit of a transfer', [tx('2024-02-01', 'W', 'withdrawal', { out: '1 ETH' }), tx('2024-02-01', 'V', 'deposit', { in: '1 ETH' }), tx('2024-02-01', 'V', 'withdrawal', { out: '0.5 ETH' }), tx('2024-02-01T12:30:00Z', 'W', 'deposit', { in: '0.5 ETH', fee })]],
    ['a gift given', [tx('2024-02-01', 'W', 'gift-out', { out: '1 ETH', fee })]],
    ['a utility token redeemed', [tx('2024-02-01', 'W', 'redeemed', { out: '1 ETH', fee })]],
    ['a withdrawal without counterpart', [tx('2024-02-01', 'W', 'withdrawal', { out: '1 ETH', fee })]],
    ['lost coins', [tx('2024-02-01', 'W', 'lost', { out: '1 ETH', fee })]],
    ['lost coins as a loss', [tx('2024-02-01', 'W', 'lost', { out: '1 ETH', fee })], { lostCoins: 'loss' }],
    ['a loan received', [tx('2024-02-01', 'W', 'loan-received', { in: '1000 USDC', fee })]],
    ['a derivative profit in another coin', [tx('2024-02-01', 'W', 'derivative-profit', { in: '100 USDC', fee })]],
  ];
  it.each(cases)('%s', (_, transactions, settings = {}) => {
    const late = prices([at('BNB', '2024-02-01', '300'), at('BNB', '2024-02-01T12:30:00Z', '300'), at('ETH', '2024-02-01', '2500'), at('USDC', '2024-02-01', '1')]);
    const r = calculate({ transactions: [...start, ...transactions], prices: _.startsWith('the deposit') ? late : book, settings });
    const sold = r.disposals.filter((x) => x.asset === 'BNB');
    expect(sold.map((x) => [x.amount, Number(x.taxableGainEur)])).toEqual([['0.1', 10]]);
    expect(holdings(r, 'W', 'BNB')).toMatchObject({ lots: 0.9, ledger: 0.9, cost: 180 });
  });

  it('a fee on a deposit of dollars leaves with their cost', () => {
    const r = calculate({ transactions: [tx('2024-02-01', 'W', 'non-taxable-in', { in: '1000 USD', fee: '10 USD' })], prices: prices([at('USD', '2024-02-01', '0.9')]) });
    expect(holdings(r, 'W', 'USD')).toMatchObject({ lots: 990, ledger: 990 });
  });

  it('with the setting "neutral" the fee of a trade is no sale either', () => {
    const r = calculate({ transactions: [...start, tx('2024-02-01', 'W', 'trade', { out: '2500 EUR', in: '1 ETH', fee })], prices: book, settings: { cryptoFeeTreatment: 'neutral' } });
    expect(r.disposals).toEqual([]);
    expect(holdings(r, 'W', 'BNB')).toMatchObject({ lots: 0.9, ledger: 0.9 });
  });

  it('of a payment is a cost of it: 2,500 − 2,000 − 30 = 470, and 10 for the BNB', () => {
    const r = calculate({ transactions: [...start, tx('2024-02-01', 'W', 'payment', { out: '1 ETH', fee })], prices: book });
    expect(r.disposals.map((x) => [x.asset, Number(x.taxableGainEur)]).sort()).toEqual([['BNB', 10], ['ETH', 470]]);
    expect(Number(r.years[0]!.privateSales.netEur)).toBe(480);
  });

  it('of receiving coins is shared by their amounts', () => {
    const gift = tx('2024-02-01', 'W', 'gift-in', { in: '4 SOL', fee });
    const r = calculate({
      transactions: [...start, gift],
      prices: book,
      overrides: { giftOrigins: { [gift.id]: [{ amount: '1', acquiredDate: '2023-01-05', costEur: '100' }, { amount: '3', acquiredDate: '2023-02-05', costEur: '300' }] } },
    });
    // 30 € on 4 SOL: 7.50 each
    expect(r.openLots.filter((l) => l.asset === 'SOL').map((l) => [l.acquiredDate, Number(l.remainingCostEur)])).toEqual([['2023-01-05', 107.5], ['2023-02-05', 322.5]]);
  });
});

describe('coins that change without a sale', () => {
  it('a migration into the same coin moves nothing, only its fee is paid', () => {
    const r = calculate({
      transactions: [...funded('X'), tx('2020-01-10', 'X', 'trade', { out: '100 EUR', in: '200 OLD' }), tx('2020-10-10', 'X', 'token-migration', { out: '200 OLD', in: '200 OLD', fee: '1 OLD' })],
      prices: prices([at('OLD', '2020-10-10', '0.6')]),
    });
    expect(r.neutralEvents.map((e) => e.kind)).not.toContain('token-migration');
    expect(r.disposals).toMatchObject([{ kind: 'fee', amount: '1', gainEur: '0.1' }]);
    expect(r.openLots.filter((l) => l.asset === 'OLD')).toMatchObject([{ remainingAmount: '199', acquiredDate: '2020-01-10' }]);
  });

  it('a migration 100 : 1 keeps the date and the whole cost', () => {
    const r = calculate({
      transactions: [...funded('X'), tx('2020-01-10', 'X', 'trade', { out: '100 EUR', in: '200 OLD' }), tx('2020-10-10', 'X', 'token-migration', { out: '200 OLD', in: '2 NEW' }), tx('2021-01-11', 'X', 'trade', { out: '1 NEW', in: '80 EUR' })],
      prices: prices([]),
    });
    expect(r.disposals[0]).toMatchObject({ costEur: '50', taxFreeGainEur: '30', taxableGainEur: '0' });
    expect(holdings(r, 'X', 'NEW')).toMatchObject({ lots: 1, ledger: 1, cost: 50 });
  });

  it('a share of a pool given back in part is the oldest deposit', () => {
    const r = calculate({
      transactions: [
        ...funded('U'),
        tx('2022-01-10', 'U', 'trade', { out: '1000 EUR', in: '1 ETH' }),
        tx('2024-02-01', 'U', 'liquidity-pool', { out: '1 ETH', in: '10 LP' }),
        tx('2024-02-10', 'U', 'trade', { out: '3000 EUR', in: '1 ETH' }),
        tx('2024-03-01', 'U', 'liquidity-pool', { out: '1 ETH', in: '10 LP' }),
        tx('2024-05-01', 'U', 'liquidity-pool', { out: '10 LP', in: '1 ETH' }),
        tx('2024-06-01', 'U', 'trade', { out: '1 ETH', in: '3500 EUR' }),
      ],
      prices: prices([at('ETH', '2024-02-01', '2300'), at('ETH', '2024-03-01', '3000'), at('ETH', '2024-05-01', '3000')]),
    });
    // the ETH of 2022: 3,500 − 1,000 tax-free, nothing taxable
    expect(r.disposals.map((x) => [Number(x.taxFreeGainEur), Number(x.taxableGainEur)])).toEqual([[2500, 0]]);
  });

  it('a token inside a token still knows its coins: the interest of the inner one is income', () => {
    const r = calculate({
      transactions: [
        ...funded('U'),
        tx('2023-01-11', 'U', 'trade', { out: '1500 EUR', in: '1 ETH' }),
        tx('2024-02-01', 'U', 'receipt-token', { out: '1 ETH', in: '1 AETH' }),
        tx('2024-02-02', 'U', 'receipt-token', { out: '1 AETH', in: '0.9 VAULT' }),
        tx('2024-06-01', 'U', 'receipt-token', { out: '0.9 VAULT', in: '1 AETH' }),
        tx('2024-06-02', 'U', 'receipt-token', { out: '1 AETH', in: '1.1 ETH' }),
      ],
      prices: prices([at('ETH', '2024-02-01', '2300'), at('ETH', '2024-06-02', '3000')]),
    });
    expect(r.incomes.map((i) => [i.asset, i.amount, i.valueEur])).toEqual([['ETH', '0.1', '300']]); // 0.1 × 3,000
  });

  it('a small yield is no rounding: 0.005 of 10 ETH', () => {
    const r = calculate({
      transactions: [...funded('U'), tx('2022-01-11', 'U', 'trade', { out: '15000 EUR', in: '10 ETH' }), tx('2024-02-01', 'U', 'defi-deposit', { out: '10 ETH' }), tx('2024-02-08', 'U', 'defi-withdrawal', { in: '10.005 ETH' })],
      prices: prices([at('ETH', '2024-02-08', '2400')]),
    });
    expect(r.incomes.map((i) => [i.amount, i.valueEur])).toEqual([['0.005', '12']]);
  });

  it('two coins missing from a pool share what came for them by their value', () => {
    const when = '2024-06-01';
    const r = calculate({
      transactions: [
        ...funded('U'),
        tx('2024-01-10', 'U', 'trade', { out: '2000 EUR', in: '1 ETH' }),
        tx('2024-01-10', 'U', 'trade', { out: '900 EUR', in: '1000 USDC' }),
        tx('2024-01-10', 'U', 'trade', { out: '950 EUR', in: '1000 DAI' }),
        tx('2024-02-01', 'U', 'liquidity-pool', { out: '1 ETH', in: '10 LP' }),
        tx('2024-02-01', 'U', 'liquidity-pool', { out: '1000 USDC', in: '10 LP' }),
        tx('2024-02-01', 'U', 'liquidity-pool', { out: '1000 DAI', in: '10 LP' }),
        tx(when, 'U', 'liquidity-pool', { out: '10 LP', in: '0.5 ETH' }),
        tx(when, 'U', 'liquidity-pool', { out: '10 LP', in: '600 USDC' }),
        tx(when, 'U', 'liquidity-pool', { out: '10 LP', in: '2500 DAI' }),
      ],
      prices: prices([at('ETH', '2024-02-01', '2100'), at('USDC', '2024-02-01', '0.92'), at('DAI', '2024-02-01', '0.92'), at('ETH', when, '2400'), at('USDC', when, '1'), at('DAI', when, '1')]),
    });
    // 1,500 DAI = 1,500 € for 0.5 ETH (worth 1,200) and 400 USDC (worth 400): 1,125 and 375 €
    // gains: 1,125 − 1,000 = 125; 375 − 360 = 15
    const byAsset = Object.fromEntries(r.disposals.map((x) => [x.asset, [Number(x.proceedsEur), Number(x.taxableGainEur)]]));
    expect(byAsset).toEqual({ ETH: [1125, 125], USDC: [375, 15] });
  });
});

describe('order', () => {
  it('coins moved in the second they are sold in are there', () => {
    const when = '2024-05-01T10:00:00Z';
    const r = calculate({
      transactions: [...funded('A'), tx('2022-01-10', 'A', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx(when, 'B', 'trade', { out: '1 ETH', in: '3000 EUR' }), tx(when, 'A', 'withdrawal', { out: '1 ETH' }), tx(when, 'B', 'deposit', { in: '1 ETH' })],
      prices: prices([]),
    });
    expect(r.disposals).toMatchObject([{ costEur: '1000', taxFreeGainEur: '2000', taxableGainEur: '0' }]);
    expect(r.issues.map((i) => i.code)).not.toContain('missing-history');
  });

  it('a loan is paid back with coins bought after the short sale before older ones', () => {
    const r = calculate({
      transactions: [
        ...funded('X', 'Old'),
        tx('2022-01-10', 'Old', 'trade', { out: '1000 EUR', in: '1 ETH' }),
        tx('2024-02-01', 'X', 'loan-received', { in: '1 ETH' }),
        tx('2024-02-02', 'X', 'trade', { out: '1 ETH', in: '3000 EUR' }),
        tx('2024-03-01T10:00:00Z', 'Old', 'withdrawal', { out: '1 ETH' }),
        tx('2024-03-01T10:20:00Z', 'X', 'deposit', { in: '1 ETH' }),
        tx('2024-03-05', 'X', 'trade', { out: '2500 EUR', in: '1 ETH' }),
        tx('2024-03-10', 'X', 'loan-repaid', { out: '1 ETH' }),
      ],
      prices: prices([at('ETH', '2024-02-01', '2900')]),
    });
    // § 23 Abs. 1 S. 1 Nr. 3 EStG: sold for 3,000, replaced for 2,500; the ETH of 2022 stays
    expect(r.disposals.map((x) => Number(x.taxableGainEur))).toEqual([500]);
    expect(r.openLots.filter((l) => l.asset === 'ETH')).toMatchObject([{ acquiredDate: '2022-01-10', remainingCostEur: '1000' }]);
  });
});

describe('a token sale (TokenSale.total)', () => {
  it('delivers more than the total entered: the price is shared by what was delivered, never more than was paid', () => {
    const paid = tx('2024-01-10', 'X', 'withdrawal', { out: '1000 EUR' });
    const got = tx('2024-02-10', 'X', 'deposit', { in: '100 TKN' });
    const r = calculate({ transactions: [...funded('X'), paid, got], prices: prices([]), overrides: { tokenSales: [{ paymentId: paid.id, deliveryIds: [got.id], total: '50' }] } });
    expect(holdings(r, 'X', 'TKN')).toMatchObject({ lots: 100, cost: 1000 });
  });
});

describe('the fee of a token sale', () => {
  // 1,000 € for 100 TKN and 50 € of fee: 10.50 € each, whenever the coins were recorded
  const paid = tx('2025-01-10T12:00:00Z', 'X', 'withdrawal', { out: '1000 EUR', fee: '50 EUR' });
  const costs = (days: string[]) => {
    const got = days.map((day) => tx(day, 'X', 'deposit', { in: '50 TKN' }));
    const r = calculate({ transactions: [...funded('X'), paid, ...got], prices: prices([]), overrides: { tokenSales: [{ paymentId: paid.id, deliveryIds: got.map((t) => t.id) }] } });
    return r.openLots.map((l) => l.remainingCostEur);
  };

  it.each([
    ['after it', ['2025-02-10T12:00:00Z', '2025-03-10T12:00:00Z']],
    ['at the same moment', ['2025-01-10T12:00:00Z', '2025-02-10T12:00:00Z']],
    ['before it, by another clock', ['2025-01-10T11:00:00Z', '2025-01-10T11:30:00Z']],
  ])('is part of the price of coins delivered %s', (_, days) => {
    expect(costs(days)).toEqual(['525', '525']);
  });

  it('in coins: counted once, sold once, and asked about once where its price is missing', () => {
    const swap = tx('2025-01-10T12:00:00Z', 'X', 'withdrawal', { out: '1000 EUR', fee: '0.1 BNB' });
    const got = tx('2025-01-10T12:00:00Z', 'X', 'deposit', { in: '100 TKN' });
    const bnb = tx('2024-12-01', 'X', 'trade', { out: '50 EUR', in: '0.1 BNB' });
    const run = (book: Parameters<typeof prices>[0]) =>
      calculate({ transactions: [...funded('X'), bnb, swap, got], prices: prices(book), overrides: { tokenSales: [{ paymentId: swap.id, deliveryIds: [got.id] }] } });
    const r = run([{ asset: 'BNB', date: '2025-01-10T12:00:00Z', eur: '600' }]);
    expect(r.openLots.map((l) => [l.asset, l.remainingCostEur])).toEqual([['TKN', '1060']]);
    expect(r.disposals.map((d) => [d.asset, d.gainEur])).toEqual([['BNB', '10']]);
    expect(run([]).issues.filter((i) => i.code === 'missing-price')).toHaveLength(1);
  });
});

describe('kinds of income', () => {
  it.each(['staking', 'interest', 'mining', 'masternode', 'bounty'] as const)('%s keeps its own kind in the report', (label) => {
    const r = calculate({ transactions: [tx('2024-02-01', 'X', label, { in: '1 ETH' })], prices: prices([at('ETH', '2024-02-01', '2000')]) });
    expect(r.incomes.map((i) => [i.category, i.valueEur])).toEqual([[label, '2000']]);
  });
});

describe('margin costs', () => {
  it('of an open position wait for its sale, not the sale of last year', () => {
    const r = calculate({
      transactions: [
        ...funded('M'),
        tx('2023-11-01', 'M', 'margin-trade', { out: '2000 EUR', in: '1 ETH' }),
        tx('2023-12-01', 'M', 'margin-trade', { out: '1 ETH', in: '3000 EUR' }),
        tx('2024-01-05', 'M', 'margin-trade', { out: '2500 EUR', in: '1 ETH' }),
        tx('2024-01-10', 'M', 'margin-fee', { out: '100 EUR' }),
        tx('2024-02-01', 'M', 'margin-trade', { out: '1 ETH', in: '4000 EUR' }),
      ],
      prices: prices([]),
    });
    // 2023: 1,000; 2024: 1,500 − 100
    expect(r.disposals.map((x) => [x.taxYear, Number(x.taxableGainEur)])).toEqual([[2023, 1000], [2024, 1400]]);
  });

  it('a sale of coins held before opens no negative position', () => {
    const r = calculate({
      transactions: [
        ...funded('M'),
        tx('2023-10-01', 'M', 'trade', { out: '1500 EUR', in: '1 ETH' }),
        tx('2023-12-01', 'M', 'margin-trade', { out: '1 ETH', in: '3000 EUR' }),
        tx('2024-01-05', 'M', 'margin-trade', { out: '2500 EUR', in: '1 ETH' }),
        tx('2024-01-10', 'M', 'margin-fee', { out: '100 EUR' }),
        tx('2024-02-01', 'M', 'margin-trade', { out: '1 ETH', in: '4000 EUR' }),
      ],
      prices: prices([]),
    });
    expect(r.disposals.map((x) => [x.taxYear, Number(x.taxableGainEur)])).toEqual([[2023, 1500], [2024, 1400]]);
  });
});

describe('exactly at a limit', () => {
  it('a gain of 1,000 € reaches the Freigrenze of 2024: planner and impact of a question', () => {
    const input = { transactions: [...funded('X'), tx('2024-01-10', 'X', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx('2024-02-01', 'X', 'trade', { out: '1 ETH', in: '2000 EUR' })], prices: prices([]) };
    const r = calculate(input);
    expect(r.years[0]!.privateSales.losses.taxableEur).toBe('1000');
    expect(thresholdHeadroom(r, 2024)).toMatchObject({ status: 'reached', excessEur: '0' });
    // § 23 Abs. 3 S. 5: "weniger als 1 000 Euro"
    const effect = germanTaxEffect(2024, undefined, 'private-sales', new Decimal(1000));
    expect([effect.changes, effect.taxableAfter.toString()]).toEqual([true, '1000']);
  });

  it('AWV: 50,000 € exactly need no report, § 67 Abs. 2 AWV', () => {
    expect(awvThreshold('2025-03-01').toString()).toBe('50000');
    const r = calculate({ transactions: [tx('2025-03-01', 'Kraken', 'non-taxable-in', { in: '60000 EUR' }), tx('2025-03-01', 'Kraken', 'trade', { out: '50000 EUR', in: '0.6 BTC' })], prices: prices([]) });
    expect(r.issues.map((i) => i.code)).not.toContain('reportable-trade');
  });

  it('a loss carried of more than 1 million € names the caps of § 10d', () => {
    const r = calculate({
      transactions: [tx('2020-01-01', 'X', 'non-taxable-in', { in: '9000000 EUR' }), tx('2023-01-10', 'X', 'trade', { out: '3000000 EUR', in: '50 BTC' }), tx('2023-06-01', 'X', 'trade', { out: '50 BTC', in: '1000000 EUR' }), tx('2024-01-10', 'X', 'trade', { out: '1000000 EUR', in: '25 BTC' }), tx('2024-06-01', 'X', 'trade', { out: '25 BTC', in: '2500000 EUR' })],
      prices: prices([]),
    });
    expect(r.years.find((y) => y.year === 2024)!.privateSales.losses.explanation.map((s) => s.message.key)).toContain('losses.limit');
  });
});

describe('what the form and the planner say', () => {
  it('the date of purchase on the form is one of the taxable parts', () => {
    const r = calculate({
      transactions: [...funded('X'), tx('2021-01-10', 'X', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx('2024-02-01', 'X', 'trade', { out: '2000 EUR', in: '1 ETH' }), tx('2024-05-01', 'X', 'trade', { out: '2 ETH', in: '7000 EUR' })],
      prices: prices([]),
    });
    expect(saleDates(r.disposals)).toMatchObject({ firstAcquired: '2024-02-01', lastSold: '2024-05-01' });
  });

  it('borrowed coins never become tax-free in the planner', () => {
    const input = { transactions: [...funded('X'), tx('2022-02-01', 'X', 'loan-received', { in: '1 ETH' })], prices: prices([at('ETH', '2022-02-01', '2500')]) };
    const s = simulateSale(input, { asset: 'ETH', amount: '1', priceEur: '3000', timestamp: ts('2024-06-01') });
    expect(s).toMatchObject({ status: 'ok', taxFreeGainEur: '0' });
  });
});
