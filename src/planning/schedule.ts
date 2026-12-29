import { Decimal, ZERO, type AssetSymbol, type LocalDate } from '../model/index.js';
import { byText } from '../model/order.js';
import { jurisdictionFor } from '../jurisdictions/registry.js';
import type { AssetTaxFreeSchedule, EngineResult, Lot, TaxFreeUnlock, ThresholdHeadroom } from '../types.js';

/**
 * Planner helpers on a finished calculation. Pure: the reference day ("today")
 * is passed in, never read from a clock.
 */

/** Where `year` stands against the private-sales exemption limit (asks the jurisdiction). */
export function thresholdHeadroom(result: EngineResult, year: number): ThresholdHeadroom {
  return jurisdictionFor(result.settings).planning.headroom(year, result.years.find((y) => y.year === year));
}

/**
 * When the coins still held become tax-free, per asset: units already outside
 * the holding period on `from`, and the units unlocking on each later day
 * (until `until`, inclusive, if given). Lot dates come from the calculation
 * (`Lot.taxFreeFrom`, set by the jurisdiction). Lots that never become tax-free
 * (`taxFreeFrom: null`, new holdings under the 2027 reform draft) are counted in
 * `capitalAmount` and promise no date. Borrowed coins are left out: they have to go back. Sorted by purchase cost, largest first.
 */
export function taxFreeSchedule(openLots: Lot[], from: LocalDate, until?: LocalDate): AssetTaxFreeSchedule[] {
  const byAsset = new Map<AssetSymbol, Lot[]>();
  for (const lot of openLots) {
    if (lot.origin === 'loan' || new Decimal(lot.remainingAmount).lessThanOrEqualTo(0)) continue;
    const list = byAsset.get(lot.asset);
    if (list) list.push(lot);
    else byAsset.set(lot.asset, [lot]);
  }
  const schedules = [...byAsset.entries()].map(([asset, lots]): AssetTaxFreeSchedule => {
    let amount = ZERO;
    let cost = ZERO;
    let free = ZERO;
    let capital = ZERO;
    const unlocks = new Map<LocalDate, { amount: Decimal; cost: Decimal; lotIds: string[]; wallets: Set<string> }>();
    let last: LocalDate | null = null;
    for (const lot of lots) {
      amount = amount.plus(lot.remainingAmount);
      cost = cost.plus(lot.remainingCostEur);
      if (lot.taxFreeFrom === null) {
        capital = capital.plus(lot.remainingAmount);
        continue;
      }
      if (lot.taxFreeFrom <= from) {
        free = free.plus(lot.remainingAmount);
        continue;
      }
      if (last === null || lot.taxFreeFrom > last) last = lot.taxFreeFrom;
      if (until !== undefined && lot.taxFreeFrom > until) continue;
      const u = unlocks.get(lot.taxFreeFrom) ?? { amount: ZERO, cost: ZERO, lotIds: [], wallets: new Set<string>() };
      u.amount = u.amount.plus(lot.remainingAmount);
      u.cost = u.cost.plus(lot.remainingCostEur);
      u.lotIds.push(lot.id);
      u.wallets.add(lot.wallet);
      unlocks.set(lot.taxFreeFrom, u);
    }
    return {
      asset,
      amount: amount.toString(),
      costEur: cost.toString(),
      taxFreeAmount: free.toString(),
      taxableAmount: amount.minus(free).minus(capital).toString(),
      capitalAmount: capital.toString(),
      unlocks: [...unlocks.entries()]
        .sort(([a], [b]) => byText(a, b))
        .map(([date, u]): TaxFreeUnlock => ({
          date,
          asset,
          amount: u.amount.toString(),
          costEur: u.cost.toString(),
          lotIds: u.lotIds,
          wallets: [...u.wallets].sort(),
        })),
      fullyTaxFreeFrom: last,
    };
  });
  return schedules.sort((a, b) => new Decimal(b.costEur).comparedTo(a.costEur) || byText(a.asset, b.asset));
}
