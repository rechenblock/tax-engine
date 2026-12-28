import { Decimal, ZERO } from '../model/index.js';
import { divideEuros } from '../model/euros.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { MessageKey } from '../explain/messages.js';
import type { MechanicsRules } from '../jurisdictions/types.js';
import type { Disposal, LotMatch } from '../types.js';

/**
 * The result of a disposal from its matches. Usually written once; a short sale or a fee that
 * turns out later to belong to it changes the matches and is summed up again ({@link refreshResult}).
 */

type Result = Pick<Disposal, 'costEur' | 'gainEur' | 'taxableGainEur' | 'taxFreeGainEur' | 'capitalGainEur'>;
/** Steps that sum a disposal up ({@link resultOf}): replaced when the result changes. */
const RESULT_STEPS: readonly MessageKey[] = ['disposal.result', 'disposal.capitalPart'];

export function resultOf(proceeds: Decimal, fees: Decimal, matches: LotMatch[], m: MechanicsRules): { result: Result; steps: ExplanationStep[] } {
  const sum = (list: LotMatch[], key: 'costEur' | 'gainEur') => list.reduce((acc, x) => acc.plus(x[key]), ZERO);
  const taxable = matches.filter((x) => x.taxable);
  const capital = matches.filter((x) => x.regime === 'capital');
  const cost = sum(matches, 'costEur');
  const gain = proceeds.minus(cost).minus(fees);
  const taxableGain = sum(taxable, 'gainEur');
  const capitalGain = sum(capital, 'gainEur');
  const taxFreeGain = gain.minus(taxableGain).minus(capitalGain);
  const steps: ExplanationStep[] = [
    step('calculation', 'disposal.result', {
      proceeds: proceeds.toString(),
      cost: cost.toString(),
      fees: fees.toString(),
      gain: gain.toString(),
      taxableGain: taxableGain.toString(),
      taxFreeGain: taxFreeGain.toString(),
      taxableLots: taxable.length,
      lots: matches.length,
      shortLots: matches.filter((x) => x.short).length,
      capitalGain: capitalGain.toString(),
      capitalLots: capital.length,
    }, m.gain),
  ];
  if (capital.length > 0) steps.push(step('rule', 'disposal.capitalPart', { gain: capitalGain.toString(), lots: capital.length }, m.newHoldings));
  return {
    result: {
      costEur: cost.toString(),
      gainEur: gain.toString(),
      taxableGainEur: taxableGain.toString(),
      taxFreeGainEur: taxFreeGain.toString(),
      ...(capital.length > 0 ? { capitalGainEur: capitalGain.toString() } : {}),
    },
    steps,
  };
}

/** Sums a disposal up again after its matches or fees changed; `added` explains why, instead of the steps `outdated` by it. */
export function refreshResult(disposal: Disposal, m: MechanicsRules, added: ExplanationStep[], outdated: readonly MessageKey[] = []): void {
  const { result, steps } = resultOf(new Decimal(disposal.proceedsEur), new Decimal(disposal.feesEur), disposal.matches, m);
  Object.assign(disposal, result);
  if (!result.capitalGainEur) delete disposal.capitalGainEur;
  const replaced = new Set([...RESULT_STEPS, ...outdated]);
  disposal.explanation = [...disposal.explanation.filter((s) => !replaced.has(s.message.key)), ...added, ...steps];
}

/** A cost that belongs to a disposal, shared out over its matches by amount. */
export function addSellingCost(disposal: Disposal, cost: Decimal): void {
  const shares = divideEuros(cost, disposal.matches.map((x) => new Decimal(x.amount)));
  for (const [i, match] of disposal.matches.entries()) {
    const share = shares[i]!;
    match.feesEur = share.plus(match.feesEur).toString();
    if (match.short === 'open') match.costEur = openShortCost(match).toString();
    else match.gainEur = new Decimal(match.gainEur).minus(share).toString();
  }
  disposal.feesEur = cost.plus(disposal.feesEur).toString();
}

/** What an open short sale is assumed to cost until it is covered: the result stays 0 €. */
export function openShortCost(match: Pick<LotMatch, 'proceedsEur' | 'feesEur'>): Decimal {
  return new Decimal(match.proceedsEur).minus(match.feesEur);
}
