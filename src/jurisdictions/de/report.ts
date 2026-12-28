import { Decimal, ZERO, berlinDateOf, isFiat, sum, yearOf } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';
import type { Explanation } from '../../explain/explanation.js';
import type {
  Disposal,
  IncomeCategory,
  IncomeRecord,
  LossCarryover,
  NeutralEvent,
  PayKind,
  PayReceivedYear,
  TaxInputs,
  TaxYearReport,
  ThresholdResult,
  BeforeResidence,
} from '../../types.js';
import type { YearReportInput } from '../types.js';
import { anlageSoLines } from './anlage-so.js';
import { buildCapitalYears, capitalYears } from './capital.js';
import { carryLosses, type YearPosition } from './losses.js';
import { withNotCalculated } from './not-calculated.js';
import { beforeResidence } from './residence.js';
import { salesTotals, type SalesTotals } from './sales.js';
import { otherIncomeLimit, privateSalesLimit } from './thresholds.js';
import type { DeRuleId } from './rules.js';
import { step } from './step.js';

/**
 * Yearly aggregation for Germany: § 23 private sales, § 22 Nr. 3 income, § 20 capital income (capital.ts),
 * Freigrenzen, loss carry-over and Anlage SO lines.
 *
 * Three passes, because a year's taxable result depends on its neighbours:
 *   1. per year: crypto totals + other private sales → Freigrenze  (draftYear)
 *   2. across years: loss carry-back / carry-forward                (losses.ts)
 *   3. per year: explanations and form lines                        (finishYear)
 *
 * What the law has beyond that is named in the years it matters for (not-calculated.ts).
 */

function threshold(amount: Decimal, limit: Decimal, rule: DeRuleId, kind: 'privateSales' | 'otherIncome'): ThresholdResult {
  const belowLimit = amount.lessThan(limit);
  // a loss from services is offset against nothing else of the year (§ 22 Nr. 3 Satz 3 EStG)
  const taxable = amount.lessThanOrEqualTo(0) ? (kind === 'privateSales' ? amount : ZERO) : belowLimit ? ZERO : amount;
  const explanation: Explanation = [];
  if (kind === 'otherIncome' && amount.lessThan(0)) {
    explanation.push(step('rule', 'threshold.servicesLoss', { loss: amount.negated().toString() }, rule));
  } else if (amount.lessThanOrEqualTo(0)) {
    explanation.push(
      step('rule', kind === 'privateSales' ? 'threshold.loss' : 'threshold.none', { amount: amount.toString(), limit: limit.toString() }, rule),
    );
  } else if (belowLimit) {
    explanation.push(step('rule', 'threshold.below', { amount: amount.toString(), limit: limit.toString() }, rule));
  } else {
    explanation.push(step('rule', 'threshold.above', { amount: amount.toString(), limit: limit.toString() }, rule));
  }
  return {
    limitEur: limit.toString(),
    amountEur: amount.toString(),
    belowLimit: belowLimit && amount.greaterThan(0),
    taxableEur: taxable.toString(),
    explanation,
  };
}

export function buildGermanYearReports(input: YearReportInput): TaxYearReport[] {
  const since = input.settings.residentSince;
  if (since === undefined) return yearReports(input, new Map());
  // before the move to Germany: in no total, the year notes it
  const here = <T extends { outsideLiability?: true }>(x: T) => !x.outsideLiability;
  const away = <T extends { outsideLiability?: true }>(x: T) => x.outsideLiability === true;
  return yearReports(
    {
      ...input,
      disposals: input.disposals.filter(here),
      incomes: input.incomes.filter(here),
      capitalIncome: input.capitalIncome.filter(here),
      // pay received before the move was no German income: not listed
      pay: input.pay.filter((e) => e.date >= since),
    },
    beforeResidence(since, input.settings, input.disposals.filter(away), input.incomes.filter(away), input.capitalIncome.filter(away)),
  );
}

function yearReports({ disposals, incomes, capitalIncome, issues, pay, taxInputs, settings }: YearReportInput, before: Map<number, BeforeResidence>): TaxYearReport[] {
  const enteredYears = Object.entries(taxInputs.years ?? {})
    .filter(([, input]) => [input.otherPrivateSalesEur, input.otherServicesIncomeEur, input.servicesCostsEur].some((v) => !new Decimal(v ?? 0).isZero()))
    .map(([year]) => Number(year));
  const years = new Set<number>([
    ...disposals.map((d) => d.taxYear),
    ...incomes.map((i) => i.taxYear),
    ...enteredYears,
    ...capitalYears({ records: capitalIncome, disposals, incomes }, taxInputs),
    ...before.keys(),
    ...pay.map((e) => e.taxYear),
  ]);
  const drafts = [...years]
    .sort((a, b) => a - b)
    .map((year) =>
      draftYear(
        year,
        disposals.filter((d) => d.taxYear === year),
        incomes.filter((i) => i.taxYear === year && i.regime !== 'capital'),
        issues.filter((i) => yearOf(berlinDateOf(i.timestamp)) === year).map((i) => i.id),
        taxInputs,
      ),
    );
  const losses = carryLosses(drafts.map((d) => d.position), taxInputs);
  const capital = buildCapitalYears([...years], { records: capitalIncome, disposals, incomes }, taxInputs, settings);
  const reports = drafts.map((d): TaxYearReport => {
    const moved = before.get(d.year);
    const paid = pay.filter((e) => e.taxYear === d.year);
    return {
      ...finishYear(d, losses.get(d.year)!, taxInputs),
      capitalIncome: capital.get(d.year)!,
      ...(moved ? { beforeResidence: moved } : {}),
      ...(paid.length > 0 ? { payReceived: payReceived(d.year, paid) } : {}),
    };
  });
  return withNotCalculated(reports, disposals, settings);
}

/** Coins received as pay in a year: wages (Anlage N, from the payslip) and business income (the business's accounts). */
function payReceived(year: number, events: NeutralEvent[]): PayReceivedYear {
  const total = (kind: PayKind) => euroTotal(sum(events.filter((e) => e.pay === kind).map((e) => new Decimal(e.valueEur ?? 0))));
  const wage = total('wage');
  const business = total('business');
  return {
    eventIds: events.map((e) => e.id),
    wageEur: wage.toString(),
    businessEur: business.toString(),
    explanation: [
      step('fact', 'report.payReceived', { year, count: events.length, wage: wage.toString(), business: business.toString() }),
      step('rule', 'report.payElsewhere', {}, 'DE.PAY'),
    ],
  };
}

/** Pass 1 result: everything about a year that does not depend on other years. */
interface YearDraft {
  year: number;
  disposals: Disposal[];
  incomes: IncomeRecord[];
  issueIds: string[];
  totals: SalesTotals;
  /** Net of the sales in the data (taxable parts): crypto and foreign money. */
  net: Decimal;
  /** Other private sales entered by the user. */
  other: Decimal;
  /** Crypto + other — the Freigrenze is tested on this. */
  total: Decimal;
  salesThreshold: ThresholdResult;
  position: YearPosition;
}

function draftYear(year: number, disposals: Disposal[], incomes: IncomeRecord[], issueIds: string[], taxInputs: TaxInputs): YearDraft {
  const totals = salesTotals(disposals);
  const net = totals.gains.minus(totals.losses);
  const other = new Decimal(taxInputs.years?.[year]?.otherPrivateSalesEur ?? 0);
  const total = net.plus(other);
  const salesThreshold = threshold(total, privateSalesLimit(year), 'DE.23.FREIGRENZE', 'privateSales');
  const position: YearPosition = {
    year,
    taxableGain: total.greaterThan(0) && !salesThreshold.belowLimit ? total : ZERO,
    loss: total.lessThan(0) ? total.negated() : ZERO,
    belowLimit: salesThreshold.belowLimit,
  };
  return { year, disposals, incomes, issueIds, totals, net, other, total, salesThreshold, position };
}

function finishYear(draft: YearDraft, losses: LossCarryover, taxInputs: TaxInputs): Omit<TaxYearReport, 'capitalIncome'> {
  const { year, disposals, incomes, issueIds, totals: t, net, other, total, salesThreshold } = draft;
  const waivedCarryBack = taxInputs.years?.[year]?.waiveLossCarryBack === true;

  /* § 23 ------------------------------------------------------------------ */
  const taxableDisposals = disposals.filter((d) => d.matches.some((m) => m.taxable));
  const salesExplanation: Explanation = [
    step('fact', 'report.sales.count', {
      year,
      disposals: disposals.length,
      taxable: taxableDisposals.length,
    }),
    step('calculation', 'report.sales.net', {
      proceeds: t.proceeds.toString(),
      cost: t.cost.toString(),
      fees: t.fees.toString(),
      gains: t.gains.toString(),
      losses: t.losses.toString(),
      net: net.toString(),
    }, 'DE.23.GAIN'),
    step('rule', 'report.sales.taxFree', {
      gain: t.taxFreeGain.toString(),
      proceeds: t.taxFreeProceeds.toString(),
    }, 'DE.23.HOLDING_PERIOD'),
  ];
  if (!other.isZero()) {
    salesExplanation.push(
      step('fact', 'report.sales.other', { other: other.toString() }),
      step('calculation', 'report.sales.total', { crypto: net.toString(), other: other.toString(), total: total.toString() }, 'DE.23.LOSSES'),
    );
  }
  salesExplanation.push(...salesThreshold.explanation);
  // what all private sales of the year leave: other gains may have used up a loss on coins, and other losses add to it
  if (total.lessThan(0)) salesExplanation.push(step('rule', 'report.sales.lossCarry', { loss: total.negated().toString() }, 'DE.23.LOSSES'));
  salesExplanation.push(...losses.explanation);

  /* § 22 Nr. 3 ------------------------------------------------------------- */
  const totalIncome = euroTotal(sum(incomes.map((i) => new Decimal(i.valueEur))));
  const byCategory: Partial<Record<IncomeCategory, Decimal>> = {};
  for (const i of incomes) byCategory[i.category] = (byCategory[i.category] ?? ZERO).plus(i.valueEur);
  const otherServices = new Decimal(taxInputs.years?.[year]?.otherServicesIncomeEur ?? 0);
  const servicesCosts = new Decimal(taxInputs.years?.[year]?.servicesCostsEur ?? 0);
  const servicesEntered = !otherServices.isZero() || !servicesCosts.isZero();
  const servicesNet = totalIncome.plus(otherServices).minus(servicesCosts);
  const incomeThreshold = threshold(servicesNet, otherIncomeLimit(year), 'DE.22.3.FREIGRENZE', 'otherIncome');
  const incomeExplanation: Explanation = [
    step('fact', 'report.income.count', { year, count: incomes.length, total: totalIncome.toString() }, 'DE.22.3.INCOME'),
    ...(servicesEntered
      ? [
          step('fact', 'report.income.entered', { other: otherServices.toString(), costs: servicesCosts.toString() }),
          step('calculation', 'report.income.net', { crypto: totalIncome.toString(), other: otherServices.toString(), costs: servicesCosts.toString(), net: servicesNet.toString() }, 'DE.22.3.INCOME'),
        ]
      : []),
    ...incomeThreshold.explanation,
    ...(incomes.length > 0 && !servicesEntered ? [step('advice', 'advice.servicesCosts', {})] : []),
  ];

  const formLines = anlageSoLines({
    year,
    disposals,
    otherSales: other,
    salesThreshold,
    losses,
    waivedCarryBack,
    incomes: incomes.length,
    services: { crypto: totalIncome, other: otherServices, costs: servicesCosts, net: servicesNet },
    incomeThreshold,
  });

  return {
    year,
    privateSales: {
      disposalIds: disposals.map((d) => d.id),
      proceedsEur: t.proceeds.toString(),
      costEur: t.cost.toString(),
      feesEur: t.fees.toString(),
      gainsEur: t.gains.toString(),
      lossesEur: t.losses.toString(),
      netEur: net.toString(),
      ...foreignMoney(taxableDisposals),
      otherNetEur: other.toString(),
      totalNetEur: total.toString(),
      freigrenze: salesThreshold,
      losses,
      taxFreeGainEur: t.taxFreeGain.toString(),
      taxFreeProceedsEur: t.taxFreeProceeds.toString(),
      explanation: salesExplanation,
    },
    otherIncome: {
      incomeIds: incomes.map((i) => i.id),
      totalEur: totalIncome.toString(),
      otherEur: otherServices.toString(),
      costsEur: servicesCosts.toString(),
      netEur: servicesNet.toString(),
      byCategory: Object.fromEntries(Object.entries(byCategory).map(([k, v]) => [k, v.toString()])),
      freigrenze: incomeThreshold,
      explanation: incomeExplanation,
    },
    formLines,
    issueIds,
  };
}

/** The part of the year's sales that is foreign money (USD, …), when there is any. */
function foreignMoney(taxable: Disposal[]): Pick<TaxYearReport['privateSales'], 'foreignMoney'> {
  const money = taxable.filter((d) => isFiat(d.asset));
  if (money.length === 0) return {};
  const t = salesTotals(money);
  return { foreignMoney: { count: money.length, proceedsEur: t.proceeds.toString(), costEur: t.cost.toString(), feesEur: t.fees.toString(), netEur: t.gains.minus(t.losses).toString() } };
}
