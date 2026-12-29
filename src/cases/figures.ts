import { Decimal, type DecimalString } from '../model/index.js';
import { byText } from '../model/order.js';
import type { EngineResult } from '../types.js';
import type { CaseFigures, ExpectedFigures, IncomeFigures, SaleFigures } from './types.js';

const cents = (eur: DecimalString): DecimalString => {
  const rounded = new Decimal(eur).toDecimalPlaces(2);
  return rounded.isZero() ? '0' : rounded.toString();
};

/** Records of one transaction under its id: one alone, several as a list. */
function byTransaction<R extends { txId: string }, F>(records: readonly R[], figures: (record: R) => F): Record<string, F | F[]> {
  const lists = new Map<string, F[]>();
  for (const r of records) lists.set(r.txId, [...(lists.get(r.txId) ?? []), figures(r)]);
  return Object.fromEntries([...lists].map(([id, list]) => [id, list.length === 1 ? list[0]! : list]));
}

/** The figures of a result as a case states them. */
export function figuresOf(result: EngineResult): CaseFigures {
  const last = new Map<string, { wallet: string; asset: string; balance: DecimalString }>();
  for (const e of result.ledger) last.set(JSON.stringify([e.wallet, e.asset]), e);
  const balances = new Map<string, Map<string, DecimalString>>();
  for (const { wallet, asset, balance } of [...last.values()].sort((a, b) => byText(a.wallet, b.wallet) || byText(a.asset, b.asset))) {
    if (!new Decimal(balance).isZero()) balances.set(wallet, (balances.get(wallet) ?? new Map<string, DecimalString>()).set(asset, balance));
  }
  return {
    years: Object.fromEntries(
      result.years.map((y) => [
        String(y.year),
        {
          privateSalesEur: cents(y.privateSales.totalNetEur),
          privateSalesTaxableEur: cents(y.privateSales.losses.taxableEur),
          taxFreeGainEur: cents(y.privateSales.taxFreeGainEur),
          otherIncomeEur: cents(y.otherIncome.netEur),
          otherIncomeTaxableEur: cents(y.otherIncome.freigrenze.taxableEur),
          capitalIncomeEur: cents(y.capitalIncome.totalNetEur),
          capitalIncomeTaxableEur: cents(y.capitalIncome.taxableEur),
          lossCarriedForwardEur: cents(y.privateSales.losses.remainingEur),
        },
      ]),
    ),
    sales: byTransaction(
      result.disposals,
      (d): SaleFigures => ({
        asset: d.asset,
        amount: d.amount,
        proceedsEur: cents(d.proceedsEur),
        costEur: cents(d.costEur),
        feesEur: cents(d.feesEur),
        gainEur: cents(d.gainEur),
        taxableGainEur: cents(d.taxableGainEur),
        lots: d.matches.map((m) => ({ amount: m.amount, acquired: m.acquiredDate })),
      }),
    ),
    income: byTransaction(result.incomes, (i): IncomeFigures => ({ asset: i.asset, amount: i.amount, valueEur: cents(i.valueEur), category: i.category })),
    balances: Object.fromEntries([...balances].map(([wallet, held]) => [wallet, Object.fromEntries(held)])),
    issues: [...new Set(result.issues.map((i) => i.code))].sort(),
  };
}

export interface FigureDifference {
  /** Where: "years.2024.privateSalesEur". */
  at: string;
  expected: unknown;
  /** undefined: the result has no such figure. */
  actual: unknown;
}

const isNumber = (x: unknown): x is string => typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x);

/** What the result does not say as the case expects it. "28939" and "28939.00" are the same amount. */
export function differences(expected: ExpectedFigures, actual: CaseFigures): FigureDifference[] {
  const found: FigureDifference[] = [];
  const compare = (e: unknown, a: unknown, at: string): void => {
    if (isNumber(e) && isNumber(a)) {
      if (!new Decimal(e).equals(a)) found.push({ at, expected: e, actual: a });
    } else if (Array.isArray(e)) {
      if (!Array.isArray(a) || a.length !== e.length) found.push({ at, expected: e, actual: a });
      else e.forEach((x, i) => compare(x, a[i], `${at}[${i}]`));
    } else if (e !== null && typeof e === 'object') {
      if (a === null || typeof a !== 'object' || Array.isArray(a)) found.push({ at, expected: e, actual: a });
      else for (const [key, value] of Object.entries(e)) compare(value, (a as Record<string, unknown>)[key], at ? `${at}.${key}` : key);
    } else if (e !== a) found.push({ at, expected: e, actual: a });
  };
  compare(expected, actual, '');
  return found;
}
