import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { funded, holdings, prices, textOf, ts, tx } from '../../test/helpers.js';
import type { EngineResult } from '../types.js';
import { withTokenPrices, withTokenRequests } from '../valuation/token-prices.js';

/** Receipt and wrapped tokens, collateral, liquidity pools. Whole histories with the same mechanics: cases/. */

const at = (asset: string, date: string, eur: string) => ({ asset, date, eur });

/** What is wrong or missing: without the question which view of pools to take (test/rules/other-views.test.ts). */
const problems = (r: EngineResult) => r.issues.filter((i) => i.code !== 'pool-view');

describe('collateral with a receipt token (LabColl1: aToken)', () => {
  const p = prices([at('ETH', '2024-02-01', '2099.29'), at('ETH', '2024-07-01', '3227.62'), at('AETH', '2024-05-01', '2800')]);
  const transactions = [
    ...funded('Aave'),
    tx('2023-06-01', 'Aave', 'trade', { out: '3400 EUR', in: '2 ETH' }),
    tx('2024-02-01', 'Aave', 'receipt-token', { out: '2 ETH', in: '2 AETH' }),
    tx('2024-05-01', 'Aave', 'interest', { in: '0.02 AETH' }),
    tx('2024-07-01', 'Aave', 'receipt-token', { out: '2.02 AETH', in: '2.02 ETH' }),
    tx('2024-07-10', 'Aave', 'trade', { out: '2.02 ETH', in: '5800 EUR' }),
  ];
  const r = calculate({ transactions, prices: p });

  it('date and cost continue through the token and back', () => {
    expect(r.disposals).toHaveLength(1);
    expect(r.disposals[0]!.matches.map((m) => [m.amount, m.acquiredDate, m.costEur, m.taxable, m.origin])).toEqual([
      ['2', '2023-06-01', '3400', false, 'purchase'],
      ['0.02', '2024-05-01', '56', true, 'income'],
    ]);
    expect(r.incomes).toHaveLength(1); // only the interest that was booked; nothing again on the way out
    expect(r.issues).toEqual([]);
  });

  it('is explained', () => {
    const events = r.neutralEvents.filter((n) => n.kind === 'receipt-token');
    expect(events.map((e) => [e.asset, e.amount])).toEqual([['ETH', '2'], ['AETH', '2.02']]);
    expect(textOf(events[0]!.explanation)).toContain('One purchase lot keeps its date and cost in the token');
    expect(events[0]!.explanation.map((s) => s.rule)).toContain('DE.RECEIPT_TOKEN');
  });

  it('while deposited, the holding period goes on', () => {
    const open = calculate({ transactions: transactions.slice(0, 3), prices: p }).openLots;
    expect(open).toMatchObject([{ asset: 'AETH', acquiredDate: '2023-06-01', taxFreeFrom: '2024-06-02', remainingCostEur: '3400' }]);
  });

  it('setting "swap": both ways are swaps (cost stepped up, new holding period)', () => {
    const s = calculate({ transactions, prices: p, settings: { receiptTokens: 'swap' } });
    expect(s.disposals.map((d) => [d.kind, Number(Number(d.gainEur).toFixed(2))])).toEqual([['swap', 798.58], ['swap', 2265.21], ['sale', -719.79]]);
  });
});

describe('interest in tokens that goes back alone', () => {
  // the interest is older than the coins deposited later, so it is the first to leave
  const p = prices([at('AETH', '2024-02-01', '2000'), at('ETH', '2024-04-02', '2100'), at('ETH', '2024-06-01', '3000')]);
  const transactions = [
    ...funded('Aave'),
    tx('2024-01-01', 'Aave', 'trade', { out: '2000 EUR', in: '1 ETH' }),
    tx('2024-01-02', 'Aave', 'receipt-token', { out: '1 ETH', in: '1 AETH' }),
    tx('2024-02-01', 'Aave', 'interest', { in: '0.1 AETH' }),
    tx('2024-03-01', 'Aave', 'receipt-token', { out: '1 AETH', in: '1 ETH' }),
    tx('2024-03-02', 'Aave', 'trade', { out: '1 ETH', in: '2050 EUR' }),
    tx('2024-04-01', 'Aave', 'trade', { out: '4000 EUR', in: '2 ETH' }),
    tx('2024-04-02', 'Aave', 'receipt-token', { out: '2 ETH', in: '2 AETH' }),
  ];

  it('is no income a second time: date and cost of the day it was earned continue', () => {
    const r = calculate({ transactions: [...transactions, tx('2024-06-01', 'Aave', 'receipt-token', { out: '0.1 AETH', in: '0.1 ETH' })], prices: p });
    expect(r.incomes.map((i) => [i.category, i.valueEur])).toEqual([['interest', '200']]);
    expect(r.openLots.filter((l) => l.asset === 'ETH')).toMatchObject([{ remainingAmount: '0.1', acquiredDate: '2024-02-01', remainingCostEur: '200' }]);
  });

  it('what comes back beyond the worth of the other tokens is', () => {
    const r = calculate({ transactions: [...transactions, tx('2024-06-01', 'Aave', 'receipt-token', { out: '0.1 AETH', in: '0.11 ETH' })], prices: p });
    expect(r.incomes.map((i) => [i.category, i.amount, i.valueEur])).toEqual([['interest', '0.1', '200'], ['defi', '0.01', '30']]);
  });
});

describe('interest inside the token price (LabColl2: cToken)', () => {
  const p = prices([at('USDC', '2024-02-01', '0.9253'), at('USDC', '2024-08-01', '0.9262')]);
  const transactions = [
    ...funded('Compound'),
    tx('2024-01-11', 'Compound', 'trade', { out: '2300 EUR', in: '2500 USDC' }),
    tx('2024-02-01', 'Compound', 'receipt-token', { out: '2500 USDC', in: '100000 CUSDC' }),
    tx('2024-08-01', 'Compound', 'receipt-token', { out: '100000 CUSDC', in: '2550 USDC' }),
  ];

  it('the surplus on return is income at market value', () => {
    const r = calculate({ transactions, prices: p });
    expect(r.incomes).toMatchObject([{ category: 'defi', asset: 'USDC', amount: '50', valueEur: '46.31' }]);
    expect(r.incomes[0]!.explanation.map((s) => s.rule)).toContain('DE.22.3.PROTOCOL');
    expect(holdings(r, 'Compound', 'USDC')).toMatchObject({ lots: 2550, ledger: 2550, cost: 2346.31 });
    expect(r.disposals).toEqual([]);
  });

  it('given back in parts: every part brings its share of the surplus', () => {
    const r = calculate({
      transactions: [...transactions.slice(0, 3), tx('2024-08-01', 'Compound', 'receipt-token', { out: '40000 CUSDC', in: '1020 USDC' }), tx('2024-08-01T13:00:00Z', 'Compound', 'receipt-token', { out: '60000 CUSDC', in: '1530 USDC' })],
      prices: prices([at('USDC', '2024-02-01', '0.9253'), at('USDC', '2024-08-01', '1'), at('USDC', '2024-08-01T13:00:00Z', '1')]),
    });
    expect(r.incomes.map((i) => i.valueEur)).toEqual(['20', '30']);
  });

  it('less than deposited comes back: gone without a deductible loss', () => {
    const r = calculate({ transactions: [...transactions.slice(0, 3), tx('2024-08-01', 'Compound', 'receipt-token', { out: '100000 CUSDC', in: '2000 USDC' })], prices: p });
    expect(r.disposals).toEqual([]);
    expect(holdings(r, 'Compound', 'USDC')).toMatchObject({ lots: 2000, cost: 1840 });
    expect(textOf(r.neutralEvents.at(-1)!.explanation)).toContain('500 USDC less came back');
  });
});

describe('wrapped coins', () => {
  it('ETH → WETH → ETH changes nothing, rounding included', () => {
    const r = calculate({
      transactions: [
        ...funded('MM'),
        tx('2023-01-11', 'MM', 'trade', { out: '1500 EUR', in: '1.234567891234567891 ETH' }),
        tx('2023-02-01', 'MM', 'receipt-token', { out: '1.234567891234567891 ETH', in: '1.23456789 WETH' }),
        tx('2023-03-01', 'MM', 'receipt-token', { out: '1.23456789 WETH', in: '1.23456789 ETH', fee: '0.001 ETH' }),
      ],
      prices: prices([at('ETH', '2023-02-01', '1500'), at('ETH', '2023-03-01', '1500')]),
    });
    expect(r.incomes).toEqual([]);
    expect(r.disposals.map((d) => d.kind)).toEqual(['fee']);
    expect(holdings(r, 'MM', 'ETH').lots).toBeCloseTo(1.23356789, 10);
    expect(holdings(r, 'MM', 'WETH').lots).toBe(0);
  });

  it('a token in a token (pool share in a vault) unwraps layer by layer', () => {
    const r = calculate({
      transactions: [
        ...funded('MM'),
        tx('2023-01-11', 'MM', 'trade', { out: '1500 EUR', in: '1 ETH' }),
        tx('2023-02-01', 'MM', 'receipt-token', { out: '1 ETH', in: '1 WETH' }),
        tx('2023-02-02', 'MM', 'receipt-token', { out: '1 WETH', in: '0.9 YVWETH' }),
        tx('2023-03-01', 'MM', 'receipt-token', { out: '0.9 YVWETH', in: '1.05 WETH' }),
        tx('2023-03-02', 'MM', 'receipt-token', { out: '1.05 WETH', in: '1.05 ETH' }),
      ],
      prices: prices([at('ETH', '2023-02-01', '1500'), at('WETH', '2023-02-02', '1500'), at('WETH', '2023-03-01', '1500'), at('ETH', '2023-03-02', '1500')]),
    });
    expect(r.incomes).toMatchObject([{ asset: 'WETH', amount: '0.05' }]);
    expect(r.openLots.map((l) => [l.asset, l.remainingAmount, l.acquiredDate, l.remainingCostEur])).toEqual([
      ['ETH', '1', '2023-01-11', '1500'],
      ['ETH', '0.05', '2023-03-01', '75'],
    ]);
  });

  it('a token whose deposit is unknown becomes coins with its own date and cost', () => {
    const r = calculate({
      transactions: [...funded('MM'), tx('2023-01-11', 'MM', 'trade', { out: '900 EUR', in: '1 AUSDX' }), tx('2023-02-01', 'MM', 'receipt-token', { out: '1 AUSDX', in: '1000 USDC' })],
      prices: prices([at('USDC', '2023-02-01', '0.92')]),
    });
    expect(r.openLots).toMatchObject([{ asset: 'USDC', remainingAmount: '1000', acquiredDate: '2023-01-11', remainingCostEur: '900' }]);
    expect(r.incomes).toEqual([]);
  });
});

describe('a token bought, not received for a deposit', () => {
  const p = prices([
    ...[at('WSTETH', '2024-01-10', '2300'), at('STETH', '2024-01-10', '2000')],
    ...[at('WSTETH', '2025-01-10', '2760'), at('STETH', '2025-01-10', '2300')],
  ]);
  const unwrapped = [
    ...funded('MM'),
    tx('2024-01-01', 'MM', 'trade', { out: '23000 EUR', in: '10 WSTETH' }),
    tx('2024-01-10', 'MM', 'receipt-token', { out: '10 WSTETH', in: '11.5 STETH' }),
  ];

  it('wrapped again at another rate, it loses and earns nothing', () => {
    // one token stood for 1.15 coins, a year later for 1.2: fewer tokens for the same coins
    const again = calculate({ transactions: [...unwrapped, tx('2025-01-10', 'MM', 'receipt-token', { out: '11.5 STETH', in: '9.583333 WSTETH' })], prices: p });
    expect(again.openLots.map((l) => [l.asset, l.remainingAmount, l.acquiredDate, l.remainingCostEur])).toEqual([['WSTETH', '9.583333', '2024-01-01', '23000']]);
    const lower = calculate({ transactions: [...unwrapped, tx('2025-01-10', 'MM', 'receipt-token', { out: '11.5 STETH', in: '10.5 WSTETH' })], prices: p });
    expect(lower.incomes).toEqual([]);
    expect(lower.openLots.map((l) => [l.remainingAmount, l.remainingCostEur])).toEqual([['10.5', '23000']]);
  });

  it('gives the rate at which tokens without a price are valued', () => {
    const r = calculate({
      transactions: [
        ...funded('MM'),
        tx('2024-01-01', 'MM', 'trade', { out: '900 EUR', in: '1 AUSDX' }),
        tx('2024-02-01', 'MM', 'receipt-token', { out: '0.5 AUSDX', in: '500 USDC' }),
        tx('2024-03-01', 'MM', 'interest', { in: '0.01 AUSDX' }),
      ],
      prices: prices([at('USDC', '2024-02-01', '0.92'), at('USDC', '2024-03-01', '0.93')]),
    });
    expect(r.incomes.map((i) => i.valueEur)).toEqual(['9.3']);
  });

  it('a pool left without a known entry: the coins stand for no pool, and going in again keeps their cost', () => {
    const q = prices(['2024-02-01', '2024-03-01'].flatMap((d) => [at('LP', d, '100'), at('ETH', d, '2000'), at('USDC', d, '1')]));
    const r = calculate({
      transactions: [
        ...funded('MM'),
        tx('2024-01-01', 'MM', 'trade', { out: '4000 EUR', in: '40 LP' }),
        tx('2024-02-01', 'MM', 'liquidity-pool', { out: '20 LP', in: '1 ETH' }),
        tx('2024-02-01', 'MM', 'liquidity-pool', { out: '20 LP', in: '2000 USDC' }),
        tx('2024-03-01', 'MM', 'liquidity-pool', { out: '1 ETH', in: '15 LP' }),
        tx('2024-03-01', 'MM', 'liquidity-pool', { out: '2000 USDC', in: '15 LP' }),
      ],
      prices: q,
    });
    expect(r.openLots.map((l) => [l.asset, l.remainingAmount, l.acquiredDate, l.remainingCostEur])).toEqual([
      ['LP', '15', '2024-01-01', '2000'],
      ['LP', '15', '2024-01-01', '2000'],
    ]);
    expect(r.disposals).toEqual([]);
    expect(r.incomes).toEqual([]);
  });
});

describe('liquidity pools', () => {
  const when = '2024-06-01';
  const p = prices([at('ETH', '2024-02-01', '2100'), at('USDC', '2024-02-01', '0.92'), at('ETH', when, '3500'), at('USDC', when, '0.92')]);
  const enter = [
    ...funded('Uni'),
    tx('2023-01-11', 'Uni', 'trade', { out: '1500 EUR', in: '1 ETH' }),
    tx('2024-01-12', 'Uni', 'trade', { out: '2300 EUR', in: '2500 USDC' }),
    tx('2024-02-01', 'Uni', 'liquidity-pool', { out: '1 ETH', in: '25 UNIV2' }),
    tx('2024-02-01', 'Uni', 'liquidity-pool', { out: '2500 USDC', in: '25 UNIV2' }),
  ];

  it('in: neutral, the pool tokens keep dates and cost of both coins', () => {
    const r = calculate({ transactions: enter, prices: p });
    expect(r.openLots.map((l) => [l.asset, l.remainingAmount, l.acquiredDate, l.remainingCostEur])).toEqual([['UNIV2', '25', '2023-01-11', '1500'], ['UNIV2', '25', '2024-01-12', '2300']]);
    expect(r.disposals).toEqual([]);
  });

  it('out with another mix: the missing coins were exchanged for the additional ones', () => {
    const r = calculate({
      transactions: [...enter, tx(when, 'Uni', 'liquidity-pool', { out: '25 UNIV2', in: '0.8 ETH' }), tx(when, 'Uni', 'liquidity-pool', { out: '25 UNIV2', in: '3400 USDC' })],
      prices: p,
    });
    // 0.2 ETH (bought 2023: tax-free) for 900 USDC = 828 €
    expect(r.disposals).toHaveLength(1);
    expect(r.disposals[0]).toMatchObject({ asset: 'ETH', amount: '0.2', kind: 'swap', counterAsset: 'USDC', counterAmount: '900', proceedsEur: '828', costEur: '300', taxFreeGainEur: '528', taxableGainEur: '0' });
    expect(r.incomes).toEqual([]);
    expect(holdings(r, 'Uni', 'ETH')).toMatchObject({ lots: 0.8, ledger: 0.8, cost: 1200 });
    expect(holdings(r, 'Uni', 'USDC')).toMatchObject({ lots: 3400, ledger: 3400, cost: 3128 });
    expect(holdings(r, 'Uni', 'UNIV2')).toMatchObject({ lots: 0, ledger: 0 });
    expect(r.openLots.find((l) => l.origin === 'swap')).toMatchObject({ remainingAmount: '900', acquiredDate: when });
    const exit = r.neutralEvents.at(-1)!;
    expect(exit.txIds).toHaveLength(2);
    expect(problems(r)).toEqual([]);
  });

  it('out with more of both: the surplus is income', () => {
    const r = calculate({
      transactions: [...enter, tx(when, 'Uni', 'liquidity-pool', { out: '25 UNIV2', in: '1.01 ETH' }), tx(when, 'Uni', 'liquidity-pool', { out: '25 UNIV2', in: '2525 USDC' })],
      prices: p,
    });
    expect(r.incomes.map((i) => [i.asset, i.amount, i.valueEur])).toEqual([['ETH', '0.01', '35'], ['USDC', '25', '23']]);
    expect(r.disposals).toEqual([]);
  });

  it('half out, half stays', () => {
    const r = calculate({
      transactions: [...enter, tx(when, 'Uni', 'liquidity-pool', { out: '12.5 UNIV2', in: '0.5 ETH' }), tx(when, 'Uni', 'liquidity-pool', { out: '12.5 UNIV2', in: '1250 USDC' })],
      prices: p,
    });
    expect(holdings(r, 'Uni', 'ETH')).toMatchObject({ lots: 0.5, cost: 750 });
    expect(holdings(r, 'Uni', 'USDC')).toMatchObject({ lots: 1250, cost: 1150 });
    expect(holdings(r, 'Uni', 'UNIV2')).toMatchObject({ lots: 25, cost: 1900 });
  });

  it('pool tokens earned as a reward stand for the same mix', () => {
    const q = prices([at('ETH', '2024-02-01', '2100'), at('USDC', '2024-02-01', '0.92'), at('ETH', when, '3000'), at('USDC', when, '1'), at('UNIV2', '2024-03-01', '100')]);
    const r = calculate({
      transactions: [...enter, tx('2024-03-01', 'Uni', 'staking', { in: '5 UNIV2' }), tx(when, 'Uni', 'liquidity-pool', { out: '27.5 UNIV2', in: '1.1 ETH' }), tx(when, 'Uni', 'liquidity-pool', { out: '27.5 UNIV2', in: '2750 USDC' })],
      prices: q,
    });
    expect(r.incomes.map((i) => [i.category, i.valueEur])).toEqual([['staking', '500']]);
    expect(holdings(r, 'Uni', 'ETH').lots + holdings(r, 'Uni', 'USDC').lots).toBeCloseTo(1.1 + 2750, 12);
    expect(holdings(r, 'Uni', 'ETH').cost + holdings(r, 'Uni', 'USDC').cost).toBeCloseTo(1500 + 2300 + 500, 10);
  });

  it('setting "swap": every step a sale and a purchase', () => {
    const r = calculate({ transactions: [...enter, tx(when, 'Uni', 'liquidity-pool', { out: '25 UNIV2', in: '0.8 ETH' }), tx(when, 'Uni', 'liquidity-pool', { out: '25 UNIV2', in: '3400 USDC' })], prices: p, settings: { liquidityPools: 'swap' } });
    expect(r.disposals.map((d) => [d.asset, d.proceedsEur])).toEqual([['ETH', '2100'], ['USDC', '2300'], ['UNIV2', '2800'], ['UNIV2', '3128']]);
  });

  it('2027 draft: pool income is capital income', () => {
    const y = '2027-03-01';
    const r = calculate({
      transactions: [...enter, tx(y, 'Uni', 'liquidity-pool', { out: '25 UNIV2', in: '1.01 ETH' }), tx(y, 'Uni', 'liquidity-pool', { out: '25 UNIV2', in: '2525 USDC' })],
      prices: prices([at('ETH', '2024-02-01', '2100'), at('USDC', '2024-02-01', '0.92'), at('ETH', y, '3500'), at('USDC', y, '0.92')]),
      settings: { cryptoReform2027: 'draft' },
    });
    expect(r.incomes.map((i) => i.regime)).toEqual(['capital', 'capital']);
  });
});

describe('part of the shares of a pool leaves', () => {
  // 1 ETH for 1,000 € and 2,000 USDC for 2,000 € become 10 LPX, half of them booked for each coin. Prices never change (ETH
  // 2,000 €, USDC 1 €), so what comes back in the same mix is neither a sale nor income, wherever the shares were meanwhile.
  const p = prices(['2024-02-01', '2024-06-01', '2024-07-01'].flatMap((d) => [at('ETH', d, '2000'), at('USDC', d, '1')]));
  const enter = [
    ...funded('A'),
    tx('2024-01-01', 'A', 'trade', { out: '1000 EUR', in: '1 ETH' }),
    tx('2024-01-02', 'A', 'trade', { out: '2000 EUR', in: '2000 USDC' }),
    tx('2024-02-01', 'A', 'liquidity-pool', { out: '1 ETH', in: '5 LPX' }),
    tx('2024-02-01', 'A', 'liquidity-pool', { out: '2000 USDC', in: '5 LPX' }),
  ];
  const leave = (day: string, wallet = 'A') => [
    tx(day, wallet, 'liquidity-pool', { out: '2.5 LPX', in: '0.5 ETH' }),
    tx(day, wallet, 'liquidity-pool', { out: '2.5 LPX', in: '1000 USDC' }),
  ];
  const nothingSold = (rest: ReturnType<typeof tx>[], wallets: string[]) => {
    const r = calculate({ transactions: [...enter, ...rest], prices: p });
    expect([r.disposals, r.incomes, problems(r)]).toEqual([[], [], []]);
    for (const [asset, amount, cost] of [['ETH', 1, 1000], ['USDC', 2000, 2000]] as const) {
      const held = wallets.map((w) => holdings(r, w, asset));
      expect([held.reduce((s, h) => s + h.lots, 0), held.reduce((s, h) => s + h.cost, 0)]).toEqual([amount, cost]);
    }
  };

  it('to another own wallet: half of both coins goes along', () => {
    nothingSold([tx('2024-03-01T10:00:00Z', 'A', 'withdrawal', { out: '5 LPX' }), tx('2024-03-01T10:05:00Z', 'B', 'deposit', { in: '5 LPX' }), ...leave('2024-06-01', 'B'), ...leave('2024-07-01')], ['A', 'B']);
  });

  it('into a farm that gives no token, or back from it in two parts', () => {
    nothingSold([tx('2024-03-01', 'A', 'defi-deposit', { out: '5 LPX' }), ...leave('2024-06-01'), tx('2024-06-20', 'A', 'defi-withdrawal', { in: '5 LPX' }), ...leave('2024-07-01')], ['A']);
    nothingSold([tx('2024-03-01', 'A', 'defi-deposit', { out: '10 LPX' }), tx('2024-05-31', 'A', 'defi-withdrawal', { in: '5 LPX' }), ...leave('2024-06-01'), tx('2024-06-30', 'A', 'defi-withdrawal', { in: '5 LPX' }), ...leave('2024-07-01')], ['A']);
  });

  it('out of a vault in two parts', () => {
    nothingSold([tx('2024-03-01', 'A', 'receipt-token', { out: '10 LPX', in: '8 FARM' }), tx('2024-05-31', 'A', 'receipt-token', { out: '4 FARM', in: '5 LPX' }), ...leave('2024-06-01'), tx('2024-06-30', 'A', 'receipt-token', { out: '4 FARM', in: '5 LPX' }), ...leave('2024-07-01')], ['A']);
  });

  it('sold: half of each coin is sold, and the other half comes back without an exchange', () => {
    const r = calculate({ transactions: [...enter, tx('2024-04-01', 'A', 'trade', { out: '5 LPX', in: '2000 EUR' }), ...leave('2024-06-01')], prices: p });
    // 2,000 − (500 + 1,000)
    expect(r.disposals.map((d) => [d.asset, d.costEur, d.taxableGainEur])).toEqual([['LPX', '1500', '500']]);
    expect(problems(r)).toEqual([]);
  });

  it('after a move the older of two deposits is still the first to go', () => {
    const q = prices(['2023-02-01', '2024-02-01', '2024-06-01'].flatMap((d) => [at('ETH', d, '3000'), at('USDC', d, '1')]));
    const two = (moved: boolean) => {
      const wallet = moved ? 'B' : 'A';
      const deposit = (year: number, eth: string) => [
        tx(`${year}-01-01`, 'A', 'trade', { out: `${eth} EUR`, in: '1 ETH' }),
        tx(`${year}-01-02`, 'A', 'trade', { out: '1000 EUR', in: '1000 USDC' }),
        tx(`${year}-02-01`, 'A', 'liquidity-pool', { out: '1 ETH', in: '5 LPX' }),
        tx(`${year}-02-01`, 'A', 'liquidity-pool', { out: '1000 USDC', in: '5 LPX' }),
      ];
      return calculate({
        transactions: [
          ...funded('A'),
          ...deposit(2023, '1000'),
          ...deposit(2024, '2000'),
          ...(moved ? [tx('2024-03-01T10:00:00Z', 'A', 'withdrawal', { out: '20 LPX' }), tx('2024-03-01T10:05:00Z', 'B', 'deposit', { in: '20 LPX' })] : []),
          tx('2024-06-01', wallet, 'liquidity-pool', { out: '5 LPX', in: '0.2 ETH' }),
          tx('2024-06-01', wallet, 'liquidity-pool', { out: '5 LPX', in: '3400 USDC' }),
        ],
        prices: q,
      });
    };
    // the deposit of 2023 held 1 ETH: 0.8 of it went for 2,400 USDC, bought more than a year ago
    for (const moved of [false, true]) expect(two(moved).disposals.map((d) => [d.asset, d.amount, d.taxFreeGainEur, d.taxableGainEur])).toEqual([['ETH', '0.8', '1600', '0']]);
  });

  it('the pieces of a purchase do not multiply when coins go in and out again and again', () => {
    const day = (n: number) => new Date(Date.UTC(2024, 1, n)).toISOString();
    const rounds = Array.from({ length: 40 }, (_, i) => [
      tx(day(2 * i + 2), 'A', 'defi-deposit', { out: '3 LPX' }),
      tx(day(2 * i + 3), 'A', 'defi-withdrawal', { in: '3 LPX' }),
    ]).flat();
    expect(calculate({ transactions: [...enter, ...rounds], prices: p }).openLots.length).toBeLessThan(50);
    const coins = Array.from({ length: 40 }, (_, i) => [
      tx(day(3 * i + 90), 'A', 'liquidity-pool', { out: '5 LPX', in: '1 ETH' }),
      tx(day(3 * i + 90), 'A', 'liquidity-pool', { out: '5 LPX', in: '2000 USDC' }),
      tx(day(3 * i + 91), 'A', 'liquidity-pool', { out: '1 ETH', in: '5 LPX' }),
      tx(day(3 * i + 91), 'A', 'liquidity-pool', { out: '2000 USDC', in: '5 LPX' }),
    ]).flat();
    expect(calculate({ transactions: [...enter, ...coins], prices: p }).openLots.length).toBeLessThan(50);
  });
});

describe('a share of a pool inside another token', () => {
  const day = '2024-06-02';
  const p = prices([at('ETH', '2024-02-01', '2000'), at('USDC', '2024-02-01', '0.9'), at('ETH', day, '3000'), at('USDC', day, '0.9')]);
  const enter = [
    ...funded('A'),
    tx('2024-01-01', 'A', 'trade', { out: '2000 EUR', in: '1 ETH' }),
    tx('2024-01-02', 'A', 'trade', { out: '1800 EUR', in: '2000 USDC' }),
    tx('2024-02-01', 'A', 'liquidity-pool', { out: '1 ETH', in: '25 UNIV2' }),
    tx('2024-02-01', 'A', 'liquidity-pool', { out: '2000 USDC', in: '25 UNIV2' }),
  ];
  const vault = (token: string) => [tx('2024-02-02', 'A', 'receipt-token', { out: '50 UNIV2', in: `50 ${token}` }), tx('2024-06-01', 'A', 'receipt-token', { out: `50 ${token}`, in: '50 UNIV2' })];
  const leave = (eth: string, usdc: string) => [tx(day, 'A', 'liquidity-pool', { out: '25 UNIV2', in: `${eth} ETH` }), tx(day, 'A', 'liquidity-pool', { out: '25 UNIV2', in: `${usdc} USDC` })];

  it.each(['FARM', 'mooUNIV2', 'UNIV2-gauge'])('in a vault (%s) it remembers the pool: more of both coins is income', (token) => {
    const r = calculate({ transactions: [...enter, ...vault(token), ...leave('1.01', '2020')], prices: p });
    // 0.01 ETH = 30 €, 20 USDC = 18 €
    expect(r.incomes.map((i) => [i.asset, i.valueEur])).toEqual([['ETH', '30'], ['USDC', '18']]);
    expect([r.disposals, problems(r)]).toEqual([[], []]);
  });

  it('… and another mix is an exchange', () => {
    const r = calculate({ transactions: [...enter, ...vault('FARM'), ...leave('0.8', '2700')], prices: p });
    // 0.2 ETH (cost 400 €) for 700 USDC = 630 €
    expect(r.disposals.map((d) => [d.asset, d.amount, d.proceedsEur, d.taxableGainEur])).toEqual([['ETH', '0.2', '630', '230']]);
    expect([r.incomes, problems(r)]).toEqual([[], []]);
  });

  // 1,000 USDC + 1,000 USDT → 1,000 3CRV; 1,000 3CRV + 1,000 FRAX → 2,000 FRAX3CRV. No share has a price.
  const coins = prices(['2024-02-01', '2024-02-02', '2024-06-01', day].flatMap((d) => ['USDC', 'USDT', 'FRAX'].map((a) => at(a, d, '0.9'))));
  const metapool = [
    ...funded('A'),
    ...['USDC', 'USDT', 'FRAX'].map((a) => tx('2024-01-02', 'A', 'trade', { out: '900 EUR', in: `1000 ${a}` })),
    tx('2024-02-01', 'A', 'liquidity-pool', { out: '1000 USDC', in: '500 3CRV' }),
    tx('2024-02-01', 'A', 'liquidity-pool', { out: '1000 USDT', in: '500 3CRV' }),
    tx('2024-02-02', 'A', 'liquidity-pool', { out: '1000 3CRV', in: '1000 FRAX3CRV' }),
    tx('2024-02-02', 'A', 'liquidity-pool', { out: '1000 FRAX', in: '1000 FRAX3CRV' }),
  ];
  const cost = (r: ReturnType<typeof calculate>) => ['USDC', 'USDT', 'FRAX'].map((a) => [holdings(r, 'A', a).lots, holdings(r, 'A', a).cost]);

  it('in a second pool it is a coin of that pool, not a way out of the first', () => {
    const r = calculate({
      transactions: [
        ...metapool,
        tx('2024-06-01', 'A', 'liquidity-pool', { out: '1000 FRAX3CRV', in: '1000 3CRV' }),
        tx('2024-06-01', 'A', 'liquidity-pool', { out: '1000 FRAX3CRV', in: '1000 FRAX' }),
        tx(day, 'A', 'liquidity-pool', { out: '500 3CRV', in: '1000 USDC' }),
        tx(day, 'A', 'liquidity-pool', { out: '500 3CRV', in: '1000 USDT' }),
      ],
      prices: coins,
    });
    expect([r.disposals, r.incomes, problems(r)]).toEqual([[], [], []]);
    expect(cost(r)).toEqual([[1000, 900], [1000, 900], [1000, 900]]);
  });

  it('left down to the coins in one step, both pools are left', () => {
    const third = (amount: string, asset: string) => tx('2024-06-01', 'A', 'liquidity-pool', { out: `${amount} FRAX3CRV`, in: `1000 ${asset}` });
    const r = calculate({ transactions: [...metapool, third('600', 'USDC'), third('600', 'USDT'), third('800', 'FRAX')], prices: coins });
    expect([r.disposals, r.incomes, problems(r)]).toEqual([[], [], []]);
    expect(cost(r)).toEqual([[1000, 900], [1000, 900], [1000, 900]]);
  });
});

describe('prices of tokens no exchange trades', () => {
  const book = prices([at('ETH', '2024-04-10', '3000'), at('ETH', '2024-05-10', '3000')]);
  const transactions = [
    ...funded('W'),
    tx('2024-01-10', 'W', 'trade', { out: '4000 EUR', in: '2 ETH' }),
    tx('2024-02-01', 'W', 'receipt-token', { out: '2 ETH', in: '2 WETH' }),
    tx('2024-02-02', 'W', 'receipt-token', { out: '2 WETH', in: '100 AWETH' }),
    tx('2024-04-10', 'W', 'interest', { in: '1 AWETH' }),
  ];

  it('are those of the coins they give back, and the explanation says so', () => {
    const r = calculate({ transactions, prices: book });
    expect(problems(r)).toEqual([]);
    expect(r.incomes[0]!.valueEur).toBe('60');
    expect(textOf(r.incomes[0]!.explanation)).toContain('1 AWETH is valued as the 0.02 ETH it gives back');
    expect(r.tokenRates.map((t) => [t.token, t.asset, t.perToken])).toEqual([['WETH', 'ETH', '1'], ['AWETH', 'WETH', '0.02']]);
  });

  it('are asked for and looked up outside the calculation as well', () => {
    const { tokenRates } = calculate({ transactions, prices: book });
    const may = ts('2024-05-10');
    expect(withTokenRequests([{ asset: 'AWETH', timestamp: may }], tokenRates).map((q) => q.asset)).toEqual(['AWETH', 'WETH', 'ETH']);
    expect(withTokenRequests([{ asset: 'AWETH', timestamp: ts('2024-01-20') }], tokenRates)).toHaveLength(1); // before the deposit nothing is known
    expect(withTokenPrices(book, tokenRates).get('AWETH', may)).toMatchObject({ asset: 'AWETH', eur: '60', standsFor: { asset: 'ETH', amount: '0.02' } });
  });
});
