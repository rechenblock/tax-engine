import { describe, expect, it } from 'vitest';
import { Decimal, ZERO, isFiat, type Transaction, type TxLabel } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import { lotPositionsAt } from '../../src/lots/positions.js';
import { EMPTY_PRICE_BOOK } from '../../src/valuation/price-book.js';
import { COLD, SCOPES, SEEDS, history, random, run } from './random-history.js';
import { positions } from './random-positions.js';
import type { EngineResult } from '../../src/types.js';

/*
 * Properties every result must have, whatever the history: checked on the random histories of random-history.ts.
 * The examples in the other tests show single rules; these find the cases nobody wrote down. Whether the figures
 * themselves are right is checked against a second calculation: reference.test.ts.
 */

const sum = (xs: (string | Decimal)[]) => xs.reduce<Decimal>((a, x) => a.plus(x), ZERO);
/** Equal but for the last of 40 digits that proportional splits may leave. */
const close = (a: string | Decimal, b: string | Decimal) => new Decimal(a).minus(b).abs().lessThan('1e-12');

const row = (id: string, timestamp: number, label: TxLabel, sides: Pick<Transaction, 'incoming' | 'outgoing'>): Transaction => ({ id, timestamp, wallet: 'W', label, ...sides, source: { importer: 'test', fileName: 'test', line: 1, rawLabel: label } });

function deepFreeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) deepFreeze(v);
  }
  return x;
}

/** The figures of every year that a variant of the history must keep (or scale). */
const yearFigures = (r: EngineResult) =>
  new Map(r.years.map((y) => [y.year, { net: y.privateSales.netEur, taxFree: y.privateSales.taxFreeGainEur, income: y.otherIncome.totalEur }]));

describe('every result, on random histories', () => {
  it('the generated histories are what the properties need: transfers, roundings, missing history, every year', () => {
    const results = SEEDS.map((seed) => run(history(seed)));
    const count = (f: (r: EngineResult) => number) => results.reduce((a, r) => a + f(r), 0);
    expect(count((r) => r.transfers.length)).toBeGreaterThan(400);
    expect(count((r) => r.transfers.filter((t) => new Decimal(t.received).greaterThan(t.sent)).length)).toBeGreaterThan(30);
    expect(count((r) => r.disposals.filter((d) => d.hasMissingHistory).length)).toBeGreaterThan(20);
    expect(count((r) => r.incomes.length)).toBeGreaterThan(200);
    expect(count((r) => r.disposals.filter((d) => new Decimal(d.taxFreeGainEur).abs().greaterThan('0.01')).length)).toBeGreaterThan(40);
  });

  it('every withdrawal finds its deposit: the transfers of the history are all paired, none is left over', () => {
    for (const seed of SEEDS) {
      const r = run(history(seed, { returns: seed % 2 === 0 }));
      const codes = r.issues.map((i) => i.code);
      expect(codes.filter((c) => c === 'unmatched-deposit' || c === 'unmatched-withdrawal'), `seed ${seed}`).toEqual([]);
    }
  });

  it('is the same on every run, and never changes what it was given', () => {
    for (const seed of SEEDS) {
      const transactions = deepFreeze(history(seed));
      for (const scope of SCOPES) expect(JSON.stringify(run(transactions, scope)), `seed ${seed} ${scope}`).toBe(JSON.stringify(run(transactions, scope)));
    }
  });

  it('does not depend on the order of the transactions it is given, the list of transfer pairs included', () => {
    for (const seed of SEEDS) {
      const transactions = history(seed, { returns: seed % 2 === 0 });
      const rnd = random(seed);
      const shuffled = transactions.map((t) => [rnd(), t] as const).sort((a, b) => a[0] - b[0]).map(([, t]) => t);
      for (const scope of SCOPES) expect(JSON.stringify(run(shuffled, scope)), `seed ${seed} ${scope}`).toBe(JSON.stringify(run(transactions, scope)));
    }
  });

  it('records of one moment lack no coins because of the order they are listed in', () => {
    // a file that gives only the day, its rows listed as they happened or the newest first
    const day = 24 * 60 * 60_000;
    let moved = 0;
    for (const seed of SEEDS) {
      const listed = history(seed).map((t) => ({ ...t, timestamp: Math.floor(t.timestamp / day) * day }));
      for (const scope of SCOPES) {
        const missing = (r: EngineResult) => sum(r.issues.filter((i) => i.code === 'missing-history').map((i) => i.amount!)).toString();
        const [forward, backward] = [run(listed, scope), run([...listed].reverse(), scope)];
        expect(missing(backward), `seed ${seed} ${scope}`).toBe(missing(forward));
        moved += backward.disposals.filter((d) => d.explanation.some((s) => s.message.key === 'order.sameMoment')).length;
      }
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('the open lots of a coin add up to its balance, in every wallet whose history is complete', () => {
    for (const seed of SEEDS) {
      for (const scope of SCOPES) {
        const r = run(history(seed), scope);
        const where = (wallet: string, asset: string) => (scope === 'universal' ? asset : `${wallet}|${asset}`);
        const incomplete = new Set(r.issues.filter((i) => i.code === 'missing-history' && i.asset).map((i) => where(i.wallet ?? '', i.asset!)));
        const balances = new Map<string, Decimal>();
        const last = new Map<string, string>();
        for (const e of r.ledger) last.set(`${e.wallet}|${e.asset}`, e.balance);
        for (const [key, balance] of last) {
          const [wallet, asset] = key.split('|') as [string, string];
          if (!isFiat(asset)) balances.set(where(wallet, asset), (balances.get(where(wallet, asset)) ?? ZERO).plus(balance));
        }
        const lots = new Map<string, Decimal>();
        for (const l of r.openLots) lots.set(where(l.wallet, l.asset), (lots.get(where(l.wallet, l.asset)) ?? ZERO).plus(l.remainingAmount));
        for (const [key, balance] of balances) {
          if (incomplete.has(key)) continue;
          expect(lots.get(key)?.toString() ?? '0', `seed ${seed} ${scope} ${key}`).toBe(balance.toString());
        }
      }
    }
  });

  it('the lots replayed from their history end at the open lots: the same amounts, the same cost', () => {
    for (const seed of SEEDS) {
      for (const scope of SCOPES) {
        const r = run(history(seed, { returns: seed % 2 === 0 }), scope);
        const end = Math.max(...r.ledger.map((e) => e.timestamp)) + 1;
        const replayed = lotPositionsAt(r.lotHistory, [end])[0]!.filter((p) => !p.amount.isZero());
        const open = new Map<string, { amount: Decimal; cost: Decimal }>();
        for (const l of r.openLots) {
          const was = open.get(`${l.wallet}|${l.asset}`) ?? { amount: ZERO, cost: ZERO };
          open.set(`${l.wallet}|${l.asset}`, { amount: was.amount.plus(l.remainingAmount), cost: was.cost.plus(l.remainingCostEur) });
        }
        expect(replayed.map((p) => `${p.wallet}|${p.asset}`).sort(), `seed ${seed} ${scope}`).toEqual([...open.keys()].sort());
        for (const p of replayed) {
          const lots = open.get(`${p.wallet}|${p.asset}`)!;
          // the costs add up in another order: equal but for the last of 40 digits
          expect([p.amount.toString(), close(p.costEur, lots.cost)], `seed ${seed} ${scope} ${p.wallet} ${p.asset}`).toEqual([lots.amount.toString(), true]);
        }
      }
    }
  });

  it('a sale is the sum of its lots, and its gain is proceeds less cost and fees, taxable and tax-free apart', () => {
    for (const seed of SEEDS) {
      for (const d of run(history(seed)).disposals) {
        const at = `seed ${seed} ${d.id}`;
        expect(sum(d.matches.map((m) => m.amount)).toString(), at).toBe(new Decimal(d.amount).toString());
        expect(close(sum(d.matches.map((m) => m.costEur)), d.costEur), at).toBe(true);
        expect(close(sum(d.matches.map((m) => m.proceedsEur)), d.proceedsEur), at).toBe(true);
        expect(close(sum(d.matches.map((m) => m.feesEur)), d.feesEur), at).toBe(true);
        expect(close(new Decimal(d.proceedsEur).minus(d.costEur).minus(d.feesEur), d.gainEur), at).toBe(true);
        for (const m of d.matches) expect(close(new Decimal(m.proceedsEur).minus(m.costEur).minus(m.feesEur), m.gainEur), `${at} ${m.lotId}`).toBe(true);
        expect(close(sum(d.matches.filter((m) => m.taxable).map((m) => m.gainEur)), d.taxableGainEur), at).toBe(true);
        expect(close(sum(d.matches.filter((m) => !m.taxable).map((m) => m.gainEur)), d.taxFreeGainEur), at).toBe(true);
      }
    }
  });

  it('a year’s private sales are the sum of its sales', () => {
    for (const seed of SEEDS) {
      const r = run(history(seed));
      for (const y of r.years) {
        const sales = r.disposals.filter((d) => d.taxYear === y.year);
        expect(y.privateSales.disposalIds, `seed ${seed} ${y.year}`).toEqual(sales.map((d) => d.id));
        expect(close(sum(sales.map((d) => d.taxableGainEur)), y.privateSales.netEur), `seed ${seed} ${y.year}`).toBe(true);
        expect(close(sum(sales.map((d) => d.taxFreeGainEur)), y.privateSales.taxFreeGainEur), `seed ${seed} ${y.year}`).toBe(true);
        expect(close(sum(r.incomes.filter((i) => i.taxYear === y.year).map((i) => i.valueEur)), y.otherIncome.totalEur), `seed ${seed} ${y.year}`).toBe(true);
      }
    }
  });

  it('coins sent to an own wallet and back change no figure', () => {
    for (const seed of SEEDS) {
      const variant = history(seed, { roundTripFrom: 40 });
      expect(variant.some((t) => t.wallet === COLD), `seed ${seed}`).toBe(true);
      for (const scope of SCOPES) {
        const [a, b] = [yearFigures(run(history(seed), scope)), yearFigures(run(variant, scope))];
        expect([...b.keys()], `seed ${seed} ${scope}`).toEqual([...a.keys()]);
        for (const [year, x] of a) {
          const y = b.get(year)!;
          expect([close(x.net, y.net), close(x.taxFree, y.taxFree), close(x.income, y.income)], `seed ${seed} ${scope} ${year}`).toEqual([true, true, true]);
        }
      }
    }
  });

  it('coins that came at one moment are used up as if each had come a millisecond after the row before', () => {
    const day = Date.UTC(2024, 4, 6, 10);
    let told = 0;
    for (const seed of SEEDS) {
      const rnd = random(seed);
      const some = (most: number) => String(1 + Math.floor(rnd() * most));
      const values: Record<string, string> = {};
      const came = Array.from({ length: 2 + Math.floor(rnd() * 5) }, (_, i) => {
        const [id, coins, eur] = [`in-${i}`, { asset: 'BTC', amount: some(5) }, some(9000)];
        if (rnd() < 0.5) return row(id, day, 'trade', { incoming: coins, outgoing: { asset: 'EUR', amount: eur } });
        values[id] = eur;
        return row(id, day, 'staking', { incoming: coins });
      });
      const sold = [30, 200, 366, 500].map((days, i) => row(`out-${i}`, day + days * 86_400_000, 'trade', { outgoing: { asset: 'BTC', amount: some(3) }, incoming: { asset: 'EUR', amount: some(9000) } }));
      const gains = (rows: Transaction[], costBasisScope: (typeof SCOPES)[number]) =>
        calculate({ transactions: rows, prices: EMPTY_PRICE_BOOK, settings: { costBasisScope }, overrides: { transactionValuesEur: values } }).disposals.map((d) => [d.txId, d.gainEur]);
      for (const scope of SCOPES) {
        const listed = gains([...came, ...sold], scope);
        expect(listed, `seed ${seed} ${scope}`).toEqual(gains([...came.map((t, i) => ({ ...t, timestamp: day + i })), ...sold], scope));
        if (JSON.stringify(listed) !== JSON.stringify(gains([...came.reverse(), ...sold], scope))) told++;
      }
    }
    expect(told).toBeGreaterThan(SEEDS.length);
  });

  it('a purchase booked as two halves at the same moment changes no figure', () => {
    for (const seed of SEEDS) {
      const [a, b] = [yearFigures(run(history(seed))), yearFigures(run(history(seed, { splitFirstBuy: true })))];
      for (const [year, x] of a) {
        const y = b.get(year)!;
        expect([close(x.net, y.net), close(x.taxFree, y.taxFree), close(x.income, y.income)], `seed ${seed} ${year}`).toEqual([true, true, true]);
      }
    }
  });

  it('twice the amounts give twice the gains, losses and income', () => {
    for (const seed of SEEDS) {
      const [a, b] = [yearFigures(run(history(seed))), yearFigures(run(history(seed, { scale: 2 })))];
      for (const [year, x] of a) {
        const y = b.get(year)!;
        const twice = (v: string) => new Decimal(v).times(2);
        expect([close(twice(x.net), y.net), close(twice(x.taxFree), y.taxFree), close(twice(x.income), y.income)], `seed ${seed} ${year}`).toEqual([true, true, true]);
      }
    }
  });

  it('half of the shares of a pool sent away and back, put into a farm or into a vault, change no figure', () => {
    let tried = 0;
    for (const seed of SEEDS) {
      const history = positions(seed).sort((a, b) => a.timestamp - b.timestamp);
      const plain = yearFigures(run(history));
      for (const way of ['transfer', 'farm', 'vault'] as const) {
        const detour = halfOfTheSharesAway(history, way);
        if (!detour) continue;
        tried++;
        const there = yearFigures(run([...history, ...detour]));
        for (const [year, x] of plain) {
          const y = there.get(year)!;
          const near = (a: string, b: string) => new Decimal(a).minus(b).abs().lessThan('0.0001');
          expect([near(x.net, y.net), near(x.taxFree, y.taxFree), near(x.income, y.income)], `seed ${seed} ${way} ${year}`).toEqual([true, true, true]);
        }
      }
    }
    expect(tried).toBeGreaterThan(60);
  });
});

/** Half of the shares a wallet holds leaves it and comes back before anything else happens there. */
function halfOfTheSharesAway(history: readonly Transaction[], way: 'transfer' | 'farm' | 'vault'): Transaction[] | undefined {
  let held = ZERO;
  for (const [i, t] of history.entries()) {
    if (t.outgoing?.asset === 'LP') held = held.minus(t.outgoing.amount);
    if (t.incoming?.asset === 'LP') held = held.plus(t.incoming.amount);
    const next = history[i + 1];
    if (!next || next.timestamp - t.timestamp < 300_000 || held.lessThan(1)) continue;
    const half = { asset: 'LP', amount: held.dividedBy(2).toDecimalPlaces(8, Decimal.ROUND_DOWN).toFixed() };
    const token = { asset: 'FARMX', amount: '7' };
    const row = (n: number, wallet: string, label: TxLabel, sides: Pick<Transaction, 'outgoing' | 'incoming'>): Transaction => ({
      ...{ id: `detour-${n}`, timestamp: t.timestamp + n * 60_000, wallet, label, ...sides },
      source: { importer: 'test', fileName: 'detour.csv', line: n, rawLabel: label },
    });
    if (way === 'transfer') return [row(1, t.wallet, 'withdrawal', { outgoing: half }), row(2, COLD, 'deposit', { incoming: half }), row(3, COLD, 'withdrawal', { outgoing: half }), row(4, t.wallet, 'deposit', { incoming: half })];
    if (way === 'farm') return [row(1, t.wallet, 'defi-deposit', { outgoing: half }), row(2, t.wallet, 'defi-withdrawal', { incoming: half })];
    return [row(1, t.wallet, 'receipt-token', { outgoing: half, incoming: token }), row(2, t.wallet, 'receipt-token', { outgoing: token, incoming: half })];
  }
  return undefined;
}
