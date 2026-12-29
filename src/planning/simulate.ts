import { BASE_CURRENCY, Decimal, ZERO, berlinDateOf, yearOf, type Transaction, type WalletId } from '../model/index.js';
import { byText } from '../model/order.js';
import { timeOf } from '../corrections.js';
import { calculateOnce } from '../engine.js';
import { step, type Explanation } from '../explain/explanation.js';
import { jurisdictionFor } from '../jurisdictions/registry.js';
import {
  DEFAULT_SETTINGS,
  type EngineInput,
  type EngineResult,
  type EngineSettings,
  type SaleSimulation,
  type SaleSimulationInput,
  type SaleSimulationRejected,
  type SimulatedLot,
  type SimulatedYear,
  type TaxYearReport,
} from '../types.js';

/**
 * Sale simulator: "what if I sell X of this coin on day D at price P?"
 *
 * The hypothetical sale is added as an ordinary EUR trade and the whole
 * calculation runs again, so every rule applies exactly as for a real sale
 * (FIFO per wallet, holding period, exemption limit, loss offsets). The result
 * is the difference to the baseline. Nothing is stored; the engine stays pure.
 *
 * The sale must not lie before the last transaction: an earlier sale would
 * take lots that later real disposals used, and the "marginal" effect would
 * mix in changes to those disposals.
 */

/** Importer id of the hypothetical transactions (never persisted). */
export const SIMULATION_SOURCE = 'simulation';

export function simulateSale(input: EngineInput, sale: SaleSimulationInput, baseline: EngineResult = calculateOnce(input)): SaleSimulation {
  const settings: EngineSettings = { ...DEFAULT_SETTINGS, ...input.settings };
  const amount = parseDecimal(sale.amount);
  const price = parseDecimal(sale.priceEur);
  const pooled = settings.costBasisScope === 'universal';

  const holdings = holdingsOf(baseline, sale.asset);
  const total = [...holdings.values()].reduce((a, v) => a.plus(v), ZERO);
  const available = sale.wallet !== undefined && !pooled ? (holdings.get(sale.wallet) ?? ZERO) : total;
  const reject = (status: SaleSimulationRejected['status'], explanation: Explanation): SaleSimulationRejected => ({
    status,
    availableAmount: available.toString(),
    explanation,
  });

  if (!amount || amount.lessThanOrEqualTo(0)) return reject('invalid-amount', [step('warning', 'simulation.invalidAmount', {})]);
  if (!price || price.lessThan(0)) return reject('invalid-price', [step('warning', 'simulation.invalidPrice', {})]);
  const last = input.transactions.reduce((max, t) => Math.max(max, timeOf(t, input.overrides ?? {})), Number.NEGATIVE_INFINITY);
  if (sale.timestamp < last) return reject('before-last-transaction', [step('warning', 'simulation.beforeLast', { date: berlinDateOf(last) })]);
  if (amount.greaterThan(available)) {
    return reject('insufficient-balance', [
      step('warning', 'simulation.insufficient', {
        requested: { asset: sale.asset, amount: amount.toString() },
        available: { asset: sale.asset, amount: available.toString() },
        wallet: sale.wallet !== undefined && !pooled ? sale.wallet : null,
      }),
    ]);
  }

  // 1. Which wallets sell how much.
  const legs = chooseLegs(sale, amount, holdings, pooled);

  // 2. Recalculate with the hypothetical trades.
  const taken = new Set(input.transactions.map((t) => t.id));
  const hypothetical: Transaction[] = legs.map((leg, i) => {
    let id = `simulation-${i + 1}`;
    while (taken.has(id)) id = `_${id}`;
    return {
      id,
      timestamp: sale.timestamp,
      wallet: leg.wallet,
      label: 'trade',
      outgoing: { asset: sale.asset, amount: leg.amount.toString() },
      incoming: { asset: BASE_CURRENCY, amount: leg.amount.times(price).toString() },
      source: { importer: SIMULATION_SOURCE, fileName: '', line: 0, rawLabel: 'simulation' },
    };
  });
  const ids = new Set(hypothetical.map((t) => t.id));
  const after = calculateOnce({ ...input, transactions: [...input.transactions, ...hypothetical] });
  const disposals = after.disposals.filter((d) => ids.has(d.txId));

  // 3. Marginal effect.
  const lots: SimulatedLot[] = disposals.flatMap((d) => d.matches.map((m) => ({ ...m, wallet: d.wallet })));
  const sumOf = (pick: (x: SimulatedLot) => string, filter: (x: SimulatedLot) => boolean = () => true) =>
    lots.filter(filter).reduce((a, x) => a.plus(pick(x)), ZERO);
  const proceeds = sumOf((x) => x.proceedsEur);
  const cost = sumOf((x) => x.costEur);
  const gain = sumOf((x) => x.gainEur);
  const taxableGain = sumOf((x) => x.gainEur, (x) => x.taxable);
  const taxableAmount = sumOf((x) => x.amount, (x) => x.taxable);
  // New holdings under the 2027 reform draft: capital income, never tax-free.
  const isCapital = (x: SimulatedLot) => x.regime === 'capital';
  const capitalGain = sumOf((x) => x.gainEur, isCapital);
  const capitalAmount = sumOf((x) => x.amount, isCapital);
  const fullyTaxFreeFrom = lots
    .flatMap((x) => (x.taxable && x.taxFreeFrom !== null ? [x.taxFreeFrom] : []))
    .reduce<string | null>((max, d) => (max === null || d > max ? d : max), null);

  const date = berlinDateOf(sale.timestamp);
  const taxYear = yearOf(date);
  const j = jurisdictionFor(settings);
  const yearState = (r: EngineResult): SimulatedYear => {
    const report = r.years.find((y) => y.year === taxYear);
    return { ...j.planning.headroom(taxYear, report), taxableEur: taxableOf(report) };
  };
  const before = yearState(baseline);
  const afterYear = yearState(after);
  const capitalOf = (r: EngineResult) => r.years.find((y) => y.year === taxYear)?.capitalIncome;
  const capital = {
    taxableBeforeEur: capitalOf(baseline)?.taxableEur ?? '0',
    taxableAfterEur: capitalOf(after)?.taxableEur ?? '0',
    taxBeforeEur: capitalOf(baseline)?.estimatedTaxEur ?? '0',
    taxAfterEur: capitalOf(after)?.estimatedTaxEur ?? '0',
  };
  const otherYears = changedYears(baseline, after, taxYear);

  // 4. Explanation: assumptions first, then the engine's own disposal steps, then the year.
  const explanation: Explanation = [
    step('assumption', 'simulation.hypothetical', {
      amount: { asset: sale.asset, amount: amount.toString() },
      date,
      unitPrice: price.toString(),
      proceeds: amount.times(price).toString(),
    }),
    sale.priceSource
      ? step('fact', 'simulation.priceMarket', {
          provider: sale.priceSource.provider,
          pair: sale.priceSource.pair,
          method: sale.priceSource.method,
          at: sale.priceSource.at,
        }, j.mechanics.valuation)
      : step('assumption', 'simulation.priceEntered', {}),
  ];
  if (pooled) explanation.push(step('fact', 'simulation.pooled', {}, j.mechanics.costBasisOrder));
  else if (sale.wallet !== undefined) explanation.push(step('fact', 'simulation.wallet', { wallet: sale.wallet }));
  else explanation.push(step('assumption', 'simulation.walletsAuto', { wallets: legs.map((l) => l.wallet).join(', ') }));
  for (const d of disposals) explanation.push(...d.explanation.filter((s) => s.message.key !== 'valuation.eur'));
  explanation.push(step('calculation', 'simulation.year', { year: taxYear, before: before.amountEur, after: afterYear.amountEur }));
  explanation.push(...j.planning.explainChange(before, afterYear));
  if (capitalAmount.greaterThan(0)) {
    explanation.push(
      step('calculation', 'simulation.capital', {
        gain: capitalGain.toString(),
        taxableBefore: capital.taxableBeforeEur,
        taxableAfter: capital.taxableAfterEur,
        taxBefore: capital.taxBeforeEur,
        taxAfter: capital.taxAfterEur,
      }, j.mechanics.newHoldings),
    );
  }
  if (fullyTaxFreeFrom !== null) {
    explanation.push(
      taxableGain.lessThan(0)
        ? step('fact', 'simulation.lossExpires', { date: fullyTaxFreeFrom, loss: taxableGain.negated().toString() })
        : step('fact', 'simulation.waitUntil', { date: fullyTaxFreeFrom, taxableGain: taxableGain.toString() }),
    );
  }
  for (const y of otherYears) {
    explanation.push(step('calculation', 'simulation.otherYear', { year: y.year, before: y.taxableBeforeEur, after: y.taxableAfterEur }));
  }
  explanation.push(step('assumption', 'simulation.disclaimer', {}));

  return {
    status: 'ok',
    asset: sale.asset,
    amount: amount.toString(),
    date,
    taxYear,
    unitPriceEur: price.toString(),
    legs: legs.map((l) => ({ wallet: l.wallet, amount: l.amount.toString() })),
    proceedsEur: proceeds.toString(),
    costEur: cost.toString(),
    gainEur: gain.toString(),
    taxableGainEur: taxableGain.toString(),
    taxFreeGainEur: gain.minus(taxableGain).minus(capitalGain).toString(),
    capitalGainEur: capitalGain.toString(),
    taxableAmount: taxableAmount.toString(),
    taxFreeAmount: amount.minus(taxableAmount).minus(capitalAmount).toString(),
    capitalAmount: capitalAmount.toString(),
    capital,
    lots,
    fullyTaxFreeFrom,
    year: { before, after: afterYear },
    otherYears,
    disposals,
    explanation,
  };
}

function parseDecimal(v: string): Decimal | undefined {
  try {
    const d = new Decimal(v);
    return d.isFinite() ? d : undefined;
  } catch {
    return undefined;
  }
}

/** Units of `asset` with known purchase lots, per wallet. */
function holdingsOf(result: EngineResult, asset: string): Map<WalletId, Decimal> {
  const map = new Map<WalletId, Decimal>();
  for (const lot of result.openLots) {
    if (lot.asset !== asset) continue;
    map.set(lot.wallet, (map.get(lot.wallet) ?? ZERO).plus(lot.remainingAmount));
  }
  return map;
}

/**
 * The chosen wallet; otherwise the largest holdings first, as many wallets as
 * needed. With a pooled cost basis one leg suffices — the lot queue is shared.
 */
function chooseLegs(sale: SaleSimulationInput, amount: Decimal, holdings: Map<WalletId, Decimal>, pooled: boolean): { wallet: WalletId; amount: Decimal }[] {
  const largestFirst = [...holdings.entries()].sort(([wa, a], [wb, b]) => b.comparedTo(a) || byText(wa, wb));
  if (sale.wallet !== undefined) return [{ wallet: sale.wallet, amount }];
  if (pooled) return [{ wallet: largestFirst[0]![0], amount }];
  const legs: { wallet: WalletId; amount: Decimal }[] = [];
  let rest = amount;
  for (const [wallet, held] of largestFirst) {
    if (rest.lessThanOrEqualTo(0)) break;
    const take = Decimal.min(rest, held);
    if (take.greaterThan(0)) legs.push({ wallet, amount: take });
    rest = rest.minus(take);
  }
  return legs;
}

function taxableOf(report: TaxYearReport | undefined): string {
  return report?.privateSales.losses.taxableEur ?? '0';
}

/** Years other than the sale's whose taxable private-sale income differs between the two runs. */
function changedYears(before: EngineResult, after: EngineResult, saleYear: number) {
  const years = new Set([...before.years, ...after.years].map((y) => y.year));
  years.delete(saleYear);
  return [...years]
    .sort((a, b) => a - b)
    .map((year) => ({
      year,
      taxableBeforeEur: taxableOf(before.years.find((y) => y.year === year)),
      taxableAfterEur: taxableOf(after.years.find((y) => y.year === year)),
    }))
    .filter((y) => !new Decimal(y.taxableBeforeEur).equals(y.taxableAfterEur));
}
