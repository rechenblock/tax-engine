import type { AcceptedQuestion, Issue, IssueCode, UserOverrides } from '../types.js';

/**
 * Questions the user leaves as the calculation answers them (`UserOverrides.accepted`). A question is told by what it is about: its
 * transactions, the coin and how much of it. More coins missing than somebody looked at is another question.
 */

/** Their amount is in euros and follows prices: the transactions tell such a question. */
const IN_EUROS = new Set<IssueCode>(['unusual-trade-price', 'prediction-market', 'business-question']);

/** What `UserOverrides.accepted` keeps of a question that is left as calculated. */
export function acceptedQuestion(issue: Pick<Issue, 'code' | 'txIds' | 'wallet' | 'asset' | 'amount'>): AcceptedQuestion {
  const { code, txIds, wallet, asset, amount } = issue;
  return {
    code,
    txIds: [...txIds],
    ...(txIds.length === 0 && wallet !== undefined ? { wallet } : {}),
    ...(asset === undefined ? {} : { asset }),
    ...(amount === undefined || IN_EUROS.has(code) ? {} : { amount }),
  };
}

/** What makes two of them the same question, for an app that adds and takes back entries of `UserOverrides.accepted`. */
export const acceptedKey = (q: AcceptedQuestion): string => JSON.stringify([q.code, [...q.txIds].sort(), q.wallet ?? null, q.asset ?? null, q.amount ?? null]);

/** Tells whether the user left a question as it is calculated. */
export function acceptedBy(overrides: UserOverrides): (issue: Pick<Issue, 'code' | 'txIds' | 'wallet' | 'asset' | 'amount'>) => boolean {
  const keys = new Set((overrides.accepted ?? []).map(acceptedKey));
  return (issue) => keys.size > 0 && keys.has(acceptedKey(acceptedQuestion(issue)));
}
