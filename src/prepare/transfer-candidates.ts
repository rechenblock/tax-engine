import { BASE_CURRENCY, dec, isFiat, ZERO, type AssetAmount, type Decimal, type DecimalString, type Transaction, type TxLabel, type WalletId, pushTo } from '../model/index.js';
import { byText } from '../model/order.js';
import { entryOf } from '../model/records.js';
import { leftOutIds, type EngineSettings, type TransferMatch, type UserOverrides } from '../types.js';
import { amountsFit, CANDIDATE_WINDOW_MS, DepositsByTime, differentHashes, fits, isCryptoDeposit, isCryptoWithdrawal, linkKey, MINUTE_MS, ROUNDING_EXCESS, SAME_AMOUNT, sameHash, type TransferLink } from './transfers.js';

/*
 * What may belong together although nothing links it by itself: offered to the user, never applied. A withdrawal without a
 * counterpart counts as still owned and an arrival without one as a purchase, so coins that were only away for a while look like
 * new ones. The user knows; the engine says which movements fit.
 */

/** Coins that were away for longer than a year are not looked for: too much fits by then. */
export const LATE_WINDOW_MS = 366 * 24 * 60 * 60 * 1000;

/** Of what left a wallet, what came back to it may be a part, or more (interest, coins added elsewhere): from half to one and a half times. */
const PART_RATIO = 0.5;
const MORE_RATIO = 1.5;

/** How a movement fits another as its counterpart, the best first. */
export type TransferFit =
  /** About all of it, within {@link CANDIDATE_WINDOW_MS}. */
  | 'near'
  /** About all of it, later. */
  | 'late'
  /** Only a part of it: back in the same wallet, or for a link by hand one of several arrivals within {@link CANDIDATE_WINDOW_MS}. */
  | 'part'
  /** More than left: back in the same wallet, or for a link by hand one of several withdrawals that arrived as one. */
  | 'more';

const FITS: readonly TransferFit[] = ['near', 'late', 'part', 'more'];

/**
 * Does what arrived fit what left, and how? In one wallet coins can only come back: first out, then in. Another amount in
 * another wallet says nothing by itself, so it is a fit only `byHand`: the user can put a transfer together from its parts.
 */
function fitOf(w: Transaction, d: Transaction, minRatio: number, windowMs = CANDIDATE_WINDOW_MS, byHand = false): TransferFit | undefined {
  if (d.incoming!.asset !== w.outgoing!.asset) return undefined;
  const gap = d.timestamp - w.timestamp;
  const [sent, received] = [dec(w.outgoing!.amount), dec(d.incoming!.amount)];
  const same = d.wallet === w.wallet;
  const about = amountsFit(sent, received, minRatio);
  if (Math.abs(gap) <= windowMs && about && (fits(w, d, minRatio) || (same && gap > -MINUTE_MS))) return 'near';
  if (gap <= -MINUTE_MS || gap > Math.max(windowMs, LATE_WINDOW_MS)) return undefined;
  if (about) return 'late';
  const [least, most] = [sent.times(PART_RATIO), sent.times(MORE_RATIO)];
  if (same ? received.lessThan(least) || received.greaterThan(most) : !byHand || gap > windowMs) return undefined;
  return received.lessThan(sent) ? 'part' : 'more';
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
  fit: TransferFit;
  /** The counterpart's current (automatic) partner, if it has one. */
  linkedTo?: string;
  /**
   * Movements the user linked with the counterpart already, which leave room for this one: linking it adds a part (a withdrawal
   * that arrived in several deposits, or the other way round).
   */
  besides?: string[];
  /** Both name the same blockchain transaction. */
  sameHash?: true;
  /** Both name a blockchain transaction, and not the same one: hardly the counterpart. */
  otherHash?: true;
}

const MAX_CANDIDATES = 20;

/**
 * Counterparts the user can link a deposit or withdrawal to, of the same coin and in the opposite direction ({@link TransferFit}):
 * about the same amount within `windowMs` in either direction, or up to a year after it left; another amount back in the same
 * wallet within that year, or elsewhere within `windowMs` as one of several parts. Later than `windowMs`, or with another
 * amount, only what has no counterpart itself is offered. A movement linked by hand is offered if it still has room for this one. The same blockchain transaction first, two different ones last;
 * then the best fit, the nearest in time and the closest in amount.
 *
 * Type corrections and ignored transactions from `overrides` are applied the same way the calculation applies them.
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
  const labelOf = (t: Transaction): TxLabel => entryOf(overrides.labels, t.id) ?? t.label;
  const effective = transactions.filter((t) => !ignored.has(t.id)).map((t) => (labelOf(t) === t.label ? t : { ...t, label: labelOf(t) }));
  const byId = new Map(effective.map((t) => [t.id, t]));
  const self = byId.get(txId);
  if (!self) return [];
  const manual = new Map<string, string[]>();
  for (const l of overrides.manualTransferLinks ?? []) {
    pushTo(manual, l.withdrawalId, l.depositId);
    pushTo(manual, l.depositId, l.withdrawalId);
  }
  const partners = new Map<string, string[]>();
  for (const m of transfers) {
    pushTo(partners, m.withdrawalId, m.depositId);
    pushTo(partners, m.depositId, m.withdrawalId);
  }

  const asWithdrawal = isCryptoWithdrawal(self);
  if (!asWithdrawal && !isCryptoDeposit(self)) return [];
  const sideOf = (t: Transaction) => (asWithdrawal === (t === self) ? t.outgoing : t.incoming)!;

  const candidates: (TransferCandidate & { diff: number })[] = [];
  for (const other of effective) {
    if (other.id === txId || !(asWithdrawal ? isCryptoDeposit(other) : isCryptoWithdrawal(other)) || partners.get(txId)?.includes(other.id)) continue;
    const [w, d] = asWithdrawal ? [self, other] : [other, self];
    const [sent, received] = [dec(w.outgoing!.amount), dec(d.incoming!.amount)];
    const linked = manual.get(other.id);
    const besides = linked && hasRoom(other, linked, byId, sideOf(self)) ? linked : undefined;
    if (linked && !besides) continue;
    const fit = besides ? partFit(w, d, windowMs) : fitOf(w, d, settings.transferMinReceivedRatio, windowMs, true);
    const linkedTo = besides ? undefined : partners.get(other.id)?.find((id) => id !== txId);
    if (!fit || (fit !== 'near' && linkedTo)) continue;
    candidates.push({
      txId: other.id,
      withdrawalId: w.id,
      depositId: d.id,
      wallet: other.wallet,
      timestamp: other.timestamp,
      amount: sideOf(other),
      gapMs: d.timestamp - w.timestamp,
      receivedRatio: received.dividedBy(sent).toString(),
      fit,
      ...(linkedTo ? { linkedTo } : {}),
      ...(besides ? { besides } : {}),
      ...(sameHash(w, d) ? { sameHash: true as const } : differentHashes(w, d) ? { otherHash: true as const } : {}),
      diff: sent.minus(received).abs().toNumber(),
    });
  }
  const rank = (c: TransferCandidate) => (c.sameHash ? 0 : c.otherHash ? 2 : 1);
  candidates.sort((a, b) => rank(a) - rank(b) || FITS.indexOf(a.fit) - FITS.indexOf(b.fit) || Math.abs(a.gapMs) - Math.abs(b.gapMs) || a.diff - b.diff);
  return candidates.slice(0, MAX_CANDIDATES).map(({ diff: _diff, ...c }) => c);
}

/** What the movements linked with `shared` leave of it is enough for `more`; only the shared end of a set can take another part. */
function hasRoom(shared: Transaction, linked: readonly string[], byId: ReadonlyMap<string, Transaction>, more: AssetAmount): boolean {
  const total = shared.outgoing ?? shared.incoming;
  if (!total || total.asset !== more.asset) return false;
  const taken = linked.reduce((sum, id) => {
    const t = byId.get(id);
    return sum.plus((shared.outgoing ? t?.incoming : t?.outgoing)?.amount ?? 0);
  }, ZERO);
  return taken.plus(more.amount).minus(total.amount).lessThan(ROUNDING_EXCESS);
}

/** One more part of a set linked by hand: any amount that still has room, as long as it can be in time. */
function partFit(w: Transaction, d: Transaction, windowMs: number): TransferFit | undefined {
  const gap = d.timestamp - w.timestamp;
  if (Math.abs(gap) <= windowMs) return 'near';
  return gap > 0 && gap <= LATE_WINDOW_MS ? 'late' : undefined;
}

/** How many movements near in time are looked at for each one, and how many may be the parts of one. */
const NEAREST = 50;
const PARTS_FROM = 12;
const MAX_PARTS = 4;

/**
 * For the movements without a counterpart: which of them fit together, each in one set at most. A set is a pair, or one movement
 * and the several that make up its amount. The best kind of fit first ({@link TransferFit}, several parts after "near"), then
 * the nearest in time. Later than {@link CANDIDATE_WINDOW_MS} and not the same amount: only if neither has another possible
 * counterpart, for among many movements some always fit by chance. Pairs the user rejected, and movements that name two
 * transactions of one blockchain, are in no set.
 */
export function suggestTransferLinks(
  unmatched: readonly Transaction[],
  settings: Pick<EngineSettings, 'transferMinReceivedRatio'>,
  rejectedLinks: readonly TransferLink[] = [],
): TransferLink[][] {
  const rejected = new Set(rejectedLinks.map((l) => linkKey(l.withdrawalId, l.depositId)));
  const minRatio = settings.transferMinReceivedRatio;
  const possible = (w: Transaction, d: Transaction) => !rejected.has(linkKey(w.id, d.id)) && !differentHashes(w, d);
  const byAsset = new Map<string, { ws: Transaction[]; ds: Transaction[] }>();
  for (const t of [...unmatched].sort((a, b) => a.timestamp - b.timestamp || byText(a.id, b.id))) {
    const [out, inn] = [isCryptoWithdrawal(t), isCryptoDeposit(t)];
    if (!out && !inn) continue;
    const asset = (out ? t.outgoing : t.incoming)!.asset;
    const g = byAsset.get(asset) ?? { ws: [], ds: [] };
    byAsset.set(asset, g);
    (out ? g.ws : g.ds).push(t);
  }

  const sets: TransferLink[][] = [];
  for (const { ws, ds } of byAsset.values()) {
    if (ws.length === 0 || ds.length === 0) continue;
    const used = new Set<string>();
    const take = (links: TransferLink[]) => {
      for (const l of links) used.add(l.withdrawalId).add(l.depositId);
      sets.push(links);
    };
    type Pair = { w: Transaction; d: Transaction; fit: TransferFit; gap: number; diff: Decimal };
    const pairs: Pair[] = ws.flatMap((w) =>
      around(ds, w.timestamp - CANDIDATE_WINDOW_MS).flatMap((d): Pair[] => {
        const fit = possible(w, d) ? fitOf(w, d, minRatio) : undefined;
        return fit ? [{ w, d, fit, gap: Math.abs(d.timestamp - w.timestamp), diff: dec(w.outgoing!.amount).minus(d.incoming!.amount).abs() }] : [];
      }),
    );
    pairs.sort((a, b) => FITS.indexOf(a.fit) - FITS.indexOf(b.fit) || a.gap - b.gap || a.diff.comparedTo(b.diff) || byText(a.w.id, b.w.id) || byText(a.d.id, b.d.id));
    const free = ({ w, d }: Pair) => !used.has(w.id) && !used.has(d.id);
    const takeFree = (some: readonly Pair[]) => {
      for (const p of some) if (free(p)) take([{ withdrawalId: p.w.id, depositId: p.d.id }]);
    };
    takeFree(pairs.filter((p) => p.fit === 'near'));
    for (const w of ws) {
      if (used.has(w.id)) continue;
      const parts = around(ds, w.timestamp - MINUTE_MS + 1).filter((d) => d.timestamp - w.timestamp <= CANDIDATE_WINDOW_MS && !used.has(d.id) && possible(w, d));
      const set = partsOf(dec(w.outgoing!.amount), parts.map((d) => ({ t: d, amount: dec(d.incoming!.amount) })), 'arrived', minRatio);
      if (set) take(set.map((d) => ({ withdrawalId: w.id, depositId: d.id })));
    }
    for (const d of ds) {
      if (used.has(d.id)) continue;
      const parts = around(ws, d.timestamp - CANDIDATE_WINDOW_MS).filter((w) => w.timestamp - d.timestamp < MINUTE_MS && !used.has(w.id) && possible(w, d));
      const set = partsOf(dec(d.incoming!.amount), parts.map((w) => ({ t: w, amount: dec(w.outgoing!.amount) })), 'left', minRatio);
      if (set) take(set.map((w) => ({ withdrawalId: w.id, depositId: d.id })));
    }
    const later = pairs.filter(free);
    const choices = new Map<string, number>();
    for (const { w, d } of later) for (const { id } of [w, d]) choices.set(id, (choices.get(id) ?? 0) + 1);
    takeFree(later.filter(({ w, d, fit }) => (fit === 'late' && amountsFit(dec(w.outgoing!.amount), dec(d.incoming!.amount), SAME_AMOUNT)) || (choices.get(w.id) === 1 && choices.get(d.id) === 1)));
  }
  return sets;
}

/**
 * Foreign money that left one wallet and arrived in another within {@link CANDIDATE_WINDOW_MS}: about the same amount, each
 * movement in one pair, the nearest in time first. Only offered: between two platforms money goes through a bank, so nothing in
 * the data says that it is the same, and dollars come from a bank without having left another wallet.
 */
export function suggestMoneyTransfers(
  transactions: readonly Transaction[],
  settings: Pick<EngineSettings, 'transferMinReceivedRatio'>,
  rejectedLinks: readonly TransferLink[] = [],
): TransferLink[] {
  const rejected = new Set(rejectedLinks.map((l) => linkKey(l.withdrawalId, l.depositId)));
  const money = (side: AssetAmount | undefined) => side !== undefined && isFiat(side.asset) && side.asset !== BASE_CURRENCY;
  const arrived = new DepositsByTime(transactions.filter((t) => t.label === 'deposit' && money(t.incoming)));
  const pairs = transactions
    .filter((t) => t.label === 'withdrawal' && money(t.outgoing))
    .flatMap((w) => [...arrived.after(w, CANDIDATE_WINDOW_MS)].map(({ d, gap }) => ({ w, d, gap, diff: dec(w.outgoing!.amount).minus(d.incoming!.amount).abs() })))
    .filter(({ w, d }) => fits(w, d, settings.transferMinReceivedRatio) && !rejected.has(linkKey(w.id, d.id)))
    .sort((a, b) => a.gap - b.gap || a.diff.comparedTo(b.diff) || byText(a.w.id, b.w.id) || byText(a.d.id, b.d.id));
  const used = new Set<string>();
  return pairs.flatMap(({ w, d }) => {
    if (used.has(w.id) || used.has(d.id)) return [];
    used.add(w.id).add(d.id);
    return [{ withdrawalId: w.id, depositId: d.id }];
  });
}

/** The movements of a list in order of time from a moment on, no more than {@link NEAREST}. */
function around(list: readonly Transaction[], from: number): readonly Transaction[] {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle]!.timestamp >= from) high = middle;
    else low = middle + 1;
  }
  return list.slice(low, low + NEAREST);
}

/**
 * Two to four movements that together are the amount of one. `side` says what they did: what arrived may be a little less
 * than what left, never more. The set that loses the least, then the one of the fewest movements. Where all of them are needed,
 * a transfer's usual loss is allowed (`minRatio`): there is nothing to choose, so nothing fits by chance.
 */
function partsOf(whole: Decimal, movements: readonly { t: Transaction; amount: Decimal }[], side: 'arrived' | 'left', minRatio: number): Transaction[] | undefined {
  const from = movements.filter((m) => m.amount.lessThan(whole)).slice(0, PARTS_FROM);
  // hundreds of sets for each movement: plain numbers say which come near, the exact amounts decide
  const near = from.map((m) => m.amount.toNumber());
  const [least, most] = [whole.toNumber() * minRatio * 0.999, (whole.toNumber() / minRatio) * 1.001];
  let best: { parts: Transaction[]; loss: Decimal } | undefined;
  const look = (start: number, places: number[], sum: number) => {
    if (places.length >= 2 && sum >= least) {
      const together = places.reduce((total, i) => total.plus(from[i]!.amount), ZERO);
      const [sent, received] = side === 'arrived' ? [whole, together] : [together, whole];
      if (amountsFit(sent, received, places.length === from.length ? minRatio : SAME_AMOUNT)) {
        const loss = sent.minus(received).abs();
        if (!best || loss.lessThan(best.loss) || (loss.equals(best.loss) && places.length < best.parts.length)) best = { parts: places.map((i) => from[i]!.t), loss };
      }
    }
    if (places.length === MAX_PARTS) return;
    for (let i = start; i < from.length; i++) if (sum + near[i]! <= most) look(i + 1, [...places, i], sum + near[i]!);
  };
  look(0, [], 0);
  return best?.parts;
}
