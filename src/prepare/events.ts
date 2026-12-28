import { isPossibleTradeLink } from '../corrections.js';
import { isFiat, type Transaction } from '../model/index.js';
import type { TransferMatch } from '../types.js';
import { isAway } from './transfers.js';

/**
 * Engine events: what the calculation iterates over, in processing order.
 * Linked transactions (transfers, cross-wallet trades) become a single event.
 */
export type EngineEvent =
  | { type: 'tx'; timestamp: number; tx: Transaction }
  | { type: 'transfer'; timestamp: number; withdrawal: Transaction; deposit: Transaction; match: TransferMatch }
  /** The two ends of a transfer whose coins are in neither wallet in between ({@link isAway}): each at its own time. */
  | { type: 'departure'; timestamp: number; withdrawal: Transaction; deposit: Transaction; match: TransferMatch }
  | { type: 'arrival'; timestamp: number; withdrawal: Transaction; deposit: Transaction; match: TransferMatch }
  | { type: 'linked-trade'; timestamp: number; outgoingTx: Transaction; incomingTx: Transaction };

/**
 * Ordering of events at the same timestamp: things that add assets first, then
 * transfers and trades, then things that only remove assets. Where that order
 * leaves an event without coins that come at the same moment, it waits for them
 * (moments.ts).
 */
function priority(e: EngineEvent): number {
  if (e.type === 'transfer') return 1;
  if (e.type === 'linked-trade') return 2;
  if (e.type === 'arrival') return 0;
  if (e.type === 'departure') return 3;
  const { tx } = e;
  if (tx.incoming && tx.outgoing) return 2;
  if (tx.incoming) return 0;
  return 3;
}

export function buildEvents(
  transactions: Transaction[],
  transfers: TransferMatch[],
  tradeLinks: { outgoingId: string; incomingId: string }[] = [],
): EngineEvent[] {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const consumed = new Set<string>();
  const events: { e: EngineEvent; index: number }[] = [];
  const indexOf = new Map(transactions.map((t, i) => [t.id, i]));

  for (const m of transfers) {
    const withdrawal = byId.get(m.withdrawalId)!;
    const deposit = byId.get(m.depositId)!;
    consumed.add(withdrawal.id).add(deposit.id);
    const pair = { withdrawal, deposit, match: m };
    if (isAway(m, withdrawal, deposit)) {
      events.push({ e: { type: 'departure', timestamp: withdrawal.timestamp, ...pair }, index: indexOf.get(withdrawal.id)! });
      events.push({ e: { type: 'arrival', timestamp: deposit.timestamp, ...pair }, index: indexOf.get(deposit.id)! });
    } else events.push({ e: { type: 'transfer', timestamp: withdrawal.timestamp, ...pair }, index: indexOf.get(withdrawal.id)! });
  }

  for (const link of tradeLinks) {
    const outgoingTx = byId.get(link.outgoingId);
    const incomingTx = byId.get(link.incomingId);
    if (!outgoingTx || !incomingTx || !isPossibleTradeLink(outgoingTx, incomingTx)) continue;
    if (consumed.has(outgoingTx.id) || consumed.has(incomingTx.id)) continue;
    consumed.add(outgoingTx.id).add(incomingTx.id);
    // Dated when the coins given left: from then on the coins received were owed (a delisting paid months later), and
    // the coins given can no longer be sold from the wallet in between. Coins received earlier wait until then.
    events.push({
      e: { type: 'linked-trade', timestamp: outgoingTx.timestamp, outgoingTx, incomingTx },
      index: indexOf.get(outgoingTx.id)!,
    });
  }

  transactions.forEach((tx, index) => {
    if (!consumed.has(tx.id)) events.push({ e: { type: 'tx', timestamp: tx.timestamp, tx }, index });
  });

  events.sort((a, b) => a.e.timestamp - b.e.timestamp || priority(a.e) - priority(b.e) || a.index - b.index);
  return events.map((x) => x.e);
}

/** How long after a coin was taken on delisting what was paid for it may arrive and still be offered as its other half. */
const DELISTING_PAYOUT_MS = 400 * 24 * 3600_000;

/**
 * Suggest joining the two halves of a delisting the platform booked apart (`Transaction.delisting`): a coin taken away
 * and, later in the same wallet, what was paid for it — paired in order of time. Only suggested, never applied.
 */
export function suggestDelistingLinks(transactions: Transaction[]): { outgoingId: string; incomingId: string }[] {
  const byTime = [...transactions].sort((a, b) => a.timestamp - b.timestamp);
  const paid = byTime.filter((t) => t.delisting === 'paid' && t.incoming);
  const used = new Set<string>();
  const suggestions: { outgoingId: string; incomingId: string }[] = [];
  for (const taken of byTime) {
    if (taken.delisting !== 'taken' || !taken.outgoing) continue;
    const payout = paid.find(
      (p) =>
        !used.has(p.id) &&
        p.wallet === taken.wallet &&
        p.incoming!.asset !== taken.outgoing!.asset &&
        p.timestamp >= taken.timestamp &&
        p.timestamp - taken.timestamp <= DELISTING_PAYOUT_MS,
    );
    if (payout) {
      used.add(payout.id);
      suggestions.push({ outgoingId: taken.id, incomingId: payout.id });
    }
  }
  return suggestions;
}

/**
 * Suggest cross-wallet trades: an unmatched outgoing movement in one wallet and
 * an unmatched incoming movement of a *different* asset in another wallet at
 * (almost) the same time — e.g. "paid 1,000 EUR at broker X, received ETH on
 * exchange Y". Only suggested, never applied automatically.
 */
export function suggestTradeLinks(
  transactions: Transaction[],
  transfers: TransferMatch[],
  windowMs = 60_000,
): { outgoingId: string; incomingId: string }[] {
  const linked = new Set(transfers.flatMap((t) => [t.withdrawalId, t.depositId]));
  const outs = transactions.filter((t) => t.label === 'withdrawal' && t.outgoing && !linked.has(t.id));
  const ins = transactions.filter((t) => t.label === 'deposit' && t.incoming && !linked.has(t.id) && !isFiat(t.incoming.asset));
  const used = new Set<string>();
  const suggestions: { outgoingId: string; incomingId: string }[] = [];
  for (const o of outs) {
    const candidate = ins.find(
      (i) =>
        !used.has(i.id) &&
        i.wallet !== o.wallet &&
        i.incoming!.asset !== o.outgoing!.asset &&
        Math.abs(i.timestamp - o.timestamp) <= windowMs,
    );
    if (candidate) {
      used.add(candidate.id);
      suggestions.push({ outgoingId: o.id, incomingId: candidate.id });
    }
  }
  return suggestions;
}
