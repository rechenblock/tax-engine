import { describe, expect, it } from 'vitest';
import { isFiat, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { funded, holdings, prices, textOf, tx } from '../helpers.js';
import { SEEDS, history, run as randomRun } from '../properties/random-history.js';
import type { EngineResult, EngineSettings, UserOverrides } from '../../src/types.js';

/**
 * Forced liquidations (DE.23.LIQUIDATION): the platform sells collateral to pay a debt. By default a sale for what the
 * coins brought; under the other view (`forcedLiquidation: 'neutral'`) the coins leave without a gain or a loss.
 */

const NEUTRAL: Partial<EngineSettings> = { forcedLiquidation: 'neutral' };
const year = (r: EngineResult, y: number) => r.years.find((x) => x.year === y)!.privateSales;
const questions = (r: EngineResult) => r.issues.filter((i) => i.code === 'forced-liquidation');

describe('collateral of a loan, sold by the lender', () => {
  const PRICES = prices([
    { asset: 'BTC', date: '2025-03-10', eur: '60000' },
    { asset: 'USDT', date: '2025-02-01', eur: '0.95' },
    { asset: 'USDT', date: '2025-03-10', eur: '0.9' },
  ]);
  // 0.5 BTC for 40,000 € as collateral; 20,000 USDT borrowed and sold; 0.32 BTC sold at the liquidation for 20,000 USDT
  const forced = tx('2025-03-10', 'Nexo', 'liquidation', { out: '0.32 BTC', in: '20000 USDT', fee: '0.004 BTC' });
  const transactions = [
    ...funded('Nexo'),
    tx('2025-01-10', 'Nexo', 'trade', { out: '40000 EUR', in: '0.5 BTC' }),
    tx('2025-01-11', 'Nexo', 'defi-deposit', { out: '0.5 BTC' }),
    tx('2025-02-01', 'Nexo', 'loan-received', { in: '20000 USDT' }),
    forced,
    tx('2025-03-10T12:00:01Z', 'Nexo', 'loan-repaid', { out: '20000 USDT' }),
  ];
  const run = (settings: Partial<EngineSettings> = {}) => calculate({ transactions, prices: PRICES, settings });

  it('a sale at the price of the liquidation; the fee kept back from the collateral is a selling cost', () => {
    const r = run();
    const sale = r.disposals.find((d) => d.kind === 'liquidation')!;
    // proceeds 18,000 € for 0.32 BTC, 18,225 € with the fee; cost 0.324 × 80,000 €; fee 225 €
    expect(sale).toMatchObject({ txId: forced.id, amount: '0.324', proceedsEur: '18225', costEur: '25920', feesEur: '225', gainEur: '-7920', taxableGainEur: '-7920' });
    expect(sale.explanation.find((s) => s.message.key === 'disposal.liquidationRule')).toMatchObject({ kind: 'rule', rule: 'DE.23.LIQUIDATION' });
    expect(year(r, 2025).netEur).toBe('-7920');
  });

  it('a price below the market is one loss, not two: what came in costs what it is worth', () => {
    // 0.32 BTC are worth 19,200 € at the market and paid off 20,000 USDT worth 18,000 €; the USDT were sold before for 19,000 €
    const sold = tx('2025-02-02', 'Nexo', 'trade', { out: '20000 USDT', in: '19000 EUR' });
    const r = calculate({ transactions: [...transactions, sold].sort((a, b) => a.timestamp - b.timestamp), prices: PRICES });
    expect(r.disposals.find((d) => d.kind === 'liquidation')).toMatchObject({ gainEur: '-7920' });
    expect(r.disposals.find((d) => d.txId === sold.id)).toMatchObject({ proceedsEur: '19000', costEur: '18000', gainEur: '1000' });
    expect(r.disposals.find((d) => d.kind === 'liquidation')!.explanation.map((s) => s.message.key)).toContain('liquidation.price');
  });

  it('the coins come from the collateral, the debt is gone, the rest is still held', () => {
    for (const r of [run(), run(NEUTRAL)]) {
      expect(holdings(r, 'Nexo', 'BTC')).toMatchObject({ lots: 0, ledger: 0 });
      expect(holdings(r, 'Nexo · DeFi', 'BTC')).toMatchObject({ lots: 0.176, ledger: 0.176, cost: 14080 });
      expect(r.loans).toMatchObject([{ asset: 'USDT', outstanding: '0' }]);
    }
  });

  it('the other view: no gain, no loss, the coins leave with what they cost', () => {
    const r = run(NEUTRAL);
    expect(r.disposals.filter((d) => d.asset === 'BTC')).toEqual([]);
    const left = r.neutralEvents.find((n) => n.kind === 'liquidation')!;
    expect(left).toMatchObject({ amount: '0.324', asset: 'BTC' });
    expect(left.explanation.find((s) => s.message.key === 'neutral.liquidation')).toMatchObject({ kind: 'assumption', rule: 'DE.23.LIQUIDATION' });
    expect(questions(r)).toEqual([]);
  });

  it('asks about the disputed view, with its effect on the year; the setting gives exactly that result', () => {
    const r = run();
    const [question, ...more] = questions(r);
    expect(more).toEqual([]);
    expect(question).toMatchObject({ severity: 'info', txIds: [forced.id], wallet: 'Nexo', asset: 'BTC' });
    expect(question!.impact.effects.map((e) => [e.year, e.pot, e.deltaEur, e.basis])).toEqual([[2025, 'private-sales', '7920', 'possibility']]);
    const range = r.ranges.find((x) => x.year === 2025)!.pots.find((p) => p.pot === 'private-sales')!;
    expect([range.lowEur, range.highEur]).toEqual(['-7920', '0']);
    expect(run(NEUTRAL).years).toEqual([]); // nothing taxable left
  });

  it('the pledged coins are sold, not newer ones in the wallet', () => {
    const more = tx('2025-02-15', 'Nexo', 'trade', { out: '30000 EUR', in: '0.4 BTC' });
    const all = [...transactions, more].sort((a, b) => a.timestamp - b.timestamp);
    for (const settings of [{}, NEUTRAL]) {
      const r = calculate({ transactions: all, prices: PRICES, settings });
      expect(holdings(r, 'Nexo', 'BTC')).toMatchObject({ lots: 0.4, ledger: 0.4, cost: 30000 });
      expect(holdings(r, 'Nexo · DeFi', 'BTC')).toMatchObject({ lots: 0.176, ledger: 0.176, cost: 14080 });
      const explained = r.disposals.find((d) => d.kind === 'liquidation') ?? r.neutralEvents.find((n) => n.kind === 'liquidation')!;
      expect(textOf(explained.explanation)).toContain('takes the pledged coins first');
    }
  });

  it('coins held for more than a year are tax-free: nothing to ask', () => {
    const old = [...funded('Nexo'), tx('2024-01-10', 'Nexo', 'trade', { out: '40000 EUR', in: '0.5 BTC' }), { ...forced, fee: undefined }];
    const r = calculate({ transactions: old, prices: PRICES });
    expect(r.disposals.find((d) => d.kind === 'liquidation')).toMatchObject({ taxableGainEur: '0', taxFreeGainEur: '-7600' });
    expect(questions(r)).toEqual([]);
  });
});

describe('what the coins brought is not in the data', () => {
  const PRICES = prices([{ asset: 'ETH', date: '2025-03-10', eur: '2000' }]);
  const taken = tx('2025-03-10', 'Binance', 'liquidation', { out: '1 ETH' });
  const transactions = [...funded('Binance'), tx('2025-01-10', 'Binance', 'trade', { out: '3000 EUR', in: '1 ETH' }), taken];
  const run = (overrides: UserOverrides = {}, settings: Partial<EngineSettings> = {}) => calculate({ transactions, prices: PRICES, overrides, settings });

  it('counts at market value, says so and asks for the amount', () => {
    const r = run();
    const sale = r.disposals.find((d) => d.kind === 'liquidation')!;
    expect(sale).toMatchObject({ proceedsEur: '2000', gainEur: '-1000' });
    expect(sale.explanation.map((s) => [s.kind, s.message.key])).toContainEqual(['assumption', 'liquidation.marketValue']);
    expect(questions(r)).toMatchObject([{ severity: 'warning', impact: { amountEur: '1000' } }]);
    expect(textOf(questions(r)[0]!.explanation)).toContain('how much debt the coins paid off');
  });

  it('with the value entered nothing is assumed; the view stays a question', () => {
    const r = run({ transactionValuesEur: { [taken.id]: '1900' } });
    const sale = r.disposals.find((d) => d.kind === 'liquidation')!;
    expect(sale).toMatchObject({ proceedsEur: '1900', gainEur: '-1100' });
    expect(sale.explanation.map((s) => s.message.key)).not.toContain('liquidation.marketValue');
    expect(questions(r)).toMatchObject([{ severity: 'info' }]);
  });

  it('the other view needs no value', () => {
    const r = run({}, NEUTRAL);
    expect(r.disposals).toEqual([]);
    expect(r.issues).toEqual([]);
    expect(holdings(r, 'Binance', 'ETH')).toMatchObject({ lots: 0, ledger: 0 });
  });

  it('without a price it is a missing price, never a silent 0 €', () => {
    const r = calculate({ transactions, prices: prices([]) });
    expect(r.issues.map((i) => i.code)).toContain('missing-price');
  });
});

describe('a margin account closed by the exchange', () => {
  it('a leveraged purchase: the forced sale gets the interest, like the sale the user would have made', () => {
    const history = (label: 'margin-trade' | 'liquidation') => [
      ...funded('Bitfinex'),
      tx('2025-02-01', 'Bitfinex', 'margin-trade', { out: '9000 EUR', in: '0.1 BTC' }),
      tx('2025-02-10', 'Bitfinex', 'margin-fee', { out: '20 EUR' }),
      tx('2025-02-20', 'Bitfinex', label, { out: '0.1 BTC', in: '7000 EUR', fee: '35 EUR' }),
    ];
    const byUser = calculate({ transactions: history('margin-trade'), prices: prices([]) }).disposals;
    const byExchange = calculate({ transactions: history('liquidation'), prices: prices([]) }).disposals;
    expect(byExchange).toMatchObject([{ kind: 'liquidation', gainEur: '-2055', feesEur: '55' }]);
    expect(byExchange[0]!.gainEur).toBe(byUser[0]!.gainEur);
  });

  it('a short position: the forced purchase replaces the borrowed coins', () => {
    const short = tx('2025-02-01', 'Bitfinex', 'margin-trade', { out: '1 ETH', in: '3000 EUR' });
    const bought = tx('2025-02-20', 'Bitfinex', 'liquidation', { out: '3400 EUR', in: '1 ETH' });
    for (const settings of [{}, NEUTRAL]) {
      const r = calculate({ transactions: [...funded('Bitfinex'), short, bought], prices: prices([]), settings });
      expect(r.disposals).toHaveLength(1);
      expect(r.disposals[0]).toMatchObject({ txId: short.id, gainEur: '-400' });
      expect(r.disposals[0]!.matches[0]).toMatchObject({ short: 'covered', originTxId: bought.id });
      expect(holdings(r, 'Bitfinex', 'ETH')).toMatchObject({ lots: 0, ledger: 0 });
      expect(r.issues).toEqual([]);
    }
  });

  it('a short position in stablecoins: the coins cost what was paid for them, not their market price', () => {
    const r = calculate({
      transactions: [
        tx('2025-01-10', 'Binance', 'margin-trade', { out: '4000 EUR', in: '4300 USDT' }),
        tx('2025-02-01', 'Binance', 'margin-trade', { out: '1 ETH', in: '3300 USDT' }),
        tx('2025-02-20', 'Binance', 'liquidation', { out: '3600 USDT', in: '1 ETH' }),
      ],
      prices: prices([
        { asset: 'ETH', date: '2025-02-01', eur: '3069' }, { asset: 'USDT', date: '2025-02-01', eur: '0.93' },
        { asset: 'ETH', date: '2025-02-20', eur: '3200' }, { asset: 'USDT', date: '2025-02-20', eur: '0.93' },
      ]),
    });
    const short = r.disposals.find((d) => d.asset === 'ETH')!;
    expect(short).toMatchObject({ proceedsEur: '3069', costEur: '3348', gainEur: '-279' }); // 3,600 USDT × 0.93, ETH at the market 3,200 €
    expect(r.disposals.find((d) => d.kind === 'liquidation')).toMatchObject({ asset: 'USDT', proceedsEur: '3348' });
  });
});

describe('on random histories', () => {
  /** Every sale of coins as if the platform had forced it; `swaps`: every swap, too. */
  const forcedSales = (transactions: Transaction[], swaps = true) =>
    transactions.map((t) => (t.label === 'trade' && !isFiat(t.outgoing!.asset) && (swaps || isFiat(t.incoming!.asset)) ? { ...t, label: 'liquidation' as const } : t));
  const figures = (r: EngineResult) => ({
    sales: r.disposals.map((d) => [d.txId, d.asset, d.gainEur, d.taxableGainEur, d.feesEur]),
    years: r.years.map((y) => [y.year, y.privateSales.netEur, y.privateSales.taxFreeGainEur]),
    lots: r.openLots.map((l) => [l.asset, l.wallet, l.remainingAmount, l.remainingCostEur]),
  });

  it('a forced sale for money gives the result of the same sale by the user', () => {
    for (const seed of SEEDS) {
      const all = history(seed, { wide: true });
      const forced = forcedSales(all, false);
      expect(forced.filter((t) => t.label === 'liquidation').length, `seed ${seed}`).toBeGreaterThan(0);
      expect(figures(randomRun(forced)), `seed ${seed}`).toEqual(figures(randomRun(all)));
    }
  });

  it('in the other view the same coins stay, and the forced sales have no result', () => {
    for (const seed of SEEDS) {
      const forced = forcedSales(history(seed));
      const quantities = (r: EngineResult) => r.openLots.map((l) => [l.asset, l.wallet, l.remainingAmount, l.acquiredDate]);
      const sale = randomRun(forced);
      const neutral = randomRun(forced, 'per-wallet', NEUTRAL);
      expect(quantities(neutral), `seed ${seed}`).toEqual(quantities(sale));
      expect(neutral.disposals.filter((d) => d.kind === 'liquidation')).toEqual([]);
    }
  });
});
