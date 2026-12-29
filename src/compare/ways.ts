import { timeOf } from '../corrections.js';
import { isFiat, yearEndAt, type Transaction, type TxLabel, type WalletId } from '../model/index.js';
import { byText } from '../model/order.js';
import { entryOf } from '../model/records.js';
import { DEFAULT_SETTINGS, type EngineInput, type EngineResult, type UserOverrides } from '../types.js';
import type { Reading } from './figures.js';
import type { WayId } from './types.js';

/**
 * The ways another calculation may differ, each as a change of the engine's input (or of how its result is read), so that
 * "what would it give then?" is answered by the same engine: our figure and every step from it are exact.
 */

/** Ways of one group exclude each other. */
type Group = 'transfers' | 'queue' | 'order' | 'fees' | 'swap-fee' | 'swaps' | 'rewards' | 'holding' | 'added' | 'wallet';

export interface Way {
  id: WayId;
  /** Tells apart the ways that exist several times ("wallet-left-out"). */
  key: string;
  group: Group;
  wallet?: WalletId;
  /** The input the other calculation would have had. */
  change?: (input: EngineInput, base: EngineResult) => EngineInput;
  /** How it reads the result. */
  reading?: Reading;
}

/** Wallets asked about ("is this one missing in your table?"): those with the most transactions. */
const MAX_WALLETS = 6;

const REWARDS: ReadonlySet<TxLabel> = new Set(['staking', 'interest', 'mining', 'masternode', 'bounty', 'income-other']);

/** The ways that could change a year of this history at all. */
export function waysFor(input: EngineInput, base: EngineResult, year: number): Way[] {
  const settings = { ...DEFAULT_SETTINGS, ...input.settings };
  const labelOf = (t: Transaction) => entryOf(input.overrides?.labels, t.id) ?? t.label;
  const end = yearEndAt(year);
  const before = input.transactions.filter((t) => timeOf(t, input.overrides ?? {}) <= end);
  const wallets = byCount(before.map((t) => t.wallet));
  const isSwap = (t: Transaction) => labelOf(t) === 'trade' && !!t.incoming && !!t.outgoing && !isFiat(t.incoming.asset) && !isFiat(t.outgoing.asset);
  const isReward = (t: Transaction) => REWARDS.has(labelOf(t)) && !!t.incoming && !isFiat(t.incoming.asset);
  const has = { transfers: base.transfers.length > 0, swaps: before.some(isSwap), swapFees: before.some((t) => isSwap(t) && t.fee), fees: before.some((t) => t.fee || labelOf(t) === 'fee'), rewards: before.some(isReward) };

  const ways: (Omit<Way, 'key'> | false)[] = [
    { id: 'tax-free-too', group: 'holding', reading: { taxFreeToo: true } },
    has.rewards && { id: 'rewards-added', group: 'added', reading: { rewardsAdded: true } },
    has.transfers && { id: 'transfers-sold', group: 'transfers', change: (i, b) => withTransfersAs(i, b, 'payment') },
    has.transfers && { id: 'transfers-new-purchase', group: 'transfers', change: (i, b) => withTransfersAs(i, b, 'non-taxable-out') },
    has.swaps && { id: 'swaps-not-sold', group: 'swaps', change: (i) => withLabels(i, i.transactions.filter(isSwap), 'token-migration') },
    has.fees && { id: 'fees-left-out', group: 'fees', change: withoutFees },
    settings.cryptoFeeTreatment === 'disposal' &&
      (has.fees || has.transfers) && { id: 'fee-coins-not-sold', group: 'fees', change: (i) => ({ ...i, settings: { ...i.settings, cryptoFeeTreatment: 'neutral' } }) },
    has.swapFees &&
      (settings.swapFees === 'selling-cost'
        ? { id: 'swap-fee-in-cost', group: 'swap-fee', change: (i) => ({ ...i, settings: { ...i.settings, swapFees: 'acquisition-cost' } }) }
        : { id: 'swap-fee-in-sale', group: 'swap-fee', change: (i) => ({ ...i, settings: { ...i.settings, swapFees: 'selling-cost' } }) }),
    wallets.length > 1 &&
      (settings.costBasisScope === 'per-wallet'
        ? { id: 'one-queue', group: 'queue', change: (i) => ({ ...i, settings: { ...i.settings, costBasisScope: 'universal' } }) }
        : { id: 'queue-per-wallet', group: 'queue', change: (i) => ({ ...i, settings: { ...i.settings, costBasisScope: 'per-wallet' } }) }),
    { id: 'average-cost', group: 'order', change: (i) => ({ ...i, lotOrder: 'average' }) },
    { id: 'last-in-first-out', group: 'order', change: (i) => ({ ...i, lotOrder: 'lifo' }) },
    has.rewards && { id: 'rewards-cost-nothing', group: 'rewards', change: (i) => withLabels(i, i.transactions.filter(isReward), 'gift-in') },
    has.rewards && { id: 'rewards-left-out', group: 'rewards', change: (i) => without(i, isReward) },
    ...(wallets.length > 1 ? wallets.slice(0, MAX_WALLETS) : []).map((wallet): Omit<Way, 'key'> => ({ id: 'wallet-left-out', group: 'wallet', wallet, change: (i) => without(i, (t) => t.wallet === wallet) })),
  ];
  return ways.filter((w) => w !== false).map((w) => ({ ...w, key: w.wallet === undefined ? w.id : `${w.id}:${w.wallet}` }));
}

function byCount(names: string[]): string[] {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || byText(a[0], b[0])).map(([n]) => n);
}

const withLabels = (input: EngineInput, transactions: readonly Transaction[], label: TxLabel): EngineInput => {
  const labels = { ...input.overrides?.labels, ...Object.fromEntries(transactions.map((t) => [t.id, label])) };
  return { ...input, overrides: { ...input.overrides, labels } };
};

/** What moved between own wallets left as `out` and was bought where it arrived, at that day's value. */
function withTransfersAs(input: EngineInput, base: EngineResult, out: 'payment' | 'non-taxable-out'): EngineInput {
  const sides = base.transfers.flatMap((m): [string, TxLabel][] => [[m.withdrawalId, out], [m.depositId, 'non-taxable-in']]);
  const labels = { ...input.overrides?.labels, ...Object.fromEntries(sides) };
  return { ...input, overrides: { ...input.overrides, labels, manualTransferLinks: [] } };
}

/** No fee anywhere: not of a trade, nor of a transfer, nor what a transfer lost on its way. */
function withoutFees(input: EngineInput): EngineInput {
  const rest = without(input, (t) => (entryOf(input.overrides?.labels, t.id) ?? t.label) === 'fee');
  const transactions = rest.transactions.map((t) => {
    if (!t.fee || (!t.incoming && !t.outgoing)) return t;
    const { fee: _, ...bare } = t;
    return bare;
  });
  return { ...rest, transactions, settings: { ...input.settings, cryptoFeeTreatment: 'neutral' } };
}

/** The history without some transactions, and without the links that name them. */
function without(input: EngineInput, gone: (t: Transaction) => boolean): EngineInput {
  const ids = new Set(input.transactions.filter(gone).map((t) => t.id));
  if (ids.size === 0) return input;
  return { ...input, transactions: input.transactions.filter((t) => !ids.has(t.id)), overrides: withoutLinks(input.overrides ?? {}, ids) };
}

function withoutLinks(overrides: UserOverrides, gone: ReadonlySet<string>): UserOverrides {
  const { manualTransferLinks, manualTradeLinks, tokenSales, ...rest } = overrides;
  return {
    ...rest,
    ...(manualTransferLinks ? { manualTransferLinks: manualTransferLinks.filter((l) => !gone.has(l.withdrawalId) && !gone.has(l.depositId)) } : {}),
    ...(manualTradeLinks ? { manualTradeLinks: manualTradeLinks.filter((l) => !gone.has(l.outgoingId) && !gone.has(l.incomingId)) } : {}),
    ...(tokenSales ? { tokenSales: tokenSales.filter((s) => ![s.paymentId, ...s.deliveryIds].some((id) => gone.has(id))) } : {}),
  };
}
