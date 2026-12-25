import { berlinDateOf, berlinDayEndAt, yearOf } from '../../model/index.js';

/**
 * A staking reward claimed after it was earned (rule DE.22.3.ACCRUAL, BMF Rz. 48a): during the year the moment of the
 * claim may count as its receipt, but a reward not claimed yet counts as received at the latest at the end of the
 * calendar year. The cut-offs are the ends of 31 December (Berlin) between the start of the growth and the claim.
 */
export function accrualCuts(since: number, claimed: number): number[] {
  const cuts: number[] = [];
  for (let year = yearOf(berlinDateOf(since)); year < yearOf(berlinDateOf(claimed)); year++) {
    const end = berlinDayEndAt(`${year}-12-31`);
    if (end > since && end < claimed) cuts.push(end);
  }
  return cuts;
}
