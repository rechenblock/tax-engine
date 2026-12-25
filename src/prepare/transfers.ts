import { chainHashOf, dec, isFiat, ZERO, type AssetAmount, type Decimal, type DecimalString, type Transaction, type TxLabel, type WalletId, pushTo } from '../model/index.js';
import { leftOutIds, type EngineSettings, type TransferMatch, type TransferSplit, type UserOverrides } from '../types.js';
import { chainOf } from './chains.js';

/** A withdrawal → deposit pair, as stored in `UserOverrides`. */
export interface TransferLink {
  withdrawalId: string;
  depositId: string;
}

const linkKey = (withdrawalId: string, depositId: string) => `${withdrawalId}→${depositId}`;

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
function fits(w: Transaction, d: Transaction, minRatio: number, sameTransaction = false): boolean {
  if ((d.wallet === w.wallet && !sameTransaction && !acrossChains(w, d)) || d.incoming!.asset !== w.outgoing!.asset) return false;
  return amountsFit(dec(w.outgoing!.amount), dec(d.incoming!.amount), minRatio);
}

const MINUTE_MS = 60_000;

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
const differentHashes = (w: Transaction, d: Transaction) => {
  const [a, b] = [chainHashOf(w.externalId), chainHashOf(d.externalId)];
  return a !== undefined && b !== undefined && a !== b && !acrossChains(w, d);
};

/** Both name the same blockchain transaction. */
const sameHash = (w: Transaction, d: Transaction) => {
  const a = chainHashOf(w.externalId);
  return a !== undefined && a === chainHashOf(d.externalId);
};

/** Wider than automatic matching by time: the user sees the gap and decides — and an equal hash needs no clock. */
export const CANDIDATE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const isCryptoWithdrawal = (t: Transaction) => t.label === 'withdrawal' && !!t.outgoing && !isFiat(t.outgoing.asset);
const isCryptoDeposit = (t: Transaction) => t.label === 'deposit' && !!t.incoming && !isFiat(t.incoming.asset);

/**
 * Deposits by coin and in order of time, so that the few which can have come from a withdrawal are found without looking
 * at all of them: comparing every withdrawal with every deposit took minutes of work for hundreds of thousands.
 */
class DepositsByTime {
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
 *  - between `minReceivedRatio` and 100 % of the sent amount arrived (the difference is treated as network fee), or
 *    more by less than {@link ROUNDING_EXCESS} (the two records round differently),
 *  - the user did not reject this pair (`rejectedLinks`),
 *  - they do not name two different blockchain transactions.
 * When several candidates fit, the pair with the smallest time gap wins
 * (then the smallest amount difference, then the ids: the order of the input never decides). Manual links always win; one between two different coins is none.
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

  for (const link of manualLinks) {
    const w = byId.get(link.withdrawalId);
    const d = byId.get(link.depositId);
    if (!w?.outgoing || !d?.incoming || used.has(w.id) || used.has(d.id)) continue;
    if (w.outgoing.asset !== d.incoming.asset) continue; // no transfer: both ends are asked about
    used.add(w.id);
    used.add(d.id);
    matches.push({
      withdrawalId: w.id,
      depositId: d.id,
      asset: w.outgoing.asset,
      sent: w.outgoing.amount,
      received: d.incoming.amount,
      how: 'manual',
    });
  }

  const withdrawals = transactions.filter((t) => isCryptoWithdrawal(t) && !used.has(t.id));
  const deposits = transactions.filter((t) => isCryptoDeposit(t) && !used.has(t.id));

  type Candidate = { w: Transaction; d: Transaction; gap: number; diff: number };
  const byIds = (a: Candidate, b: Candidate) => a.w.id.localeCompare(b.w.id) || a.d.id.localeCompare(b.d.id);
  const diffOf = (w: Transaction, d: Transaction) => dec(w.outgoing!.amount).minus(d.incoming!.amount).toNumber();
  const take = (candidates: Candidate[], byHash: boolean) => {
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
        ...(byHash ? { byHash: true as const } : {}),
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
  take(byHash.sort((a, b) => a.diff - b.diff || a.gap - b.gap || byIds(a, b)), true);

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
  take(candidates.sort((a, b) => a.gap - b.gap || a.diff - b.diff || byIds(a, b)), false);

  const time = (id: string) => byId.get(id)!.timestamp;
  return matches.sort(
    (a, b) =>
      time(a.withdrawalId) - time(b.withdrawalId) ||
      a.withdrawalId.localeCompare(b.withdrawalId) ||
      (a.split?.part ?? 0) - (b.split?.part ?? 0) ||
      a.depositId.localeCompare(b.depositId),
  );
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
      .sort((a, b) => a.amount.comparedTo(b.amount) || a.other.id.localeCompare(b.other.id));
    if (ends.length < 2) continue;
    const total = dec((shared === 'withdrawal' ? one.outgoing : one.incoming)!.amount);
    const together = ends.reduce((s, e) => s.plus(e.amount), ZERO);
    if (!(shared === 'withdrawal' ? amountsFit(total, together, minRatio) : amountsFit(together, total, minRatio))) continue;
    // every part but the last is what the other side shows; the last gets the rest of the shared amount
    const rest = total.minus(ends.slice(0, -1).reduce((s, e) => s.plus(e.amount), ZERO));
    if (!rest.greaterThan(0)) continue;
    splits.push(
      ends.map(({ other, amount }, i) => {
        const { w, d } = pairOf(other);
        const part = i === ends.length - 1 ? rest : amount;
        const split: TransferSplit = { shared, part: i + 1, of: ends.length, total: total.toString() };
        return {
          withdrawalId: w.id,
          depositId: d.id,
          asset: w.outgoing!.asset,
          sent: (shared === 'withdrawal' ? part : amount).toString(),
          received: (shared === 'withdrawal' ? amount : part).toString(),
          how: 'auto',
          byHash: true,
          split,
        };
      }),
    );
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
    // linked by hand, or both ends name the same blockchain transaction: nothing to doubt
    if (match.how !== 'auto' || match.byHash) continue;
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

/** A possible counterpart for a deposit or withdrawal, offered when the user links a transfer by hand. */
export interface TransferCandidate {
  /** The counterpart transaction. */
  txId: string;
  withdrawalId: string;
  depositId: string;
  wallet: WalletId;
  timestamp: number;
  /** The counterpart's moved amount. */
  amount: AssetAmount;
  /** Deposit time minus withdrawal time (negative: the deposit is recorded earlier, e.g. a time-zone shift). */
  gapMs: number;
  /** Received ÷ sent. */
  receivedRatio: DecimalString;
  /** The counterpart's current (automatic) partner, if it has one. */
  linkedTo?: string;
  /** Both name the same blockchain transaction. */
  sameHash?: true;
  /** Both name a blockchain transaction, and not the same one: hardly the counterpart. */
  otherHash?: true;
}

const MAX_CANDIDATES = 20;

/**
 * Counterparts the user can link a deposit or withdrawal to: same asset, another
 * wallet, opposite direction, between `transferMinReceivedRatio` and 100 % of
 * the sent amount received (more only by rounding), within `windowMs` in either direction, not already
 * linked by hand. The same blockchain transaction first, two different ones last; then nearest in time, then closest
 * in amount.
 *
 * Type corrections and ignored transactions from `overrides` are applied the
 * same way the calculation applies them.
 */
export function findTransferCandidates(
  transactions: Transaction[],
  transfers: TransferMatch[],
  txId: string,
  options: {
    overrides?: UserOverrides;
    settings: Pick<EngineSettings, 'transferMinReceivedRatio'>;
    windowMs?: number;
  },
): TransferCandidate[] {
  const { overrides = {}, settings, windowMs = CANDIDATE_WINDOW_MS } = options;
  const ignored = leftOutIds(overrides);
  const labelOf = (t: Transaction): TxLabel => overrides.labels?.[t.id] ?? t.label;
  const effective = transactions.filter((t) => !ignored.has(t.id)).map((t) => (labelOf(t) === t.label ? t : { ...t, label: labelOf(t) }));
  const self = effective.find((t) => t.id === txId);
  if (!self) return [];
  const manual = new Set((overrides.manualTransferLinks ?? []).flatMap((l) => [l.withdrawalId, l.depositId]));
  const partners = new Map<string, string[]>();
  for (const m of transfers) {
    pushTo(partners, m.withdrawalId, m.depositId);
    pushTo(partners, m.depositId, m.withdrawalId);
  }

  const asWithdrawal = isCryptoWithdrawal(self);
  if (!asWithdrawal && !isCryptoDeposit(self)) return [];
  const others = effective.filter((t) => t.id !== txId && !manual.has(t.id) && (asWithdrawal ? isCryptoDeposit(t) : isCryptoWithdrawal(t)));

  const candidates: (TransferCandidate & { diff: number })[] = [];
  for (const other of others) {
    if (partners.get(txId)?.includes(other.id)) continue;
    const [w, d] = asWithdrawal ? [self, other] : [other, self];
    const gapMs = d.timestamp - w.timestamp;
    if (Math.abs(gapMs) > windowMs || !fits(w, d, settings.transferMinReceivedRatio)) continue;
    const sent = dec(w.outgoing!.amount);
    const received = dec(d.incoming!.amount);
    const linkedTo = partners.get(other.id)?.find((id) => id !== txId);
    candidates.push({
      txId: other.id,
      withdrawalId: w.id,
      depositId: d.id,
      wallet: other.wallet,
      timestamp: other.timestamp,
      amount: (asWithdrawal ? other.incoming : other.outgoing)!,
      gapMs,
      receivedRatio: received.dividedBy(sent).toString(),
      ...(linkedTo ? { linkedTo } : {}),
      ...(sameHash(w, d) ? { sameHash: true as const } : differentHashes(w, d) ? { otherHash: true as const } : {}),
      diff: sent.minus(received).toNumber(),
    });
  }
  const rank = (c: TransferCandidate) => (c.sameHash ? 0 : c.otherHash ? 2 : 1);
  candidates.sort((a, b) => rank(a) - rank(b) || Math.abs(a.gapMs) - Math.abs(b.gapMs) || a.diff - b.diff);
  return candidates.slice(0, MAX_CANDIDATES).map(({ diff: _diff, ...c }) => c);
}
