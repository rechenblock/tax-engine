import { Decimal } from '../model/index.js';
import { calculateOnce } from '../engine.js';
import { jurisdictionFor } from '../jurisdictions/registry.js';
import { DEFAULT_SETTINGS, type EngineInput, type EngineResult } from '../types.js';
import { figuresOfYear, priceLeeway, SAME_SUM_EUR, sameWithin, type Reading, type YearFigures } from './figures.js';
import { figureKey, type FigureComparison, type FigureKey, type OtherWay, type OwnFigures } from './types.js';
import { waysFor, type Way } from './ways.js';

/**
 * "My own table says something else": what does it do differently? The user enters some figures of a year; the engine
 * calculates the history again in every way people are known to calculate (compare/ways.ts), alone and together, and
 * keeps the simplest set of reasons that leads to the figures entered.
 *
 * It is a search among known reasons, not a proof. One figure is met by several of them easily, so everything that fits
 * as well is returned beside the best (`alternatives`); each further figure narrows it down, and what no reason explains
 * stays visible as the rest. Two calculations with other price sources never meet to the cent: a figure counts as met
 * within {@link PRICE_TOLERANCE} of what rests on market prices in it.
 */

/** Prices of two sources, or of two moments of a day, differ by up to about this much: a figure this near counts as met. */
export const PRICE_TOLERANCE = 0.01;
/** Usually they differ by less: from this distance on a nearer figure is a better one. */
const USUAL_PRICE_DIFFERENCE = 0.002;
/** What one more reason must bring to be worth its place (in halvings of a figure's distance): the simplest answer wins. */
const REASON_COST = 2;
/** More reasons at once are not looked for: with enough of them every figure can be met. */
const MAX_REASONS = 3;
/** The sets of reasons that go on into the next round. */
const BEAM = 5;
/**
 * A set that explains less than this share of the differences is no answer. One figure alone confirms nothing, so there
 * a reason must explain nearly all of it; with several, a reason for some of them is worth saying.
 */
const WORTH_SAYING = { oneFigure: 0.9, several: 0.25 };
const MAX_ALTERNATIVES = 4;

/** Calculations already made for the same input and year: another figure entered is then answered at once. */
export type WayCache = Map<string, Calculated>;

interface Calculated {
  /** The figures by how they are read. */
  read(reading: Reading): YearFigures;
}

export interface CompareOptions {
  /** At most so many calculations of the whole history (a large one takes half a second each). */
  maxRuns?: number;
  cache?: WayCache;
}

interface Tried {
  ways: Way[];
  figures: YearFigures;
  score: number;
}

export function compareOwnFigures(input: EngineInput, own: OwnFigures, year: number, { maxRuns = 150, cache = new Map() }: CompareOptions = {}): FigureComparison {
  let runs = 0;
  let base: EngineResult | undefined;
  const calculated = (changes: Way[]): Calculated | undefined => {
    const key = [year, ...changes.map((w) => w.key).sort()].join('|');
    const known = cache.get(key);
    if (known) return known;
    if (changes.length > 0 && ++runs > maxRuns) return undefined;
    const result = changes.length === 0 ? (base ??= calculateOnce(input)) : calculateOnce(changes.reduce((i, w) => w.change!(i, (base ??= calculateOnce(input))), input));
    const made = keptFigures(result, year);
    cache.set(key, made);
    return made;
  };
  const figuresOf = (ways: Way[]): YearFigures | undefined =>
    calculated(ways.filter((w) => w.change))?.read(ways.reduce((r, w) => ({ ...r, ...w.reading }), {}));

  base = calculateOnce(input);
  const ours = figuresOf([])!;
  const leeway = priceLeeway(base, year, PRICE_TOLERANCE);
  const entered = Object.entries(own)
    .filter(([key]) => !key.startsWith('left:'))
    .map(([key, value]) => {
      const prices = leeway.get(key) ?? 0;
      return { key, yours: Number(value), near: Math.max(SAME_SUM_EUR, prices), unit: Math.max(sameWithin(key), prices * (USUAL_PRICE_DIFFERENCE / PRICE_TOLERANCE)) };
    });
  const differing = entered.filter((e) => Math.abs((ours.get(e.key) ?? 0) - e.yours) >= sameWithin(e.key));
  const isMet = (figures: YearFigures, e: (typeof entered)[number]) => Math.abs((figures.get(e.key) ?? 0) - e.yours) <= e.near;
  const met = (figures: YearFigures) => entered.every((e) => isMet(figures, e));
  const summary = { year, entered: entered.length, differing: differing.length, pricesMayExplain: differing.length > 0 && met(ours) };
  if (differing.length === 0) return { ...summary, alternatives: [] };

  // How far a way is from the figures: halvings of each distance, so that a figure mistyped does not outweigh the others.
  const distance = (figures: YearFigures) => entered.reduce((s, e) => s + Math.log2(1 + Math.abs((figures.get(e.key) ?? 0) - e.yours) / e.unit), 0);
  const attempt = (ways: Way[]): Tried | undefined => {
    const figures = figuresOf(ways);
    return figures && { ways, figures, score: distance(figures) + REASON_COST * ways.length };
  };

  const start: Tried = { ways: [], figures: ours, score: distance(ours) };
  const singles = waysFor(input, base, year)
    .map((w) => attempt([w]))
    // a way that changes nothing in the year is no reason for anything
    .filter((t): t is Tried => t !== undefined && !sameFigures(t.figures, ours));
  const all = [start, ...singles];
  let round = singles;
  for (let size = 2; size <= MAX_REASONS; size++) {
    const seen = new Set<string>();
    const next: Tried[] = [];
    for (const t of best(round, BEAM)) {
      for (const { ways } of singles) {
        const w = ways[0]!;
        if (t.ways.some((x) => x.group === w.group && (w.group !== 'wallet' || x.key === w.key))) continue;
        const set = [...t.ways, w];
        const key = set.map((x) => x.key).sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const tried = attempt(set);
        if (tried) next.push(tried);
      }
    }
    all.push(...next);
    round = next;
  }

  const answer = best(all, 1)[0]!;
  const open = (t: Tried) => entered.reduce((s, e) => s + Math.abs((t.figures.get(e.key) ?? 0) - e.yours), 0);
  if (answer === start || open(answer) > open(start) * (1 - (entered.length === 1 ? WORTH_SAYING.oneFigure : WORTH_SAYING.several))) return { ...summary, alternatives: [] };

  const fits = (t: Tried) => met(t.figures);
  const within = (part: Tried, whole: Tried) => part !== whole && part.ways.every((w) => whole.ways.some((x) => x.key === w.key));
  const others = best(all, Infinity).filter((t) => t !== answer && t !== start && fits(t) && t.score <= answer.score + REASON_COST + 1);
  const simplest = others.filter((t) => !within(answer, t) && !others.some((o) => within(o, t)));

  const explain = jurisdictionFor({ ...DEFAULT_SETTINGS, ...input.settings }).explainWay;
  const described = (t: Tried): OtherWay => {
    const compared = entered.some((e) => e.key === figureKey.year) ? [figureKey.year] : topmost(entered.map((e) => e.key));
    const sum = (figures: YearFigures) => compared.reduce((s, k) => s.plus(cents(figures.get(k) ?? 0)), new Decimal(0));
    // the largest effect first, each on top of those before it
    const ordered = [...t.ways].sort((a, b) => effect(b) - effect(a));
    const steps: Way[] = [];
    let before = sum(ours);
    const reasons = ordered.map((w) => {
      steps.push(w);
      // the last step is the whole set, which is calculated; one in between may be beyond `maxRuns`
      const figures = steps.length === ordered.length ? t.figures : figuresOf([...steps]);
      const now = figures ? sum(figures) : before;
      const changeEur = now.minus(before).toFixed(2);
      before = now;
      return { way: w.id, ...(w.wallet === undefined ? {} : { wallet: w.wallet }), changeEur, explanation: explain(w.id, w.wallet) };
    });
    const yours = compared.reduce((s, k) => s.plus(own[k]!), new Decimal(0));
    return {
      reasons,
      fits: fits(t),
      oursEur: sum(ours).toFixed(2),
      yoursEur: yours.toFixed(2),
      restEur: yours.minus(sum(t.figures)).toFixed(2),
      explains: differing.filter((e) => isMet(t.figures, e)).map((e) => e.key),
    };
  };
  const effect = (w: Way) => Math.abs((singles.find((s) => s.ways[0]!.key === w.key)?.figures.get(figureKey.year) ?? 0) - (ours.get(figureKey.year) ?? 0));
  return { ...summary, best: described(answer), alternatives: simplest.slice(0, MAX_ALTERNATIVES).map(described) };
}

const cents = (eur: number) => new Decimal(eur).toDecimalPlaces(2);

const best = (tried: readonly Tried[], n: number): Tried[] => [...tried].sort((a, b) => a.score - b.score || a.ways.length - b.ways.length).slice(0, n);

/** The figures no other entered figure contains: the coins, or without any the months, or the sales. */
function topmost(keys: FigureKey[]): FigureKey[] {
  for (const level of ['coin:', 'month:']) {
    const of = keys.filter((k) => k.startsWith(level));
    if (of.length > 0) return of;
  }
  return keys;
}

function sameFigures(a: YearFigures, b: YearFigures): boolean {
  for (const k of new Set([...a.keys(), ...b.keys()])) if (Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0)) >= 0.005) return false;
  return true;
}

/** What is kept of a calculation: its result is large, the figures of one year are not. */
function keptFigures(result: EngineResult, year: number): Calculated {
  const made = new Map<string, YearFigures>();
  const kept = { disposals: result.disposals.filter((d) => d.taxYear === year), incomes: result.incomes.filter((i) => i.taxYear === year) };
  for (const taxFreeToo of [false, true]) for (const rewardsAdded of [false, true]) made.set(`${taxFreeToo}${rewardsAdded}`, figuresOfYear(kept, year, { taxFreeToo, rewardsAdded }));
  return { read: ({ taxFreeToo = false, rewardsAdded = false }) => made.get(`${taxFreeToo}${rewardsAdded}`)! };
}
