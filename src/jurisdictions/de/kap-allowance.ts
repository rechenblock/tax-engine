import { Decimal, min } from '../../model/index.js';
import type { Explanation } from '../../explain/explanation.js';
import type { SpouseCapital, SpouseInput } from '../../types.js';
import { step } from './step.js';
import { jointSaverAllowance, saverAllowance } from './thresholds.js';

/*
 * The line of the Anlage KAP that asks what banks used of the saver's allowance for income not declared. In a joint return everybody with
 * capital income files an Anlage KAP of their own; if only one does, that one enters the amounts of both (help of Mein ELSTER for this line).
 */

const ALLOWANCE = 'DE.20.ALLOWANCE';
const JOINT = 'DE.JOINT.CAPITAL';

/** As far as these figures say: capital income, or a loss, has to be declared in a form of one's own. */
export const declaresCapital = (c: SpouseCapital | undefined): boolean => [c?.netEur, c?.otherNetEur].some((eur) => !new Decimal(eur ?? 0).isZero());

const usedByBanks = (c: SpouseCapital | undefined): Decimal => new Decimal(c?.allowanceUsedElsewhereEur ?? 0);

/** What banks used for two assessed together: never more than the allowance of both. */
export const usedForBoth = (year: number, a: SpouseCapital | undefined, b: SpouseCapital | undefined): Decimal => min(jointSaverAllowance(year), usedByBanks(a).plus(usedByBanks(b)));

/** The amount to enter and why. `entered`: what the user said about their own banks, undefined if nothing. */
export function allowanceEntry(year: number, entered: string | undefined, spouse: SpouseInput | undefined): { amount: Decimal; explanation: Explanation } {
  const own = new Decimal(entered ?? 0);
  const said = entered === undefined ? step('assumption', 'kap.allowanceAssumed', {}, ALLOWANCE) : step('fact', 'kap.allowanceEntered', { elsewhere: own.toString() }, ALLOWANCE);
  if (!spouse || year < (spouse.from ?? -Infinity)) {
    const limit = saverAllowance(year);
    const over = own.greaterThan(limit) ? [step('warning', 'kap.allowanceOverOne', { limit: limit.toString() }, ALLOWANCE)] : [];
    return { amount: min(limit, own), explanation: [step('fact', 'kap.allowanceLine', spouse ? {} : { orJoint: true }, ALLOWANCE), said, ...over] };
  }
  const theirs = spouse.figures.years.find((y) => y.year === year)?.capital;
  const line = step('fact', 'kap.allowanceLine', {}, ALLOWANCE);
  if (declaresCapital(theirs)) {
    // of a joint exemption order the banks of one can have used more than that one's half
    return { amount: min(jointSaverAllowance(year), own), explanation: [line, said, step('fact', 'kap.allowanceEach', { spouse: spouse.name }, JOINT)] };
  }
  const amount = usedForBoth(year, { netEur: '0', otherNetEur: '0', allowanceUsedElsewhereEur: own.toString() }, theirs);
  const names = { name: spouse.myName, mine: own.toString(), spouse: spouse.name, theirs: usedByBanks(theirs).toString() };
  return { amount, explanation: [line, said, step('assumption', 'kap.allowanceBoth', { ...names, total: amount.toString() }, JOINT)] };
}
