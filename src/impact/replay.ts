import { Decimal, ZERO, min, pushTo, type AssetSymbol, type LocalDate, type WalletId } from '../model/index.js';
import type { CostBasisScope, Disposal, LotHistory, LotOrigin, TaxPot } from '../types.js';

/**
 * What the sales of a coin would give if a question about it had another answer.
 *
 * Another purchase date puts coins at another place in their wallet's queue, so every later sale there takes other units: a gift
 * the giver had bought long ago leaves before the coins somebody bought themselves. The sale of the coins asked about does not
 * show that. So the lots of this one coin are run through its wallets a second time, with the other answer, and compared with the
 * same run without it. Only the order "oldest first", sales and moves between wallets are followed here. A transfer that lacked
 * coins of its own takes no more of them: that is another question. A run costs a pass over the coin's movements and is made only
 * where the coins asked about show no effect themselves.
 */

/** Units with the purchase behind them. */
export interface Bought {
  amount: Decimal;
  costEur: Decimal;
  acquiredAt: number;
  acquiredDate: LocalDate;
  origin: LotOrigin;
  /** The question is about these units: what they cost is not known. */
  asked?: true;
}

/** Another answer, as changes to what the data say. */
export interface OtherAnswer {
  /** Coins that came into a wallet, too, or in place of what a transaction brought (`instead`). */
  coins: readonly (Bought & { wallet: WalletId; since: number; instead?: string })[];
  /** The two ends of a transfer are none: what left is gone, and what arrived is among `coins`. */
  apart?: { withdrawalId: string; depositId: string } & Departure;
  /** A transaction that takes none of these coins: it gave back what was borrowed. */
  stays?: string;
  /** So much more leaves with a transaction: the coins it lacked are there. `to`: where they arrive. */
  more?: { txId: string; to?: { wallet: WalletId; since: number; txId: string } } & Departure;
}

/** Coins that leave a wallet. The lots know nothing of it where the wallet had none, or where all wallets are one pool. */
interface Departure {
  wallet: WalletId;
  at: number;
  amount: Decimal;
}

/** What a sale adds to the result, and how much of it are units whose cost is not known. */
export interface SaleResult {
  pots: ReadonlyMap<TaxPot, Decimal>;
  /** Proceeds of the units asked about. */
  askedEur: Decimal;
  /** Proceeds of the units that count for the tax. */
  taxedEur: Decimal;
}

const NOTHING: SaleResult = { pots: new Map(), askedEur: ZERO, taxedEur: ZERO };

type Rate = (units: Bought, sale: Disposal) => TaxPot | undefined;

interface Arrival {
  at: number;
  queue: string;
  /** The transaction that brought them. */
  txId: string;
  units: Bought;
}
interface Leaving {
  at: number;
  queue: string;
  txId: string;
  amount: Decimal;
  sale?: Disposal;
  /** Where they go on, and since when they are there. */
  to?: { queue: string; since: number; txId: string };
}
interface Movements {
  arrivals: Arrival[];
  leaving: Leaving[];
}

export class Replay {
  private readonly movements = new Map<AssetSymbol, Movements>();
  private readonly asItIs = new Map<AssetSymbol, Map<Disposal, SaleResult>>();
  private readonly lotsOf = new Map<AssetSymbol, LotHistory[]>();
  private readonly salesOf = new Map<AssetSymbol, Disposal[]>();

  constructor(
    lots: readonly LotHistory[],
    disposals: readonly Disposal[],
    private readonly scope: CostBasisScope,
    private readonly potOf: Rate,
  ) {
    for (const lot of lots) pushTo(this.lotsOf, lot.asset, lot);
    for (const sale of disposals) if (!sale.matches.some((m) => m.short)) pushTo(this.salesOf, sale.asset, sale);
  }

  /** The sales the other answer changes: what they give now, and then. */
  changed(asset: AssetSymbol, answer: OtherAnswer): { sale: Disposal; now: SaleResult; then: SaleResult }[] {
    const now = this.resultNow(asset);
    const then = this.run(asset, answer);
    return [...then].flatMap(([sale, result]) => {
      const before = now.get(sale)!;
      const pots = new Set([...before.pots.keys(), ...result.pots.keys()]);
      const same = result.askedEur.isZero() && [...pots].every((p) => (before.pots.get(p) ?? ZERO).equals(result.pots.get(p) ?? ZERO));
      return same ? [] : [{ sale, now: before, then: result }];
    });
  }

  private resultNow(asset: AssetSymbol): Map<Disposal, SaleResult> {
    const known = this.asItIs.get(asset);
    if (known) return known;
    const result = this.run(asset);
    this.asItIs.set(asset, result);
    return result;
  }

  private queue(wallet: WalletId): string {
    return this.scope === 'per-wallet' ? wallet : '*';
  }

  /** Every movement of a coin, as the lots and the sales tell it. */
  private movementsOf(asset: AssetSymbol): Movements {
    const known = this.movements.get(asset);
    if (known) return known;
    const lots = this.lotsOf.get(asset) ?? [];
    const byId = new Map(lots.map((l) => [l.id, l]));
    const arrivals: Arrival[] = [];
    const leaving: Leaving[] = [];
    const sold = new Set<string>();
    for (const sale of this.salesOf.get(asset) ?? []) {
      leaving.push({ at: sale.timestamp, queue: this.queue(sale.wallet), txId: sale.txId, amount: new Decimal(sale.amount), sale });
      for (const m of sale.matches) sold.add(`${sale.txId}|${m.lotId}`);
    }
    const together = new Map<string, Leaving>();
    for (const lot of lots) {
      if (!lot.movedFrom || !byId.has(lot.movedFrom)) {
        const { acquiredAt, acquiredDate, origin } = lot;
        arrivals.push({ at: lot.since, queue: this.queue(lot.wallet), txId: lot.sinceTxId, units: { amount: new Decimal(lot.amount), costEur: new Decimal(lot.costEur), acquiredAt, acquiredDate, origin } });
      }
      for (const out of lot.outflows) {
        const next = out.movedTo === undefined ? undefined : byId.get(out.movedTo);
        if (!next && sold.has(`${out.txId}|${lot.id}`)) continue;
        const to = next && { queue: this.queue(next.wallet), since: next.since, txId: next.sinceTxId };
        const key = [out.txId, lot.wallet, to?.queue, to?.txId].join('\u0000');
        const one = together.get(key);
        if (one) one.amount = one.amount.plus(out.amount);
        else {
          const made: Leaving = { at: out.timestamp, queue: this.queue(lot.wallet), txId: out.txId, amount: new Decimal(out.amount), ...(to ? { to } : {}) };
          together.set(key, made);
          leaving.push(made);
        }
      }
    }
    const result = { arrivals: arrivals.sort((a, b) => a.at - b.at), leaving: leaving.sort(inTurn) };
    this.movements.set(asset, result);
    return result;
  }

  private run(asset: AssetSymbol, answer: OtherAnswer = { coins: [] }): Map<Disposal, SaleResult> {
    const { arrivals, leaving: known } = this.movementsOf(asset);
    const { more } = answer;
    const missing = this.notInTheLots(known, answer);
    const leaving = missing ? [...known, missing].sort(inTurn) : known;
    const instead = new Set(answer.coins.flatMap((c) => c.instead ?? []));
    const extra = answer.coins.map((c): Arrival => ({ at: c.since, queue: this.queue(c.wallet), txId: c.instead ?? '', units: c }));
    // what is on its way comes in between what is there from the start: both in order of time
    const coming = extra.length === 0 ? arrivals : [...arrivals.filter((a) => !instead.has(a.txId)), ...extra].sort((a, b) => a.at - b.at);
    const underway: Arrival[] = [];
    const queues = new Map<string, Bought[]>();
    const results = new Map<Disposal, SaleResult>();
    let next = 0;
    for (const event of leaving) {
      while (next < coming.length && coming[next]!.at <= event.at) {
        const a = coming[next++]!;
        putIn(queues, a.queue, a.units);
      }
      for (let i = 0; i < underway.length; ) {
        if (underway[i]!.at > event.at) i++;
        else {
          const [a] = underway.splice(i, 1);
          putIn(queues, a!.queue, a!.units);
        }
      }
      if (event.txId === answer.stays && event.sale) {
        results.set(event.sale, NOTHING);
        continue;
      }
      const amount = more?.txId === event.txId && !event.sale && event !== missing ? event.amount.plus(more.amount) : event.amount;
      const taken = takeFirst(queues.get(event.queue), amount);
      if (event.sale) results.set(event.sale, this.resultOf(event.sale, taken));
      else if (event.to && !(answer.apart?.withdrawalId === event.txId && answer.apart.depositId === event.to.txId)) {
        for (const units of taken) underway.push({ at: event.to.since, queue: event.to.queue, txId: event.to.txId, units });
      }
    }
    return results;
  }

  /** The other answer lets coins leave that no lot tells of. Between wallets of one pool nothing moves. */
  private notInTheLots(known: readonly Leaving[], { apart, more }: OtherAnswer): Leaving | undefined {
    const pool = this.scope !== 'per-wallet';
    if (apart) return pool ? { at: apart.at, queue: this.queue(apart.wallet), txId: apart.withdrawalId, amount: apart.amount } : undefined;
    if (!more || (pool && more.to) || known.some((e) => e.txId === more.txId && e.sale?.kind !== 'fee')) return undefined;
    const to = more.to && { queue: this.queue(more.to.wallet), since: more.to.since, txId: more.to.txId };
    return { at: more.at, queue: this.queue(more.wallet), txId: more.txId, amount: more.amount, ...(to ? { to } : {}) };
  }

  private resultOf(sale: Disposal, taken: Bought[]): SaleResult {
    const amount = new Decimal(sale.amount);
    const pots = new Map<TaxPot, Decimal>();
    if (sale.outsideLiability || amount.isZero()) return NOTHING;
    const each = new Decimal(sale.proceedsEur).minus(sale.feesEur).dividedBy(amount);
    const missing = taken.reduce((left, u) => left.minus(u.amount), amount);
    if (missing.greaterThan(0)) taken.push({ amount: missing, costEur: ZERO, acquiredAt: sale.timestamp, acquiredDate: sale.date, origin: 'missing-history' });
    let [askedEur, taxedEur] = [ZERO, ZERO];
    for (const units of taken) {
      const proceeds = each.times(units.amount);
      if (units.asked) askedEur = askedEur.plus(proceeds);
      const pot = this.potOf(units, sale);
      if (!pot) continue;
      taxedEur = taxedEur.plus(proceeds);
      pots.set(pot, (pots.get(pot) ?? ZERO).plus(proceeds).minus(units.costEur));
    }
    return { pots, askedEur, taxedEur };
  }
}

/** Of one moment: a fee is paid from what the sale or the transfer it belongs to has left (`Transfers.move`, `Trades`). */
const inTurn = (a: Leaving, b: Leaving): number => a.at - b.at || feeLast(a) - feeLast(b);
const feeLast = (l: Leaving): number => (l.sale?.kind === 'fee' ? 1 : 0);

/** The oldest purchase stands first. */
function putIn(queues: Map<string, Bought[]>, key: string, units: Bought): void {
  const queue = queues.get(key);
  if (!queue) {
    queues.set(key, [units]);
    return;
  }
  let i = queue.length;
  while (i > 0 && queue[i - 1]!.acquiredAt > units.acquiredAt) i--;
  queue.splice(i, 0, units);
}

/** Takes units off the front of a queue, as many as there are. */
function takeFirst(queue: Bought[] | undefined, amount: Decimal): Bought[] {
  const taken: Bought[] = [];
  let open = amount;
  while (queue && open.greaterThan(0) && queue.length > 0) {
    const first = queue[0]!;
    const part = min(open, first.amount);
    open = open.minus(part);
    if (part.equals(first.amount)) {
      taken.push(first);
      queue.shift();
      continue;
    }
    const costEur = first.costEur.times(part).dividedBy(first.amount);
    taken.push({ ...first, amount: part, costEur });
    queue[0] = { ...first, amount: first.amount.minus(part), costEur: first.costEur.minus(costEur) };
  }
  return taken;
}
