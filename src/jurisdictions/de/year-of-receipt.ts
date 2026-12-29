import { yearOf } from '../../model/index.js';
import type { EngineSettings } from '../../types.js';
import type { ExplanationStep } from '../../explain/explanation.js';
import type { SalePaidLater } from '../types.js';
import { step } from './step.js';

/**
 * A sale counts in the year its proceeds are received (rule DE.23.YEAR, § 11 Abs. 1 Satz 1 EStG), the gain or loss as a whole:
 * its cost and fees go with the proceeds. What was sold before the move to Germany is no German income and stays in its year.
 */
export function yearOfReceipt({ sold, received, proceeds }: SalePaidLater, settings: EngineSettings): { taxYear: number; explanation: ExplanationStep } | undefined {
  const [soldYear, taxYear] = [yearOf(sold), yearOf(received)];
  if (taxYear <= soldYear || (settings.residentSince !== undefined && sold < settings.residentSince)) return undefined;
  return { taxYear, explanation: step('rule', 'disposal.yearOfReceipt', { proceeds, received, taxYear, soldYear }, 'DE.23.YEAR') };
}
