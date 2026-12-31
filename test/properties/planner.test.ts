import { describe, expect, it } from 'vitest';
import { Decimal, homeWallet, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { planLossHarvest } from '../../src/planning/harvest.js';
import { simulateSale, simulateSales } from '../../src/planning/simulate.js';
import { saleAmounts } from '../../src/planning/amounts.js';
import { DAY, SCOPES, SEEDS, history, priceOf, run } from './random-history.js';
import { createPriceBook } from '../../src/valuation/price-book.js';
import { collectPriceRequests } from '../../src/price-requests.js';
import type { EngineInput } from '../../src/types.js';

/*
 * The planner against the calculation itself, on random histories whose coins are partly in protocols at the end: a sale
 * that is only thought of has the result of the same sale made, and a suggested loss is the loss the sale makes.
 */

const PROTOCOLS = [undefined, 'Aave', 'Lido'];

/** In two histories of three a lender's coins come into some wallets, in the middle or later, and are not given back. */
function borrowed(seed: number, transactions: readonly Transaction[]): Transaction[] {
  if (seed % 3 === 0) return [];
  return ['BTC', 'ETH', 'BTC', 'ETH'].map((asset, i): Transaction => {
    const at = transactions[Math.floor((transactions.length * (3 + ((seed + i) % 5))) / 8)]!;
    return { id: `loan-${i}`, timestamp: at.timestamp + 1, wallet: at.wallet, label: 'loan-received', incoming: { asset, amount: '0.25' }, source: { importer: 'test', fileName: 'random.csv', line: 0, rawLabel: 'loan' } };
  });
}

/** Some of what each wallet holds at the end, borrowed coins with it, goes into protocols, a part of it into one without a name. */
function withDeposits(seed: number, scope: (typeof SCOPES)[number]): { input: EngineInput; end: number } {
  const bought = history(seed);
  const transactions = [...bought, ...borrowed(seed, bought)];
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

describe('the planner, on random histories with borrowed coins and coins in protocols', () => {
  it('a suggested loss is what the simulated sale makes, and no coin is counted twice', () => {
    let fromPlaces = 0;
    let withBorrowed = 0;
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
          if (sale.lots.some((l) => l.short === 'open')) withBorrowed++;
        }
      }
    }
    expect(fromPlaces).toBeGreaterThan(20);
    expect(withBorrowed).toBeGreaterThan(20);
  }, 60_000);

  it('the amounts up to which nothing is taxed are those of the simulated sale', () => {
    const seen = { free: 0, below: 0, reached: 0, margin: 0, borrowed: 0 };
    for (const seed of SEEDS) {
      for (const scope of SCOPES) {
        const { input, end } = withDeposits(seed, scope);
        const baseline = calculate(input);
        const places = [undefined, ...new Set(baseline.openLots.filter((l) => l.asset !== 'EUR').map((l) => l.wallet))];
        for (const asset of ['BTC', 'ETH'])
          for (const wallet of scope === 'universal' ? [undefined] : places) {
            const priceEur = priceOf(asset, end).times(1.1).toString();
            const asked = { asset, timestamp: end, priceEur, ...(wallet ? { wallet } : {}) };
            const at = (amount: string, price = priceEur) => {
              const sale = simulateSale(input, { ...asked, amount, priceEur: price }, baseline);
              if (sale.status !== 'ok') throw new Error(`seed ${seed} ${scope} ${asset} ${wallet}: ${sale.status} for ${amount}`);
              return sale;
            };
            const name = `seed ${seed} ${scope} ${asset} ${wallet}`;
            const r = saleAmounts(input, asked, baseline);
            if (new Decimal(r.taxFreeAmount).greaterThan(0)) {
              seen.free++;
              expect(at(r.taxFreeAmount).taxableAmount, name).toBe('0');
            }
            // no amount is named that takes borrowed coins: what they bring is open
            const takesBorrowed = (amount: Decimal) => at(amount.toString()).lots.some((l) => l.short === 'open');
            if (r.explanation.some((s) => s.message.key === 'amounts.borrowed')) {
              seen.borrowed++;
              expect([r.taxFreeAmount, r.belowLimitAmount ?? '0'].some((a) => takesBorrowed(new Decimal(a).plus('1e-8'))), name).toBe(true);
            }
            if (r.belowLimitAmount === null) {
              seen.reached++;
              expect(baseline.years.find((y) => y.year === 2024 || y.year === new Date(end).getUTCFullYear()), name).toBeDefined();
              continue;
            }
            if (new Decimal(r.belowLimitAmount).isZero()) continue;
            seen.below++;
            expect(takesBorrowed(new Decimal(r.belowLimitAmount)), name).toBe(false);
            expect(at(r.belowLimitAmount).year.after.status, name).toBe('below');
            const more = new Decimal(r.belowLimitAmount).times('1.01');
            if (more.lessThan(r.availableAmount) && !takesBorrowed(more)) expect(at(more.toString()).year.after.status, name).toBe('reached');
            const roomy = saleAmounts(input, { ...asked, priceMargin: '0.03' }, baseline).belowLimitAmount!;
            if (new Decimal(roomy).greaterThan(0)) {
              seen.margin++;
              expect(at(roomy, new Decimal(priceEur).times('1.03').toString()).year.after.status, name).toBe('below');
            }
          }
      }
    }
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(10);
  }, 60_000);

  it('a loss suggested with room for the price suffices at the higher one', () => {
    let seen = 0;
    for (const seed of SEEDS) {
      for (const scope of SCOPES) {
        const { input, end } = withDeposits(seed, scope);
        for (const otherPrivateSalesEur of ['1500', '4000', '9000']) {
          const withGain = { ...input, taxInputs: { years: { [new Date(end).getUTCFullYear()]: { otherPrivateSalesEur } } } };
          const baseline = calculate(withGain);
          const pricesEur = { BTC: priceOf('BTC', end).times(0.6).toString(), ETH: priceOf('ETH', end).times(0.6).toString() };
          const plan = planLossHarvest(baseline, { timestamp: end, pricesEur, priceMargin: '0.03' });
          if (plan.targetMargin === null) continue;
          seen++;
          for (const rise of [1, 1.03]) {
            const sales = plan.targetSales!.map((s) => ({ asset: s.asset, amount: s.amount, timestamp: end, priceEur: new Decimal(pricesEur[s.asset as 'BTC' | 'ETH']).times(rise).toString(), ...(s.wallet === null ? {} : { wallet: s.wallet }) }));
            const together = simulateSales(withGain, sales, baseline);
            expect(together.years[0]!.after.status, `seed ${seed} ${scope} × ${rise}`).toBe('below');
            if (rise === 1) expect(near(together.taxableGainEur, plan.targetSales!.reduce((a, s) => a.minus(s.lossEur), new Decimal(0))), `seed ${seed} ${scope}`).toBe(true);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(5);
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
        // every coin at its own cost and date, wherever it is; a borrowed one has no result yet
        const day = sale.date;
        const gain = (taxFree: boolean) =>
          lots.filter((l) => l.origin !== 'loan' && l.taxFreeFrom! <= day === taxFree).reduce((sum, l) => sum.plus(new Decimal(l.remainingAmount).times(price)).minus(l.remainingCostEur), new Decimal(0));
        expect(near(sale.taxableGainEur, gain(false)) && near(sale.taxFreeGainEur, gain(true)), `seed ${seed} ${asset}`).toBe(true);
        expect(sale.legs.every((l) => homeWallet(l.wallet) === l.wallet)).toBe(true);
      }
    }
  }, 60_000);
});
