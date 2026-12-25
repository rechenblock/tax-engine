import type { MessageKey, MessageParams } from './messages.js';

/**
 * Explanations are first-class engine output, not UI decoration.
 *
 * Every number the engine produces (a disposal, an income record, a yearly
 * total) carries an ordered list of steps that say *which facts* were used,
 * *which rule* was applied, and *which assumptions* were made. The UI renders
 * them; tests assert on them; reports print them.
 *
 * Steps are structured (message key + typed params + rule id) so they can be
 * translated and so the UI can link a step to the rule's legal reference.
 */

export type StepKind =
  /** Something we read from the user's data ("Sold 0.5 BTC on Bitstamp"). */
  | 'fact'
  /** A tax rule that was applied ("Held longer than one year → tax-free"). */
  | 'rule'
  /** A computation ("Gain = proceeds − cost − fees"). */
  | 'calculation'
  /** A default the engine chose because data was missing or ambiguous. */
  | 'assumption'
  /** Something the user should look at. */
  | 'warning'
  /** What the user can do about it ("import that wallet"). For the screen, left out of documents. */
  | 'advice';

export interface Message<K extends MessageKey = MessageKey> {
  key: K;
  params: MessageParams[K];
}

export interface ExplanationStep {
  kind: StepKind;
  /** Id from the jurisdiction's rule catalog, e.g. "DE.23.HOLDING_PERIOD". */
  rule?: string;
  message: Message;
}

export type Explanation = ExplanationStep[];

export function step<K extends MessageKey>(
  kind: StepKind,
  key: K,
  params: MessageParams[K],
  rule?: string,
): ExplanationStep {
  // Type-safe at the call site; the cast only widens K to the union of all keys.
  const message = { key, params } as unknown as Message;
  return rule === undefined ? { kind, message } : { kind, rule, message };
}
