import type { AssetAmount, Transaction, TxLabel } from '../src/model/index.js';
import { createPriceBook } from '../src/valuation/price-book.js';
import type { Explanation } from '../src/explain/explanation.js';
import { createFormatter, renderExplanation } from '../src/explain/render.js';
import type { EngineResult, PricePoint } from '../src/types.js';

/** Test-only helpers for building transactions and prices concisely. */

let line = 1;

export function ts(isoUtc: string): number {
  return Date.parse(isoUtc.length === 10 ? `${isoUtc}T12:00:00Z` : isoUtc);
}

function parse(spec: string | undefined): AssetAmount | undefined {
  if (!spec) return undefined;
  const space = spec.indexOf(' '); // NFT names contain one, too: "1 PUNK #42"
  return { amount: spec.slice(0, space), asset: spec.slice(space + 1) };
}

export function tx(
  date: string,
  wallet: string,
  label: TxLabel,
  sides: { out?: string; in?: string; fee?: string; feeWithheld?: true } = {},
): Transaction {
  line++;
  const t: Transaction = {
    id: `t${line}`,
    timestamp: ts(date),
    wallet,
    label,
    source: { importer: 'test', fileName: 'test.csv', line, rawLabel: label },
  };
  const out = parse(sides.out);
  const inn = parse(sides.in);
  const fee = parse(sides.fee);
  if (out) t.outgoing = out;
  if (inn) t.incoming = inn;
  if (fee) t.fee = fee;
  if (sides.feeWithheld) t.feeWithheld = true;
  return t;
}

/** prices("BTC", { "2024-01-10": "40000" }) — keyed by the same date strings used in tx(). */
export function prices(entries: { asset: string; date: string; eur: string }[]) {
  const points: PricePoint[] = entries.map((e) => ({
    asset: e.asset,
    timestamp: ts(e.date),
    eur: e.eur,
    source: { provider: 'test', pair: `${e.asset}/EUR`, method: 'fixed', at: e.date },
  }));
  return createPriceBook(points);
}

/** Sum of the open lots of an asset in a wallet, and the last balance of its ledger: they must agree. */
export function holdings(r: EngineResult, wallet: string, asset: string): { lots: number; ledger: number; cost: number } {
  const lots = r.openLots.filter((l) => l.wallet === wallet && l.asset === asset);
  return {
    lots: lots.reduce((a, l) => a + Number(l.remainingAmount), 0),
    ledger: Number([...r.ledger].reverse().find((e) => e.wallet === wallet && e.asset === asset)?.balance ?? 0),
    cost: lots.reduce((a, l) => a + Number(l.remainingCostEur), 0),
  };
}

/** Rendered explanation (English) — also proves that every step renders. */
export const textOf = (explanation: Explanation) => renderExplanation(explanation, createFormatter('en-GB')).join('\n');

/** Euros to start with, so that purchases raise no issue about missing deposits. */
export const funded = (...wallets: string[]) => wallets.map((w) => tx('2020-01-01', w, 'non-taxable-in', { in: '1000000 EUR' }));
