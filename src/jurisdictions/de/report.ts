import { Decimal, ZERO, berlinDateOf, isFiat, sum, yearOf } from '../../model/index.js';
import { step, type Explanation, type ExplanationStep } from '../../explain/explanation.js';
import type {
  Disposal,
  FormLine,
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
import { buildCapitalYears, capitalYears } from './capital.js';
import { anlageSoLayout, wholeEuros } from './forms.js';
import { carryLosses, type YearPosition } from './losses.js';
import { beforeResidence } from './residence.js';
import { otherIncomeLimit, privateSalesLimit } from './thresholds.js';

/**
 * Yearly aggregation for Germany: § 23 private sales, § 22 Nr. 3 income, § 20 capital income (capital.ts),
 * Freigrenzen, loss carry-over and Anlage SO lines.
 *
 * Three passes, because a year's taxable result depends on its neighbours:
 *   1. per year: crypto totals + other private sales → Freigrenze  (draftYear)
 *   2. across years: loss carry-back / carry-forward                (losses.ts)
 *   3. per year: explanations and form lines                        (finishYear)
 */

function threshold(amount: Decimal, limit: Decimal, rule: string, kind: 'privateSales' | 'otherIncome'): ThresholdResult {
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

interface SalesTotals {
  proceeds: Decimal;
  cost: Decimal;
  fees: Decimal;
  gains: Decimal;
  losses: Decimal;
  taxFreeGain: Decimal;
  taxFreeProceeds: Decimal;
  /** Short sales not bought back yet: in `proceeds` and, with the same value, in `cost`. */
  open: { count: number; proceeds: Decimal };
}

function salesTotals(disposals: Disposal[]): SalesTotals {
  const t: SalesTotals = {
    proceeds: ZERO,
    cost: ZERO,
    fees: ZERO,
    gains: ZERO,
    losses: ZERO,
    taxFreeGain: ZERO,
    taxFreeProceeds: ZERO,
    open: { count: 0, proceeds: ZERO },
  };
  for (const d of disposals) {
    for (const m of d.matches) {
      const gain = new Decimal(m.gainEur);
      // Gains under the capital-income regime (security tokens, 2027 reform draft) are neither § 23 nor tax-free.
      if (m.regime === 'capital') continue;
      if (!m.taxable) {
        t.taxFreeGain = t.taxFreeGain.plus(gain);
        t.taxFreeProceeds = t.taxFreeProceeds.plus(m.proceedsEur);
        continue;
      }
      t.proceeds = t.proceeds.plus(m.proceedsEur);
      t.cost = t.cost.plus(m.costEur);
      t.fees = t.fees.plus(m.feesEur);
      if (m.short === 'open') t.open = { count: t.open.count + 1, proceeds: t.open.proceeds.plus(m.proceedsEur) };
      if (gain.greaterThanOrEqualTo(0)) t.gains = t.gains.plus(gain);
      else t.losses = t.losses.plus(gain.negated());
    }
  }
  return t;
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
  return drafts.map((d) => {
    const moved = before.get(d.year);
    const paid = pay.filter((e) => e.taxYear === d.year);
    return {
      ...finishYear(d, losses.get(d.year)!, taxInputs),
      capitalIncome: capital.get(d.year)!,
      ...(moved ? { beforeResidence: moved } : {}),
      ...(paid.length > 0 ? { payReceived: payReceived(d.year, paid) } : {}),
    };
  });
}

/** Coins received as pay in a year: wages (Anlage N, from the payslip) and business income (the business's accounts). */
function payReceived(year: number, events: NeutralEvent[]): PayReceivedYear {
  const total = (kind: PayKind) => sum(events.filter((e) => e.pay === kind).map((e) => new Decimal(e.valueEur ?? 0)));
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
  const totalIncome = sum(incomes.map((i) => new Decimal(i.valueEur)));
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

  /* Anlage SO -------------------------------------------------------------- */
  const formLines: FormLine[] = [];
  const layout = anlageSoLayout(year);
  if (layout) {
    const line = (l: string, label: string, value: Decimal, entry: Decimal, explanation: Explanation): FormLine => ({
      form: 'Anlage SO',
      line: `Zeile ${l}`,
      label,
      valueEur: value.toDecimalPlaces(2).toString(),
      entryEur: entry.toString(),
      explanation: layout.provisional
        ? [...explanation, step('warning', 'form.provisional', { year, basedOn: 2025 })]
        : explanation,
    });
    if (incomes.length > 0) {
      formLines.push(
        line(layout.servicesCryptoIncome, 'Einnahmen im Zusammenhang mit Kryptowerten (§ 22 Nr. 3 EStG)', totalIncome, wholeEuros(totalIncome, 'income'), [
          step('calculation', 'form.incomeTotal', { total: totalIncome.toString(), count: incomes.length }, 'DE.22.3.INCOME'),
          step('fact', 'form.servicesYes', { line: layout.servicesYes }),
          ...(servicesEntered ? [] : [step('fact', 'form.servicesCosts', { costs: layout.servicesCosts, result: layout.servicesResult })]),
          step('fact', 'form.wholeEuros', {}),
        ]),
      );
    }
    if (servicesEntered) {
      const entry = { crypto: wholeEuros(totalIncome, 'income'), other: wholeEuros(otherServices, 'income'), costs: wholeEuros(servicesCosts, 'cost') };
      const receipts = entry.crypto.plus(entry.other);
      const yours = step('fact', 'form.servicesEntered', {});
      formLines.push(
        ...(otherServices.isZero() ? [] : [line(layout.servicesOther, 'Einnahmen aus weiteren Leistungen', otherServices, entry.other, [yours])]),
        line(layout.servicesTotal, 'Summe der Einnahmen', totalIncome.plus(otherServices), receipts, [step('fact', 'form.servicesSum', {})]),
        ...(servicesCosts.isZero() ? [] : [line(layout.servicesCosts, 'Werbungskosten zu den Einnahmen', servicesCosts, entry.costs, [yours])]),
        line(layout.servicesResult, 'Einkünfte aus Leistungen', servicesNet, receipts.minus(entry.costs), [
          step('fact', 'form.servicesResult', { total: layout.servicesTotal, costs: layout.servicesCosts }),
          ...incomeThreshold.explanation,
        ]),
      );
    }
    if (taxableDisposals.length > 0) {
      const money = taxableDisposals.filter((d) => isFiat(d.asset));
      const crypto = taxableDisposals.filter((d) => !isFiat(d.asset));
      /** One block of the form ("Kryptowerte", "Andere Wirtschaftsgüter"): the lines, and the gain as entered. */
      const block = (sales: Disposal[], no: Record<'proceeds' | 'cost' | 'fees' | 'gain', string>, prefix: string, howTo: ExplanationStep) => {
        const p = salesTotals(sales);
        const gain = p.gains.minus(p.losses);
        const ex = (key: 'form.proceeds' | 'form.cost' | 'form.fees', v: Decimal): Explanation => [step('calculation', key, { value: v.toString(), count: sales.length }, 'DE.23.GAIN')];
        const entry = { proceeds: wholeEuros(p.proceeds, 'income'), cost: wholeEuros(p.cost, 'cost'), fees: wholeEuros(p.fees, 'cost') };
        const entryGain = entry.proceeds.minus(entry.cost).minus(entry.fees);
        formLines.push(
          line(no.proceeds, `${prefix}Veräußerungspreis`, p.proceeds, entry.proceeds, [...ex('form.proceeds', p.proceeds), step('fact', 'form.wholeEuros', {})]),
          line(no.cost, `${prefix}Anschaffungskosten`, p.cost, entry.cost, [
            ...ex('form.cost', p.cost),
            ...(p.open.count > 0 ? [step('warning', 'form.openShort', { count: p.open.count, proceeds: p.open.proceeds.toString() }, 'DE.23.SHORT_SALE')] : []),
          ]),
          line(no.fees, `${prefix}Werbungskosten`, p.fees, entry.fees, ex('form.fees', p.fees)),
          line(no.gain, `${prefix}Gewinn / Verlust`, gain, entryGain, [step('calculation', 'form.gain', { value: gain.toString() }, 'DE.23.GAIN'), howTo, step('fact', 'form.separateList', {})]),
        );
        return entryGain;
      };
      const gains: Decimal[] = [];
      if (crypto.length > 0) {
        gains.push(
          block(
            crypto,
            { proceeds: layout.salesProceeds, cost: layout.salesCost, fees: layout.salesFees, gain: layout.salesGain },
            '',
            step('fact', 'form.salesYes', { line: layout.salesYes, description: layout.salesDescription, dates: layout.salesDates, ...saleDates(crypto) }),
          ),
        );
      }
      if (money.length > 0) {
        gains.push(
          block(
            money,
            { proceeds: layout.otherAssetsProceeds, cost: layout.otherAssetsCost, fees: layout.otherAssetsFees, gain: layout.otherAssetsGain },
            'Andere Wirtschaftsgüter: ',
            step('fact', 'form.foreignMoney', { description: layout.otherAssetsDescription, dates: layout.otherAssetsDates, assets: [...new Set(money.map((d) => d.asset))].sort().join(', '), ...saleDates(money) }, 'DE.FOREIGN_CURRENCY'),
          ),
        );
      }
      formLines.push(
        line(layout.salesAllocation, 'Zurechnung (Steuerpflichtige Person)', net, sum(gains), [
          crypto.length > 0 && money.length > 0
            ? step('fact', 'form.allocationBoth', { gainLine: layout.salesGain, otherLine: layout.otherAssetsGain })
            : step('fact', 'form.allocation', { gainLine: crypto.length > 0 ? layout.salesGain : layout.otherAssetsGain }),
          ...(other.isZero() ? [] : [step('fact', 'form.allocationOther', { otherLine: layout.otherAssetsGain })]),
          ...salesThreshold.explanation,
          ...carryBackFormSteps(layout.lossCarryBackWaiver, year, waivedCarryBack, losses),
        ]),
      );
    }
  }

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

/** The dates for the form's one pair of date fields: the earliest acquisition and the last sale of the taxable parts. */
export function saleDates(disposals: readonly Disposal[]): { firstAcquired: string; lastSold: string; count: number } {
  const acquired = disposals.flatMap((d) => d.matches.filter((m) => m.taxable).map((m) => m.acquiredDate)).sort();
  const sold = disposals.map((d) => d.date).sort();
  return { firstAcquired: acquired[0]!, lastSold: sold[sold.length - 1]!, count: disposals.length };
}

/** Hint for the carry-back waiver field (only when it matters: a loss that is or could have been carried back). */
function carryBackFormSteps(line: string, year: number, waived: boolean, losses: LossCarryover): Explanation {
  const toYear = year - 1;
  if (waived) return [step('fact', 'form.lossCarryBackWaived', { line, toYear }, 'DE.23.LOSS_CARRYOVER')];
  if (new Decimal(losses.carriedBackOutEur).greaterThan(0)) return [step('fact', 'form.lossCarryBackOption', { line, toYear }, 'DE.23.LOSS_CARRYOVER')];
  return [];
}
