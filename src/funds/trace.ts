import { BASE_CURRENCY, Decimal, ZERO, berlinDateOf, dec, isFiat, min, type AssetSymbol, type Transaction, type WalletId, pushTo } from '../model/index.js';
import { byText } from '../model/order.js';
import { step, type Explanation } from '../explain/explanation.js';
import type { PriceBook, PricePoint, PriceRequest, TransferMatch } from '../types.js';
import { fiatKey, fundsIndex, lengthOf, missingPiece, slice, type FundsCorrections, type FundsIndex, type FundsResultInput, type Piece, type Segment } from './pieces.js';
import { roundingExcess } from '../prepare/transfers.js';
import type { FundsAmount, FundsEdge, FundsKnown, FundsNode, FundsOriginKind, FundsOriginTotal, FundsResult, FundsTarget, FundsTrace } from './types.js';

/**
 * Source of funds: follows the money of one outflow back to where it entered the data.
 *
 * Every unit that left is followed on its own path: a coin back through the lot
 * it was taken from, through every move between own wallets, to the transaction
 * that brought it in; euros back through their account to the deposit or sale
 * that brought them. When a transaction brought in an asset by giving another (a
 * trade), the followed part of what came in is matched with the same share of
 * what was given — the first part of it, as everything else here is first in,
 * first out — and followed further. The paths end at the origins: bank deposits,
 * rewards, airdrops, coins from outside, or a missing history.
 *
 * Values: an origin counts with what it was worth when it came in (euros at face
 * value, coins at the value the calculation gave them — the market value of a
 * reward or a deposit —, coins received free of charge at their market value that
 * day, although their tax cost is 0 €); the outflow with its value when it left.
 * The difference is what the money gained or lost on the way.
 *
 * Pure: prices come from the price book; {@link fundsPriceRequests} lists the
 * lookups a trace needs.
 */

export interface FundsInput {
  result: FundsResultInput;
  /** All transactions given to the engine (ignored ones are simply never reached). */
  transactions: Transaction[];
  prices: PriceBook;
  overrides?: FundsCorrections;
}

/** Safety limit: a trace splitting into more parts than this stops (marked incomplete). */
const MAX_SEGMENTS = 200_000;
/** Parts shorter than this are rounding remainders of shares (amounts have at most 18 decimals). */
const EPSILON = new Decimal('1e-20');

interface Acc {
  amount: Decimal;
  value: Decimal;
  unknown: boolean;
}

interface Work {
  node: FundsNode;
  acc: Acc;
  given: Map<AssetSymbol, Acc>;
}

const newAcc = (): Acc => ({ amount: ZERO, value: ZERO, unknown: false });
/** Followed shares of amounts are exact fractions; no asset has more than 18 decimals. */
const quantity = (d: Decimal) => d.toDecimalPlaces(18).toString();

/** What left with a pair: what arrived beyond that came from elsewhere; what stayed outside left with the others. */
const movedBy = (m: TransferMatch): Decimal => (m.restOutside ? dec(m.sent) : min(dec(m.sent), dec(m.received)).plus(roundingExcess(dec(m.sent), dec(m.received))));

export function traceFunds(input: FundsInput, target: FundsTarget): FundsResult {
  const idx = fundsIndex(input.result, input.transactions, input.overrides);
  const prices = input.prices;
  const priceAt = (asset: AssetSymbol, timestamp: number): PricePoint | undefined => (asset === BASE_CURRENCY ? undefined : prices.get(asset, timestamp));

  /* 1. What left, and the pieces it took. ------------------------------------------------------- */
  let wallet: WalletId;
  let toWallet: WalletId | undefined;
  let asset: AssetSymbol;
  let amount: Decimal;
  let timestamp: number;
  let txIds: string[] = [];
  let sequence: Segment[];
  if (target.kind === 'transaction') {
    const chosen = idx.txById.get(target.txId);
    if (!chosen) return { status: 'unknown-transaction', explanation: [step('warning', 'funds.unknownTransaction', {})] };
    // coins that arrived are those that were sent, perhaps by several withdrawals together
    const arrived = idx.transfersOf.get(chosen.id)?.filter((m) => m.depositId === chosen.id) ?? [];
    const senders = arrived.flatMap((m) => idx.txById.get(m.withdrawalId) ?? []);
    // the one that left last: then all of them had
    const tx = senders.reduce((last, t) => (t.timestamp > last.timestamp ? t : last), senders[0] ?? chosen);
    // the pairs this withdrawal is the sending end of: one, or each part of a split
    const pairs = senders.length > 1 ? arrived : (idx.transfersOf.get(tx.id)?.filter((m) => m.withdrawalId === tx.id) ?? []);
    if (!tx.outgoing) return { status: 'no-outflow', explanation: [step('warning', 'funds.noOutflow', {})] };
    wallet = tx.wallet;
    asset = tx.outgoing.asset;
    timestamp = tx.timestamp;
    txIds = idx.group.get(tx.id) ?? [tx.id];
    const leftWith = (id: string) => [...(idx.movedOut.get(id) ?? []).filter((s) => s.piece.asset === asset), ...(idx.used.get(id)?.get(asset) ?? [])];
    if (pairs.length > 0) {
      if (idx.tracked(asset) && input.result.settings.costBasisScope === 'universal') {
        return { status: 'pooled-transfer', explanation: [step('warning', 'funds.pooledTransfer', {})] };
      }
      const wallets = new Set(pairs.map((m) => idx.txById.get(m.depositId)?.wallet));
      toWallet = wallets.size === 1 ? [...wallets][0] : undefined;
      amount = pairs.reduce((total, m) => total.plus(movedBy(m)), ZERO);
      sequence = senders.length > 1 ? arrived.flatMap((m) => slice(leftWith(m.withdrawalId), ZERO, movedBy(m))) : leftWith(tx.id);
    } else {
      // into a protocol or a receipt token the lots move on; everything else uses them up
      amount = dec(tx.outgoing.amount);
      sequence = leftWith(tx.id);
    }
  } else {
    amount = dec(target.amount);
    if (!amount.isFinite() || amount.lessThanOrEqualTo(0)) return { status: 'invalid-amount', explanation: [step('warning', 'funds.invalidAmount', {})] };
    if (target.timestamp < idx.lastTimestamp) {
      return { status: 'before-last-transaction', explanation: [step('warning', 'funds.beforeLast', { date: berlinDateOf(idx.lastTimestamp) })] };
    }
    wallet = target.wallet;
    asset = target.asset;
    timestamp = target.timestamp;
    sequence = idx.tracked(asset) ? openLots(idx, input.result.settings.costBasisScope === 'universal' ? undefined : wallet, asset) : (idx.fiatLeft.get(fiatKey(wallet, asset)) ?? []);
  }
  let taken = slice(sequence, ZERO, amount);
  const covered = lengthOf(taken);
  if (covered.lessThan(amount)) {
    const piece = missingPiece(`M:target:${asset}`, asset, wallet, amount.minus(covered), txIds[0] ?? '', timestamp);
    taken = [...taken, { piece, from: ZERO, to: piece.amount }];
  }

  /* 2. Follow every part back. -------------------------------------------------------------------- */
  const works = new Map<string, Work>();
  const edges = new Map<string, { edge: Omit<FundsEdge, 'amount' | 'valueEur'>; acc: Acc }>();
  const date = berlinDateOf(timestamp);
  const targetWork: Work = {
    node: { id: 'target', role: 'target', kind: 'target', txIds, timestamp, date, wallet, ...(toWallet ? { toWallet } : {}), level: 1, amount: { asset, amount: '0', valueEur: null }, given: [] },
    acc: newAcc(),
    given: new Map(),
  };
  targetWork.acc.amount = amount;
  works.set('target', targetWork);

  /** Pieces received free of charge that had no price on the day they came in. */
  const freeUnpriced = new Set<string>();
  const valueOf = (seg: Segment): Decimal | undefined => {
    const len = seg.to.minus(seg.from);
    const p = seg.piece;
    if (p.free) {
      // moved or converted: the value of the units it came from, back to the day they were received
      const parent = idx.movedFrom.get(p.id);
      if (parent) {
        const scale = parent.piece.asset === p.asset ? new Decimal(1) : lengthOf([parent]).dividedBy(p.amount);
        return valueOf({ piece: parent.piece, from: parent.from.plus(seg.from.times(scale)), to: parent.from.plus(seg.to.times(scale)) });
      }
      const price = priceAt(p.asset, p.timestamp);
      if (price) return len.times(price.eur);
      freeUnpriced.add(p.txId);
      return undefined; // its cost of 0 € says nothing about what it was worth
    }
    if (p.value !== undefined) return p.amount.isZero() ? ZERO : p.value.times(len).dividedBy(p.amount);
    const price = priceAt(p.asset, p.timestamp);
    return price ? len.times(price.eur) : undefined;
  };
  const add = (acc: Acc, len: Decimal, value: Decimal | undefined) => {
    acc.amount = acc.amount.plus(len);
    if (value === undefined) acc.unknown = true;
    else acc.value = acc.value.plus(value);
  };

  const groupKey = (txId: string) => (idx.group.get(txId) ?? [txId])[0]!;
  const inputMemo = new Map<string, Map<AssetSymbol, Segment[]>>();
  const inputs = (groupId: string) => {
    let m = inputMemo.get(groupId);
    if (!m) inputMemo.set(groupId, (m = inputsOf(idx, groupId)));
    return m;
  };
  const workFor = (id: string, make: () => FundsNode): Work => {
    let w = works.get(id);
    if (!w) works.set(id, (w = { node: make(), acc: newAcc(), given: new Map() }));
    return w;
  };
  const txNode = (id: string, role: FundsNode['role'], kind: FundsNode['kind'], piece: Piece, extra: Partial<FundsNode> = {}): FundsNode => {
    const ids = idx.group.get(id) ?? [id];
    const first = idx.txById.get(ids[0]!);
    const ts = first?.timestamp ?? piece.timestamp;
    return { id, role, kind, txIds: ids, timestamp: ts, date: berlinDateOf(ts), wallet: first?.wallet ?? piece.wallet, level: 0, amount: { asset: piece.asset, amount: '0', valueEur: null }, given: [], ...extra };
  };
  /**
   * Rows processed together that bring in several assets (the rows of a pool exit) get a node per asset: a node holds
   * one amount. Its transactions are the rows that brought that asset.
   */
  const perAsset = (key: string, id: string, piece: Piece): Partial<FundsNode> & { id: string } => {
    const ids = idx.group.get(id) ?? [id];
    const brought = new Set(ids.flatMap((t) => idx.txById.get(t)?.incoming?.asset ?? []));
    if (brought.size < 2) return { id: key };
    const own = ids.filter((t) => idx.txById.get(t)?.incoming?.asset === piece.asset);
    return { id: `${key}:${piece.asset}`, ...(own.length > 0 ? { txIds: own } : {}) };
  };

  /** The node that brought a piece in, and how to follow it further. */
  const producerOf = (piece: Piece, consumer: string): { work: Work; expand: 'moved' | 'inputs' | 'none' } => {
    if (piece.kind === 'missing') {
      const id = `missing:${consumer}:${piece.asset}`;
      const work = workFor(id, () => ({
        id, role: 'origin', kind: 'missing', txIds: [], timestamp: piece.timestamp, date: berlinDateOf(piece.timestamp), wallet: piece.wallet, level: 0,
        amount: { asset: piece.asset, amount: '0', valueEur: null }, given: [],
      }));
      return { work, expand: 'none' };
    }
    // a marketplace trade paid by bank transfer: the money came straight from the bank; or the user's own, from elsewhere
    if (piece.kind === 'paid') return { work: workFor(piece.id, () => txNode(piece.txId, 'origin', 'bank-deposit', piece, { id: piece.id, detail: piece.own ? 'own-money' : 'paid-outside' })), expand: 'none' };
    if (piece.kind === 'borrowed') return { work: workFor(`loan:${piece.txId}`, () => txNode(piece.txId, 'origin', 'loan', piece, { id: `loan:${piece.txId}`, detail: 'margin' })), expand: 'none' };
    if (piece.kind === 'margin-profit') return { work: workFor(piece.id, () => txNode(piece.txId, 'origin', 'margin', piece, { id: piece.id })), expand: 'none' };
    const lot = piece.lot;
    if (lot?.movedFrom) {
      const id = groupKey(lot.sinceTxId);
      const parent = idx.lots.get(lot.movedFrom);
      // another asset now: a receipt or pool token, the coins that came back for it, a new token version
      if (parent && parent.asset !== lot.asset) {
        const node = perAsset(`conversion:${id}`, id, piece);
        return { work: workFor(node.id, () => txNode(id, 'step', 'conversion', piece, node)), expand: 'moved' };
      }
      return { work: workFor(id, () => txNode(id, 'step', 'transfer', piece, { wallet: parent?.wallet ?? piece.wallet, toWallet: lot.wallet })), expand: 'moved' };
    }
    const id = groupKey(piece.txId);
    const hasInputs = inputs(id).size > 0;
    const trade = perAsset(id, id, piece);
    const tradeNode = () => {
      const node = txNode(id, 'step', 'trade', piece, trade);
      return node.wallet === piece.wallet ? node : { ...node, toWallet: piece.wallet };
    };
    if (lot) {
      if ((lot.origin === 'purchase' || lot.origin === 'swap') && hasInputs) return { work: workFor(trade.id, tradeNode), expand: 'inputs' };
      const kind = originOfLot(lot.origin);
      const detail = lot.origin === 'income' ? idx.incomeOf.get(lot.originTxId)?.category : lot.origin;
      // yield of a protocol arrives together with the coins it gives back: two nodes of one transaction
      if (detail === 'defi') return { work: workFor(`income:${id}`, () => txNode(id, 'origin', kind, piece, { id: `income:${id}`, detail })), expand: 'none' };
      // so do coins of unknown origin that arrived on top of a transfer
      const onTop = idx.transfersOf.has(piece.txId) ? { id: `deposit:${piece.txId}`, txIds: [piece.txId], wallet: piece.wallet, timestamp: piece.timestamp, date: berlinDateOf(piece.timestamp) } : { id };
      return { work: workFor(onTop.id, () => txNode(id, 'origin', kind, piece, { ...onTop, ...(detail ? { detail } : {}) })), expand: 'none' };
    }
    // a currency piece
    const ids = idx.group.get(piece.txId) ?? [piece.txId];
    const txs = ids.map((t) => idx.txById.get(t)).filter((t): t is Transaction => !!t);
    if (hasInputs) {
      const transfer = idx.transfersOf.has(piece.txId);
      if (transfer) {
        const from = idx.txById.get(ids[0]!);
        return { work: workFor(id, () => txNode(id, 'step', 'transfer', piece, { toWallet: piece.wallet, wallet: from?.wallet ?? piece.wallet })), expand: 'inputs' };
      }
      if (txs.some((t) => t.outgoing && t.outgoing.asset !== piece.asset)) return { work: workFor(trade.id, tradeNode), expand: 'inputs' };
    }
    const tx = idx.txById.get(piece.txId);
    const income = idx.incomeOf.get(piece.txId);
    let kind: FundsOriginKind = 'other';
    let detail: string | undefined = tx ? idx.labelOf(tx) : undefined;
    if (income) {
      kind = 'income';
      detail = income.category;
    } else if (idx.capitalTxIds.has(piece.txId)) kind = 'derivative';
    else if (detail === 'loan-received') kind = 'loan';
    else if (tx && !tx.outgoing && isFiat(piece.asset)) kind = 'bank-deposit';
    return { work: workFor(id, () => txNode(id, 'origin', kind, piece, detail ? { detail } : {})), expand: 'none' };
  };

  const stack: { seg: Segment; consumer: string }[] = taken.map((seg) => ({ seg, consumer: 'target' }));
  let processed = 0;
  let truncated = false;
  while (stack.length > 0) {
    if (++processed > MAX_SEGMENTS) {
      truncated = true;
      break;
    }
    const { seg, consumer } = stack.pop()!;
    const len = seg.to.minus(seg.from);
    if (len.lessThanOrEqualTo(EPSILON)) continue;
    const value = valueOf(seg);
    const { work, expand } = producerOf(seg.piece, consumer);
    const asset = seg.piece.asset;
    add(work.acc, len, value);
    const consumerWork = works.get(consumer)!;
    let given = consumerWork.given.get(asset);
    if (!given) consumerWork.given.set(asset, (given = newAcc()));
    add(given, len, value);
    const ek = `${work.node.id}|${consumer}|${asset}`;
    let e = edges.get(ek);
    if (!e) edges.set(ek, (e = { edge: { from: work.node.id, to: consumer, asset }, acc: newAcc() }));
    add(e.acc, len, value);

    if (expand === 'moved') {
      const parent = idx.movedFrom.get(seg.piece.id);
      if (parent) {
        // the same units, or in a conversion the same share of them
        const scale = parent.piece.asset === asset ? 1 : lengthOf([parent]).dividedBy(seg.piece.amount);
        stack.push({ seg: { piece: parent.piece, from: parent.from.plus(seg.from.times(scale)), to: parent.from.plus(seg.to.times(scale)) }, consumer: work.node.id });
      }
    } else if (expand === 'inputs') {
      // the followed share of what came in ↔ the same share of everything given, first part first
      const outputs = (idx.group.get(seg.piece.txId) ?? [seg.piece.txId]).flatMap((t) => idx.created.get(t) ?? []).filter((p) => p.asset === asset);
      const covered = idx.coveredShort.get(seg.piece.txId) ?? ZERO; // paid with the first part
      let offset = covered;
      for (const p of outputs) {
        if (p.id === seg.piece.id) break;
        offset = offset.plus(p.amount);
      }
      const total = outputs.reduce((acc, p) => acc.plus(p.amount), covered);
      if (total.isZero()) continue;
      const f1 = offset.plus(seg.from).dividedBy(total);
      const f2 = offset.plus(seg.to).dividedBy(total);
      for (const given of inputs(groupKey(seg.piece.txId)).values()) {
        const t = lengthOf(given);
        for (const part of slice(given, f1.times(t), f2.times(t))) stack.push({ seg: part, consumer: work.node.id });
      }
    }
  }

  /* 3. Levels, values, totals. -------------------------------------------------------------------- */
  const edgeList: FundsEdge[] = [...edges.values()].map(({ edge, acc }) => ({ ...edge, amount: quantity(acc.amount), valueEur: acc.unknown && acc.value.isZero() ? null : acc.value.toString() }));
  const level = levelsOf('target', edgeList);

  let complete = !truncated;
  const toAmount = (a: AssetSymbol, acc: Acc): FundsAmount => {
    if (acc.unknown) complete = false;
    return { asset: a, amount: quantity(acc.amount), valueEur: acc.unknown && acc.value.isZero() ? null : acc.value.toString() };
  };
  const nodes: FundsNode[] = [];
  for (const w of works.values()) {
    const given = [...w.given].map(([a, acc]) => toAmount(a, acc));
    const node: FundsNode = { ...w.node, level: level.get(w.node.id) ?? 0, given };
    if (w.node.role !== 'target') {
      node.amount = toAmount(w.node.amount.asset, w.acc);
      if (w.node.kind === 'trade') node.changeEur = w.acc.unknown || [...w.given.values()].some((g) => g.unknown) ? null : w.acc.value.minus(sumValues(w.given)).toString();
    }
    nodes.push(node);
  }

  // value of what left
  const tw = nodes.find((n) => n.id === 'target')!;
  const costGiven = sumValues(targetWork.given);
  const costKnown = ![...targetWork.given.values()].some((g) => g.unknown);
  let valueEur: Decimal | null = null;
  let valueSource: FundsTrace['valueSource'] = 'none';
  let price: PricePoint | undefined;
  if (asset === BASE_CURRENCY) {
    valueEur = amount;
    valueSource = 'eur';
  } else if (target.kind === 'planned' && target.priceEur !== undefined && dec(target.priceEur).isFinite()) {
    valueEur = amount.times(target.priceEur);
    valueSource = target.priceSource ? 'market' : 'entered';
    if (target.priceSource) price = { asset, timestamp, eur: target.priceEur, source: target.priceSource };
  } else if ((price = priceAt(asset, timestamp))) {
    valueEur = amount.times(price.eur);
    valueSource = 'market';
  } else if (costKnown) {
    valueEur = costGiven;
    valueSource = 'cost';
  }
  tw.amount = { asset, amount: amount.toString(), valueEur: valueEur?.toString() ?? null };
  tw.changeEur = valueEur && costKnown ? valueEur.minus(costGiven).toString() : null;

  const originNodes = nodes.filter((n) => n.role === 'origin');
  const byKind = new Map<FundsOriginKind, { value: Decimal; ids: string[]; unpriced: boolean }>();
  for (const n of originNodes) {
    const k = n.kind as FundsOriginKind;
    const cur = byKind.get(k) ?? { value: ZERO, ids: [], unpriced: false };
    cur.value = cur.value.plus(n.amount.valueEur ?? 0);
    cur.unpriced ||= works.get(n.id)!.acc.unknown;
    cur.ids.push(n.id);
    byKind.set(k, cur);
  }
  const originsEur = [...byKind.values()].reduce((acc, o) => acc.plus(o.value), ZERO);
  const unpriced = [...byKind.values()].some((o) => o.unpriced);
  const shareOf = (value: Decimal) => (unpriced ? null : originsEur.isZero() ? '0' : value.dividedBy(originsEur).toString());
  const origins: FundsOriginTotal[] = [...byKind]
    .map(([kind, o]) => ({ kind, known: KNOWN[kind], valueEur: o.value.toString(), ...(o.unpriced ? { unpriced: true as const } : {}), share: shareOf(o.value), nodeIds: o.ids }))
    .sort((a, b) => dec(b.valueEur).comparedTo(a.valueEur));
  const known = (['nothing', 'arrival'] as const).find((k) => origins.some((o) => o.known === k)) ?? 'origin';
  const changeEur = valueEur && !unpriced ? valueEur.minus(originsEur) : null;

  nodes.sort((a, b) => a.level - b.level || a.timestamp - b.timestamp || byText(a.id, b.id));
  edgeList.sort((a, b) => (level.get(a.to) ?? 0) - (level.get(b.to) ?? 0) || byText(a.to, b.to) || byText(a.from, b.from));

  /* 4. Issues, wallets, period, explanation. -------------------------------------------------------- */
  const pathTx = new Set(nodes.flatMap((n) => n.txIds));
  const pathCoins = new Set(nodes.flatMap((n) => [`${n.wallet}\u0000${n.amount.asset}`, ...(n.toWallet ? [`${n.toWallet}\u0000${n.amount.asset}`] : [])]));
  const issueIds = input.result.issues
    .filter((i) => i.txIds.some((t) => pathTx.has(t)) || (i.code === 'balance-mismatch' && i.wallet && i.asset && pathCoins.has(`${i.wallet}\u0000${i.asset}`)))
    .map((i) => i.id);
  const perWallet = new Map<WalletId, Set<string>>();
  for (const n of nodes) {
    const ids = n.txIds.length > 0 ? n.txIds : [n.id];
    for (const id of ids) {
      const w = idx.txById.get(id)?.wallet ?? n.wallet;
      if (!perWallet.has(w)) perWallet.set(w, new Set());
      perWallet.get(w)!.add(id);
    }
  }
  const wallets = [...perWallet].map(([w, s]) => ({ wallet: w, transactions: s.size })).sort((a, b) => b.transactions - a.transactions || byText(a.wallet, b.wallet));
  const dates = nodes.map((n) => n.date).sort();

  const explanation: Explanation = [];
  const what = { asset, amount: amount.toString() };
  explanation.push(
    target.kind === 'planned'
      ? step('fact', 'funds.planned', { amount: what, wallet, date, value: valueEur?.toString() ?? null })
      : step('fact', 'funds.target', { amount: what, wallet, date, to: toWallet ?? null, value: valueEur?.toString() ?? null }),
  );
  if (valueSource === 'cost') explanation.push(step('assumption', 'funds.valueAtCost', { asset }));
  if (valueSource === 'none') explanation.push(step('warning', 'funds.noValue', { asset }));
  explanation.push(step('calculation', 'funds.method', {}));
  if (input.result.settings.costBasisScope === 'universal') explanation.push(step('assumption', 'funds.pooled', {}));
  for (const n of originNodes) {
    // shown with at most 8 decimals: a followed share, not a booked amount
    const a = { asset: n.amount.asset, amount: dec(n.amount.amount).toDecimalPlaces(8).toString() };
    if (n.kind === 'bank-deposit' && n.detail === 'paid-outside') explanation.push(step('fact', 'funds.paidOutside', { amount: a, wallet: n.wallet, date: n.date }));
    else if (n.kind === 'bank-deposit' && n.detail === 'own-money') explanation.push(step('assumption', 'funds.ownMoney', { amount: a, wallet: n.wallet, date: n.date }));
    else if (n.kind === 'missing') explanation.push(step('warning', 'funds.missing', { amount: a, wallet: n.wallet, date: n.date }), step('advice', 'advice.fundsMissing', {}));
    else if (n.kind === 'crypto-deposit')
      explanation.push(step('assumption', 'funds.cryptoDeposit', { amount: a, wallet: n.wallet, date: n.date, value: n.amount.valueEur }), step('advice', 'advice.fundsCryptoDeposit', {}));
    else if (n.kind === 'gift' || n.kind === 'airdrop' || n.kind === 'hard-fork')
      explanation.push(step('assumption', 'funds.free', { kind: n.kind, amount: a, wallet: n.wallet, date: n.date, value: n.txIds.some((t) => freeUnpriced.has(t)) ? null : n.amount.valueEur }));
  }
  if (!complete) explanation.push(step('warning', truncated ? 'funds.truncated' : 'funds.unpriced', {}));
  // without some of the values there is no sum to state
  if (!unpriced) explanation.push(step('calculation', 'funds.result', { origins: originsEur.toString(), change: changeEur?.toString() ?? null, value: valueEur?.toString() ?? null }));

  return {
    status: 'ok',
    target,
    wallet,
    ...(toWallet ? { toWallet } : {}),
    asset,
    amount: amount.toString(),
    timestamp,
    date,
    valueEur: valueEur?.toString() ?? null,
    valueSource,
    ...(price ? { price } : {}),
    nodes,
    edges: edgeList,
    origins,
    known,
    originsEur: originsEur.toString(),
    changeEur: changeEur?.toString() ?? null,
    complete,
    issueIds,
    wallets,
    period: { from: dates[0] ?? date, to: dates[dates.length - 1] ?? date },
    explanation,
  };
}

/** The price lookups {@link traceFunds} makes for a target (a dry run with a recording price book). */
export function fundsPriceRequests(input: Omit<FundsInput, 'prices'>, target: FundsTarget): PriceRequest[] {
  const seen = new Map<string, PriceRequest>();
  traceFunds({ ...input, prices: { get: (asset, timestamp) => void seen.set(`${asset}|${timestamp}`, { asset, timestamp }) } }, target);
  return [...seen.values()];
}

/**
 * What a group of transactions used, per asset — without pieces it brought in itself, except coins that only
 * came back from a token in it (a pool exit exchanges a part of them at once).
 */
function inputsOf(idx: FundsIndex, groupId: string): Map<AssetSymbol, Segment[]> {
  const ids = idx.group.get(groupId) ?? [groupId];
  const own = new Set(ids);
  const out = new Map<AssetSymbol, Segment[]>();
  for (const id of ids) {
    for (const [a, segs] of idx.used.get(id) ?? []) {
      const list = segs.filter((s) => !own.has(s.piece.txId) || s.piece.kind === 'missing' || s.piece.kind === 'borrowed' || s.piece.kind === 'paid' || isConverted(idx, s.piece));
      if (list.length > 0) out.set(a, [...(out.get(a) ?? []), ...list]);
    }
  }
  return out;
}

/** Remaining parts of the lots of an asset (in one wallet, or all with a pooled cost basis), in queue order. */
function openLots(idx: FundsIndex, wallet: WalletId | undefined, asset: AssetSymbol): Segment[] {
  const out: Segment[] = [];
  for (const lot of idx.lots.values()) {
    if (lot.asset !== asset || (wallet !== undefined && lot.wallet !== wallet)) continue;
    const left = dec(lot.remainingAmount);
    if (left.lessThanOrEqualTo(0)) continue;
    const piece = idx.lotPieces.get(lot.id)!;
    out.push({ piece, from: piece.amount.minus(left), to: piece.amount });
  }
  return out.sort((a, b) => a.piece.order[0] - b.piece.order[0] || a.piece.order[1] - b.piece.order[1]);
}

function isConverted(idx: FundsIndex, piece: Piece): boolean {
  const parent = piece.lot?.movedFrom ? idx.lots.get(piece.lot.movedFrom) : undefined;
  return parent !== undefined && parent.asset !== piece.asset;
}

/** What the data say about where money of a kind came from. */
const KNOWN: Record<FundsOriginKind, FundsKnown> = {
  'bank-deposit': 'origin',
  pay: 'origin',
  income: 'origin',
  airdrop: 'origin',
  'hard-fork': 'origin',
  derivative: 'origin',
  prediction: 'origin',
  loan: 'origin',
  margin: 'origin',
  gift: 'arrival',
  'crypto-deposit': 'arrival',
  other: 'arrival',
  missing: 'nothing',
};

function originOfLot(origin: string): FundsOriginKind {
  switch (origin) {
    case 'income':
      return 'income';
    case 'pay':
      return 'pay';
    case 'airdrop':
      return 'airdrop';
    case 'hard-fork':
      return 'hard-fork';
    case 'gift':
      return 'gift';
    case 'deposit-unknown':
    case 'non-taxable-in':
      return 'crypto-deposit';
    case 'derivative':
      return 'derivative';
    case 'prediction':
      return 'prediction';
    case 'loan':
      return 'loan';
    case 'missing-history':
      return 'missing';
    default:
      return 'other';
  }
}

function sumValues(m: Map<AssetSymbol, Acc>): Decimal {
  let total = ZERO;
  for (const a of m.values()) total = total.plus(a.value);
  return total;
}

/**
 * Level of every node: the start is 1, every other node one below the lowest of what it paid for — so money
 * always flows upwards, and what came first is at the bottom. (A bank deposit that paid for a purchase long
 * ago and whose last euros go straight into the outflow is below that purchase.)
 */
export function levelsOf(start: string, edges: readonly Pick<FundsEdge, 'from' | 'to'>[]): Map<string, number> {
  const feeders = new Map<string, string[]>();
  const open = new Map<string, number>(); // consumers without a final level yet
  for (const e of edges) {
    pushTo(feeders, e.to, e.from);
    open.set(e.from, (open.get(e.from) ?? 0) + 1);
  }
  const level = new Map<string, number>([[start, 1]]);
  const done = new Set<string>();
  const ready = [start];
  while (ready.length > 0) {
    const id = ready.pop()!;
    done.add(id);
    for (const f of feeders.get(id) ?? []) {
      if (done.has(f)) continue;
      level.set(f, Math.max(level.get(f) ?? 0, level.get(id)! + 1));
      open.set(f, open.get(f)! - 1);
      if (open.get(f) === 0) ready.push(f);
    }
    // a circle (two trades of one moment that paid each other): break it at the highest node
    if (ready.length === 0) {
      const rest = [...level].filter(([n]) => !done.has(n)).sort(([, a], [, b]) => a - b)[0];
      if (rest) ready.push(rest[0]);
    }
  }
  return level;
}
