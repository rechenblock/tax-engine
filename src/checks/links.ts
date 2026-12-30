import { isPossibleTradeLink } from '../corrections.js';
import { berlinDateOf, type Transaction } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { PendingIssue } from '../impact/issue-impact.js';
import type { Checking } from '../mechanics/run.js';
import { suggestDelistingLinks, suggestTradeLinks } from '../prepare/events.js';
import { suggestMoneyTransfers, suggestTransferLinks } from '../prepare/transfer-candidates.js';
import { findAmbiguousTransfers } from '../prepare/transfers.js';
import type { TransferMatch, UserOverrides } from '../types.js';

/* Two transactions that may belong together, or not with the one they were linked to. */

const linkedByHand = (byId: ReadonlyMap<string, Transaction>, overrides: UserOverrides): Set<string> =>
  new Set((overrides.manualTradeLinks ?? []).filter((l) => isPossibleTradeLink(byId.get(l.outgoingId), byId.get(l.incomingId))).flatMap((l) => [l.outgoingId, l.incomingId]));

/** The user said of both that they are no trade. */
const areTwo = (run: Checking, what: 'possible-cross-wallet-trade' | 'possible-delisting-trade', a: Transaction, b: Transaction) => run.confirmed(a.id, what) && run.confirmed(b.id, what);

/** Money that left one wallet and coins that arrived in another at the same moment: perhaps one trade. */
export function flagCrossWalletTrades(run: Checking, transactions: Transaction[], transfers: TransferMatch[], overrides: UserOverrides): void {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const linked = linkedByHand(byId, overrides);
  for (const s of suggestTradeLinks(transactions, transfers)) {
    if (linked.has(s.outgoingId) || linked.has(s.incomingId)) continue;
    const o = byId.get(s.outgoingId)!;
    const i = byId.get(s.incomingId)!;
    if (areTwo(run, 'possible-cross-wallet-trade', o, i)) continue;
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
export function flagDelistingTrades(run: Checking, transactions: Transaction[], overrides: UserOverrides): void {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const linked = linkedByHand(byId, overrides);
  for (const s of suggestDelistingLinks(transactions.filter((t) => !linked.has(t.id)))) {
    const o = byId.get(s.outgoingId)!;
    const i = byId.get(s.incomingId)!;
    if (areTwo(run, 'possible-delisting-trade', o, i)) continue;
    run.issue('possible-delisting-trade', 'warning', [o.id, i.id], o.timestamp, [
      step('warning', 'issue.delistingTrade', { out: o.outgoing!, inn: i.incoming!, wallet: o.wallet, taken: berlinDateOf(o.timestamp), paid: berlinDateOf(i.timestamp) }),
      step('advice', 'advice.delistingTrade', { out: o.outgoing!.asset, inn: i.incoming!.asset }),
    ], { wallet: o.wallet, asset: o.outgoing!.asset });
  }
}

/** An automatic transfer link where another unmatched deposit fits as well (possible "mirror" entry). */
export function flagAmbiguousTransfers(run: Checking, transactions: Transaction[], transfers: TransferMatch[], overrides: UserOverrides): void {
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

/** Foreign money that left one wallet and arrived in another: linked it keeps the day and the price it was acquired for, so it is asked. */
export function flagMoneyTransfers(run: Checking, transactions: Transaction[], transfers: TransferMatch[], overrides: UserOverrides): void {
  if (!run.settings.trackForeignFiat) return;
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const linked = new Set([...linkedByHand(byId, overrides), ...transfers.flatMap((m) => [m.withdrawalId, m.depositId])]);
  const open = transactions.filter((t) => !linked.has(t.id));
  for (const link of suggestMoneyTransfers(open, run.settings, overrides.rejectedTransferLinks)) {
    const w = byId.get(link.withdrawalId)!;
    const d = byId.get(link.depositId)!;
    run.issue('possible-money-transfer', 'warning', [w.id, d.id], d.timestamp, [
      step('warning', 'issue.moneyTransfer', { out: w.outgoing!, from: w.wallet, left: berlinDateOf(w.timestamp), inn: d.incoming!, to: d.wallet, arrived: berlinDateOf(d.timestamp) }, run.m.foreignCurrency),
      step('advice', 'advice.moneyTransfer', {}),
    ], { wallet: d.wallet, asset: d.incoming!.asset, links: [link] });
  }
}

/** Movements without a counterpart that fit together: named with the questions about them, linked only by the user. */
export function proposeLinks(run: Checking, transactions: readonly Transaction[], issues: readonly PendingIssue[], overrides: UserOverrides): void {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  // an amount: only a part of the movement is without a counterpart, the rest of it is linked
  const open = issues.filter((i) => (i.code === 'unmatched-withdrawal' || i.code === 'unmatched-deposit') && i.amount === undefined);
  const sets = suggestTransferLinks(open.flatMap((i) => byId.get(i.txIds[0]!) ?? []), run.settings, overrides.rejectedTransferLinks);
  const setOf = new Map(sets.flatMap((links) => links.flatMap((l) => [l.withdrawalId, l.depositId].map((id) => [id, links] as const))));
  const rowsOf = (ids: string[]) => [...new Set(ids)].map((id) => {
    const t = byId.get(id)!;
    return { amount: (t.outgoing ?? t.incoming)!, wallet: t.wallet, date: berlinDateOf(t.timestamp) };
  });
  for (const issue of open) {
    const links = setOf.get(issue.txIds[0]!);
    if (!links) continue;
    issue.links = links;
    const advice = issue.explanation.findIndex((s) => s.kind === 'advice');
    issue.explanation.splice(advice, 0, step('fact', 'issue.fittingLinks', { left: rowsOf(links.map((l) => l.withdrawalId)), arrived: rowsOf(links.map((l) => l.depositId)) }), step('advice', 'advice.fittingLinks', {}));
  }
}
