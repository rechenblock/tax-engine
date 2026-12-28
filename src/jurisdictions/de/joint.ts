import { Decimal, ZERO, isFiat, type LocalDate } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';
import type { Explanation } from '../../explain/explanation.js';
import type { Disposal, EngineResult, TaxInputs } from '../../types.js';
import { anlageSoLayout } from './forms.js';
import { jointFormLines, type JointFormLine } from './joint-form.js';
import { lossesOverYears, MILLION, type LossPerson, type YearPosition, type YearState } from './losses.js';
import { saleDates, salesPerCoin, taxableSales, type SalesPerCoin } from './sales.js';
import { FLAT_TAX_RATE, jointSaverAllowance, otherIncomeLimit, privateSalesLimit, saverAllowance, SOLIDARITY_SURCHARGE_RATE } from './thresholds.js';
import { step } from './step.js';

/**
 * Spouses assessed together (Zusammenveranlagung, §§ 26, 26b EStG): each one's income is determined on their own, then
 * added. Every spouse is a calculation of its own (own wallets, own lots); here only the figures of the years meet.
 *
 *   § 23        own Freigrenze each, the unused part of one is no use to the other; a loss of the one reduces a taxable
 *               gain of the other, first that of the same year, then those of other years (BMF 05.10.2000, Rz. 41, 42)
 *   § 22 Nr. 3  own Freigrenze each (R 22.8 EStR)
 *   § 20        one allowance for both, half each, what one does not need goes to the other (Abs. 9 S. 2, 3). After it a
 *               loss of the one reduces income of the other (Abs. 6 S. 3, from 2022; the order: BMF 14.05.2025, Rz. 274)
 *
 * Forms: one Anlage SO for both with a column each, an Anlage KAP for each.
 */

const SALES = 'DE.JOINT.SALES';
const CAPITAL = 'DE.JOINT.CAPITAL';

/** § 20 Abs. 6 Satz 3 Halbsatz 2 EStG (JStG 2022); before, no loss passed between spouses (BFH 23.11.2021, VIII R 22/18). */
const CAPITAL_LOSSES_SHARED_FROM = 2022;

/** What a joint return needs of one spouse: the figures of the years, no transactions. Decimal strings. */
export interface PersonFigures {
  years: PersonYear[];
  /** From the tax office's notice (`TaxInputs.lossCarryForward`). */
  lossCarryForward?: { year: number; amountEur: string };
}

export interface PersonYear {
  year: number;
  /**
   * § 23, the taxable parts; `count`: sales with one, `dates`: the earliest purchase and the last sale of the crypto among
   * them. `money`: the part of the figures that is foreign money, if any.
   */
  sales: {
    count: number;
    dates?: { firstAcquired: LocalDate; lastSold: LocalDate };
    money?: { count: number; dates: { firstAcquired: LocalDate; lastSold: LocalDate }; proceedsEur: string; costEur: string; feesEur: string };
    /** The crypto among them per coin and platform, for the years whose form asks for it (from 2026). */
    perCoin?: SalesPerCoin;
    proceedsEur: string;
    costEur: string;
    feesEur: string;
    netEur: string;
    otherNetEur: string;
    waiveLossCarryBack?: true;
  };
  /** § 22 Nr. 3: the rewards; entered by hand: other income of this kind, costs. */
  income: { count: number; totalEur: string; otherEur: string; costsEur: string };
  /** § 20: from the data, and entered by hand; the part of the allowance banks used for income not declared. */
  capital: { netEur: string; otherNetEur: string; allowanceUsedElsewhereEur?: string };
}

export interface JointPerson {
  /** As the user calls them: shown in the explanations. */
  name: string;
  figures: PersonFigures;
}

/** The figures of the person in the form's first column ("Steuerpflichtige Person / Ehemann / Person A") and of B. */
export interface OfBoth<T> {
  a: T;
  b: T;
}

export interface JointSales {
  totalEur: string;
  limitEur: string;
  belowLimit: boolean;
  /** The spouse's losses taken off this gain (same year, earlier years, next year). */
  spouseLossesEur: string;
  /** Own losses of other years taken off it. */
  ownLossesEur: string;
  taxableEur: string;
  /** Own loss carry-forward at the end of the year. */
  remainingEur: string;
}

export interface JointIncome {
  /** After costs, with the other income of this kind. */
  totalEur: string;
  limitEur: string;
  belowLimit: boolean;
  taxableEur: string;
}

export interface JointCapital {
  totalEur: string;
  ownLossesEur: string;
  allowanceEur: string;
  spouseLossesEur: string;
  taxableEur: string;
  remainingEur: string;
}

export interface JointYear {
  year: number;
  sales: OfBoth<JointSales> & { taxableEur: string; explanation: Explanation };
  income: OfBoth<JointIncome> & { taxableEur: string; explanation: Explanation };
  capital: OfBoth<JointCapital> & { allowanceEur: string; taxableEur: string; estimatedTaxEur: string; explanation: Explanation };
  formLines: JointFormLine[];
}

/** What the joint return needs of a person's calculation. */
export function personFigures(result: EngineResult): PersonFigures {
  const official = result.taxInputs.lossCarryForward;
  return {
    years: result.years.map((y) => {
      const { privateSales: s, otherIncome: i, capitalIncome: c } = y;
      const ids = new Set(s.disposalIds);
      const sales = result.disposals.filter((d) => ids.has(d.id));
      const taxable = taxableSales(sales);
      const datesOf = (some: Disposal[]) => {
        const { firstAcquired, lastSold } = saleDates(some);
        return { firstAcquired, lastSold };
      };
      const crypto = taxable.filter((d) => !isFiat(d.asset));
      const { foreignMoney: m } = s;
      return {
        year: y.year,
        sales: {
          count: taxable.length,
          ...(crypto.length > 0 ? { dates: datesOf(crypto) } : {}),
          ...(m ? { money: { count: m.count, dates: datesOf(taxable.filter((d) => isFiat(d.asset))), proceedsEur: m.proceedsEur, costEur: m.costEur, feesEur: m.feesEur } } : {}),
          ...(crypto.length > 0 && anlageSoLayout(y.year)?.crypto === 'per-coin' ? { perCoin: salesPerCoin(sales) } : {}),
          proceedsEur: s.proceedsEur,
          costEur: s.costEur,
          feesEur: s.feesEur,
          netEur: s.netEur,
          otherNetEur: s.otherNetEur,
          ...(result.taxInputs.years?.[y.year]?.waiveLossCarryBack ? { waiveLossCarryBack: true as const } : {}),
        },
        income: { count: i.incomeIds.length, totalEur: i.totalEur, otherEur: i.otherEur, costsEur: i.costsEur },
        capital: { netEur: c.netEur, otherNetEur: c.otherNetEur, ...(new Decimal(c.allowanceUsedElsewhereEur).isZero() ? {} : { allowanceUsedElsewhereEur: c.allowanceUsedElsewhereEur }) },
      };
    }),
    ...(official ? { lossCarryForward: official } : {}),
  };
}

const NO_YEAR = (year: number): PersonYear => ({
  year,
  sales: { count: 0, proceedsEur: '0', costEur: '0', feesEur: '0', netEur: '0', otherNetEur: '0' },
  income: { count: 0, totalEur: '0', otherEur: '0', costsEur: '0' },
  capital: { netEur: '0', otherNetEur: '0' },
});

/**
 * The years two spouses are assessed together: from `from` on (undefined: all the years there are). Earlier years still
 * count for the losses each brings along.
 */
export function assessJointly(a: JointPerson, b: JointPerson, scope: { from?: number } = {}): JointYear[] {
  const persons = [a, b] as const;
  const together = (year: number) => scope.from === undefined || year >= scope.from;
  const years = [...new Set(persons.flatMap((p) => p.figures.years.map((y) => y.year)))].sort((x, y) => x - y);
  if (years.length === 0) return [];
  const of = (p: JointPerson, year: number) => p.figures.years.find((y) => y.year === year) ?? NO_YEAR(year);

  const [lossesA, lossesB] = lossesOverYears(persons.map((p) => lossPerson(p, years, of)), together);
  const capital = capitalTogether(persons, years, together, of);
  return years.filter(together).map((year) => {
    const [ya, yb] = [of(a, year), of(b, year)];
    return {
      year,
      sales: salesTogether(year, persons, [lossesA!.get(year)!, lossesB!.get(year)!]),
      income: incomeTogether(year, persons, [ya, yb]),
      capital: capital.get(year)!,
      formLines: jointFormLines(year, persons, [ya, yb]),
    };
  });
}

/* § 23 ---------------------------------------------------------------------- */

function lossPerson(p: JointPerson, years: number[], of: (p: JointPerson, year: number) => PersonYear): LossPerson {
  const inputs: TaxInputs = {
    years: Object.fromEntries(p.figures.years.filter((y) => y.sales.waiveLossCarryBack).map((y) => [y.year, { waiveLossCarryBack: true }])),
    ...(p.figures.lossCarryForward ? { lossCarryForward: p.figures.lossCarryForward } : {}),
  };
  return { inputs, positions: years.map((year) => position(year, totalSales(of(p, year)))) };
}

/** The figures of a spouse may have been stored by an earlier version, whose totals still held traces of divided amounts. */
const totalSales = (y: PersonYear) => euroTotal(new Decimal(y.sales.netEur).plus(y.sales.otherNetEur));

function position(year: number, total: Decimal): YearPosition {
  const belowLimit = total.greaterThan(0) && total.lessThan(privateSalesLimit(year));
  return { year, taxableGain: total.greaterThan(0) && !belowLimit ? total : ZERO, loss: total.lessThan(0) ? total.negated() : ZERO, belowLimit };
}

/** A person's amount against their own exemption limit. */
function ownLimit(name: string, kind: 'sales' | 'income', amount: Decimal, limit: Decimal) {
  const outcome = amount.isZero() ? ('none' as const) : amount.lessThan(0) ? ('loss' as const) : amount.lessThan(limit) ? ('below' as const) : ('above' as const);
  return step(outcome === 'none' ? 'fact' : 'rule', 'joint.ownLimit', { name, kind, amount: amount.toString(), limit: limit.toString(), outcome }, SALES);
}

function salesTogether(year: number, persons: readonly [JointPerson, JointPerson], states: [YearState, YearState]): JointYear['sales'] {
  const limit = privateSalesLimit(year);
  const names = persons.map((p) => p.name) as [string, string];
  const totals = states.map(({ position: p }, i) => (p.loss.greaterThan(0) ? p.loss.negated() : p.belowLimit ? totalSales(persons[i]!.figures.years.find((y) => y.year === year)!) : p.taxableGain));
  const ex: Explanation = totals.map((t, i) => ownLimit(names[i]!, 'sales', t, limit));
  if (states.some((s) => s.position.belowLimit)) ex.push(step('rule', 'joint.limitNotShared', { limit: limit.toString() }, SALES));
  states.forEach((s, i) => {
    const [name, spouse] = [names[i]!, names[1 - i]!];
    const other = states[1 - i]!;
    if (s.spouseLoss.greaterThan(0)) ex.push(step('rule', 'joint.spouseLoss', { name, spouse, amount: s.spouseLoss.toString() }, SALES));
    else if (other.position.loss.greaterThan(0) && s.position.belowLimit) ex.push(step('rule', 'joint.spouseLossNoUse', { name, spouse }, SALES));
    if (s.used.greaterThan(0)) ex.push(step('rule', 'joint.ownForward', { name, amount: s.used.toString() }, SALES));
    if (s.spouseForward.greaterThan(0)) ex.push(step('rule', 'joint.spouseForward', { name, spouse, amount: s.spouseForward.toString() }, SALES));
    if (s.carriedBackIn.greaterThan(0)) ex.push(step('rule', 'joint.ownBack', { name, amount: s.carriedBackIn.toString(), fromYear: year + 1 }, SALES));
    if (s.spouseBack.greaterThan(0)) ex.push(step('rule', 'joint.spouseBack', { name, spouse, amount: s.spouseBack.toString(), fromYear: year + 1 }, SALES));
  });
  const taxable = states[0].taxable.plus(states[1].taxable);
  ex.push(step('calculation', 'joint.total', { nameA: names[0], a: states[0].taxable.toString(), nameB: names[1], b: states[1].taxable.toString(), total: taxable.toString() }, SALES));
  states.forEach((s, i) => {
    if (s.remaining.greaterThan(0)) ex.push(step('calculation', 'joint.remaining', { name: names[i]!, year, amount: s.remaining.toString() }, SALES));
  });
  // Both brought losses and only a part of them was used: whose, no source found says (docs/rules-de.md, DE.JOINT.SALES).
  const brought = states.map((s) => s.broughtForward.plus(s.position.loss));
  const left = states[0].remaining.plus(states[1].remaining);
  if (brought.every((x) => x.greaterThan(0)) && left.greaterThan(0) && left.lessThan(brought[0]!.plus(brought[1]!))) ex.push(step('assumption', 'joint.restDivided', {}, SALES));
  if (states.some((s) => [s.used, s.spouseLoss, s.spouseForward, s.carriedBackIn, s.spouseBack, s.remaining].some((x) => x.greaterThan(0)))) {
    ex.push(step('assumption', 'losses.estimate', {}, 'DE.23.LOSS_CARRYOVER'));
    if (states.some((s) => s.position.taxableGain.greaterThan(MILLION) || s.position.loss.greaterThan(MILLION))) ex.push(step('warning', 'losses.limit', {}, 'DE.23.LOSS_CARRYOVER'));
  }
  const [a, b] = states.map(
    (s, i): JointSales => ({
      totalEur: totals[i]!.toString(),
      limitEur: limit.toString(),
      belowLimit: s.position.belowLimit,
      spouseLossesEur: s.spouseLoss.plus(s.spouseForward).plus(s.spouseBack).toString(),
      ownLossesEur: s.used.plus(s.carriedBackIn).toString(),
      taxableEur: s.taxable.toString(),
      remainingEur: s.remaining.toString(),
    }),
  );
  return { a: a!, b: b!, taxableEur: taxable.toString(), explanation: ex };
}

/* § 22 Nr. 3 ---------------------------------------------------------------- */

/** What a person entered besides the rewards. */
const services = ({ income: i }: PersonYear) => ({ other: new Decimal(i.otherEur), costs: new Decimal(i.costsEur) });

function incomeTogether(year: number, persons: readonly [JointPerson, JointPerson], years: [PersonYear, PersonYear]): JointYear['income'] {
  const limit = otherIncomeLimit(year);
  const [a, b] = years.map((y): JointIncome => {
    const { other, costs } = services(y);
    const total = euroTotal(new Decimal(y.income.totalEur).plus(other).minus(costs));
    const belowLimit = total.greaterThan(0) && total.lessThan(limit);
    return { totalEur: total.toString(), limitEur: limit.toString(), belowLimit, taxableEur: belowLimit || total.lessThan(0) ? '0' : total.toString() };
  });
  const taxable = new Decimal(a!.taxableEur).plus(b!.taxableEur);
  const ex: Explanation = [a!, b!].map((p, i) => ownLimit(persons[i]!.name, 'income', new Decimal(p.totalEur), limit));
  if (a!.belowLimit || b!.belowLimit) ex.push(step('rule', 'joint.limitNotShared', { limit: limit.toString() }, SALES));
  ex.push(step('calculation', 'joint.total', { nameA: persons[0].name, a: a!.taxableEur, nameB: persons[1].name, b: b!.taxableEur, total: taxable.toString() }, SALES));
  return { a: a!, b: b!, taxableEur: taxable.toString(), explanation: ex };
}

/* § 20 ---------------------------------------------------------------------- */

/** The capital income of all years; each one's loss carry-forward runs through them, also the years assessed singly. */
function capitalTogether(
  persons: readonly [JointPerson, JointPerson],
  years: number[],
  together: (year: number) => boolean,
  of: (p: JointPerson, year: number) => PersonYear,
): Map<number, JointYear['capital']> {
  const out = new Map<number, JointYear['capital']>();
  const pools = [ZERO, ZERO] as [Decimal, Decimal];
  const pairs = [[0, 1], [1, 0]] as const;
  for (const year of years) {
    const own = persons.map((p) => of(p, year).capital);
    const totals = own.map((c) => euroTotal(new Decimal(c.netEur).plus(c.otherNetEur)));
    // 1. each one's losses of earlier years against their own income
    const forward = totals.map((t, i) => (t.greaterThan(0) ? Decimal.min(pools[i]!, t) : ZERO));
    const rest = totals.map((t, i) => (t.greaterThan(0) ? t.minus(forward[i]!) : ZERO));
    const loss = totals.map((t) => (t.lessThan(0) ? t.negated() : ZERO));
    // 2. the allowance: half each, less what banks used of it (more than one's half: from the other's), then what one leaves over
    const joint = together(year);
    const half = saverAllowance(year);
    const elsewhere = own.map((c) => new Decimal(c.allowanceUsedElsewhereEur ?? 0));
    const beyond = (i: number) => (joint ? Decimal.max(ZERO, elsewhere[i]!.minus(half)) : ZERO);
    const left = [0, 1].map((i) => Decimal.max(ZERO, half.minus(elsewhere[i]!).minus(beyond(1 - i))));
    const allowed = rest.map((r, i) => Decimal.min(left[i]!, r));
    if (joint) for (const [i, j] of pairs) allowed[i] = Decimal.min(rest[i]!, left[i]!.plus(left[j]!.minus(Decimal.min(left[j]!, rest[j]!))));
    allowed.forEach((x, i) => (rest[i] = rest[i]!.minus(x)));
    // 3. a loss of this year against the other's income
    const spouse = [ZERO, ZERO];
    if (joint && year >= CAPITAL_LOSSES_SHARED_FROM) {
      for (const [from, to] of pairs) {
        const x = Decimal.min(loss[from]!, rest[to]!);
        loss[from] = loss[from]!.minus(x);
        rest[to] = rest[to]!.minus(x);
        spouse[to] = x;
      }
    }
    for (const i of [0, 1] as const) pools[i] = pools[i].minus(forward[i]!).plus(loss[i]!);
    if (!joint) continue;

    const names = persons.map((p) => p.name) as [string, string];
    const taxable = rest[0]!.plus(rest[1]!);
    const tax = taxable.times(FLAT_TAX_RATE).times(SOLIDARITY_SURCHARGE_RATE.plus(1)).toDecimalPlaces(2);
    const ex: Explanation = [];
    if (totals.some((t) => !t.isZero()) || pools.some((p) => p.greaterThan(0))) {
      totals.forEach((t, i) => ex.push(step('calculation', 'joint.capitalOwn', { name: names[i]!, crypto: own[i]!.netEur, other: own[i]!.otherNetEur, total: t.toString() }, 'DE.20.LOSSES')));
      forward.forEach((x, i) => {
        if (x.greaterThan(0)) ex.push(step('rule', 'joint.ownForward', { name: names[i]!, amount: x.toString() }, 'DE.20.LOSSES'));
      });
      if (elsewhere.some((x) => x.greaterThan(0))) {
        ex.push(step('fact', 'joint.allowanceElsewhere', { nameA: names[0], a: elsewhere[0]!.toString(), nameB: names[1], b: elsewhere[1]!.toString(), left: left[0]!.plus(left[1]!).toString() }, CAPITAL));
      }
      if (allowed.some((x) => x.greaterThan(0))) {
        ex.push(step('rule', 'joint.allowance', { limit: jointSaverAllowance(year).toString(), nameA: names[0], a: allowed[0]!.toString(), nameB: names[1], b: allowed[1]!.toString() }, CAPITAL));
      }
      for (const [from, to] of pairs) {
        if (spouse[to]!.greaterThan(0)) ex.push(step('rule', 'joint.capitalLoss', { name: names[to], spouse: names[from], amount: spouse[to]!.toString() }, CAPITAL));
        else if (loss[from]!.greaterThan(0) && rest[to]!.greaterThan(0)) ex.push(step('rule', 'joint.capitalLossBefore', { spouse: names[from], from: CAPITAL_LOSSES_SHARED_FROM }, CAPITAL));
        // the law speaks of the losses of the year; whether one brought along may pass to the spouse is open
        if (pools[from]!.greaterThan(loss[from]!) && rest[to]!.greaterThan(0)) ex.push(step('assumption', 'joint.capitalForwardOwn', { spouse: names[from], amount: pools[from]!.minus(loss[from]!).toString() }, CAPITAL));
      }
      ex.push(step('calculation', 'joint.total', { nameA: names[0], a: rest[0]!.toString(), nameB: names[1], b: rest[1]!.toString(), total: taxable.toString() }, CAPITAL));
      if (taxable.greaterThan(0)) ex.push(step('calculation', 'capital.tax', { taxable: taxable.toString(), tax: tax.toString() }, 'DE.20.FLAT_TAX'));
      pools.forEach((p, i) => {
        if (p.greaterThan(0)) ex.push(step('calculation', 'joint.remaining', { name: names[i]!, year, amount: p.toString() }, 'DE.20.LOSSES'));
      });
      ex.push(step('fact', 'joint.kapEach', {}, CAPITAL));
    }
    const [a, b] = totals.map(
      (t, i): JointCapital => ({
        totalEur: t.toString(),
        ownLossesEur: forward[i]!.toString(),
        allowanceEur: allowed[i]!.toString(),
        spouseLossesEur: spouse[i]!.toString(),
        taxableEur: rest[i]!.toString(),
        remainingEur: pools[i]!.toString(),
      }),
    );
    out.set(year, { a: a!, b: b!, allowanceEur: jointSaverAllowance(year).toString(), taxableEur: taxable.toString(), estimatedTaxEur: tax.toString(), explanation: ex });
  }
  return out;
}
