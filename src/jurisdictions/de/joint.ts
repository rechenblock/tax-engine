import { Decimal, isFiat, type LocalDate } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';
import type { Explanation } from '../../explain/explanation.js';
import type { Disposal, EngineResult, NotCalculated, TaxYearInput, TaxYearReport } from '../../types.js';
import { capitalOverYears, type CapitalPosition, type CapitalState } from './capital-offset.js';
import { anlageKapLayout, anlageSoLayout } from './forms.js';
import { declaresCapital, usedForBoth } from './kap-allowance.js';
import { againstLimit } from './freigrenze.js';
import { jointFormLines, type JointFormLine } from './joint-form.js';
import { lossesOverYears, spousePerson, totalSales, type YearState } from './losses.js';
import { saleDates, salesPerCoin, taxableSales, type SalesPerCoin } from './sales.js';
import { CAPITAL_LOSSES_SHARED_FROM, flatTax, jointSaverAllowance, LOSS_CAP, otherIncomeLimit, privateSalesLimit } from './thresholds.js';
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

/** What a joint return needs of one spouse: the figures of the years, no transactions. Decimal strings. */
export interface PersonFigures {
  years: PersonYear[];
  /** From the tax office's notices (`TaxInputs.lossCarryForward`). */
  lossCarryForward?: Record<number, string>;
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
  /**
   * § 20: from the data, and entered by hand; what banks used of the allowance for income not declared, as entered: with a
   * joint exemption order it can be more than one person's half.
   */
  capital: { netEur: string; otherNetEur: string; allowanceUsedElsewhereEur?: string };
  /**
   * What the person's own calculation left out ({@link TaxYearReport.notCalculated}). Not the cap of losses: it depends on what
   * both have together. Only the codes, because these figures are stored.
   */
  notCalculated?: LeftOutOfOne[];
}

type LeftOutOfOne = Exclude<NotCalculated['code'], 'loss-cap'>;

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
  /** The part of both that is a loss of the year after, carried back into this one. */
  carriedBackInEur: string;
  /** Own loss of this year carried back to the year before, to the own gain there and to the spouse's. */
  carriedBackOutEur: string;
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
  /** Rules that change this year's taxable amount and are not calculated: the joint figures are not the final ones. Only when there are any. */
  notCalculated?: JointNotCalculated[];
}

export interface JointNotCalculated extends NotCalculated {
  /** Whose income it is about; missing: that of both together. */
  person?: keyof OfBoth<unknown>;
}

/** What the joint return needs of a person's calculation. */
export function personFigures(result: EngineResult): PersonFigures {
  const { lossCarryForward, years: entered = {} } = result.taxInputs;
  const reported = new Map(result.years.map((y) => [y.year, y]));
  // a year in which banks used the allowance and nothing else happened has no report, but the spouse has less of it
  const bankOnly = Object.keys(entered).map(Number).filter((year) => !reported.has(year) && usedByBanks(entered[year]) !== undefined);
  const years = [...reported.keys(), ...bankOnly].sort((a, b) => a - b);
  return {
    years: years.map((year) => {
      const report = reported.get(year);
      const figures = report ? personYear(report, result) : NO_YEAR(year);
      const used = usedByBanks(entered[year]);
      return used === undefined ? figures : { ...figures, capital: { ...figures.capital, allowanceUsedElsewhereEur: used } };
    }),
    ...(lossCarryForward ? { lossCarryForward } : {}),
  };
}

/** As entered: a report of one person shows at most that person's allowance, of a joint exemption order banks can use more. */
const usedByBanks = (input: TaxYearInput | undefined): string | undefined => {
  const amount = input?.allowanceUsedElsewhereEur;
  return amount !== undefined && new Decimal(amount).greaterThan(0) ? amount : undefined;
};

function personYear({ year, privateSales: s, otherIncome: i, capitalIncome: c, notCalculated = [] }: TaxYearReport, result: EngineResult): PersonYear {
  const ids = new Set(s.disposalIds);
  const sales = result.disposals.filter((d) => ids.has(d.id));
  const taxable = taxableSales(sales);
  const datesOf = (some: Disposal[]) => {
    const { firstAcquired, lastSold } = saleDates(some);
    return { firstAcquired, lastSold };
  };
  const crypto = taxable.filter((d) => !isFiat(d.asset));
  const { foreignMoney: m } = s;
  const leftOut = notCalculated.flatMap(({ code }) => (code === 'loss-cap' ? [] : [code]));
  return {
    year,
    sales: {
      count: taxable.length,
      ...(crypto.length > 0 ? { dates: datesOf(crypto) } : {}),
      ...(m ? { money: { count: m.count, dates: datesOf(taxable.filter((d) => isFiat(d.asset))), proceedsEur: m.proceedsEur, costEur: m.costEur, feesEur: m.feesEur } } : {}),
      ...(crypto.length > 0 && anlageSoLayout(year)?.crypto === 'per-coin' ? { perCoin: salesPerCoin(sales) } : {}),
      proceedsEur: s.proceedsEur,
      costEur: s.costEur,
      feesEur: s.feesEur,
      netEur: s.netEur,
      otherNetEur: s.otherNetEur,
      ...(result.taxInputs.years?.[year]?.waiveLossCarryBack ? { waiveLossCarryBack: true as const } : {}),
    },
    income: { count: i.incomeIds.length, totalEur: i.totalEur, otherEur: i.otherEur, costsEur: i.costsEur },
    capital: { netEur: c.netEur, otherNetEur: c.otherNetEur },
    ...(leftOut.length > 0 ? { notCalculated: leftOut } : {}),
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

  const [lossesA, lossesB] = lossesOverYears(persons.map((p) => spousePerson({ ...p.figures, years: years.map((year) => of(p, year)) })), together);
  const [capitalA, capitalB] = capitalOverYears(persons.map((p) => new Map(years.map((year) => [year, capitalPosition(of(p, year))]))), together);
  return years.filter(together).map((year) => {
    const [ya, yb] = [of(a, year), of(b, year)];
    const sales = salesTogether(year, persons, [lossesA!.get(year)!, lossesB!.get(year)!], [lossesA!.get(year - 1), lossesB!.get(year - 1)]);
    const income = incomeTogether(year, persons, [ya, yb]);
    const capital = capitalTogether(year, [a.name, b.name], [ya.capital, yb.capital], [capitalA!.get(year)!, capitalB!.get(year)!]);
    const open = leftOutOf(sales, [[a.name, ya], [b.name, yb]]);
    const said = (pot: NotCalculated['pot']) => open.filter((n) => n.pot === pot && n.person).flatMap((n) => n.explanation);
    return {
      year,
      sales,
      income: { ...income, explanation: [...income.explanation, ...said('other-income')] },
      capital: { ...capital, explanation: [...capital.explanation, ...said('capital-income')] },
      formLines: jointFormLines(year, persons, [ya, yb]),
      ...(open.length > 0 ? { notCalculated: open } : {}),
    };
  });
}

/** What the figures of the year leave out: of both together the cap of losses, which their explanation names already, and of each what their own report says. */
function leftOutOf(sales: JointYear['sales'], [a, b]: [[string, PersonYear], [string, PersonYear]]): JointNotCalculated[] {
  const capped = sales.explanation.filter((s) => s.message.key === 'losses.limit');
  const ofOne = (person: keyof OfBoth<unknown>, [name, year]: [string, PersonYear]) =>
    (year.notCalculated ?? []).map((code): JointNotCalculated => {
      const { pot, rule } = LEFT_OUT[code];
      return { person, code, pot, explanation: [step('warning', 'joint.notCalculated', { name, code }, rule)] };
    });
  return [...(capped.length > 0 ? [{ code: 'loss-cap' as const, pot: 'private-sales' as const, explanation: capped }] : []), ...ofOne('a', a), ...ofOne('b', b)];
}

const LEFT_OUT = {
  'services-loss': { pot: 'other-income', rule: 'DE.22.3.FREIGRENZE' },
  'share-losses': { pot: 'capital-income', rule: 'DE.20.SECURITY_TOKEN' },
} as const satisfies Record<LeftOutOfOne, { pot: NotCalculated['pot']; rule: string }>;

/* § 23 ---------------------------------------------------------------------- */

/** A person's amount against their own exemption limit. */
function ownLimit(name: string, kind: 'sales' | 'income', amount: Decimal, limit: Decimal) {
  const { outcome } = againstLimit(amount, limit);
  return step(outcome === 'none' ? 'fact' : 'rule', 'joint.ownLimit', { name, kind, amount: amount.toString(), limit: limit.toString(), outcome }, SALES);
}

type BeforeStates = [YearState | undefined, YearState | undefined];

function salesTogether(year: number, persons: readonly [JointPerson, JointPerson], states: [YearState, YearState], before: BeforeStates): JointYear['sales'] {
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
  states.forEach(({ named }, i) => {
    if (named) ex.push(step('fact', 'losses.namedByNotice', { name: names[i]!, amount: named.amount.toString(), year: named.year, toYear: year - 1 }, 'DE.23.LOSS_CARRYOVER'));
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
    if (states.some((s) => s.position.taxableGain.greaterThan(LOSS_CAP) || s.position.loss.greaterThan(LOSS_CAP))) ex.push(step('warning', 'losses.limit', {}, 'DE.23.LOSS_CARRYOVER'));
  }
  const [a, b] = states.map(
    (s, i): JointSales => ({
      totalEur: totals[i]!.toString(),
      limitEur: limit.toString(),
      belowLimit: s.position.belowLimit,
      spouseLossesEur: s.spouseLoss.plus(s.spouseForward).plus(s.spouseBack).toString(),
      ownLossesEur: s.used.plus(s.carriedBackIn).toString(),
      carriedBackInEur: s.carriedBackIn.plus(s.spouseBack).toString(),
      carriedBackOutEur: s.carriedBackOut.plus(before[1 - i]?.spouseBack ?? 0).toString(),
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
    const { outcome, taxableGain } = againstLimit(total, limit);
    return { totalEur: total.toString(), limitEur: limit.toString(), belowLimit: outcome === 'below', taxableEur: taxableGain.toString() };
  });
  const taxable = new Decimal(a!.taxableEur).plus(b!.taxableEur);
  const ex: Explanation = [a!, b!].map((p, i) => ownLimit(persons[i]!.name, 'income', new Decimal(p.totalEur), limit));
  if (a!.belowLimit || b!.belowLimit) ex.push(step('rule', 'joint.limitNotShared', { limit: limit.toString() }, SALES));
  ex.push(step('calculation', 'joint.total', { nameA: persons[0].name, a: a!.taxableEur, nameB: persons[1].name, b: b!.taxableEur, total: taxable.toString() }, SALES));
  return { a: a!, b: b!, taxableEur: taxable.toString(), explanation: ex };
}

/* § 20 ---------------------------------------------------------------------- */

/** Everything netted; the losses carried forward and the allowance come after it (capital-offset.ts). */
function capitalPosition({ year, capital: c }: PersonYear): CapitalPosition {
  return { year, total: euroTotal(new Decimal(c.netEur).plus(c.otherNetEur)), allowanceElsewhere: new Decimal(c.allowanceUsedElsewhereEur ?? 0) };
}

/** Only one has capital income: the line of the allowance in that Anlage KAP asks about both. */
function allowanceOfBoth(year: number, names: readonly [string, string], own: readonly PersonYear['capital'][]): Explanation {
  const line = anlageKapLayout(year)?.allowanceUsedElsewhere.line;
  const amount = usedForBoth(year, own[0], own[1]);
  const [a, b] = own.map(declaresCapital);
  if (!line || a === b || !amount.greaterThan(0)) return [];
  const [name, spouse] = a ? names : [names[1], names[0]];
  return [step('fact', 'joint.kapAllowance', { name, spouse, line, amount: amount.toString() }, CAPITAL)];
}

function capitalTogether(year: number, names: readonly [string, string], own: readonly PersonYear['capital'][], states: [CapitalState, CapitalState]): JointYear['capital'] {
  const [a, b] = states;
  const taxable = a.taxable.plus(b.taxable);
  const tax = flatTax(taxable);
  const both = (value: (s: CapitalState) => Decimal) => ({ nameA: names[0], a: value(a).toString(), nameB: names[1], b: value(b).toString() });
  const ex: Explanation = [];
  if (states.some((s) => !s.position.total.isZero() || s.remaining.greaterThan(0))) {
    states.forEach((s, i) => ex.push(step('calculation', 'joint.capitalOwn', { name: names[i]!, crypto: own[i]!.netEur, other: own[i]!.otherNetEur, total: s.position.total.toString() }, 'DE.20.LOSSES')));
    states.forEach((s, i) => {
      if (s.used.greaterThan(0)) ex.push(step('rule', 'joint.ownForward', { name: names[i]!, amount: s.used.toString() }, 'DE.20.LOSSES'));
    });
    if (states.some((s) => s.position.allowanceElsewhere.greaterThan(0))) {
      ex.push(step('fact', 'joint.allowanceElsewhere', { ...both((s) => s.position.allowanceElsewhere), left: a.allowanceLeft.plus(b.allowanceLeft).toString() }, CAPITAL));
    }
    if (states.some((s) => s.allowance.greaterThan(0))) ex.push(step('rule', 'joint.allowance', { limit: jointSaverAllowance(year).toString(), ...both((s) => s.allowance) }, CAPITAL));
    states.forEach((s, i) => {
      const [name, to] = [names[i]!, states[1 - i]!];
      if (to.spouseLoss.greaterThan(0)) ex.push(step('rule', 'joint.capitalLoss', { name: names[1 - i]!, spouse: name, amount: to.spouseLoss.toString() }, CAPITAL));
      else if (s.lossLeft.greaterThan(0) && to.taxable.greaterThan(0)) ex.push(step('rule', 'joint.capitalLossBefore', { spouse: name, from: CAPITAL_LOSSES_SHARED_FROM }, CAPITAL));
      // the law speaks of the losses of the year; whether one brought along may pass to the spouse is open
      const forward = s.remaining.minus(s.lossLeft);
      if (forward.greaterThan(0) && to.taxable.greaterThan(0)) ex.push(step('assumption', 'joint.capitalForwardOwn', { spouse: name, amount: forward.toString() }, CAPITAL));
    });
    ex.push(step('calculation', 'joint.total', { ...both((s) => s.taxable), total: taxable.toString() }, CAPITAL));
    if (taxable.greaterThan(0)) ex.push(step('calculation', 'capital.tax', { taxable: taxable.toString(), tax: tax.toString() }, 'DE.20.FLAT_TAX'));
    states.forEach((s, i) => {
      if (s.remaining.greaterThan(0)) ex.push(step('calculation', 'joint.remaining', { name: names[i]!, year, amount: s.remaining.toString() }, 'DE.20.LOSSES'));
    });
    ex.push(step('fact', 'joint.kapEach', {}, CAPITAL), ...allowanceOfBoth(year, names, own));
  }
  const figures = (s: CapitalState): JointCapital => ({
    totalEur: s.position.total.toString(),
    ownLossesEur: s.used.toString(),
    allowanceEur: s.allowance.toString(),
    spouseLossesEur: s.spouseLoss.toString(),
    taxableEur: s.taxable.toString(),
    remainingEur: s.remaining.toString(),
  });
  return { a: figures(a), b: figures(b), allowanceEur: jointSaverAllowance(year).toString(), taxableEur: taxable.toString(), estimatedTaxEur: tax.toString(), explanation: ex };
}
