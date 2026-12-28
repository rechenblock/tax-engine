import { step as anyStep, type ExplanationStep, type StepKind } from '../../explain/explanation.js';
import type { MessageKey, MessageParams } from '../../explain/messages.js';
import type { DeRuleId } from './rules.js';

/**
 * A step of an explanation that cites German law: only a rule of the catalogue (rules.ts) can be named, a misspelled one
 * does not compile. The files of this folder use this one, never the general `step` (eslint.config.js).
 */
export const step: <K extends MessageKey>(kind: StepKind, key: K, params: MessageParams[K], rule?: DeRuleId) => ExplanationStep = anyStep;
