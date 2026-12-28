import { Decimal, ZERO, isFiat, type AssetSymbol, type DecimalString, type WalletId } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';
import type { Disposal } from '../../types.js';
import { isWithinHoldingPeriod } from './holding-period.js';

/* Sums over private sales (§ 23 EStG), taxable and tax-free parts apart: of a year, and per coin and platform. */

export interface SalesTotals {
  proceeds: Decimal;
  cost: Decimal;
  fees: Decimal;
  gains: Decimal;
  losses: Decimal;
  taxFreeGain: Decimal;
  taxFreeProceeds: Decimal;
  /**
   * The part of both sold within the year: not taxable for another reason than the time (coins of an airdrop, never bought,
   * under the setting `airdropSaleTaxable`). The form's line for sales after the period does not ask for it.
   */
  withinYear: { gain: Decimal; proceeds: Decimal };
  /** Short sales not bought back yet: in `proceeds` and, with the same value, in `cost`. */
  open: { count: number; proceeds: Decimal };
}

export function salesTotals(disposals: readonly Disposal[]): SalesTotals {
  const t: SalesTotals = {
    proceeds: ZERO,
    cost: ZERO,
    fees: ZERO,
    gains: ZERO,
    losses: ZERO,
    taxFreeGain: ZERO,
    taxFreeProceeds: ZERO,
    withinYear: { gain: ZERO, proceeds: ZERO },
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
        if (isWithinHoldingPeriod(m.acquiredDate, d.date)) t.withinYear = { gain: t.withinYear.gain.plus(gain), proceeds: t.withinYear.proceeds.plus(m.proceedsEur) };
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
  return {
    proceeds: euroTotal(t.proceeds),
    cost: euroTotal(t.cost),
    fees: euroTotal(t.fees),
    gains: euroTotal(t.gains),
    losses: euroTotal(t.losses),
    taxFreeGain: euroTotal(t.taxFreeGain),
    taxFreeProceeds: euroTotal(t.taxFreeProceeds),
    withinYear: { gain: euroTotal(t.withinYear.gain), proceeds: euroTotal(t.withinYear.proceeds) },
    open: { count: t.open.count, proceeds: euroTotal(t.open.proceeds) },
  };
}

/** The dates for the form's one pair of date fields: the earliest acquisition and the last sale of the taxable parts. */
export function saleDates(disposals: readonly Disposal[]): { firstAcquired: string; lastSold: string; count: number } {
  const acquired = disposals.flatMap((d) => d.matches.filter((m) => m.taxable).map((m) => m.acquiredDate)).sort();
  const sold = disposals.map((d) => d.date).sort();
  return { firstAcquired: acquired[0]!, lastSold: sold[sold.length - 1]!, count: disposals.length };
}

/** The private sales of one coin on one platform in a year. Amounts of the taxable parts, but for `taxFreeProceedsEur`. */
export interface CoinSales {
  asset: AssetSymbol;
  wallet: WalletId;
  /** Sales with a taxable part. */
  count: number;
  proceedsEur: DecimalString;
  costEur: DecimalString;
  feesEur: DecimalString;
  /** Sale prices of the parts held for more than a year. */
  taxFreeProceedsEur: DecimalString;
}

/** What the form asks for from 2026 on: an entry per coin and platform where something was taxable. */
export interface SalesPerCoin {
  entries: CoinSales[];
  /** The same of coins of which nothing was taxable on their platform: the form asks for no entry. */
  otherTaxFreeProceedsEur: DecimalString;
}

export function salesPerCoin(disposals: readonly Disposal[]): SalesPerCoin {
  const groups = new Map<string, Disposal[]>();
  for (const d of disposals) {
    if (isFiat(d.asset)) continue;
    const key = JSON.stringify([d.asset, d.wallet]);
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const entries: CoinSales[] = [];
  let otherTaxFree = ZERO;
  for (const key of [...groups.keys()].sort()) {
    const sales = groups.get(key)!;
    const t = salesTotals(sales);
    const count = taxableSales(sales).length;
    const afterPeriod = t.taxFreeProceeds.minus(t.withinYear.proceeds);
    if (count === 0) {
      otherTaxFree = otherTaxFree.plus(afterPeriod);
      continue;
    }
    const { asset, wallet } = sales[0]!;
    entries.push({ asset, wallet, count, proceedsEur: t.proceeds.toString(), costEur: t.cost.toString(), feesEur: t.fees.toString(), taxFreeProceedsEur: afterPeriod.toString() });
  }
  return { entries, otherTaxFreeProceedsEur: otherTaxFree.toString() };
}

export const taxableSales = (disposals: readonly Disposal[]): Disposal[] => disposals.filter((d) => d.matches.some((m) => m.taxable));
