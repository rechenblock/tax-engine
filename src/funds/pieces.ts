import { isPossibleTradeLink, timeOf } from '../corrections.js';
import { BASE_CURRENCY, Decimal, ZERO, dec, isFiat, type AssetSymbol, type Transaction, type WalletId, pushTo } from '../model/index.js';
import { entryOf } from '../model/records.js';
import type { EngineResult, LotHistory, UserOverrides } from '../types.js';

/**
 * The holdings of every wallet as "pieces" — the bookkeeping the source-of-funds
 * trace walks through.
 *
 * A piece is an amount of one asset that came into one wallet with one
 * transaction. Coins are the engine's lots (`lotHistory`: the same FIFO queues as
 * the tax calculation, with every part taken out and where a moved part went).
 * Euros — and other currencies when they are not tracked with lots — are not lots
 * in the engine, so their pieces are built here from the ledger: every account
 * uses its euros in the order they arrived (FIFO). Within one transaction the
 * changes of an asset are netted first (a sale paying its fee from the euros it
 * brought in creates one piece of the net amount).
 *
 * Positions inside a piece are counted from its first unit: a segment [from, to)
 * is a part of a piece. Units leave a lot in order, so the n-th outflow of a lot
 * takes the units right after the previous outflows.
 */

export interface Piece {
  id: string;
  /**
   * borrowed: coins an exchange lent for a margin sale — they never were in the wallet. paid: money a marketplace trade
   * was paid with by bank transfer, never in the wallet either (`Transaction.paidOutside`), or the user's own from elsewhere (`own`). margin-profit: what was left of the
   * money from borrowed coins once they were bought back.
   */
  kind: 'lot' | 'fiat' | 'missing' | 'borrowed' | 'paid' | 'margin-profit';
  asset: AssetSymbol;
  wallet: WalletId;
  amount: Decimal;
  /** Euro value of the whole piece when it needs no price lookup: a lot's cost, euros at face value. */
  value?: Decimal;
  /**
   * Coins received free of charge (a gift, an airdrop, a hard fork): worth their market price when they came in,
   * not their cost of 0 € — the value a bank compares with a deed of gift. A moved part keeps that value.
   */
  free?: true;
  /** Only of `paid`: the user's own money, by their word (`UserOverrides.confirmed`, "own-money"). */
  own?: true;
  /** The transaction that brought the piece into its wallet; for a missing piece the one that needed it. */
  txId: string;
  timestamp: number;
  lot?: LotHistory;
  /** Position in its wallet's queue: acquisition time, row of that acquisition and creation sequence (lots), arrival sequence (fiat). */
  order: [number, number, number];
}

/** Units [from, to) of a piece. */
export interface Segment {
  piece: Piece;
  from: Decimal;
  to: Decimal;
}

export type FundsResultInput = Pick<EngineResult, 'settings' | 'transfers' | 'lotHistory' | 'ledger' | 'issues' | 'incomes' | 'capitalIncome' | 'disposals' | 'neutralEvents'>;

export interface FundsIndex {
  txById: Map<string, Transaction>;
  /** Label after the user's type corrections. */
  labelOf(tx: Transaction): Transaction['label'];
  /** Is the asset tracked with lots by the engine? (crypto always, foreign fiat if set, euros never) */
  tracked(asset: AssetSymbol): boolean;
  /** Pieces a transaction used (sold, paid, spent, sent away — not moved to an own wallet), per asset, in the order taken; a missing part last. */
  used: Map<string, Map<AssetSymbol, Segment[]>>;
  /** Lot parts a transaction moved on: to another own wallet, into a protocol or into another asset (a receipt token), in the order taken. */
  movedOut: Map<string, Segment[]>;
  /** For a lot that was moved or converted: the part of the lot it came from. */
  movedFrom: Map<string, Segment>;
  /** Pieces a transaction brought in (not by a move), in order. */
  created: Map<string, Piece[]>;
  /**
   * Transactions the engine processed as one: transfer pairs (withdrawal first; all ends of one blockchain transaction
   * that paid several own wallets), linked trades (outgoing first), the rows of a pool exit.
   */
  group: Map<string, string[]>;
  /** Transfer pairs by withdrawal and by deposit id: several for an end shared by a split ({@link TransferMatch.split}). */
  transfersOf: Map<string, EngineResult['transfers']>;
  /** Untracked currency still on each account after the last transaction, oldest first (key: wallet + asset). */
  fiatLeft: Map<string, Segment[]>;
  lots: Map<string, LotHistory>;
  /** The piece of every lot. */
  lotPieces: Map<string, Piece>;
  incomeOf: Map<string, EngineResult['incomes'][number]>;
  /** Units a purchase brought in only to replace coins sold short: the rest of it is what `created` holds. */
  coveredShort: Map<string, Decimal>;
  capitalTxIds: Set<string>;
  lastTimestamp: number;
}

/** The corrections a trace has to know beside the result. */
export type FundsCorrections = Pick<UserOverrides, 'manualTradeLinks' | 'labels' | 'timestamps'>;

const cache = new WeakMap<object, Map<object, FundsIndex>>();

/** The index for one engine result (cached: the result and the transactions never change). */
export function fundsIndex(result: FundsResultInput, transactions: Transaction[], overrides?: FundsCorrections): FundsIndex {
  let byTx = cache.get(result);
  if (!byTx) cache.set(result, (byTx = new Map()));
  let index = byTx.get(transactions);
  if (!index) byTx.set(transactions, (index = buildIndex(result, transactions, overrides)));
  return index;
}

export const fiatKey = (wallet: WalletId, asset: AssetSymbol) => `${wallet}\u0000${asset}`;

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

function useAt(used: FundsIndex['used'], txId: string, asset: AssetSymbol, seg: Segment): void {
  let byAsset = used.get(txId);
  if (!byAsset) used.set(txId, (byAsset = new Map()));
  push(byAsset, asset, seg);
}

const seqOf = (lotId: string) => Number(lotId.replace(/\D/g, '')) || 0;
const byQueue = (a: Segment, b: Segment) =>
  a.piece.order[0] - b.piece.order[0] || a.piece.order[1] - b.piece.order[1] || a.piece.order[2] - b.piece.order[2] || a.from.comparedTo(b.from);

function buildIndex(result: FundsResultInput, recorded: Transaction[], overrides: FundsCorrections = {}): FundsIndex {
  // at the moments they were calculated at: the lots and the ledger have those
  const transactions = recorded.map((t) => (timeOf(t, overrides) === t.timestamp ? t : { ...t, timestamp: timeOf(t, overrides) }));
  const txById = new Map(transactions.map((t) => [t.id, t]));
  const placeOf = new Map(transactions.map((t, i) => [t.id, i]));
  const tracked = (asset: AssetSymbol) => asset !== BASE_CURRENCY && (!isFiat(asset) || result.settings.trackForeignFiat);
  const used: FundsIndex['used'] = new Map();
  const movedOut: FundsIndex['movedOut'] = new Map();
  const movedFrom: FundsIndex['movedFrom'] = new Map();
  const created: FundsIndex['created'] = new Map();
  const lots = new Map<string, LotHistory>();
  const lotPieces = new Map<string, Piece>();
  // A lot whose acquisition had no price was given 0 € by the engine: its value is unknown here.
  const unpriced = new Set(result.issues.filter((i) => i.code === 'missing-price').flatMap((i) => i.txIds));
  const free = new Set<LotHistory['origin']>(['gift', 'airdrop', 'hard-fork']);

  // 1. Coins: the engine's lots.
  for (const lot of result.lotHistory) {
    lots.set(lot.id, lot);
    const cost = dec(lot.costEur);
    const piece: Piece = {
      id: lot.id,
      kind: 'lot',
      asset: lot.asset,
      wallet: lot.wallet,
      amount: dec(lot.amount),
      ...(free.has(lot.origin) ? { free: true as const } : cost.isZero() && unpriced.has(lot.originTxId) ? {} : { value: cost }),
      txId: lot.sinceTxId,
      timestamp: lot.since,
      lot,
      order: [lot.acquiredAt, placeOf.get(lot.originTxId) ?? transactions.length, seqOf(lot.id)],
    };
    lotPieces.set(lot.id, piece);
    let at = ZERO;
    for (const o of lot.outflows) {
      const seg: Segment = { piece, from: at, to: at.plus(o.amount) };
      if (o.movedTo) {
        movedFrom.set(o.movedTo, seg);
        push(movedOut, o.txId, seg);
      } else useAt(used, o.txId, lot.asset, seg);
      at = seg.to;
    }
    if (!lot.movedFrom) push(created, lot.sinceTxId, piece);
  }
  for (const byAsset of used.values()) for (const list of byAsset.values()) list.sort(byQueue);
  for (const list of movedOut.values()) list.sort(byQueue);

  // Coins an exchange lent for a margin sale: no lot, but a source of money — worth what they were sold for.
  for (const d of result.disposals) {
    for (const m of d.matches) {
      if (!m.short || lots.has(m.lotId)) continue;
      const amount = dec(m.amount);
      const piece: Piece = { id: `B:${d.id}:${m.lotId}`, kind: 'borrowed', asset: d.asset, wallet: d.wallet, amount, value: dec(m.proceedsEur), txId: d.txId, timestamp: d.timestamp, order: [d.timestamp, 0, 0] };
      useAt(used, d.txId, d.asset, { piece, from: ZERO, to: amount });
    }
  }

  // Foreign money from outside the accounts in the data: worth what it paid for.
  for (const d of result.disposals) {
    for (const m of d.matches) {
      if (m.origin !== 'own-money' || !tracked(d.asset)) continue;
      const amount = dec(m.amount);
      const piece: Piece = { id: `O:${d.id}`, kind: 'paid', own: true, asset: d.asset, wallet: d.wallet, amount, value: dec(m.proceedsEur), txId: d.txId, timestamp: d.timestamp, order: [Number.MAX_SAFE_INTEGER, 0, 0] };
      useAt(used, d.txId, d.asset, { piece, from: ZERO, to: amount });
    }
  }

  // Coins taken out that no lot covered (the engine reports each shortfall as a "missing history" issue).
  for (const issue of result.issues) {
    if (issue.code !== 'missing-history' || !issue.asset || !issue.amount || !tracked(issue.asset)) continue;
    const txId = issue.txIds[0];
    const tx = txId ? txById.get(txId) : undefined;
    if (!tx) continue;
    const piece = missingPiece(`M:${issue.id}`, issue.asset, issue.wallet ?? tx.wallet, dec(issue.amount), tx.id, tx.timestamp);
    useAt(used, tx.id, issue.asset, { piece, from: ZERO, to: piece.amount });
  }

  // Margin sales by the purchase that replaced the coins: with the loan paid back, the rest of the sale's money is no loan any more.
  const settles = new Map<string, { saleId: string; asset: AssetSymbol; share: Decimal; covered: Decimal }[]>();
  for (const d of result.disposals)
    for (const m of d.matches) if (m.short === 'covered' && !lots.has(m.lotId)) push(settles, m.originTxId, { saleId: d.txId, asset: d.asset, share: dec(m.amount).dividedBy(d.amount), covered: dec(m.amount) });

  // 2. Euros (and untracked currencies): FIFO per account over the ledger, netted per transaction.
  const queues = new Map<string, Segment[]>();
  let fiatSeq = 0;
  const ledger = result.ledger;
  for (let i = 0; i < ledger.length; ) {
    const txId = ledger[i]!.txId;
    const net = new Map<string, { wallet: WalletId; asset: AssetSymbol; change: Decimal; timestamp: number }>();
    for (; i < ledger.length && ledger[i]!.txId === txId; i++) {
      const e = ledger[i]!;
      if (tracked(e.asset)) continue;
      const k = fiatKey(e.wallet, e.asset);
      const cur = net.get(k);
      if (cur) cur.change = cur.change.plus(e.change);
      else net.set(k, { wallet: e.wallet, asset: e.asset, change: dec(e.change), timestamp: e.timestamp });
    }
    const outside = txById.get(txId)?.paidOutside === true;
    for (const [k, n] of net) {
      let queue = queues.get(k);
      if (!queue) queues.set(k, (queue = []));
      if (outside) {
        // paid from or into the bank account directly: money that came from outside (or left) at this moment
        if (n.change.lessThan(0)) {
          const amount = n.change.negated();
          const piece: Piece = { id: `P:${txId}:${k}`, kind: 'paid', asset: n.asset, wallet: n.wallet, amount, ...(n.asset === BASE_CURRENCY ? { value: amount } : {}), txId, timestamp: n.timestamp, order: [0, 0, ++fiatSeq] };
          useAt(used, txId, n.asset, { piece, from: ZERO, to: amount });
        }
        continue;
      }
      if (n.change.greaterThan(0)) {
        const piece: Piece = {
          id: `F${++fiatSeq}`,
          kind: 'fiat',
          asset: n.asset,
          wallet: n.wallet,
          amount: n.change,
          ...(n.asset === BASE_CURRENCY ? { value: n.change } : {}),
          txId,
          timestamp: n.timestamp,
          order: [0, 0, fiatSeq],
        };
        queue.push({ piece, from: ZERO, to: piece.amount });
        push(created, txId, piece);
      } else if (n.change.lessThan(0)) {
        let need = n.change.negated();
        for (const s of settles.get(txId) ?? []) {
          const bought = txById.get(txId)?.incoming;
          const sale = queue.find((q) => q.piece.kind === 'fiat' && q.piece.txId === s.saleId)?.piece;
          if (bought?.asset !== s.asset || !sale) continue;
          // the coins bought back are paid from what their sale brought
          const brought = sale.amount.times(s.share);
          const cost = Decimal.min(n.change.negated().times(s.covered).dividedBy(bought.amount), need);
          const paid = takeFrom(queue, sale, Decimal.min(cost, brought));
          for (const seg of paid) useAt(used, txId, n.asset, seg);
          need = need.minus(total(paid));
          const at = queue.findIndex((q) => q.piece === sale);
          const amount = total(takeFrom(queue, sale, brought.minus(total(paid))));
          if (amount.isZero()) continue;
          const profit: Piece = { ...sale, id: `margin:${txId}:${s.saleId}`, kind: 'margin-profit', amount, ...(n.asset === BASE_CURRENCY ? { value: amount } : {}), txId, timestamp: n.timestamp };
          queue.splice(at, 0, { piece: profit, from: ZERO, to: amount });
        }
        while (need.greaterThan(0) && queue.length > 0) {
          const head = queue[0]!;
          const left = head.to.minus(head.from);
          const take = left.lessThan(need) ? left : need;
          useAt(used, txId, n.asset, { piece: head.piece, from: head.from, to: head.from.plus(take) });
          need = need.minus(take);
          if (take.equals(left)) queue.shift();
          else queue[0] = { piece: head.piece, from: head.from.plus(take), to: head.to };
        }
        if (need.greaterThan(0)) {
          // Spent more than the account ever received in the data.
          const piece = missingPiece(`M:${txId}:${k}`, n.asset, n.wallet, need, txId, n.timestamp);
          useAt(used, txId, n.asset, { piece, from: ZERO, to: need });
        }
      }
    }
  }

  // 3. Transactions processed together.
  const group = new Map<string, string[]>();
  const transfersOf = new Map<string, EngineResult['transfers']>();
  for (const m of result.transfers) {
    // the ends of a split join the group of the end they share
    const ids = [...new Set([...(group.get(m.withdrawalId) ?? [m.withdrawalId]), ...(group.get(m.depositId) ?? [m.depositId])])];
    for (const id of ids) group.set(id, ids);
    for (const id of [m.withdrawalId, m.depositId]) pushTo(transfersOf, id, m);
  }
  for (const n of result.neutralEvents) {
    if (n.kind !== 'liquidity-pool' || n.txIds.length < 2) continue;
    for (const id of n.txIds) group.set(id, n.txIds);
  }
  for (const link of overrides.manualTradeLinks ?? []) {
    if (group.has(link.outgoingId) || group.has(link.incomingId) || !isPossibleTradeLink(txById.get(link.outgoingId), txById.get(link.incomingId))) continue;
    const ids = [link.outgoingId, link.incomingId];
    group.set(link.outgoingId, ids);
    group.set(link.incomingId, ids);
  }

  return {
    txById,
    labelOf: (tx) => entryOf(overrides.labels, tx.id) ?? tx.label,
    tracked,
    used,
    movedOut,
    movedFrom,
    created,
    group,
    transfersOf,
    fiatLeft: queues,
    lots,
    lotPieces,
    incomeOf: new Map(result.incomes.map((r) => [r.txId, r])),
    coveredShort: new Map(result.neutralEvents.filter((n) => n.kind === 'short-cover').map((n) => [n.txIds[0]!, dec(n.amount)])),
    capitalTxIds: new Set(result.capitalIncome.map((r) => r.txId)),
    lastTimestamp: transactions.reduce((m, t) => Math.max(m, t.timestamp), -Infinity),
  };
}

const total = (list: readonly Segment[]): Decimal => list.reduce((s, x) => s.plus(x.to).minus(x.from), ZERO);

/** Takes up to `amount` of one piece out of a queue, wherever it stands in it. */
function takeFrom(queue: Segment[], piece: Piece, amount: Decimal): Segment[] {
  const at = queue.findIndex((s) => s.piece === piece);
  const seg = queue[at];
  if (!seg || !amount.greaterThan(0)) return [];
  const end = Decimal.min(seg.to, seg.from.plus(amount));
  if (end.equals(seg.to)) queue.splice(at, 1);
  else queue[at] = { piece, from: end, to: seg.to };
  return [{ piece, from: seg.from, to: end }];
}

export function missingPiece(id: string, asset: AssetSymbol, wallet: WalletId, amount: Decimal, txId: string, timestamp: number): Piece {
  return { id, kind: 'missing', asset, wallet, amount, ...(asset === BASE_CURRENCY ? { value: amount } : {}), txId, timestamp, order: [Number.MAX_SAFE_INTEGER, 0, 0] };
}

/** The part [from, to) of a sequence of segments, counted from the start of the sequence. */
export function slice(seq: readonly Segment[], from: Decimal, to: Decimal): Segment[] {
  const out: Segment[] = [];
  let at = ZERO;
  for (const s of seq) {
    if (at.greaterThanOrEqualTo(to)) break;
    const len = s.to.minus(s.from);
    const end = at.plus(len);
    if (end.greaterThan(from)) {
      const a = Decimal.max(from, at).minus(at);
      const b = Decimal.min(to, end).minus(at);
      if (b.greaterThan(a)) out.push({ piece: s.piece, from: s.from.plus(a), to: s.from.plus(b) });
    }
    at = end;
  }
  return out;
}

export function lengthOf(seq: readonly Segment[]): Decimal {
  return seq.reduce((acc, s) => acc.plus(s.to.minus(s.from)), ZERO);
}
