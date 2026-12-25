import type { Language } from '../../explain/render.js';
import type { RuleDefinition } from '../types.js';
import { DE_RULES, type DeRuleId } from './rules.js';
import { DE_RULE_TEXTS_DE } from './rules.de.js';
import { DE_RULE_TEXTS_RU } from './rules.ru.js';
import { DE_RULE_TEXTS_TR } from './rules.tr.js';

const TEXTS = { de: DE_RULE_TEXTS_DE, ru: DE_RULE_TEXTS_RU, tr: DE_RULE_TEXTS_TR };

/** A rule with title and summary in the requested language (legal references stay German). */
export function deRuleText(id: string, language: Language): RuleDefinition | undefined {
  const rule = (DE_RULES as Record<string, RuleDefinition>)[id];
  if (!rule) return undefined;
  if (language === 'en') return rule;
  const text = TEXTS[language][id as DeRuleId];
  return { ...rule, ...text };
}
