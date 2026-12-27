import { type Decimal, ZERO, type LocalDate } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';
import { step } from '../../explain/explanation.js';
import type { BeforeResidence, CapitalIncomeRecord, Disposal, EngineSettings, IncomeRecord } from '../../types.js';
import { assessHolding, assessShortSale } from './assess.js';

/**
 * Moving to Germany (rule DE.RESIDENCE): German income tax covers a person from the day they live here (§ 1 Abs. 1 EStG).
 * Sales and income before that day are not German income and stay out of every total. Coins bought abroad keep their
 * date and cost (there is no new value on arrival for § 23 — only § 17 knows one, for shares). In the year of the move,
 * foreign income of the months before may count for the tax rate (§ 32b Abs. 1 Satz 1 Nr. 2 EStG); for that the figures of
 * those months are given as German law would count them: what a sale is, is decided as for one after the move.
 */
export function beforeResidence(
  since: LocalDate,
  settings: EngineSettings,
  disposals: readonly Disposal[],
  incomes: readonly IncomeRecord[],
  capital: readonly CapitalIncomeRecord[],
): Map<number, BeforeResidence> {
  const moveYear = Number(since.slice(0, 4));
  const years = new Map<number, { sales: Decimal; income: Decimal; capital: Decimal }>();
  const of = (year: number) => years.get(year) ?? years.set(year, { sales: ZERO, income: ZERO, capital: ZERO }).get(year)!;
  const { residentSince: _, ...resident } = settings;
  for (const d of disposals) {
    const y = of(d.taxYear);
    for (const m of d.matches) {
      const holding = (m.short ? assessShortSale : assessHolding)({ acquiredDate: m.acquiredDate, origin: m.origin, asset: d.asset }, d.date, resident);
      if (holding.regime === 'capital') y.capital = y.capital.plus(m.gainEur);
      else if (holding.taxable) y.sales = y.sales.plus(m.gainEur);
    }
  }
  for (const i of incomes) {
    const y = of(i.taxYear);
    if (i.regime === 'capital') y.capital = y.capital.plus(i.valueEur);
    else y.income = y.income.plus(i.valueEur);
  }
  for (const c of capital) of(c.taxYear).capital = of(c.taxYear).capital.plus(c.netEur);
  return new Map(
    [...years].map(([year, y]) => {
      const p = { since, sales: euroTotal(y.sales).toString(), income: euroTotal(y.income).toString(), capital: euroTotal(y.capital).toString() };
      return [
        year,
        {
          residentSince: since,
          moveYear: year === moveYear,
          privateSalesNetEur: p.sales,
          otherIncomeEur: p.income,
          capitalIncomeEur: p.capital,
          explanation: [
            step('fact', 'report.beforeResidence', p, 'DE.RESIDENCE'),
            year === moveYear ? step('rule', 'report.beforeResidenceRate', {}, 'DE.RESIDENCE') : step('rule', 'report.beforeResidenceEarlier', {}, 'DE.RESIDENCE'),
          ],
        },
      ] as const;
    }),
  );
}
