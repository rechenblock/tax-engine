import { describe, expect, it } from 'vitest';
import { Decimal, ZERO, type Transaction } from '../../src/model/index.js';
import { DEFAULT_SETTINGS, type EngineResult, type EngineSettings } from '../../src/types.js';
import { SCOPES, history, priceOf, random, run } from './random-history.js';
import { positions } from './random-positions.js';
import { referenceCalculation } from './reference.js';

/*
 * The engine against a second, deliberately simple calculation (reference.ts) on random histories: every sale,
 * every year and the coins left must be the same to the cent. invariants.test.ts checks that the figures fit together;
 * this checks that they are the right ones.
 */

const SEEDS = Array.from({ length: 60 }, (_, i) => 5000 + i * 104_729);
/** What a setting says instead of its default. */
const OTHER_VIEWS: Partial<EngineSettings> = {
  swapFees: 'acquisition-cost',
  cryptoFeeTreatment: 'neutral',
  airdropSaleTaxable: false,
  lostCoins: 'loss',
  derivativeLossSettlement: 'neutral',
  cryptoLoans: 'market-value',
  receiptTokens: 'swap',
  liquidityPools: 'swap',
  forcedLiquidation: 'neutral',
};
/** Same to the cent. */
const near = (a: Decimal, b: Decimal) => a.minus(b).abs().lessThan('0.005');
const show = (x: Record<string, Decimal>) => Object.entries(x).map(([k, v]) => `${k} ${v.toFixed(4)}`).join(', ');

/** What the two calculations do differently about a history, under these settings. */
function compare(name: string, transactions: Transaction[], settings: Partial<EngineSettings> = {}): string[] {
  const differences: string[] = [];
  for (const scope of SCOPES) {
    const engine = run(transactions, scope, settings);
    const reference = referenceCalculation(transactions, priceOf, { ...DEFAULT_SETTINGS, ...settings, costBasisScope: scope });
    const check = (what: string, a: Record<string, Decimal>, b: Record<string, Decimal>) => {
      if (Object.keys(b).some((k) => !near(a[k]!, b[k]!))) differences.push(`${name} ${scope}, ${what}: engine ${show(a)}; reference ${show(b)}`);
    };

    const sales = new Map<string, { taxable: Decimal; taxFree: Decimal }>();
    for (const d of engine.disposals) {
      const s = sales.get(d.txId) ?? { taxable: ZERO, taxFree: ZERO };
      sales.set(d.txId, { taxable: s.taxable.plus(d.taxableGainEur), taxFree: s.taxFree.plus(d.taxFreeGainEur) });
    }
    for (const { id, label } of transactions) {
      const nothing = { taxable: ZERO, taxFree: ZERO };
      check(`${id} ${label}`, sales.get(id) ?? nothing, { ...(reference.sales.get(id) ?? nothing) });
    }

    for (const y of engine.years) {
      const r = reference.years.get(y.year) ?? { taxable: ZERO, taxFree: ZERO, income: ZERO, capital: ZERO };
      check(
        `year ${y.year}`,
        {
          taxable: new Decimal(y.privateSales.netEur),
          taxFree: new Decimal(y.privateSales.taxFreeGainEur),
          income: new Decimal(y.otherIncome.totalEur),
          capital: new Decimal(y.capitalIncome.netEur),
        },
        { ...r },
      );
      const results = engine.capitalIncome.filter((c) => c.taxYear === y.year).reduce((a, c) => a.plus(c.netEur), ZERO);
      check(`results of ${y.year} one by one`, { capital: results }, { capital: r.capital });
    }
    expect([...reference.years.keys()].filter((year) => !engine.years.some((y) => y.year === year)), `${name} ${scope}: years`).toEqual([]);

    const left = new Map<string, { amount: Decimal; cost: Decimal }>();
    for (const l of engine.openLots.filter((l) => l.asset !== 'EUR')) {
      const key = `${scope === 'universal' ? '' : l.wallet}|${l.asset}`;
      const was = left.get(key) ?? { amount: ZERO, cost: ZERO };
      // what borrowed coins cost is only information: they are not the user's
      left.set(key, { amount: was.amount.plus(l.remainingAmount), cost: was.cost.plus(l.origin === 'loan' ? 0 : l.remainingCostEur) });
    }
    for (const key of new Set([...left.keys(), ...reference.held.keys()])) {
      const lots = reference.held.get(key) ?? [];
      const total = lots.reduce((a, l) => ({ amount: a.amount.plus(l.amount), cost: a.cost.plus(l.cost) }), { amount: ZERO, cost: ZERO });
      const was = left.get(key) ?? { amount: ZERO, cost: ZERO };
      check(`left ${key}`, { cost: was.cost }, { cost: total.cost });
      if (was.amount.minus(total.amount).abs().greaterThan('1e-12')) differences.push(`${name} ${scope}, left ${key}: engine ${was.amount.toFixed()}; reference ${total.amount.toFixed()}`);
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
    expect(SEEDS.flatMap((seed) => compare(`seed ${seed}`, history(seed))).slice(0, 10)).toEqual([]);
  });

  it('with fees in coins, payments, gifts, airdrops and trades around midnight', () => {
    expect(SEEDS.flatMap((seed) => compare(`seed ${seed}`, history(seed, { wide: true }))).slice(0, 10)).toEqual([]);
  });

  it('on coins that leave a wallet and come back to it, with purchases and sales there in between', () => {
    // left out: a history where a movement of another wallet happens to fit one of them as well, which the engine asks about instead
    const paired = (h: Transaction[]) => !run(h).issues.some((i) => i.code === 'unmatched-withdrawal');
    const histories = SEEDS.map((seed) => history(seed, { returns: true, wide: seed % 2 === 0 })).filter(paired);
    expect(histories.length).toBeGreaterThan(50);
    const away = histories.map((h) => run(h)).flatMap((r) => r.transfers.filter((m) => m.cameBack).map((m) => ({ r, m })));
    expect(away.length).toBeGreaterThan(500);
    const time = new Map(histories.flat().map((t) => [t.id, t]));
    const meanwhile = away.filter(({ r, m }) => {
      const [w, d] = [time.get(m.withdrawalId)!, time.get(m.depositId)!];
      return r.disposals.some((x) => x.wallet === w.wallet && x.asset === m.asset && x.txId !== w.id && x.timestamp > w.timestamp && x.timestamp < d.timestamp);
    });
    expect(meanwhile.length).toBeGreaterThan(50);
    expect(histories.flatMap((h) => compare(h[0]!.id, h)).slice(0, 10)).toEqual([]);
  });

  it('on transfers that take hours or days, with something leaving the receiving wallet meanwhile', () => {
    const histories = SEEDS.map((seed) => history(seed, { slow: true, wide: seed % 2 === 0 }));
    const results = histories.map((h) => run(h));
    const meanwhile = results.flatMap((r, i) => {
      const time = new Map(histories[i]!.map((t) => [t.id, t]));
      return r.transfers.flatMap((m) => {
        const [w, d] = [time.get(m.withdrawalId)!, time.get(m.depositId)!];
        return r.disposals.filter((x) => x.wallet === d.wallet && x.asset === m.asset && x.timestamp > w.timestamp && x.timestamp < d.timestamp);
      });
    });
    expect(meanwhile.length).toBeGreaterThan(300);
    // … of coins the wallet had, and of those that were still on their way
    const ahead = meanwhile.filter((d) => d.explanation.some((s) => s.message.key === 'transfer.stillUnderway'));
    expect(ahead.length).toBeGreaterThan(100);
    expect(meanwhile.length - ahead.length).toBeGreaterThan(150);
    expect(histories.flatMap((h) => compare(h[0]!.id, h)).slice(0, 10)).toEqual([]);
  });

  it('the histories of positions hold what they are made for', () => {
    const results = SEEDS.map((seed) => run(positions(seed)));
    const count = (f: (r: EngineResult) => number) => results.reduce((a, r) => a + f(r), 0);
    const covered = (r: EngineResult) => r.disposals.filter((d) => d.matches.some((m) => m.short === 'covered')).length;
    expect(count(covered)).toBeGreaterThan(500);
    expect(count((r) => r.disposals.filter((d) => d.kind === 'liquidation').length)).toBeGreaterThan(50);
    expect(count((r) => r.disposals.filter((d) => d.explanation.some((s) => s.message.key === 'pool.exchanged')).length)).toBeGreaterThan(50);
    expect(count((r) => r.disposals.filter((d) => d.explanation.some((s) => s.message.key === 'margin.costs')).length)).toBeGreaterThan(200);
    expect(count((r) => r.incomes.filter((i) => i.category === 'defi').length)).toBeGreaterThan(300);
    expect(count((r) => r.capitalIncome.length)).toBeGreaterThan(1000);
  });

  it('on loans, collateral, margin, derivatives, tokens for coins, pools and protocols', () => {
    expect(SEEDS.flatMap((seed) => compare(`seed ${seed}`, positions(seed))).slice(0, 10)).toEqual([]);
  });

  it('under the other views of the settings, in any mix', () => {
    const differences = SEEDS.flatMap((seed) => {
      const rnd = random(seed);
      const settings = Object.fromEntries(Object.entries(OTHER_VIEWS).filter(() => rnd() < 0.4)) as Partial<EngineSettings>;
      return compare(`seed ${seed} ${JSON.stringify(settings)}`, rnd() < 0.7 ? positions(seed) : history(seed, { wide: true }), settings);
    });
    expect(differences.slice(0, 10)).toEqual([]);
  });
});
