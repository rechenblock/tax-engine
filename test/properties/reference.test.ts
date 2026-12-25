import { describe, expect, it } from 'vitest';
import { Decimal, ZERO, isFiat } from '../../src/model/index.js';
import { SCOPES, history, priceOf, run } from './random-history.js';
import { referenceCalculation } from './reference.js';

/*
 * The engine against a second, deliberately simple calculation (testing/reference.ts) on random histories: every sale,
 * every year and the coins left must be the same to the cent. invariants.test.ts checks that the figures fit together;
 * this checks that they are the right ones.
 */

const SEEDS = Array.from({ length: 60 }, (_, i) => 5000 + i * 104_729);
/** Same to the cent. */
const near = (a: Decimal, b: Decimal) => a.minus(b).abs().lessThan('0.005');
const show = (x: Record<string, Decimal>) => Object.entries(x).map(([k, v]) => `${k} ${v.toFixed(4)}`).join(', ');

function compare(seed: number, wide: boolean): string[] {
  const transactions = history(seed, { wide });
  const differences: string[] = [];
  for (const scope of SCOPES) {
    const engine = run(transactions, scope);
    const reference = referenceCalculation(transactions, priceOf, scope === 'universal');
    const check = (what: string, a: Record<string, Decimal>, b: Record<string, Decimal>) => {
      if (Object.keys(b).some((k) => !near(a[k]!, b[k]!))) differences.push(`seed ${seed} ${scope}, ${what}: engine ${show(a)}; reference ${show(b)}`);
    };

    const sales = new Map<string, { taxable: Decimal; taxFree: Decimal }>();
    for (const d of engine.disposals) {
      const s = sales.get(d.txId) ?? { taxable: ZERO, taxFree: ZERO };
      sales.set(d.txId, { taxable: s.taxable.plus(d.taxableGainEur), taxFree: s.taxFree.plus(d.taxFreeGainEur) });
    }
    for (const id of new Set([...sales.keys(), ...reference.sales.keys()])) {
      const nothing = { taxable: ZERO, taxFree: ZERO };
      check(id, sales.get(id) ?? nothing, { ...(reference.sales.get(id) ?? nothing) });
    }

    for (const y of engine.years) {
      const r = reference.years.get(y.year) ?? { taxable: ZERO, taxFree: ZERO, income: ZERO };
      check(`year ${y.year}`, { taxable: new Decimal(y.privateSales.netEur), taxFree: new Decimal(y.privateSales.taxFreeGainEur), income: new Decimal(y.otherIncome.totalEur) }, { ...r });
    }
    expect([...reference.years.keys()].filter((year) => !engine.years.some((y) => y.year === year)), `seed ${seed} ${scope}: years`).toEqual([]);

    const left = new Map<string, { amount: Decimal; cost: Decimal }>();
    for (const l of engine.openLots.filter((l) => !isFiat(l.asset))) {
      const key = `${scope === 'universal' ? '' : l.wallet}|${l.asset}`;
      const was = left.get(key) ?? { amount: ZERO, cost: ZERO };
      left.set(key, { amount: was.amount.plus(l.remainingAmount), cost: was.cost.plus(l.remainingCostEur) });
    }
    for (const [key, lots] of reference.held) {
      const total = lots.reduce((a, l) => ({ amount: a.amount.plus(l.amount), cost: a.cost.plus(l.cost) }), { amount: ZERO, cost: ZERO });
      const was = left.get(key) ?? { amount: ZERO, cost: ZERO };
      check(`left ${key}`, { cost: was.cost }, { cost: total.cost });
      if (!was.amount.equals(total.amount)) differences.push(`seed ${seed} ${scope}, left ${key}: engine ${was.amount.toFixed()}; reference ${total.amount.toFixed()}`);
    }
  }
  return differences;
}

describe('the engine and the reference calculation agree to the cent', () => {
  it('the wide histories hold what they are made for: fees in each coin of a trade, sales on the last and the first day of the year', () => {
    const histories = SEEDS.map((seed) => history(seed, { wide: true }));
    const trades = histories.flat().filter((t) => t.label === 'trade' && t.fee && t.fee.asset !== 'EUR');
    expect(trades.filter((t) => t.fee!.asset === t.outgoing!.asset).length).toBeGreaterThan(100);
    expect(trades.filter((t) => t.fee!.asset === t.incoming!.asset).length).toBeGreaterThan(100);
    expect(trades.filter((t) => t.fee!.asset !== t.incoming!.asset && t.fee!.asset !== t.outgoing!.asset).length).toBeGreaterThan(100);
    const lots = histories.flatMap((h) => run(h).disposals.flatMap((d) => d.matches.map((m) => ({ sold: d.date, ...m }))));
    const yearAfter = (date: string, days: number) => new Date(Date.UTC(Number(date.slice(0, 4)) + 1, Number(date.slice(5, 7)) - 1, Number(date.slice(8)) + days)).toISOString().slice(0, 10);
    expect(lots.filter((m) => m.acquiredDate && m.sold === yearAfter(m.acquiredDate, 0)).length).toBeGreaterThan(60);
    expect(lots.filter((m) => m.acquiredDate && m.sold === yearAfter(m.acquiredDate, 1)).length).toBeGreaterThan(60);
  });

  it('on purchases, sales, swaps, transfers, rewards and missing history', () => {
    expect(SEEDS.flatMap((seed) => compare(seed, false)).slice(0, 10)).toEqual([]);
  });

  it('with fees in coins, payments, gifts, airdrops and trades around midnight', () => {
    expect(SEEDS.flatMap((seed) => compare(seed, true)).slice(0, 10)).toEqual([]);
  });
});
