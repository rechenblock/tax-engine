import { describe, expect, it } from 'vitest';
import { calculate, assessJointly, personFigures, EMPTY_PRICE_BOOK } from '../../src/index.js';
import { Decimal, type Transaction, type TxLabel } from '../../src/model/index.js';
import type { TaxYearReport } from '../../src/types.js';
import { Fraction, ZERO } from './fractions.js';
import { random } from './random-history.js';

/*
 * Exact figures. reference.test.ts compares to the cent; what follows from a figure does not: a limit is reached or not, and
 * a line of the form is one euro more or less. A third of a lot has no end as a decimal number, so here the second
 * calculation is in fractions, and everything must be the same: the totals, the limit, every line.
 */

const DAY = 86_400_000;
const START = Date.UTC(2025, 0, 1, 12);
const BLOCK = { proceeds: 'Zeile 48', cost: 'Zeile 49', fees: 'Zeile 50', gain: 'Zeile 51' };

let row = 0;
const tx = (day: number, label: TxLabel, sides: Pick<Transaction, 'incoming' | 'outgoing' | 'fee'>, wallet = 'W'): Transaction => ({
  id: `t${++row}`,
  timestamp: START + day * DAY,
  wallet,
  label,
  ...sides,
  source: { importer: 'test', fileName: 'invented.csv', line: row, rawLabel: label },
});
const eur = (cents: number) => ({ asset: 'EUR', amount: (cents / 100).toFixed(2) });
const btc = (units: number) => ({ asset: 'BTC', amount: String(units) });
const money = (day: number, wallet = 'W') => tx(day, 'non-taxable-in', { incoming: eur(100_000_00) }, wallet);
const buy = (day: number, units: number, cents: number, wallet = 'W') => tx(day, 'trade', { incoming: btc(units), outgoing: eur(cents) }, wallet);
const sell = (day: number, units: number, cents: number, fee = 0, wallet = 'W') => tx(day, 'trade', { incoming: eur(cents), outgoing: btc(units), ...(fee ? { fee: eur(fee) } : {}) }, wallet);

const yearOf = (transactions: Transaction[], year = 2025): TaxYearReport => calculate({ transactions, prices: EMPTY_PRICE_BOOK }).years.find((y) => y.year === year)!;
const entries = (y: TaxYearReport) => Object.fromEntries(y.formLines.map((l) => [l.line, l.entryEur]));

/** One lot sold in `parts` equal parts on as many days, for `cents` in all. */
const inParts = (parts: number, cost: number, cents: number): Transaction[] => {
  const each = Math.floor(cents / parts);
  return [money(0), buy(1, parts, cost), ...Array.from({ length: parts }, (_, i) => sell(2 + i, 1, i === parts - 1 ? cents - each * (parts - 1) : each))];
};

describe('a lot sold in parts gives what it gives sold at once', () => {
  const COSTS = [10, 100, 200, 300, 800, 1000, 2000, 3333].map((x) => x * 100);
  const PARTS = Array.from({ length: 22 }, (_, i) => i + 2);

  it.each([
    ['a cent below the limit', 999_99, '0'],
    ['exactly at the limit', 1000_00, '1000'],
    ['a cent above the limit', 1000_01, '1000.01'],
  ])('%s, in 2 to 23 parts', (_, gain, taxable) => {
    for (const cost of COSTS) {
      const whole = yearOf(inParts(1, cost, cost + gain));
      for (const parts of PARTS) {
        const y = yearOf(inParts(parts, cost, cost + gain));
        const name = `${parts} parts, cost ${cost / 100} €`;
        expect(y.privateSales.losses.taxableEur, name).toBe(taxable);
        expect({ ...y.privateSales, disposalIds: [], explanation: [] }, name).toEqual({ ...whole.privateSales, disposalIds: [], explanation: [] });
        expect(entries(y), name).toEqual(entries(whole));
      }
    }
  });

  it('several lots sold at once give the whole price', () => {
    for (let lots = 2; lots <= 23; lots++) {
      for (const price of [777, 1100, 1200, 1500, 2000]) {
        const y = yearOf([money(0), ...Array.from({ length: lots }, (_, i) => buy(1 + i, 1, 10_00)), sell(30, lots, price * 100)]);
        expect([y.privateSales.proceedsEur, entries(y)[BLOCK.proceeds], entries(y)[BLOCK.gain]], `${lots} lots, ${price} €`).toEqual([String(price), String(price), String(price - lots * 10)]);
      }
    }
  });

  it('a third of each of three lots that stay: the parts miss their sum, the total does not', () => {
    // cost 3 × 200 € / 3 = 200 €, sold for 1,200 €
    const wallets = ['A', 'B', 'C'];
    const y = yearOf(wallets.flatMap((w, i) => [money(0, w), buy(1 + i, 3, 200_00, w), sell(10 + i, 1, 400_00, 0, w)]));
    expect([y.privateSales.costEur, y.privateSales.losses.taxableEur, entries(y)[BLOCK.cost]]).toEqual(['200', '1000', '200']);
  });

  it('sold for what it cost: no gain and no loss', () => {
    const y = yearOf([money(0), buy(1, 6, 200_00), sell(2, 3, 100_00), sell(3, 1, 33_33), sell(4, 2, 66_67)]);
    expect([y.privateSales.totalNetEur, y.privateSales.losses.remainingEur]).toEqual(['0', '0']);
  });

  it('the limits of 600 € until 2023, and each spouse’s own', () => {
    const before = (list: Transaction[]) => list.map((t) => ({ ...t, timestamp: t.timestamp - 730 * DAY }));
    expect(yearOf(before(inParts(6, 200_00, 800_00)), 2023).privateSales.losses.taxableEur).toBe('600');
    const person = (name: string, parts: number) => ({ name, figures: personFigures(calculate({ transactions: inParts(parts, 200_00, 1200_00), prices: EMPTY_PRICE_BOOK })) });
    const [together] = assessJointly(person('A', 6), person('B', 7));
    expect([together!.sales.a.taxableEur, together!.sales.b.taxableEur]).toEqual(['1000', '1000']);
    expect(together!.formLines.find((l) => l.line === 'Zeile 58')!.entry).toEqual({ a: '1000', b: '1000' });
  });

  it('figures of a spouse kept from a version whose totals were not exact are read as what they are', () => {
    const { years } = personFigures(calculate({ transactions: inParts(1, 200_00, 1200_00), prices: EMPTY_PRICE_BOOK }));
    const kept = { years: years.map((y) => ({ ...y, sales: { ...y.sales, netEur: '999.9999999999999999999999999999999999999', costEur: '200.0000000000000000000000000000000000002' } })) };
    const [together] = assessJointly({ name: 'A', figures: kept }, { name: 'B', figures: { years: [] } });
    expect(together!.sales.a.taxableEur).toBe('1000');
    expect(together!.formLines.find((l) => l.line === 'Zeile 49')!.entry).toEqual({ both: '200' });
  });
});

/* A second calculation in fractions ----------------------------------------- */

interface Step {
  day: number;
  /** Bought (above 0) or sold. */
  units: number;
  cents: number;
  fee: number;
}

/** Whole units and cents, sales of what is there, some of them so that the year ends at the limit. */
function steps(seed: number): Step[] {
  const rnd = random(seed);
  const between = (from: number, to: number) => from + Math.floor(rnd() * (to - from + 1));
  const out: Step[] = [];
  let held = 0;
  for (let day = 1; out.length < between(4, 14); day++) {
    if (held === 0 || rnd() < 0.4) {
      const units = between(1, 13);
      out.push({ day, units, cents: between(1, 40) * 25_00, fee: 0 });
      held += units;
    } else {
      const units = between(1, held);
      out.push({ day, units: -units, cents: between(1, 60) * 25_00, fee: rnd() < 0.3 ? between(1, 300) : 0 });
      held -= units;
    }
  }
  return out;
}

function inFractions(all: Step[]) {
  const lots: { units: Fraction; each: Fraction }[] = [];
  let [proceeds, cost, fees] = [ZERO, ZERO, ZERO];
  for (const s of all) {
    const cents = new Fraction(BigInt(s.cents), 100n);
    if (s.units > 0) {
      const units = new Fraction(BigInt(s.units));
      lots.push({ units, each: cents.over(units) });
      continue;
    }
    proceeds = proceeds.plus(cents);
    fees = fees.plus(new Fraction(BigInt(s.fee), 100n));
    let open = new Fraction(BigInt(-s.units));
    while (ZERO.lessThan(open)) {
      const lot = lots[0]!;
      const take = lot.units.lessThan(open) ? lot.units : open;
      cost = cost.plus(lot.each.times(take));
      lot.units = lot.units.minus(take);
      if (!ZERO.lessThan(lot.units)) lots.shift();
      open = open.minus(take);
    }
  }
  const held = lots.reduce((a, l) => a.plus(l.units.times(l.each)), ZERO);
  return { proceeds, cost, fees, held };
}

describe('the engine and a calculation in fractions agree exactly', () => {
  const LIMIT = new Fraction(1000n);
  const histories = Array.from({ length: 400 }, (_, i) => steps(9000 + i * 7919));
  /** The last sale brings what the year lacks to 1,000 €, if that is a price in cents. */
  const atTheLimit = histories.flatMap((all) => {
    const last = all.map((s) => s.units < 0).lastIndexOf(true);
    if (last < 0) return [];
    const { proceeds, cost, fees } = inFractions(all);
    const lacking = LIMIT.minus(proceeds.minus(cost).minus(fees)).times(new Fraction(100n));
    const cents = all[last]!.cents + Number(lacking.n);
    return lacking.d === 1n && cents > 0 ? [all.map((s, i) => (i === last ? { ...s, cents } : s))] : [];
  });

  it.each([
    ['any histories', histories, 100],
    ['histories that end at the limit', atTheLimit, 100],
  ])('%s: totals, limit, lines of the form and what is left', (_, list, least) => {
    let checked = 0;
    for (const all of list) {
      const transactions = [money(0), ...all.map((s) => (s.units > 0 ? buy(s.day, s.units, s.cents) : sell(s.day, -s.units, s.cents, s.fee)))];
      const result = calculate({ transactions, prices: EMPTY_PRICE_BOOK });
      const y = result.years[0];
      if (!y) continue;
      checked++;
      const { proceeds, cost, fees, held } = inFractions(all);
      const net = proceeds.minus(cost).minus(fees);
      const taxable = net.lessThan(LIMIT) ? ZERO : net;
      const name = JSON.stringify(all);
      const figures = [y.privateSales.proceedsEur, y.privateSales.costEur, y.privateSales.feesEur, y.privateSales.losses.taxableEur];
      expect(figures.map((x) => new Decimal(x).toDecimalPlaces(12).toString()), name).toEqual([proceeds, cost, fees, taxable].map((x) => x.toFixed(12)));
      const lines = entries(y);
      expect([lines[BLOCK.proceeds], lines[BLOCK.cost], lines[BLOCK.fees], lines[BLOCK.gain]], name).toEqual([proceeds.floor(), cost.ceil(), fees.ceil(), proceeds.floor() - cost.ceil() - fees.ceil()].map(String));
      const left = result.openLots.filter((l) => l.asset === 'BTC').reduce((a, l) => a + Number(l.remainingCostEur), 0);
      expect(left.toFixed(6), name).toBe(Number(held.toFixed(12)).toFixed(6));
    }
    expect(checked).toBeGreaterThan(least);
  });
});
