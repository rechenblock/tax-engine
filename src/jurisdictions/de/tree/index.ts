import type { Branch, Text } from '../../../tree/types.js';
import type { Decision } from '../../../tree/decisions.js';
import { DE_RULES } from '../rules.js';
import type { RuleDefinition } from '../../types.js';
import { arrived } from './arrived.js';
import { circumstances } from './circumstances.js';
import { left } from './left.js';
import { positions } from './positions.js';
import { protocols } from './protocols.js';
import { sold } from './sold.js';

/** The first question; each branch is an answer to it. */
export const TREE_QUESTION: Text = { en: 'What happened to your coins?', de: 'Was ist mit Ihren Coins passiert?' };

/** The decisions of German tax law, as somebody would be led to them. */
export const DECISION_TREE: readonly Branch[] = [sold, arrived, left, protocols, positions, circumstances];

/** Somebody else may read the law differently: there is a setting for it, or a rule that decides here is marked as disputed. */
export const isDisputed = ({ view, rules }: Pick<Decision, 'view' | 'rules'>): boolean => view !== undefined || rules.some((id) => (DE_RULES as Record<string, RuleDefinition>)[id]?.disputed);
