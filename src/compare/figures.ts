import { BASE_CURRENCY, Decimal, ZERO, type DecimalString } from '../model/index.js';
import type { Disposal, EngineResult } from '../types.js';
import { figureKey, type FigureKey, type SaleFigure } from './types.js';

/** The two figures of one sale that differ less than this are the same: both were rounded. */
export const SAME_SALE_EUR = 0.05;
/** The same for sums (a coin, a year): the forms take whole euros. */
export const SAME_SUM_EUR = 1;

const FEES: ReadonlySet<Disposal['kind']> = new Set(['fee', 'settlement']);

/** The sales of a year as lines of a table: what one transaction disposed of one coin, in order of time. */
export function salesOfYear(result: Pick<EngineResult, 'disposals'>, year: number): SaleFigure[] {
  const lines = new Map<FigureKey, Disposal[]>();
  for (const d of result.disposals) {
    if (d.taxYear !== year || d.outsideLiability) continue;
    const key = figureKey.sale(d.asset, d.txId);
    const line = lines.get(key);
    if (line) line.push(d);
    else lines.set(key, [d]);
  }
  return [...lines]
    .map(([key, parts]): SaleFigure => {
      const first = parts.find((d) => !FEES.has(d.kind)) ?? parts[0]!;
      const sum = (of: (d: Disposal) => DecimalString | Decimal) => parts.reduce((s, d) => s.plus(of(d)), ZERO).toString();
      return {
        key,
        txId: first.txId,
        asset: first.asset,
        timestamp: first.timestamp,
        date: first.date,
        taxableEur: sum((d) => d.taxableGainEur),
        gainEur: sum((d) => d.gainEur),
        atMarketEur: sum(atMarket),
        onlyFee: parts.every((d) => FEES.has(d.kind)),
        assumed: parts.some((d) => d.hasMissingHistory),
        disposalIds: parts.map((d) => d.id),
      };
    })
    .sort((a, b) => a.timestamp - b.timestamp);
}

/** Of a sale's price and cost, what was not paid in euros but valued at a market price. */
function atMarket(d: Disposal): Decimal {
  const proceeds = d.counterAsset === BASE_CURRENCY ? ZERO : new Decimal(d.proceedsEur);
  return d.matches.reduce((s, m) => (m.origin === 'purchase' ? s : s.plus(m.costEur)), proceeds);
}

export const monthOf = (sale: Pick<SaleFigure, 'date'>): string => sale.date.slice(0, 7);

/** Every figure of a year by its key, read in one way or another. Numbers: they are only compared and rounded to cents. */
export type YearFigures = ReadonlyMap<FigureKey, number>;

/** How the result is read: what the sales within the holding period gave, or with what people add to it. */
export interface Reading {
  /** With the gains after the holding period. */
  taxFreeToo?: boolean;
  /** With the rewards received. */
  rewardsAdded?: boolean;
}

/** What a year's sales give per sale, month, coin and in all. */
export function figuresOfYear(result: Pick<EngineResult, 'disposals' | 'incomes'>, year: number, reading: Reading = {}): YearFigures {
  const sums = new Map<FigureKey, Decimal>([[figureKey.year, ZERO]]);
  const add = (keys: FigureKey[], eur: DecimalString) => keys.forEach((k) => sums.set(k, (sums.get(k) ?? ZERO).plus(eur)));
  for (const s of salesOfYear(result, year)) {
    add([figureKey.year, figureKey.coin(s.asset), figureKey.month(s.asset, monthOf(s)), s.key], reading.taxFreeToo ? s.gainEur : s.taxableEur);
  }
  if (reading.rewardsAdded) {
    for (const i of result.incomes) {
      if (i.taxYear !== year || i.outsideLiability || i.regime) continue;
      add([figureKey.year, figureKey.coin(i.asset), figureKey.month(i.asset, i.date.slice(0, 7))], i.valueEur);
    }
  }
  return new Map([...sums].map(([k, v]) => [k, v.toNumber()]));
}

/**
 * How far each figure can be off because of other prices, for a price that is off by `share`: the sales' own prices err
 * in both directions, so in a sum they grow like the root of the sum of squares.
 */
export function priceLeeway(result: Pick<EngineResult, 'disposals'>, year: number, share: number): YearFigures {
  const squares = new Map<FigureKey, number>();
  for (const s of salesOfYear(result, year)) {
    const square = (share * Number(s.atMarketEur)) ** 2;
    for (const k of [figureKey.year, figureKey.coin(s.asset), figureKey.month(s.asset, monthOf(s)), s.key]) squares.set(k, (squares.get(k) ?? 0) + square);
  }
  return new Map([...squares].map(([k, v]) => [k, Math.sqrt(v)]));
}

const isSale = (key: FigureKey) => key.startsWith('sale:');

/** Up to this difference our figure and the user's are the same one, rounded. */
export const sameWithin = (key: FigureKey): number => (isSale(key) ? SAME_SALE_EUR : SAME_SUM_EUR);
