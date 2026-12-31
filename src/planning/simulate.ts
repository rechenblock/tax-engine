import { BASE_CURRENCY, Decimal, ZERO, berlinDateOf, homeWallet, min, yearOf, type Transaction, type WalletId } from '../model/index.js';
import { byText } from '../model/order.js';
import { timeOf } from '../corrections.js';
import { calculateOnce } from '../engine.js';
import { step, type Explanation } from '../explain/explanation.js';
import { jurisdictionFor } from '../jurisdictions/registry.js';
import { protocolNamed } from '../mechanics/protocols.js';
import {
  DEFAULT_SETTINGS,
  type EngineInput,
  type EngineResult,
  type EngineSettings,
  type SaleSimulation,
  type SaleSimulationInput,
  type SaleSimulationOk,
  type SaleSimulationRejected,
  type SalesSimulation,
  type SimulatedLot,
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
 * Coins in staking, lending or another protocol cannot be sold where they are: those the sale needs come back into their
 * wallet first, which then sells its oldest coins, as in life.
 *
 * The sale must not lie before the last transaction: an earlier sale would
 * take lots that later real disposals used, and the "marginal" effect would
 * mix in changes to those disposals. On the day of that transaction it comes after it.
 */

/** Importer id of the hypothetical transactions (never persisted). */
export const SIMULATION_SOURCE = 'simulation';

export function simulateSale(input: EngineInput, asked: SaleSimulationInput, baseline: EngineResult = calculateOnce(input)): SaleSimulation {
  return simulate(input, asked, baseline).simulation;
}

/**
 * Several sales, the earliest first (of one day: as given): each is calculated with those before it as if they were made, so two that
 * are fine alone and cross the exemption limit together show it.
 */
export function simulateSales(input: EngineInput, asked: readonly SaleSimulationInput[], baseline: EngineResult = calculateOnce(input)): SalesSimulation {
  const { sales, result } = oneAfterTheOther(input, asked, baseline);
  const made = sales.flatMap(({ simulation }) => (simulation.status === 'ok' ? [simulation] : []));
  const sum = (pick: (s: SaleSimulationOk) => string) => made.reduce((a, s) => a.plus(pick(s)), ZERO).toString();
  const { headroom } = jurisdictionFor({ ...DEFAULT_SETTINGS, ...input.settings }).planning;
  return {
    sales,
    proceedsEur: sum((s) => s.proceedsEur),
    gainEur: sum((s) => s.gainEur),
    taxableGainEur: sum((s) => s.taxableGainEur),
    taxFreeGainEur: sum((s) => s.taxFreeGainEur),
    years: [...new Set(made.map((s) => s.taxYear))].map((year) => ({ year, before: headroom(year, baseline), after: headroom(year, result) })),
  };
}

/** The calculation as if `sales` were made. */
export const withSales = (input: EngineInput, sales: readonly SaleSimulationInput[], baseline: EngineResult): EngineResult => oneAfterTheOther(input, sales, baseline).result;

function oneAfterTheOther(input: EngineInput, asked: readonly SaleSimulationInput[], baseline: EngineResult) {
  let state = { input, result: baseline };
  const sales = [...asked]
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((sale) => {
      const { simulation, next } = simulate(state.input, sale, state.result);
      if (next) state = next;
      return { input: sale, simulation };
    });
  return { sales, result: state.result };
}

/** One sale, and the calculation with it in the data (`next`), for the sale after it. */
function simulate(input: EngineInput, asked: SaleSimulationInput, baseline: EngineResult): { simulation: SaleSimulation; next?: { input: EngineInput; result: EngineResult } } {
  const settings: EngineSettings = { ...DEFAULT_SETTINGS, ...input.settings };
  const last = input.transactions.reduce((max, t) => Math.max(max, timeOf(t, input.overrides ?? {})), Number.NEGATIVE_INFINITY);
  const sale: SaleSimulationInput = { ...asked, timestamp: afterLast(asked.timestamp, last) };
  const amount = parseDecimal(sale.amount);
  const price = parseDecimal(sale.priceEur);
  const fee = parseDecimal(sale.feeEur ?? '0');
  const pooled = settings.costBasisScope === 'universal';

  const holdings = holdingsOf(baseline, sale.asset);
  const total = [...holdings.values()].reduce((a, v) => a.plus(v), ZERO);
  // a place's coins are sold by its wallet, together with what is free there
  const from = sale.wallet === undefined ? [] : [...new Set([sale.wallet, homeWallet(sale.wallet)])];
  const available = from.length > 0 && !pooled ? from.reduce((a, w) => a.plus(holdings.get(w) ?? ZERO), ZERO) : total;
  const reject = (status: SaleSimulationRejected['status'], explanation: Explanation): { simulation: SaleSimulationRejected } => ({
    simulation: { status, availableAmount: available.toString(), explanation },
  });

  if (!amount || amount.lessThanOrEqualTo(0)) return reject('invalid-amount', [step('warning', 'simulation.invalidAmount', {})]);
  if (!price || price.lessThan(0)) return reject('invalid-price', [step('warning', 'simulation.invalidPrice', {})]);
  if (!fee || fee.lessThan(0)) return reject('invalid-fee', [step('warning', 'simulation.invalidFee', {})]);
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

  // 1. Which wallets sell how much, and what has to come back into them before.
  const { legs, broughtBack } = chooseLegs(sale, amount, holdings, pooled);

  // 2. Recalculate with the hypothetical trades.
  const taken = new Set(input.transactions.map((t) => t.id));
  const hypothetical = (name: string, wallet: WalletId, what: Pick<Transaction, 'label' | 'outgoing' | 'incoming' | 'fee' | 'protocol'>): Transaction => {
    let id = `simulation-${name}`;
    while (taken.has(id)) id = `_${id}`;
    return { id, timestamp: sale.timestamp, wallet, ...what, source: { importer: SIMULATION_SOURCE, fileName: '', line: 0, rawLabel: 'simulation' } };
  };
  const returns = broughtBack.map((b, i) =>
    hypothetical(`back-${i + 1}`, homeWallet(b.wallet), { label: 'defi-withdrawal', incoming: { asset: sale.asset, amount: b.amount.toString() }, ...protocolIn(b.wallet, input, baseline) }),
  );
  const trades = legs.map((leg, i) =>
    hypothetical(`${i + 1}`, leg.wallet, {
      label: 'trade',
      outgoing: { asset: sale.asset, amount: leg.amount.toString() },
      incoming: { asset: BASE_CURRENCY, amount: leg.amount.times(price).toString() },
      // each wallet pays the part of what it sells
      ...(fee.greaterThan(0) ? { fee: { asset: BASE_CURRENCY, amount: fee.times(leg.amount).dividedBy(amount).toString() } } : {}),
    }),
  );
  const ids = new Set(trades.map((t) => t.id));
  const next: EngineInput = { ...input, transactions: [...input.transactions, ...returns, ...trades] };
  const after = calculateOnce(next);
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
  const before = j.planning.headroom(taxYear, baseline);
  const afterYear = j.planning.headroom(taxYear, after);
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
      fee: fee.greaterThan(0) ? fee.toString() : null,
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
  for (const b of broughtBack) explanation.push(step('fact', 'simulation.broughtBack', { amount: { asset: sale.asset, amount: b.amount.toString() }, place: b.wallet, wallet: homeWallet(b.wallet) }, j.mechanics.protocol));
  if (pooled) explanation.push(step('fact', 'simulation.pooled', {}, j.mechanics.costBasisOrder));
  else if (sale.wallet !== undefined) explanation.push(step('fact', 'simulation.wallet', { wallet: homeWallet(sale.wallet) }));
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

  const simulation: SaleSimulationOk = {
    status: 'ok',
    asset: sale.asset,
    amount: amount.toString(),
    date,
    taxYear,
    unitPriceEur: price.toString(),
    legs: legs.map((l) => ({ wallet: l.wallet, amount: l.amount.toString() })),
    broughtBack: broughtBack.map((b) => ({ wallet: b.wallet, amount: b.amount.toString() })),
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
  return { simulation, next: { input: next, result: after } };
}

/** Who plans a sale names its day, hardly its time: on the day of the last transaction it comes right after that one. */
function afterLast(timestamp: number, last: number): number {
  if (timestamp >= last || berlinDateOf(timestamp) !== berlinDateOf(last)) return timestamp;
  return berlinDateOf(last + 1) === berlinDateOf(last) ? last + 1 : last;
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

interface Part {
  wallet: WalletId;
  amount: Decimal;
}

/**
 * The chosen wallet; otherwise the largest holdings first, as many wallets as needed, and coins in a protocol only where
 * the free ones are not enough. With a pooled cost basis one leg suffices: the lot queue is shared, whatever the place.
 */
function chooseLegs(sale: SaleSimulationInput, amount: Decimal, holdings: Map<WalletId, Decimal>, pooled: boolean): { legs: Part[]; broughtBack: Part[] } {
  const largestFirst = [...holdings.entries()].sort(([wa, a], [wb, b]) => b.comparedTo(a) || byText(wa, wb));
  if (pooled) return { legs: [{ wallet: homeWallet(sale.wallet ?? largestFirst[0]![0]), amount }], broughtBack: [] };
  if (sale.wallet !== undefined) {
    const wallet = homeWallet(sale.wallet);
    return { legs: [{ wallet, amount }], broughtBack: wallet === sale.wallet ? [] : [{ wallet: sale.wallet, amount: min(amount, holdings.get(sale.wallet) ?? ZERO) }] };
  }
  const isFree = ([wallet]: [WalletId, Decimal]) => homeWallet(wallet) === wallet;
  const legs = new Map<WalletId, Decimal>();
  const broughtBack: Part[] = [];
  let rest = amount;
  for (const [wallet, held] of [...largestFirst.filter(isFree), ...largestFirst.filter((h) => !isFree(h))]) {
    const take = min(rest, held);
    if (!take.greaterThan(0)) continue;
    const home = homeWallet(wallet);
    legs.set(home, (legs.get(home) ?? ZERO).plus(take));
    if (home !== wallet) broughtBack.push({ wallet, amount: take });
    rest = rest.minus(take);
  }
  return { legs: [...legs].map(([wallet, sold]) => ({ wallet, amount: sold })), broughtBack };
}

/** The protocol of a place as its deposits name it, so that the coins come back from there and from no other place. */
function protocolIn(place: WalletId, { transactions, overrides }: EngineInput, { neutralEvents }: EngineResult): Pick<Transaction, 'protocol'> {
  const deposit = neutralEvents.find((e) => e.kind === 'defi-deposit' && e.toWallet === place);
  const tx = deposit && transactions.find((t) => deposit.txIds.includes(t.id));
  const protocol = tx && protocolNamed(tx, overrides?.protocols?.[tx.id]);
  return protocol === undefined ? {} : { protocol };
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
