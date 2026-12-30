import { describe, expect, it } from 'vitest';
import { Decimal, homeWallet, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { planLossHarvest } from '../../src/planning/harvest.js';
import { simulateSale } from '../../src/planning/simulate.js';
import { DAY, SCOPES, SEEDS, history, priceOf, run } from './random-history.js';
import { createPriceBook } from '../../src/valuation/price-book.js';
import { collectPriceRequests } from '../../src/price-requests.js';
import type { EngineInput } from '../../src/types.js';

/*
 * The planner against the calculation itself, on random histories whose coins are partly in protocols at the end: a sale
 * that is only thought of has the result of the same sale made, and a suggested loss is the loss the sale makes.
 */

const PROTOCOLS = [undefined, 'Aave', 'Lido'];

/** Some of what each wallet holds at the end goes into protocols, a part of it into one without a name. */
function withDeposits(seed: number, scope: (typeof SCOPES)[number]): { input: EngineInput; end: number } {
  const transactions = history(seed);
  const end = Math.max(...transactions.map((t) => t.timestamp)) + DAY;
  const held = new Map<string, { wallet: string; asset: string; amount: Decimal }>();
  for (const l of run(transactions, 'per-wallet').openLots) {
    if (l.asset === 'EUR') continue;
    const h = held.get(`${l.wallet}|${l.asset}`) ?? { wallet: l.wallet, asset: l.asset, amount: new Decimal(0) };
    held.set(`${l.wallet}|${l.asset}`, { ...h, amount: h.amount.plus(l.remainingAmount) });
  }
  const deposits = [...held.values()].flatMap(({ wallet, asset, amount }, i) =>
    [0.3, 0.2].slice(0, (seed + i) % 3).map((share, k): Transaction => {
      const protocol = PROTOCOLS[(seed + i + k) % 3];
      return {
        id: `in-${i}-${k}`,
        timestamp: end + i,
        wallet,
        label: 'defi-deposit',
        outgoing: { asset, amount: amount.times(share).toDecimalPlaces(8, Decimal.ROUND_DOWN).toString() },
        ...(protocol ? { protocol } : {}),
        source: { importer: 'test', fileName: 'random.csv', line: 0, rawLabel: 'in' },
      };
    }),
  );
  const all = [...transactions, ...deposits.filter((d) => new Decimal(d.outgoing!.amount).greaterThan(0))];
  const prices = createPriceBook(collectPriceRequests({ transactions: all }).map((r) => ({ ...r, eur: priceOf(r.asset, r.timestamp).toString(), source: { provider: 'test', pair: r.asset, method: 'fixed' as const, at: '' } })));
  return { input: { transactions: all, prices, settings: { costBasisScope: scope } }, end: end + 2 * DAY };
}

const near = (a: string | Decimal, b: string | Decimal) => new Decimal(a).minus(b).abs().lessThan('1e-9');

describe('the planner, on random histories with coins in protocols', () => {
  it('a suggested loss is what the simulated sale makes, and no coin is counted twice', () => {
    let fromPlaces = 0;
    for (const seed of SEEDS) {
      for (const scope of SCOPES) {
        const { input, end } = withDeposits(seed, scope);
        const baseline = calculate(input);
        // far enough down that there are losses
        const pricesEur = { BTC: priceOf('BTC', end).times(0.6).toString(), ETH: priceOf('ETH', end).times(0.6).toString() };
        const plan = planLossHarvest(baseline, { timestamp: end, pricesEur });
        const lots = plan.candidates.flatMap((c) => c.lots.map((l) => l.lotId));
        expect(new Set(lots).size, `seed ${seed} ${scope}`).toBe(lots.length);
        const suggested = [...plan.candidates.map((c) => ({ ...c, result: c.taxableResultEur })), ...(plan.targetSales ?? []).map((s) => ({ ...s, result: `-${s.lossEur}` }))];
        for (const s of suggested) {
          const sale = simulateSale(input, { asset: s.asset, amount: s.amount, priceEur: pricesEur[s.asset as 'BTC' | 'ETH'], timestamp: end, ...(s.wallet === null ? {} : { wallet: s.wallet }) }, baseline);
          expect(sale.status, `seed ${seed} ${scope}`).toBe('ok');
          if (sale.status !== 'ok') continue;
          expect(near(sale.taxableGainEur, s.result), `seed ${seed} ${scope} ${s.asset} ${s.wallet}: ${sale.taxableGainEur} instead of ${s.result}`).toBe(true);
          if (sale.broughtBack.length > 0) fromPlaces++;
        }
      }
    }
    expect(fromPlaces).toBeGreaterThan(20);
  }, 60_000);

  it('a sale of everything has the result of taking the coins back and selling them', () => {
    for (const seed of SEEDS) {
      const { input, end } = withDeposits(seed, 'per-wallet');
      const baseline = calculate(input);
      for (const asset of ['BTC', 'ETH']) {
        const lots = baseline.openLots.filter((l) => l.asset === asset);
        const amount = lots.reduce((sum, l) => sum.plus(l.remainingAmount), new Decimal(0));
        if (amount.isZero()) continue;
        const price = priceOf(asset, end).toString();
        const sale = simulateSale(input, { asset, amount: amount.toString(), priceEur: price, timestamp: end }, baseline);
        if (sale.status !== 'ok') throw new Error(`seed ${seed}: ${sale.status}`);
        // every coin at its own cost and date, wherever it is
        const day = sale.date;
        const gain = (taxFree: boolean) =>
          lots.filter((l) => l.taxFreeFrom! <= day === taxFree).reduce((sum, l) => sum.plus(new Decimal(l.remainingAmount).times(price)).minus(l.remainingCostEur), new Decimal(0));
        expect(near(sale.taxableGainEur, gain(false)) && near(sale.taxFreeGainEur, gain(true)), `seed ${seed} ${asset}`).toBe(true);
        expect(sale.legs.every((l) => homeWallet(l.wallet) === l.wallet)).toBe(true);
      }
    }
  }, 60_000);
});
