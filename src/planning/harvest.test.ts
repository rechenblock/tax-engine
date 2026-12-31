import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { createFormatter, renderExplanation } from '../explain/render.js';
import { EMPTY_PRICE_BOOK } from '../valuation/price-book.js';
import { ts, tx } from '../../test/helpers.js';
import type { EngineInput, LossHarvestPlan } from '../types.js';
import { planLossHarvest } from './harvest.js';
import { simulateSale } from './simulate.js';

const fmt = createFormatter('de-DE');
const text = (plan: LossHarvestPlan) => renderExplanation(plan.explanation, fmt, 'de').join('\n');

/**
 * Ex: 1 BTC from 2025 (tax-free by June 2026), 1 BTC bought 2026-02-01 at 60,000 €, 0.5 BTC bought 2026-03-01 at 30,000 €.
 * Cold: 1 BTC bought 2026-04-01 at 35,000 € (in profit at 40,000 €).
 * ETH bought and sold in 2026 with a gain of 1,500 € → the year reaches the 1,000 € Freigrenze (excess 500 €).
 */
const transactions = [
  tx('2025-01-10', 'Ex', 'trade', { out: '10000 EUR', in: '1 BTC' }),
  tx('2026-01-05', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' }),
  tx('2026-02-01', 'Ex', 'trade', { out: '60000 EUR', in: '1 BTC' }),
  tx('2026-03-01', 'Ex', 'trade', { out: '30000 EUR', in: '0.5 BTC' }),
  tx('2026-03-10', 'Ex', 'trade', { out: '1 ETH', in: '2500 EUR' }),
  tx('2026-04-01', 'Cold', 'trade', { out: '35000 EUR', in: '1 BTC' }),
];
const input: EngineInput = { transactions, prices: EMPTY_PRICE_BOOK };
const june = { timestamp: ts('2026-06-01'), pricesEur: { BTC: '40000' } };

describe('planLossHarvest', () => {
  it('sells each FIFO queue up to its largest loss that counts, tax-free coins in front included', () => {
    const plan = planLossHarvest(calculate(input), june);
    expect(plan).toMatchObject({ year: 2026, date: '2026-06-01', availableLossEur: '30000', targetLossEur: '500.01', unpriced: [] });
    expect(plan.headroom).toMatchObject({ status: 'reached', amountEur: '1500', excessEur: '500' });
    expect(plan.candidates).toHaveLength(1); // Cold is in profit
    const [ex] = plan.candidates;
    expect(ex).toMatchObject({
      asset: 'BTC',
      wallet: 'Ex',
      amount: '2.5',
      proceedsEur: '100000',
      costEur: '100000',
      taxableResultEur: '-30000',
      taxFreeAmount: '1',
      taxFreeGainEur: '30000',
      taxableGainAmount: '0',
      sellBy: '2026-12-31',
    });
    expect(ex!.lots.map((l) => [l.acquiredDate, l.status, l.gainEur])).toEqual([
      ['2025-01-10', 'tax-free', '30000'],
      ['2026-02-01', 'taxable', '-20000'],
      ['2026-03-01', 'taxable', '-10000'],
    ]);
  });

  it('finds the smallest sale whose loss is more than the excess over the Freigrenze', () => {
    const plan = planLossHarvest(calculate(input), june);
    // the tax-free BTC first, then 500.01 / 20,000 → 0.0250005 of the second lot — exactly 500 € would not be enough
    expect(plan.targetSales).toEqual([{ asset: 'BTC', wallet: 'Ex', amount: '1.0250005', proceedsEur: '41000.02', lossEur: '500.01' }]);
    const t = text(plan);
    expect(t).toMatch(/Ein realisierter Verlust von mehr als 500,00\s€ bringt das Jahr unter die Freigrenze/);
    expect(t).toMatch(/Das Nettoergebnis sinkt auf 999,99\s€/);
    expect(t).toContain('zuerst ältere, schon steuerfreie Coins');
    expect(t).toContain('keine Wash-Sale-Regel');
    expect(t).toContain('zuerst in das Jahr 2025 zurückgetragen'); // 30,000 € loss > 1,500 € gain
    expect(plan.explanation.find((s) => s.message.key === 'harvest.rebuy')?.rule).toBe('DE.23.LOSS_REALISATION');
  });

  it('sells borrowed coins in their turn, and says that their result is open', () => {
    // borrowed the day before 1 ETH was bought at 3,000 €; the BTC sold with 1,500 € of gain make the year taxable
    const lent = [
      tx('2026-01-05', 'Ex', 'trade', { out: '1000 EUR', in: '0.1 BTC' }),
      tx('2026-02-10', 'Ex', 'trade', { out: '0.1 BTC', in: '2500 EUR' }),
      tx('2026-03-01', 'Ex', 'loan-received', { in: '1 ETH' }),
      tx('2026-03-02', 'Ex', 'trade', { out: '3000 EUR', in: '1 ETH' }),
    ];
    const data: EngineInput = { transactions: lent, prices: EMPTY_PRICE_BOOK };
    const plan = planLossHarvest(calculate(data), { ...june, pricesEur: { ETH: '1000' } });
    expect(plan.candidates).toMatchObject([{ amount: '2', borrowedAmount: '1', taxFreeAmount: '0', taxableResultEur: '-2000' }]);
    expect(plan.candidates[0]!.lots.map((l) => [l.status, l.gainEur])).toEqual([['borrowed', '0'], ['taxable', '-2000']]);
    // 500.01 / 2,000 of the own coin, behind the borrowed one
    expect(plan.targetSales).toMatchObject([{ amount: '1.250005', lossEur: '500.01' }]);
    const sale = simulateSale(data, { asset: 'ETH', amount: '1.250005', priceEur: '1000', timestamp: june.timestamp });
    expect(sale).toMatchObject({ status: 'ok', taxableGainEur: '-500.01', year: { after: { status: 'below' } } });
    expect(text(plan)).toContain('verkaufen zuerst geliehene Coins');
  });

  it('looks for nothing where only borrowed coins are held, not even for a price', () => {
    const plan = planLossHarvest(calculate({ transactions: [tx('2026-03-01', 'Ex', 'loan-received', { in: '1 ETH' })], prices: EMPTY_PRICE_BOOK }), june);
    expect([plan.candidates, plan.unpriced]).toEqual([[], []]);
  });

  it('with room for the price the smallest sale still suffices when the coins are dearer by then', () => {
    const plan = planLossHarvest(calculate(input), { ...june, priceMargin: '0.05' });
    // at 42,000 € the second lot loses 18,000 €: 500.01 / 18,000 → 0.02777834 of it, which lose 555.57 € at 40,000 €
    expect(plan.targetMargin).toBe('0.05');
    expect(plan.targetSales).toEqual([{ asset: 'BTC', wallet: 'Ex', amount: '1.02777834', proceedsEur: '41111.1336', lossEur: '555.5668' }]);
    expect(text(plan)).toContain('wenn die Coins beim Verkauf bis zu 5 % teurer sind');
    for (const priceEur of ['40000', '42000'])
      expect(simulateSale(input, { asset: 'BTC', amount: plan.targetSales![0]!.amount, priceEur, timestamp: june.timestamp })).toMatchObject({ year: { after: { status: 'below' } } });
    // without: as before, and nothing said about it
    expect(planLossHarvest(calculate(input), june)).toMatchObject({ targetMargin: null, targetSales: [{ amount: '1.0250005' }] });
  });

  it('losses that are not enough for the higher price are suggested without room for it', () => {
    // 1,500 € of gain, ETH that lost 510 €: at a price 5 % higher only 412.50 €
    const plan = planLossHarvest(calculate({ transactions: [...transactions.slice(1, 2), transactions[4]!, tx('2026-03-20', 'Ex', 'trade', { out: '2460 EUR', in: '1 ETH' })], prices: EMPTY_PRICE_BOOK }), {
      timestamp: june.timestamp,
      pricesEur: { ETH: '1950' },
      priceMargin: '0.05',
    });
    expect(plan).toMatchObject({ targetMargin: null, targetSales: [{ asset: 'ETH', lossEur: expect.stringMatching(/^500\.01/) }] });
    expect(text(plan)).not.toContain('teurer sind');
  });

  it('says what of the gain is taxed, before and after, when losses of earlier years are set off', () => {
    const buy = (day: string, asset: string, cost: number) => tx(day, 'Ex', 'trade', { out: `${cost} EUR`, in: `1 ${asset}` });
    const sell = (day: string, asset: string, proceeds: number) => tx(day, 'Ex', 'trade', { out: `1 ${asset}`, in: `${proceeds} EUR` });
    /** +5,000 € in 2026 and ETH that lost 800 €. */
    const plan = (carried: string) =>
      planLossHarvest(calculate({ transactions: [buy('2026-01-10', 'BTC', 30000), sell('2026-02-10', 'BTC', 35000), buy('2026-03-10', 'ETH', 2800)], prices: EMPTY_PRICE_BOOK, taxInputs: { lossCarryForward: { 2025: carried } } }), {
        timestamp: ts('2026-06-01'),
        pricesEur: { ETH: '2000' },
      });
    expect(plan('9000')).toMatchObject({ headroom: { taxableEur: '0', lossesUsedEur: '5000', lossesLeftEur: '4000' }, targetSales: null, taxableAfterEur: '0' });
    expect(text(plan('9000'))).toContain('mindern den Gewinn bereits um 5.000,00');
    expect(text(plan('9000'))).not.toMatch(/€ statt/);
    expect(plan('4500')).toMatchObject({ headroom: { taxableEur: '500', lossesLeftEur: '0' }, taxableAfterEur: '0' });
    expect(plan('1000')).toMatchObject({ headroom: { taxableEur: '4000' }, taxableAfterEur: '3200' });
    expect(text(plan('1000'))).toMatch(/Zu versteuern sind 3\.200,00\s€ statt 4\.000,00\s€/);
  });

  it('names a loss that lies behind a larger gain: no sale realises it alone', () => {
    const bought = [tx('2026-01-10', 'Ex', 'trade', { out: '30000 EUR', in: '1 BTC' }), tx('2026-02-10', 'Ex', 'trade', { out: '15000 EUR', in: '0.3 BTC' })];
    const plan = planLossHarvest(calculate({ transactions: bought, prices: EMPTY_PRICE_BOOK }), june);
    expect(plan).toMatchObject({ candidates: [], behindGains: [{ asset: 'BTC', wallet: 'Ex', lossEur: '3000', gainEur: '10000' }] });
    expect(text(plan)).toContain('Anschaffungen mit einem Verlust, der sich nicht allein realisieren lässt: BTC');
    expect(text(plan)).not.toContain('Es gibt keinen Verlust');
    // coins that only gained: no loss at all
    const gained = planLossHarvest(calculate({ transactions: bought.slice(0, 1), prices: EMPTY_PRICE_BOOK }), june);
    expect(gained.behindGains).toEqual([]);
    expect(text(gained)).toContain('Es gibt keinen Verlust');
    // a wallet that offers its loss is not named as well
    expect(planLossHarvest(calculate(input), june).behindGains).toEqual([]);
  });

  it('stops before a lot whose gain would eat up more than the losses after it bring', () => {
    // Ex2: a loss lot (−5,000), then a big gain lot (+8,000), then a small loss lot (−1,000): stop after the first
    const r = calculate({
      transactions: [
        tx('2026-02-01', 'Ex2', 'trade', { out: '45000 EUR', in: '1 BTC' }),
        tx('2026-02-15', 'Ex2', 'trade', { out: '32000 EUR', in: '1 BTC' }),
        tx('2026-03-01', 'Ex2', 'trade', { out: '41000 EUR', in: '1 BTC' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    const [c] = planLossHarvest(r, june).candidates;
    expect(c).toMatchObject({ amount: '1', taxableResultEur: '-5000', taxableGainAmount: '0' });
  });

  it('gives the day before a loss lot becomes tax-free as the last day', () => {
    const r = calculate({ transactions: [tx('2025-09-01', 'Ex', 'trade', { out: '50000 EUR', in: '1 BTC' })], prices: EMPTY_PRICE_BOOK });
    const plan = planLossHarvest(r, june);
    expect(plan.candidates[0]).toMatchObject({ sellBy: '2026-09-01', taxableResultEur: '-10000' });
    // the year has no gain: the loss only enlarges the loss of the year
    expect(plan.targetLossEur).toBeNull();
    expect(plan.targetSales).toBeNull();
    expect(text(plan)).toContain('Bisher kein Nettogewinn');
  });

  it('with a pooled cost basis: one queue per coin across all wallets', () => {
    const plan = planLossHarvest(calculate({ ...input, settings: { costBasisScope: 'universal' } }), june);
    expect(plan.candidates).toHaveLength(1);
    // 1 tax-free + the two loss lots of Ex; the Cold lot (gain 5,000 €) comes after them and is left out
    expect(plan.candidates[0]).toMatchObject({ wallet: null, amount: '2.5', taxableResultEur: '-30000' });
    expect(text(plan)).toContain('aller Wallets (walletübergreifendes FIFO)');
  });

  it('below the limit: a loss only helps beyond the year’s gain', () => {
    const small = transactions.map((t) => (t.incoming?.amount === '2500' ? { ...t, incoming: { asset: 'EUR', amount: '1600' } } : t)); // ETH gain 600 €
    const plan = planLossHarvest(calculate({ transactions: small, prices: EMPTY_PRICE_BOOK }), june);
    expect(plan.headroom.status).toBe('below');
    expect(plan.targetLossEur).toBeNull();
    expect(text(plan)).toMatch(/Ein Verlust bis 600,00\s€ ändert in diesem Jahr nichts/);
  });

  it('not enough loss to get below the limit; coins without a price are named', () => {
    const big = transactions.map((t) => (t.incoming?.amount === '2500' ? { ...t, incoming: { asset: 'EUR', amount: '40000' } } : t)); // ETH gain 39,000 €
    const plan = planLossHarvest(calculate({ transactions: big, prices: EMPTY_PRICE_BOOK }), { timestamp: june.timestamp, pricesEur: {} });
    expect(plan.unpriced).toEqual(['BTC']);
    expect(plan.candidates).toEqual([]);
    const priced = planLossHarvest(calculate({ transactions: big, prices: EMPTY_PRICE_BOOK }), june);
    expect(priced.targetLossEur).toBe('38000.01');
    expect(priced.targetSales).toBeNull();
    expect(text(priced)).toMatch(/Alle Verluste zusammen \(30\.000,00\s€\) senken den Nettogewinn von 39\.000,00\s€ auf 9\.000,00\s€/);
  });

  it('sells the shares of a pool as the engine does: every coin of a deposit alike', () => {
    // 1 ETH (3,000 €, tax-free since January) and 2,000 USDC (2,000 €) are 10 LPX; at 300 € each a share has lost
    const pool: EngineInput = {
      transactions: [
        tx('2025-01-01', 'A', 'trade', { out: '3000 EUR', in: '1 ETH' }),
        tx('2026-02-01', 'A', 'trade', { out: '2000 EUR', in: '2000 USDC' }),
        tx('2026-02-02', 'A', 'liquidity-pool', { out: '1 ETH', in: '5 LPX' }),
        tx('2026-02-02', 'A', 'liquidity-pool', { out: '2000 USDC', in: '5 LPX' }),
        tx('2026-03-01', 'A', 'trade', { out: '1000 EUR', in: '1 BTC' }),
        tx('2026-03-02', 'A', 'trade', { out: '1 BTC', in: '2100 EUR' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    };
    const plan = planLossHarvest(calculate(pool), { timestamp: ts('2026-06-01'), pricesEur: { LPX: '300' } });
    // all of it: the shares for USDC lose 2,000 − 1,500 = 500 €, 50 € with each share sold; 1,100 € − 1,000 € limit + 0.01 are needed
    expect(plan.candidates).toMatchObject([{ asset: 'LPX', amount: '10', taxableResultEur: '-500', taxFreeAmount: '5' }]);
    expect(plan.targetSales).toEqual([{ asset: 'LPX', wallet: 'A', amount: '2.0002', proceedsEur: '600.06', lossEur: '100.01' }]);
    const sold = calculate({ ...pool, transactions: [...pool.transactions, tx('2026-06-01', 'A', 'trade', { out: '2.0002 LPX', in: '600.06 EUR' })] });
    expect(sold.years.find((y) => y.year === 2026)!.privateSales).toMatchObject({ netEur: '999.99' });
  });
});

describe('coins in staking, lending or a protocol', () => {
  const eth = { timestamp: ts('2026-12-01'), pricesEur: { ETH: '2000' } };
  const gain = [tx('2026-01-05', 'Ex', 'trade', { out: '1000 EUR', in: '1 SOL' }), tx('2026-03-10', 'Ex', 'trade', { out: '1 SOL', in: '3000 EUR' })];
  const plan = (...transactions: EngineInput['transactions']) => {
    const all: EngineInput = { transactions: [...gain, ...transactions], prices: EMPTY_PRICE_BOOK };
    const p = planLossHarvest(calculate(all), eth);
    // whatever is suggested, the simulated sale has to give the same
    for (const s of [...p.candidates.map((c) => ({ ...c, lossEur: String(-Number(c.taxableResultEur)) })), ...(p.targetSales ?? [])]) {
      const sale = simulateSale(all, { asset: s.asset, amount: s.amount, priceEur: '2000', timestamp: eth.timestamp, ...(s.wallet ? { wallet: s.wallet } : {}) });
      expect(sale).toMatchObject({ status: 'ok', taxableGainEur: String(-Number(s.lossEur)) });
    }
    return p;
  };

  it('are suggested with what the wallet sells before them, and each coin once', () => {
    // 4 ETH for 12,000 €, 3 of them staked: −1,000 € each
    const p = plan(tx('2026-05-10', 'Ex', 'trade', { out: '12000 EUR', in: '4 ETH' }), tx('2026-06-10', 'Ex', 'defi-deposit', { out: '3 ETH' }));
    expect(p).toMatchObject({ availableLossEur: '4000', targetLossEur: '1000.01' });
    expect(p.candidates).toMatchObject([{ wallet: 'Ex · DeFi', amount: '4', taxableResultEur: '-4000' }]);
    expect(p.targetSales).toMatchObject([{ wallet: 'Ex · DeFi', amount: '1.00001', lossEur: '1000.01' }]);
  });

  it('stay where they are when the free coins make the loss', () => {
    const p = plan(
      tx('2026-05-10', 'Ex', 'trade', { out: '8000 EUR', in: '2 ETH' }),
      tx('2026-06-10', 'Ex', 'trade', { out: '9000 EUR', in: '3 ETH' }),
      tx('2026-07-10', 'Ex', 'defi-deposit', { out: '1 ETH' }),
    );
    expect(p.candidates).toMatchObject([{ wallet: 'Ex · DeFi', amount: '5', taxableResultEur: '-7000' }]);
    expect(p.targetSales).toMatchObject([{ wallet: 'Ex', lossEur: '1000.01' }]);
  });

  it('are no loss when the wallet has to sell a larger gain before them', () => {
    const p = plan(
      tx('2026-04-10', 'Cold', 'trade', { out: '100 EUR', in: '1 ETH' }),
      tx('2026-05-10', 'Ex', 'trade', { out: '3000 EUR', in: '1 ETH' }),
      tx('2026-06-10', 'Ex', 'defi-deposit', { out: '1 ETH' }),
      tx('2026-07-10T10:00:00Z', 'Cold', 'withdrawal', { out: '1 ETH' }),
      tx('2026-07-10T10:20:00Z', 'Ex', 'deposit', { in: '1 ETH' }),
    );
    expect(p.candidates).toEqual([]);
  });
});
