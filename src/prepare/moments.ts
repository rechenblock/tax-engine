import { ZERO, dec, pushTo, type AssetAmount, type AssetSymbol, type Decimal, type Transaction, type WalletId } from '../model/index.js';
import type { EngineEvent } from './events.js';
import { carriesFees } from './transfers.js';

/** What is in the wallets at the moment an event is taken. */
export interface Stock {
  /** Are coins of this asset followed at all (euros are not)? */
  tracked(asset: AssetSymbol): boolean;
  /** The queue the coins of a wallet leave from: its own, or one for all wallets. */
  queue(wallet: WalletId, asset: AssetSymbol): string;
  /** Is at least this much there? */
  holds(wallet: WalletId, asset: AssetSymbol, amount: Decimal): boolean;
  /** Sells what it lacks on purpose: the exchange lends it. */
  borrows(tx: Transaction): boolean;
}

interface Coins {
  wallet: WalletId;
  asset: AssetSymbol;
  amount: Decimal;
}

/**
 * Takes the events one after the other. Data give a moment, a second or only a minute, but no order within it, so what is
 * recorded at one moment can stand in an order that never was: moved before it was bought. An event that lacks coins which
 * another one of the same moment brings waits for that one. Everything else keeps its place, also what lacks coins that do not
 * come at that moment: they are missing. When each waits for another, the first of them goes.
 *
 * Returns the transactions of the moments whose order changed, in the order taken, and those that waited.
 */
export function takeInOrder(events: readonly EngineEvent[], stock: Stock, take: (event: EngineEvent) => void): { reordered: string[]; waited: Set<string> } {
  const reordered: string[] = [];
  const waited = new Set<string>();
  for (let from = 0; from < events.length; ) {
    let to = from + 1;
    while (to < events.length && events[to]!.timestamp === events[from]!.timestamp) to++;
    if (to === from + 1) take(events[from]!);
    else {
      const moment = events.slice(from, to);
      const order = takeMoment(moment, stock, take);
      let furthest = -1;
      const late = order.filter((place) => {
        const passed = place < furthest;
        furthest = Math.max(furthest, place);
        return passed;
      });
      // an arrival recorded at another moment has its place there
      if (late.length > 0) reordered.push(...order.flatMap((place) => rowsOf(moment[place]!).filter((t) => t.timestamp === moment[place]!.timestamp).map((t) => t.id)));
      for (const place of late) for (const { id } of rowsOf(moment[place]!)) waited.add(id);
    }
    from = to;
  }
  return { reordered, waited };
}

/** The events of one moment; returns their places in the order taken. */
function takeMoment(events: readonly EngineEvent[], stock: Stock, take: (event: EngineEvent) => void): number[] {
  const brings = events.map((e) => new Set(arriving(e).filter((c) => stock.tracked(c.asset)).map((c) => stock.queue(c.wallet, c.asset))));
  /** How many of the events not taken yet bring coins into a queue. */
  const coming = new Map<string, number>();
  for (const queues of brings) for (const q of queues) coming.set(q, (coming.get(q) ?? 0) + 1);
  /** Events by the queue they wait for. */
  const waiting = new Map<string, number[]>();
  /** Events whose coins came meanwhile, by place. */
  let ready: number[] = [];
  const order: number[] = [];

  const lacking = (place: number): string | undefined =>
    leaving(events[place]!, stock).find(({ wallet, asset, amount }) => {
      const q = stock.queue(wallet, asset);
      const others = (coming.get(q) ?? 0) - (brings[place]!.has(q) ? 1 : 0);
      return others > 0 && !stock.holds(wallet, asset, amount);
    })?.queue;
  const go = (place: number) => {
    take(events[place]!);
    order.push(place);
    for (const q of brings[place]!) {
      coming.set(q, coming.get(q)! - 1);
      ready.push(...(waiting.get(q) ?? []));
      waiting.delete(q);
    }
    ready.sort((a, b) => a - b);
  };
  const tryTo = (place: number) => {
    const q = lacking(place);
    if (q === undefined) go(place);
    else pushTo(waiting, q, place);
  };

  let next = 0;
  while (order.length < events.length) {
    if (ready.length > 0) {
      const [first, ...others] = ready;
      ready = others;
      tryTo(first!);
    } else if (next < events.length) tryTo(next++);
    else {
      const [q, places] = [...waiting].reduce((a, b) => (Math.min(...b[1]) < Math.min(...a[1]) ? b : a));
      const first = Math.min(...places);
      waiting.set(q, places.filter((p) => p !== first));
      go(first);
    }
  }
  return order;
}

function rowsOf(e: EngineEvent): Transaction[] {
  switch (e.type) {
    case 'tx':
      return [e.tx];
    case 'linked-trade':
      return [e.outgoingTx, e.incomingTx];
    case 'transfer':
      return [e.withdrawal, e.deposit];
    case 'departure':
      return [e.withdrawal];
    case 'arrival':
      return [e.deposit];
  }
}

const side = (wallet: WalletId, amount: AssetAmount | undefined): Coins[] => (amount ? [{ wallet, asset: amount.asset, amount: dec(amount.amount) }] : []);

/** Coins an event brings into a wallet. */
function arriving(e: EngineEvent): Coins[] {
  if (e.type === 'departure') return [];
  if (e.type === 'transfer' || e.type === 'arrival') return [{ wallet: e.deposit.wallet, asset: e.match.asset, amount: dec(e.match.received) }];
  const tx = e.type === 'tx' ? e.tx : e.incomingTx;
  return tx.label === 'unsupported' ? [] : side(tx.wallet, tx.incoming);
}

/** Coins that have to be there when an event is taken, by queue: what it gives, and its fee as far as what it brings does not pay for it. */
function leaving(e: EngineEvent, stock: Stock): (Coins & { queue: string })[] {
  if (e.type === 'tx' && (e.tx.label === 'unsupported' || stock.borrows(e.tx))) return [];
  const given = givenBy(e);
  const rows = 'match' in e ? rowsOf(e).filter((t) => carriesFees(e.match)[t === e.withdrawal ? 'withdrawal' : 'deposit']) : rowsOf(e);
  const arrived = arriving(e);
  const fees = rows.flatMap((t) => side(t.wallet, t.fee)).map((fee) => {
    const covered = arrived.filter((c) => c.wallet === fee.wallet && c.asset === fee.asset).reduce((sum, c) => sum.plus(c.amount), ZERO);
    return { ...fee, amount: fee.amount.minus(covered) };
  });
  const needs = new Map<string, Coins & { queue: string }>();
  for (const c of [...given, ...fees]) {
    if (!stock.tracked(c.asset) || !c.amount.greaterThan(0)) continue;
    const queue = stock.queue(c.wallet, c.asset);
    needs.set(queue, { ...c, queue, amount: c.amount.plus(needs.get(queue)?.amount ?? ZERO) });
  }
  return [...needs.values()];
}

/** What an event takes out of a wallet, fees apart. */
function givenBy(e: EngineEvent): Coins[] {
  switch (e.type) {
    case 'tx':
      return side(e.tx.wallet, e.tx.outgoing);
    case 'linked-trade':
      return side(e.outgoingTx.wallet, e.outgoingTx.outgoing);
    case 'transfer':
    case 'departure':
      return [{ wallet: e.withdrawal.wallet, asset: e.match.asset, amount: dec(e.match.sent) }];
    case 'arrival':
      return [];
  }
}
