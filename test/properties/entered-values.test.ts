import { describe, expect, it } from 'vitest';
import { Decimal, ZERO, isFiat, type Transaction } from '../../src/model/index.js';
import { calculate } from '../../src/engine.js';
import type { EngineResult, EngineSettings, PriceBook } from '../../src/types.js';
import { SEEDS, history, priceOf, random } from './random-history.js';
import { positions } from './random-positions.js';

/*
 * Somebody who enters for every transaction just what the market says changes nothing. What a value stands for is what the
 * documents say (csv-format.md): all that came, or left where nothing came; the fees, where nothing but them is worth
 * anything for the tax, and of two coins that of the coins moved. Read from the result without values, not from the code
 * that uses them.
 */

const prices: PriceBook = {
  get: (asset, timestamp) => ({ asset, timestamp, eur: priceOf(asset, timestamp).toString(), source: { provider: 'test', pair: `${asset}/EUR`, method: 'fixed', at: new Date(timestamp).toISOString() } }),
};
const VIEWS: Partial<EngineSettings>[] = [{}, { lostCoins: 'loss', forcedLiquidation: 'neutral', cryptoFeeTreatment: 'neutral' }, { costBasisScope: 'universal' }];
/** Two coins with a price each: one value for both is another answer than two prices. */
const TWO_PRICES = new Set(['trade', 'margin-trade', 'liquidation']);

/** A network fee on every row that has none, in its own coin or in another one. */
function withFees(rows: Transaction[], seed: number): Transaction[] {
  const rnd = random(seed);
  return rows.map((t) => {
    const coin = (t.outgoing ?? t.incoming)?.asset;
    if (t.fee || TWO_PRICES.has(t.label) || !coin || isFiat(coin)) return t;
    return { ...t, fee: { asset: rnd() < 0.6 ? coin : 'BNB', amount: new Decimal(1 + Math.floor(rnd() * 9)).dividedBy(10_000).toString() } };
  });
}

function marketValues(rows: Transaction[], r: EngineResult): Record<string, string> {
  const fees = new Map<string, Map<string, Decimal>>();
  const pay = (id: string, asset: string, eur: string) => {
    const paid = fees.get(id) ?? new Map<string, Decimal>();
    fees.set(id, paid.set(asset, (paid.get(asset) ?? ZERO).plus(eur)));
  };
  for (const d of r.disposals) if (d.kind === 'fee') pay(d.txId, d.asset, d.proceedsEur);
  for (const n of r.neutralEvents) if (n.kind === 'transfer-fee' && n.valueEur !== undefined) pay(n.txIds[0]!, n.asset, n.valueEur);
  const worth = new Set([
    ...r.incomes.map((i) => i.txId),
    ...r.capitalIncome.map((c) => c.txId),
    ...r.disposals.filter((d) => d.kind !== 'fee').map((d) => d.txId),
    ...r.lotHistory.filter((l) => !l.movedFrom).map((l) => l.originTxId),
  ]);
  const values: Record<string, string> = {};
  for (const t of rows) {
    if (TWO_PRICES.has(t.label)) continue;
    const coins = t.incoming ?? t.outgoing;
    if (worth.has(t.id) && coins) values[t.id] = priceOf(coins.asset, t.timestamp).times(coins.amount).toString();
    else if (fees.has(t.id)) {
      const paid = fees.get(t.id)!;
      values[t.id] = (paid.get(coins?.asset ?? '') ?? [...paid.values()][0]!).toString();
    }
  }
  return values;
}

/** What counts of a result, to the thousandth of a cent: the same amounts divided another way differ in the last digits. */
const figures = (r: EngineResult, rows: Transaction[]) => {
  const eur = (x: string) => new Decimal(x).toDecimalPlaces(5).plus(0).toNumber();
  const twoSides = new Set(rows.filter((t) => t.incoming && t.outgoing).map((t) => t.id));
  return {
    sales: r.disposals.map((d) => `${d.txId} ${d.kind} ${d.asset} ${eur(d.proceedsEur)} ${eur(d.costEur)} ${eur(d.feesEur)}`),
    incomes: r.incomes.map((i) => `${i.txId} ${eur(i.valueEur)}`),
    capital: r.capitalIncome.map((c) => `${c.txId} ${eur(c.resultEur)} ${eur(c.feesEur)}`),
    // what another view would say is calculated with the values entered under this one; one value for two coins is no price of either
    asked: r.issues.filter((i) => !i.code.endsWith('-view') && !i.txIds.some((id) => twoSides.has(id))).map((i) => `${i.code} ${i.txIds.join(' ')} ${i.impact.amountEur ? eur(i.impact.amountEur) : '–'}`),
    left: r.openLots.map((l) => `${l.wallet} ${l.asset} ${l.acquiredDate} ${eur(l.remainingCostEur)}`),
  };
};

describe('the market value entered by hand', () => {
  it.each(VIEWS.map((settings, i) => [i, settings] as const))('for every transaction changes no figure (view %i)', (_, settings) => {
    const entered = new Set<string>();
    for (const seed of SEEDS) {
      for (const rows of [withFees(positions(seed), seed), withFees(history(seed, { wide: true, returns: true }), seed)]) {
        const plain = calculate({ transactions: rows, prices, settings });
        const values = marketValues(rows, plain);
        for (const t of rows) if (values[t.id] !== undefined) entered.add(t.label);
        const valued = calculate({ transactions: rows, prices, settings, overrides: { transactionValuesEur: values } });
        expect(figures(valued, rows), `seed ${seed}`).toEqual(figures(plain, rows));
      }
    }
    for (const label of ['withdrawal', 'deposit', 'defi-deposit', 'defi-withdrawal', 'loan-received', 'loan-repaid', 'receipt-token', 'liquidity-pool', 'staking', 'gift-out', 'lost', 'payment', 'margin-fee', 'derivative-loss']) {
      expect(entered, label).toContain(label);
    }
  });
});
