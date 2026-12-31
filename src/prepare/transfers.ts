import { chainHashOf, dec, isFiat, min, ZERO, type Decimal, type Transaction, pushTo } from '../model/index.js';
import { byText } from '../model/order.js';
import { isPossibleTransferLink } from '../corrections.js';
import type { EngineSettings, TransferMatch, TransferSplit } from '../types.js';
import { chainOf } from './chains.js';

/** A withdrawal → deposit pair, as stored in `UserOverrides`. */
export interface TransferLink {
  withdrawalId: string;
  depositId: string;
}

export const linkKey = (withdrawalId: string, depositId: string) => `${withdrawalId}→${depositId}`;

/**
 * Both were read from blockchains, and not from the same one: a bridge (ETH from Ethereum to Base, 1:1 the same coin).
 * Their hashes are of two chains and say nothing about each other.
 */
export const acrossChains = (w: Transaction, d: Transaction): { from: string; to: string } | undefined => {
  const [from, to] = [chainOf(w), chainOf(d)];
  return from !== undefined && to !== undefined && from !== to ? { from, to } : undefined;
};

/**
 * The most that may arrive beyond what left and still be the same coins: less than one unit in the eighth decimal place.
 * Exchanges and other programs mostly show amounts to eight decimals, rounded or cut, while a blockchain records up to
 * eighteen (0.12345678 ETH withdrawn, 0.123456789012345678 ETH arrived). More than that is no transfer by itself.
 */
export const ROUNDING_EXCESS = dec('0.00000001');

const CENT = dec('0.01');

/**
 * Is what a wallet lacks no more than a difference of rounding: at most one unit in the eighth decimal place, or worth
 * less than a cent? A purchase that is missing would lack more, and no answer to a question about it could move the tax.
 * `worth`: its value in euros where it is known.
 */
export function onlyRounding(missing: Decimal, worth: Decimal = ZERO): boolean {
  return !missing.greaterThan(ROUNDING_EXCESS) || (worth.greaterThan(0) && worth.lessThan(CENT));
}

/** Can `received` be what arrived of `sent`: at least `minRatio` of it and at most all of it, more only by rounding. */
export function amountsFit(sent: Decimal, received: Decimal, minRatio: number): boolean {
  return sent.greaterThan(0) && received.minus(sent).lessThan(ROUNDING_EXCESS) && !received.lessThan(sent.times(minRatio));
}

/** What arrived beyond what was sent because the two records round differently; 0 when less arrived or more than rounding explains. */
export function roundingExcess(sent: Decimal, received: Decimal): Decimal {
  const excess = received.minus(sent);
  return excess.greaterThan(0) && excess.lessThan(ROUNDING_EXCESS) ? excess : ZERO;
}

/**
 * Can these two movements be one transfer between own wallets (ignoring time)? Within one wallet only when both name
 * the same blockchain transaction (`sameTransaction`): then they are two of its addresses (several addresses read as
 * one wallet), and the coins stay in it — or when the coins went from one of its blockchains to another (a bridge).
 */
export function fits(w: Transaction, d: Transaction, minRatio: number, sameTransaction = false): boolean {
  if ((d.wallet === w.wallet && !sameTransaction && !acrossChains(w, d)) || d.incoming!.asset !== w.outgoing!.asset) return false;
  return amountsFit(dec(w.outgoing!.amount), dec(d.incoming!.amount), minRatio);
}

export const MINUTE_MS = 60_000;

/**
 * Time from sending to arrival. A file that gives times to the minute only (10:05:00 for 10:05:40) can show an
 * arrival up to a minute before the sending: that is the same moment.
 */
function gapOf(w: Transaction, d: Transaction): number {
  const gap = d.timestamp - w.timestamp;
  return gap < 0 && gap > -MINUTE_MS && d.timestamp % MINUTE_MS === 0 ? 0 : gap;
}

/**
 * Both name a transaction of the same blockchain, and not the same one: they cannot be the two ends of one transfer. A
 * bridge has a transaction on each of its two chains.
 */
export const differentHashes = (w: Transaction, d: Transaction): boolean => {
  const [a, b] = [chainHashOf(w.externalId), chainHashOf(d.externalId)];
  return a !== undefined && b !== undefined && a !== b && !acrossChains(w, d);
};

/** Both name the same blockchain transaction. */
export const sameHash = (w: Transaction, d: Transaction): boolean => {
  const a = chainHashOf(w.externalId);
  return a !== undefined && a === chainHashOf(d.externalId);
};

/**
 * Wider than automatic matching by time between two wallets: the user sees the gap and decides — and an equal hash needs no
 * clock. Within it coins that left a wallet and came back to it count as the same by themselves.
 */
export const CANDIDATE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Between two wallets a deposit up to this much later is linked by itself too, if nearly all of the coins arrived ({@link SAME_AMOUNT}). */
export const LATE_MATCH_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Where time says little, a tenth less says little too: this much must have arrived to be the same coins. */
export const SAME_AMOUNT = 0.99;

/** From one wallet back into it, not between two of its addresses and not to another of its blockchains. */
const cameBack = (w: Transaction, d: Transaction): boolean => w.wallet === d.wallet && !sameHash(w, d) && !acrossChains(w, d);

/**
 * The coins of a pair are in neither wallet between its two records: they leave with the one and arrive with the other. So
 * for coins that came back or arrived late, and for links by hand, which may lie months apart. A pair found by its hash, or by
 * time within two hours, is moved in one step, when the withdrawal says. What is sold in between is not one of these coins either
 * as long as the wallet has others (`LotBook.consume`); where it has none, the clocks of two records say less than the sale, and
 * they count as arrived.
 */
export const isAway = (m: TransferMatch, w: Transaction, d: Transaction): boolean => (m.how === 'manual' || m.cameBack === true || m.late === true) && d.timestamp > w.timestamp;

export const isCryptoWithdrawal = (t: Transaction): boolean => t.label === 'withdrawal' && !!t.outgoing && !isFiat(t.outgoing.asset);
export const isCryptoDeposit = (t: Transaction): boolean => t.label === 'deposit' && !!t.incoming && !isFiat(t.incoming.asset);

/**
 * Deposits by coin and in order of time, so that the few which can have come from a withdrawal are found without looking
 * at all of them: comparing every withdrawal with every deposit took minutes of work for hundreds of thousands.
 */
export class DepositsByTime {
  private readonly byAsset = new Map<string, { d: Transaction; position: number }[]>();

  constructor(deposits: readonly Transaction[]) {
    deposits.forEach((d, position) => {
      const list = this.byAsset.get(d.incoming!.asset);
      if (list) list.push({ d, position });
      else this.byAsset.set(d.incoming!.asset, [{ d, position }]);
    });
    for (const list of this.byAsset.values()) list.sort((a, b) => a.d.timestamp - b.d.timestamp || a.position - b.position);
  }

  /** The deposits of the withdrawal's coin that arrived within `windowMs` of it ({@link gapOf}), with their place in the input. */
  *after(w: Transaction, windowMs: number): Generator<{ d: Transaction; position: number; gap: number }> {
    const list = this.byAsset.get(w.outgoing!.asset) ?? [];
    let [low, high] = [0, list.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (list[middle]!.d.timestamp > w.timestamp - MINUTE_MS) high = middle;
      else low = middle + 1;
    }
    for (let i = low; i < list.length && list[i]!.d.timestamp - w.timestamp <= windowMs; i++) {
      const gap = gapOf(w, list[i]!.d);
      if (gap >= 0) yield { ...list[i]!, gap };
    }
  }
}

/**
 * Own-wallet transfer matching.
 *
 * A withdrawal in wallet A and a deposit in wallet B that name the **same blockchain transaction** (hash) are linked
 * first, whatever their clocks say (an exchange may book a withdrawal hours before or after its block), as long as they
 * are less than `CANDIDATE_WINDOW_MS` apart and the amounts fit — also within one wallet: two of its addresses, read
 * one by one. A transaction with one end on one side and several on the other (one withdrawal paying two own wallets)
 * is linked as a whole when the several together fit the one ({@link splitByHash}). Then the others are linked when
 *  - the asset is the same and it is not fiat,
 *  - the wallets differ,
 *  - the deposit happens at or after the withdrawal (to the minute, if its file knows no seconds), within the
 *    time window,
 *  - between `minReceivedRatio` and 100 % of the sent amount arrived (the difference is the network fee; far more than
 *    a fee takes is asked about), or more by less than {@link ROUNDING_EXCESS} (the two records round differently),
 *  - the user did not reject this pair (`rejectedLinks`),
 *  - they do not name two different blockchain transactions.
 * When several candidates fit, the pair with the smallest time gap wins
 * (then the smallest amount difference, then the ids: the order of the input never decides).
 *
 * What is still open is linked **up to {@link LATE_MATCH_WINDOW_MS} apart** under the same conditions if at least {@link SAME_AMOUNT}
 * of the coins arrived (an exchange that checks a withdrawal first, a slow blockchain), and marked `late`. Not if a movement left
 * over fits one of the two as well, or could be the same coins back in their wallet: then nobody but the user knows.
 *
 * Last, coins that left a wallet and came **back to it** within `CANDIDATE_WINDOW_MS` are linked under the same conditions, unless a
 * movement of another own wallet in that time fits one of the two as well: then nobody but the user knows.
 *
 * Links by hand always win ({@link linkedByHand}); one between two different coins, or with a row that is a whole trade already, is none.
 * The pairs are listed in order of the withdrawal's time.
 *
 * Linked transfers are tax-neutral: lots move with their original purchase
 * date and cost (see jurisdiction rules).
 */
export function matchTransfers(
  transactions: Transaction[],
  settings: Pick<EngineSettings, 'transferMatchWindowMs' | 'transferMinReceivedRatio'>,
  manualLinks: TransferLink[] = [],
  rejectedLinks: TransferLink[] = [],
): TransferMatch[] {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const matches: TransferMatch[] = [];
  const used = new Set<string>();
  const rejected = new Set(rejectedLinks.map((l) => linkKey(l.withdrawalId, l.depositId)));

  for (const m of linkedByHand(manualLinks, byId, settings.transferMinReceivedRatio)) {
    used.add(m.withdrawalId).add(m.depositId);
    matches.push(m);
  }

  const withdrawals = transactions.filter((t) => isCryptoWithdrawal(t) && !used.has(t.id));
  const deposits = transactions.filter((t) => isCryptoDeposit(t) && !used.has(t.id));

  type Candidate = { w: Transaction; d: Transaction; gap: number; diff: number };
  const byIds = (a: Candidate, b: Candidate) => byText(a.w.id, b.w.id) || byText(a.d.id, b.d.id);
  const diffOf = (w: Transaction, d: Transaction) => dec(w.outgoing!.amount).minus(d.incoming!.amount).toNumber();
  const take = (candidates: Candidate[], how: Pick<TransferMatch, 'byHash' | 'late' | 'cameBack'> = {}) => {
    for (const c of candidates) {
      if (used.has(c.w.id) || used.has(c.d.id)) continue;
      used.add(c.w.id);
      used.add(c.d.id);
      matches.push({
        withdrawalId: c.w.id,
        depositId: c.d.id,
        asset: c.w.outgoing!.asset,
        sent: c.w.outgoing!.amount,
        received: c.d.incoming!.amount,
        how: 'auto',
        ...how,
      });
    }
  };

  // 1. The same blockchain transaction with one end on one side and several on the other, linked as a whole.
  for (const split of splitByHash(withdrawals, deposits, settings.transferMinReceivedRatio, rejected)) {
    for (const m of split) used.add(m.withdrawalId).add(m.depositId);
    matches.push(...split);
  }

  // 2. The same blockchain transaction at both ends (one transaction may pay several own wallets: closest amount first).
  const depositsByHash = new Map<string, Transaction[]>();
  for (const d of deposits) {
    const hash = chainHashOf(d.externalId);
    if (hash) pushTo(depositsByHash, hash, d);
  }
  const byHash: Candidate[] = [];
  for (const w of withdrawals) {
    const hash = chainHashOf(w.externalId);
    for (const d of (hash && depositsByHash.get(hash)) || []) {
      if (used.has(w.id) || used.has(d.id)) continue;
      const gap = Math.abs(d.timestamp - w.timestamp);
      if (gap > CANDIDATE_WINDOW_MS || !fits(w, d, settings.transferMinReceivedRatio, true) || rejected.has(linkKey(w.id, d.id))) continue;
      byHash.push({ w, d, gap, diff: diffOf(w, d) });
    }
  }
  take(byHash.sort((a, b) => a.diff - b.diff || a.gap - b.gap || byIds(a, b)), { byHash: true });

  // 3. Time and amount.
  const candidates: Candidate[] = [];
  const open = new DepositsByTime(deposits.filter((d) => !used.has(d.id)));
  for (const w of withdrawals) {
    if (used.has(w.id)) continue;
    for (const { d, gap } of open.after(w, settings.transferMatchWindowMs)) {
      if (!fits(w, d, settings.transferMinReceivedRatio) || rejected.has(linkKey(w.id, d.id)) || differentHashes(w, d)) continue;
      candidates.push({ w, d, gap, diff: diffOf(w, d) });
    }
  }
  const nearest = (a: Candidate, b: Candidate) => a.gap - b.gap || a.diff - b.diff || byIds(a, b);
  take(candidates.sort(nearest));

  // 4. Later, where nothing else fits.
  const late: Candidate[] = [];
  const waiting = new DepositsByTime(deposits.filter((d) => !used.has(d.id)));
  for (const w of withdrawals) {
    if (used.has(w.id)) continue;
    for (const { d, gap } of waiting.after(w, CANDIDATE_WINDOW_MS)) {
      const fit = cameBack(w, d) ? amountsFit(dec(w.outgoing!.amount), dec(d.incoming!.amount), settings.transferMinReceivedRatio) : gap <= LATE_MATCH_WINDOW_MS && fits(w, d, SAME_AMOUNT);
      if (fit && !rejected.has(linkKey(w.id, d.id)) && !differentHashes(w, d)) late.push({ w, d, gap, diff: diffOf(w, d) });
    }
  }
  take(withoutRivals(late.sort(nearest)), { late: true });

  // 5. Back to the wallet they left.
  const left = withdrawals.filter((w) => !used.has(w.id));
  const arrivals = new DepositsByTime(deposits.filter((d) => !used.has(d.id)));
  const returns: Candidate[] = [];
  const elsewhere = new Set<string>();
  for (const w of left) {
    for (const { d, gap } of arrivals.after(w, CANDIDATE_WINDOW_MS)) {
      if (rejected.has(linkKey(w.id, d.id)) || differentHashes(w, d) || !amountsFit(dec(w.outgoing!.amount), dec(d.incoming!.amount), settings.transferMinReceivedRatio)) continue;
      if (w.wallet !== d.wallet) elsewhere.add(w.id).add(d.id);
      else if (cameBack(w, d)) returns.push({ w, d, gap, diff: diffOf(w, d) });
    }
  }
  take(returns.filter((c) => !elsewhere.has(c.w.id) && !elsewhere.has(c.d.id)).sort(nearest), { cameBack: true });

  const time = (id: string) => byId.get(id)!.timestamp;
  return matches.sort(
    (a, b) =>
      time(a.withdrawalId) - time(b.withdrawalId) ||
      byText(a.withdrawalId, b.withdrawalId) ||
      (a.split?.part ?? 0) - (b.split?.part ?? 0) ||
      byText(a.depositId, b.depositId),
  );
}

/**
 * The pairs between two wallets, each movement in one, the first of the list first, that nothing contradicts: no movement left
 * over would fit one of the two as well.
 */
function withoutRivals<C extends { w: Transaction; d: Transaction }>(candidates: readonly C[]): C[] {
  const taken = new Set<string>();
  const pairs: C[] = [];
  for (const c of candidates) {
    if (c.w.wallet === c.d.wallet || taken.has(c.w.id) || taken.has(c.d.id)) continue;
    taken.add(c.w.id).add(c.d.id);
    pairs.push(c);
  }
  const doubted = new Set(candidates.filter((c) => taken.has(c.w.id) !== taken.has(c.d.id)).flatMap((c) => [c.w.id, c.d.id]));
  return pairs.filter((c) => !doubted.has(c.w.id) && !doubted.has(c.d.id));
}

/**
 * The links the user made, as far as they are transfers. Several may share one end: a withdrawal that arrived in parts, or
 * several withdrawals that arrived as one. Such a set is one movement on one side and several on the other; a link that
 * would join two sets, one between two different coins, or one of a row that is a whole trade already, is none, and its ends
 * are asked about.
 */
function linkedByHand(links: readonly TransferLink[], byId: ReadonlyMap<string, Transaction>, minRatio: number): TransferMatch[] {
  const partners = new Map<string, Transaction[]>();
  const partnersOf = (t: Transaction) => partners.get(t.id) ?? [];
  const alone = (t: Transaction) => partnersOf(t).every((p) => partnersOf(p).length === 1);
  const sent: Transaction[] = [];
  for (const link of links) {
    const [w, d] = [byId.get(link.withdrawalId), byId.get(link.depositId)];
    if (!w || !d || !isPossibleTransferLink(w, d)) continue;
    if (partnersOf(w).length > 0 && (partnersOf(d).length > 0 || !alone(w))) continue;
    if (partnersOf(d).length > 0 && !alone(d)) continue;
    if (partnersOf(w).length === 0) sent.push(w);
    pushTo(partners, w.id, d);
    pushTo(partners, d.id, w);
  }
  const done = new Set<string>();
  return sent.flatMap((w) => {
    const first = partnersOf(w)[0]!;
    const together = partnersOf(first).length > 1;
    if (together && done.has(first.id)) return [];
    done.add(first.id);
    const [one, many] = together ? [first, partnersOf(first)] : [w, partnersOf(w)];
    // the coins that came first are those that left first
    const ends = [...many].sort((a, b) => a.timestamp - b.timestamp || byText(a.id, b.id));
    return divide(together ? 'deposit' : 'withdrawal', one, ends).map((m, i, all) => {
      const total = (side: 'sent' | 'received') => all.reduce((s, x) => s.plus(x[side]), ZERO);
      // far less arrived than a transfer takes as its fee: the rest is still where the coins went
      const rest = i === all.length - 1 && total('received').lessThan(total('sent').times(minRatio));
      const back = cameBack(byId.get(m.withdrawalId)!, byId.get(m.depositId)!);
      return { ...m, how: 'manual' as const, ...(back ? { cameBack: true as const } : {}), ...(rest ? { restOutside: true as const } : {}) };
    });
  });
}

/**
 * The pairs of one movement and the several on its other side (or the only one). Every pair but the last moves what its
 * own movement shows, as long as the shared one has that much; the last takes the rest of the shared amount. What finds
 * nothing left is in no pair.
 */
function divide(shared: TransferSplit['shared'], one: Transaction, many: readonly Transaction[]): Omit<TransferMatch, 'how'>[] {
  const amountOf = (t: Transaction) => dec((t === one) === (shared === 'withdrawal') ? t.outgoing!.amount : t.incoming!.amount);
  const total = amountOf(one);
  const parts: { other: Transaction; amount: Decimal; part: Decimal }[] = [];
  let left = total;
  for (const [i, other] of many.entries()) {
    if (!left.greaterThan(0)) break;
    const amount = amountOf(other);
    const part = i === many.length - 1 ? left : min(amount, left);
    parts.push({ other, amount, part });
    left = left.minus(part);
  }
  return parts.map(({ other, amount, part }, i) => ({
    withdrawalId: shared === 'withdrawal' ? one.id : other.id,
    depositId: shared === 'withdrawal' ? other.id : one.id,
    asset: (one.outgoing ?? one.incoming)!.asset,
    sent: (shared === 'withdrawal' ? part : amount).toString(),
    received: (shared === 'withdrawal' ? amount : part).toString(),
    ...(parts.length > 1 ? { split: { shared, part: i + 1, of: parts.length, total: total.toString() } } : {}),
  }));
}

/**
 * One blockchain transaction with one end on one side and several on the other: a withdrawal of 1 BTC whose transaction
 * paid 0.6 BTC to one own wallet and 0.3995 BTC to another (each read apart), or two own wallets that paid one deposit
 * together. Linked as a whole when every end is of the same coin, within `CANDIDATE_WINDOW_MS` of the one, not a pair the
 * user rejected, and the several together fit the one like a single deposit would ({@link amountsFit}). With several ends
 * on both sides nothing is split: the pairs are found one by one.
 */
function splitByHash(withdrawals: Transaction[], deposits: Transaction[], minRatio: number, rejected: Set<string>): TransferMatch[][] {
  const groups = new Map<string, { ws: Transaction[]; ds: Transaction[] }>();
  const groupOf = (t: Transaction, asset: string) => {
    const hash = chainHashOf(t.externalId);
    if (!hash) return undefined;
    const key = `${hash} ${asset}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { ws: [], ds: [] }));
    return g;
  };
  for (const w of withdrawals) groupOf(w, w.outgoing!.asset)?.ws.push(w);
  for (const d of deposits) groupOf(d, d.incoming!.asset)?.ds.push(d);
  const splits: TransferMatch[][] = [];
  for (const { ws, ds } of groups.values()) {
    const shared = ws.length === 1 && ds.length > 1 ? 'withdrawal' : ds.length === 1 && ws.length > 1 ? 'deposit' : undefined;
    if (!shared) continue;
    const [one, many] = shared === 'withdrawal' ? [ws[0]!, ds] : [ds[0]!, ws];
    const pairOf = (other: Transaction) => (shared === 'withdrawal' ? { w: one, d: other } : { w: other, d: one });
    const ends = many
      .filter((other) => {
        const { w, d } = pairOf(other);
        return Math.abs(d.timestamp - w.timestamp) <= CANDIDATE_WINDOW_MS && !rejected.has(linkKey(w.id, d.id)) && !acrossChains(w, d);
      })
      .map((other) => ({ other, amount: dec((shared === 'withdrawal' ? other.incoming : other.outgoing)!.amount) }))
      // the largest last: it carries the rest
      .sort((a, b) => a.amount.comparedTo(b.amount) || byText(a.other.id, b.other.id));
    if (ends.length < 2) continue;
    const total = dec((shared === 'withdrawal' ? one.outgoing : one.incoming)!.amount);
    const together = ends.reduce((s, e) => s.plus(e.amount), ZERO);
    if (!(shared === 'withdrawal' ? amountsFit(total, together, minRatio) : amountsFit(together, total, minRatio))) continue;
    splits.push(divide(shared, one, ends.map((e) => e.other)).map((m) => ({ ...m, how: 'auto', byHash: true })));
  }
  return splits;
}

/** Which ends' own fees a pair carries: in a split, the shared end's fee goes with its last part. */
export function carriesFees(m: Pick<TransferMatch, 'split'>): { withdrawal: boolean; deposit: boolean } {
  const last = !m.split || m.split.part === m.split.of;
  return { withdrawal: m.split?.shared !== 'withdrawal' || last, deposit: m.split?.shared !== 'deposit' || last };
}

/**
 * Another deposit that fits an automatically linked withdrawal about as well as
 * the linked one but stays unmatched — e.g. a hand-entered "mirror" deposit in a
 * self-custody wallet and the real deposit at another exchange. The matcher
 * cannot know which one is right; the user has to decide.
 */
export interface AmbiguousTransfer {
  match: TransferMatch;
  /** The unmatched deposit that fits as well. */
  otherDepositId: string;
}

/** Amounts closer than this share of the sent amount count as "the same". */
const SAME_AMOUNT_TOLERANCE = 0.01;

export function findAmbiguousTransfers(
  transactions: Transaction[],
  transfers: TransferMatch[],
  settings: Pick<EngineSettings, 'transferMatchWindowMs' | 'transferMinReceivedRatio'>,
  rejectedLinks: TransferLink[] = [],
): AmbiguousTransfer[] {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const linked = new Set(transfers.flatMap((m) => [m.withdrawalId, m.depositId]));
  const rejected = new Set(rejectedLinks.map((l) => linkKey(l.withdrawalId, l.depositId)));
  const unmatched = new DepositsByTime(transactions.filter((t) => isCryptoDeposit(t) && !linked.has(t.id)));
  const found: AmbiguousTransfer[] = [];
  for (const match of transfers) {
    // linked by hand, or both ends name the same blockchain transaction: nothing to doubt; late ones had no other, coins that came back are asked about anyway
    if (match.how !== 'auto' || match.byHash || match.late || match.cameBack) continue;
    const w = byId.get(match.withdrawalId)!;
    const a = byId.get(match.depositId)!;
    const tolerance = dec(match.sent).times(SAME_AMOUNT_TOLERANCE);
    let other: { d: Transaction; position: number } | undefined;
    for (const c of unmatched.after(w, settings.transferMatchWindowMs)) {
      const b = c.d;
      const asGood =
        b.wallet !== a.wallet &&
        fits(w, b, settings.transferMinReceivedRatio) &&
        !rejected.has(linkKey(w.id, b.id)) &&
        !differentHashes(w, b) &&
        !dec(b.incoming!.amount).minus(a.incoming!.amount).abs().greaterThan(tolerance);
      // of several the first of the input
      if (asGood && (!other || c.position < other.position)) other = c;
    }
    if (other) found.push({ match, otherDepositId: other.d.id });
  }
  return found;
}
