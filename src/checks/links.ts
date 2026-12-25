import { berlinDateOf, type Transaction } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { EngineRun } from '../mechanics/run.js';
import { suggestDelistingLinks, suggestTradeLinks } from '../prepare/events.js';
import { findAmbiguousTransfers } from '../prepare/transfers.js';
import type { TransferMatch, UserOverrides } from '../types.js';

/* Two transactions that may belong together, or not with the one they were linked to. */

const linkedByHand = (overrides: UserOverrides): Set<string> => new Set((overrides.manualTradeLinks ?? []).flatMap((l) => [l.outgoingId, l.incomingId]));

/** Money that left one wallet and coins that arrived in another at the same moment: perhaps one trade. */
export function flagCrossWalletTrades(run: EngineRun, transactions: Transaction[], transfers: TransferMatch[], overrides: UserOverrides): void {
  const linked = linkedByHand(overrides);
  const byId = new Map(transactions.map((t) => [t.id, t]));
  for (const s of suggestTradeLinks(transactions, transfers)) {
    if (linked.has(s.outgoingId) || linked.has(s.incomingId)) continue;
    const o = byId.get(s.outgoingId)!;
    const i = byId.get(s.incomingId)!;
    run.issue('possible-cross-wallet-trade', 'warning', [o.id, i.id], o.timestamp, [
      step('warning', 'issue.crossWalletTrade', {
        out: o.outgoing!,
        outWallet: o.wallet,
        inn: i.incoming!,
        inWallet: i.wallet,
        date: berlinDateOf(o.timestamp),
      }),
    ]);
  }
}

/** A coin the platform took on delisting and, later, what it paid for it: offered as one trade. */
export function flagDelistingTrades(run: EngineRun, transactions: Transaction[], overrides: UserOverrides): void {
  const linked = linkedByHand(overrides);
  const byId = new Map(transactions.map((t) => [t.id, t]));
  for (const s of suggestDelistingLinks(transactions.filter((t) => !linked.has(t.id)))) {
    const o = byId.get(s.outgoingId)!;
    const i = byId.get(s.incomingId)!;
    run.issue('possible-delisting-trade', 'warning', [o.id, i.id], o.timestamp, [
      step('warning', 'issue.delistingTrade', { out: o.outgoing!, inn: i.incoming!, wallet: o.wallet, taken: berlinDateOf(o.timestamp), paid: berlinDateOf(i.timestamp) }),
      step('advice', 'advice.delistingTrade', { out: o.outgoing!.asset, inn: i.incoming!.asset }),
    ], { wallet: o.wallet, asset: o.outgoing!.asset });
  }
}

/** An automatic transfer link where another unmatched deposit fits as well (possible "mirror" entry). */
export function flagAmbiguousTransfers(run: EngineRun, transactions: Transaction[], transfers: TransferMatch[], overrides: UserOverrides): void {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  for (const { match, otherDepositId } of findAmbiguousTransfers(transactions, transfers, run.settings, overrides.rejectedTransferLinks)) {
    const w = byId.get(match.withdrawalId)!;
    const linked = byId.get(match.depositId)!;
    const other = byId.get(otherDepositId)!;
    run.issue('ambiguous-transfer', 'warning', [w.id, linked.id, other.id], w.timestamp, [
      step('warning', 'issue.ambiguousTransfer', {
        amount: w.outgoing!,
        from: w.wallet,
        date: berlinDateOf(w.timestamp),
        linked: linked.incoming!,
        linkedWallet: linked.wallet,
        other: other.incoming!,
        otherWallet: other.wallet,
      }, run.m.transfer),
      step('advice', 'advice.ambiguousTransfer', {}),
    ], { wallet: w.wallet, asset: match.asset });
  }
}
