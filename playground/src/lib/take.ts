import { describeResult, type DescribeOptions } from '@rechenblock/tax-engine';
import type { Words } from '../text';
import type { Outcome } from './calculate';

/** The result to take along. Rows that could not be read are missing in every figure of it: whoever reads it has to know. */

export function asMarkdown({ result, problems }: Outcome, words: Pick<Words, 'problems' | 'line'>, options: DescribeOptions): string {
  const text = describeResult(result, options);
  if (problems.length === 0) return text;
  return [`**⚠ ${words.problems(problems.length)}**`, '', ...problems.map((p) => `- ${words.line(p.line)}: ${p.message}`), '', text].join('\n');
}

export const asJson = ({ result, problems }: Outcome): string => JSON.stringify(problems.length > 0 ? { problems, ...result } : result, null, 2);
