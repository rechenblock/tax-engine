import type { WalletId } from '../../model/index.js';
import type { AdvisedWay, WayId } from '../../compare/types.js';
import type { Explanation } from '../../explain/explanation.js';
import type { DeRuleId } from './rules.js';
import { step } from './step.js';

/**
 * What German law says about the ways other calculations differ from this one. Not each of them is wrong: average cost
 * is a method the BMF letter names itself, and for fees paid in coins there is another view with a setting.
 */
const RULES: Record<WayId, DeRuleId | undefined> = {
  'transfers-sold': 'DE.TRANSFER',
  'transfers-new-purchase': 'DE.TRANSFER',
  'one-queue': 'DE.23.FIFO_PER_WALLET',
  'queue-per-wallet': 'DE.23.FIFO_PER_WALLET',
  'last-in-first-out': 'DE.23.FIFO_PER_WALLET',
  'average-cost': 'DE.23.FIFO_PER_WALLET',
  'fees-left-out': 'DE.23.FEES',
  'fee-coins-not-sold': 'DE.NETWORK_FEE',
  'swap-fee-in-cost': 'DE.23.SWAP_FEES',
  'swap-fee-in-sale': 'DE.23.SWAP_FEES',
  'swaps-not-sold': 'DE.23.SWAP',
  'rewards-cost-nothing': 'DE.22.3.ACQUISITION',
  'rewards-left-out': 'DE.22.3.ACQUISITION',
  'tax-free-too': 'DE.23.HOLDING_PERIOD',
  'rewards-added': 'DE.22.3.INCOME',
  // no question of law: transactions are missing in one of the two
  'wallet-left-out': undefined,
};

/** Where there is a setting for the other view, or something to check. */
const ADVISED: Record<AdvisedWay, true> = {
  'transfers-sold': true,
  'transfers-new-purchase': true,
  'queue-per-wallet': true,
  'fee-coins-not-sold': true,
  'swap-fee-in-cost': true,
  'swap-fee-in-sale': true,
  'wallet-left-out': true,
};
const isAdvised = (way: WayId): way is AdvisedWay => way in ADVISED;

export function explainWay(way: WayId, wallet?: WalletId): Explanation {
  return [
    step('fact', 'compare.way', { way, wallet: wallet ?? null }),
    step(RULES[way] ? 'rule' : 'fact', 'compare.here', { way, wallet: wallet ?? null }, RULES[way]),
    ...(isAdvised(way) ? [step('advice', 'compare.advice', { way })] : []),
  ];
}
