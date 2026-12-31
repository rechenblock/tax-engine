import { Decimal, ZERO, berlinDateOf, min, protocolWallet, type AssetAmount, type AssetSymbol, type Transaction, type WalletId, pushTo } from '../model/index.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { LotSlice } from '../lots/lot-book.js';
import type { LedgerMovement } from '../prepare/ledger.js';
import { onlyRounding } from '../prepare/transfers.js';
import type { NeutralEvent, ProtocolDeposit } from '../types.js';
import { isPriced, type Valuation } from '../valuation/valuate.js';
import { exchangeInPool, isDust, sumOf } from './pool-exchange.js';
import { amt, rowOf, type EngineRun } from './run.js';
import { askAboutShortfall, heldLess } from './shortfall.js';

/** What is worth less (euros) raises no question: a surplus, the yield of another deposit, coins that stayed behind. */
const ASKED_FROM_EUR = 10;

/** Coins put into a place at one moment, and what is left of them. */
interface OpenDeposit {
  /** {@link Protocols.rowKey} */
  moment: string;
  timestamp: number;
  left: Decimal;
}

/** What the user or the data call the protocol; a single address on the other side is the contract itself. */
export function protocolNamed(tx: Transaction, said?: string): string | undefined {
  const name = said ?? tx.protocol ?? (tx.counterparties?.length === 1 ? tx.counterparties[0] : undefined);
  return name?.trim() || undefined;
}

/** The last thing that happened to a coin of a place was a return. */
interface LastReturn {
  tx: Transaction;
  place: WalletId;
  event: NeutralEvent;
}

interface Row {
  tx: Transaction;
  place: WalletId;
}

/**
 * Coins locked in a protocol that gives no token for them (staking, lending, collateral, pools
 * with positions). They move to a place of their own, "<wallet> · DeFi: <protocol>" (without the
 * name where the data do not give it), with date and cost, and come back from there. More coming
 * back than went in is the protocol's yield; a pool that keeps some of one coin and gives more of
 * another has exchanged them (see pool-exchange.ts).
 */
export class Protocols {
  /** Units in each protocol place (the lots of a pooled cost basis do not know places). */
  private readonly held = new Map<string, Decimal>();
  /** The most each place held since it was last empty: what a yield is measured by. */
  private readonly most = new Map<string, Decimal>();
  /** The deposits each place still holds, the oldest first. */
  private readonly open = new Map<string, OpenDeposit[]>();
  private readonly lastReturn = new Map<string, LastReturn>();
  /** Everything put in at one moment, by {@link rowKey}. */
  private readonly putIn = new Map<string, string[]>();
  /** The places of each wallet, in the order they were first used, and their names by wallet and protocol. */
  private readonly places = new Map<WalletId, WalletId[]>();
  private readonly names = new Map<string, WalletId>();
  /** Places without a name whose deposits of a coin were asked about, or are one protocol as the user says. */
  private readonly settled = new Set<string>();
  private readonly done = new Set<string>();
  /** Movements in and out of the protocol places, for the ledger. */
  readonly movements: LedgerMovement[] = [];

  constructor(
    private readonly run: EngineRun,
    /** Withdrawals from protocols by {@link rowKey}: rows of the same moment belong together. */
    private readonly withdrawals: ReadonlyMap<string, Transaction[]>,
    /** Names of the user's own wallets: none of them is a protocol place. */
    private readonly wallets: ReadonlySet<WalletId> = new Set(),
    /** The user's word for the protocol of a transaction (`UserOverrides.protocols`). */
    private readonly said: (txId: string) => string | undefined = () => undefined,
  ) {}

  static rowKey(tx: Transaction): string {
    return `${tx.wallet}\u0000${tx.timestamp}`;
  }

  private key(place: WalletId, asset: AssetSymbol): string {
    return `${place}\u0000${asset}`;
  }

  /* Places ------------------------------------------------------------------ */

  private protocolOf(tx: Transaction): string | undefined {
    return protocolNamed(tx, this.said(tx.id));
  }

  private placeOf(wallet: WalletId, protocol?: string): WalletId {
    const id = `${wallet}\u0000${protocol?.toLowerCase() ?? ''}`;
    const known = this.names.get(id);
    if (known !== undefined) return known;
    const taken = new Set(this.names.values());
    let no = 1;
    let name = protocolWallet(wallet, protocol);
    while (this.wallets.has(name) || taken.has(name)) name = protocolWallet(wallet, protocol, ++no);
    this.names.set(id, name);
    return name;
  }

  /** Does the place still hold these coins? What is left by rounding is no deposit. */
  private isOpen(key: string): boolean {
    const held = this.held.get(key) ?? ZERO;
    return held.greaterThan(0) && !isDust(held, this.most.get(key) ?? ZERO);
  }

  /**
   * Where returned coins come from: the protocol the row names, then the place of deposits without a name, then any other
   * that holds some (the same protocol may be called through another contract).
   */
  private sourceOf(tx: Transaction): WalletId | undefined {
    const asset = tx.incoming!.asset;
    const first = [this.placeOf(tx.wallet, this.protocolOf(tx)), this.placeOf(tx.wallet)];
    return [...first, ...(this.places.get(tx.wallet) ?? [])].find((p) => this.isOpen(this.key(p, asset)));
  }

  private change(txId: string, place: WalletId, asset: AssetSymbol, change: Decimal, deposit?: Transaction): void {
    const k = this.key(place, asset);
    const wasOpen = this.isOpen(k);
    const now = (this.held.get(k) ?? ZERO).plus(change);
    if (change.greaterThan(0)) this.most.set(k, wasOpen ? Decimal.max(this.most.get(k)!, now) : now);
    this.held.set(k, now);
    this.lastReturn.delete(k);
    this.movements.push({ txId, wallet: place, asset, change });

    const open = wasOpen ? (this.open.get(k) ?? []) : [];
    if (deposit) open.push({ moment: Protocols.rowKey(deposit), timestamp: deposit.timestamp, left: change });
    else {
      // the deposit of just this amount, else the oldest ones
      let gone = change.negated();
      const same = open.find((o) => isDust(o.left.minus(gone), gone));
      for (const o of same ? [same] : open) {
        const part = min(o.left, gone);
        o.left = o.left.minus(part);
        gone = gone.minus(part);
      }
    }
    this.open.set(k, open.filter((o) => o.left.greaterThan(0)));
  }

  /* In ---------------------------------------------------------------------- */

  deposit(tx: Transaction): void {
    const { run } = this;
    const out = tx.outgoing!;
    const place = this.placeOf(tx.wallet, this.protocolOf(tx));
    const places = this.places.get(tx.wallet) ?? [];
    if (!places.includes(place)) this.places.set(tx.wallet, [...places, place]);
    const moment = Protocols.rowKey(tx);
    pushTo(this.putIn, moment, tx.id);
    const moved = run.lots.move(tx.wallet, place, out.asset, new Decimal(out.amount));
    this.change(tx.id, place, out.asset, new Decimal(out.amount), tx);
    run.neutralEvent({
      kind: 'defi-deposit',
      txIds: [tx.id],
      timestamp: tx.timestamp,
      wallet: tx.wallet,
      toWallet: place,
      amount: out,
      explanation: [
        step('fact', 'protocol.deposit', { amount: out, wallet: tx.wallet, place }),
        ...this.namedByHand(tx),
        step('rule', 'protocol.rule', {}, run.m.protocol),
        ...this.shortfall(tx, out.asset, moved.shortfall, tx.wallet),
      ],
      slices: moved.slices,
    });
    if (tx.fee) run.feePaid({ ...rowOf(tx), fee: tx.fee, paidFor: 'network' });
  }

  private namedByHand(tx: Transaction): ExplanationStep[] {
    const protocol = this.said(tx.id);
    return protocol ? [step('fact', 'protocol.named', { protocol })] : [];
  }

  private shortfall(tx: Transaction, asset: AssetSymbol, missing: Decimal, wallet: WalletId): ExplanationStep[] {
    if (!missing.greaterThan(0)) return [];
    const { run } = this;
    const amount = amt(asset, missing);
    if (onlyRounding(missing)) return [heldLess(run, wallet, amount)];
    askAboutShortfall(run, [tx.id], wallet, amount, tx.timestamp);
    return [step('warning', 'transfer.shortfall', { amount, wallet }, run.m.missingHistory)];
  }

  /* Back -------------------------------------------------------------------- */

  /** Coins come back; `unknown` handles coins the protocol does not hold according to the data: never got, or gave back already. */
  withdrawal(tx: Transaction, regime: 'capital' | undefined, unknown: (tx: Transaction) => void): void {
    if (this.done.has(tx.id)) return;
    const { run } = this;
    const txs = this.withdrawals.get(Protocols.rowKey(tx)) ?? [tx];
    // as it was before these rows: the deposit and its interest may come back in two of them
    const from = new Map(txs.map((t) => [t.id, this.sourceOf(t)]));
    const known: Row[] = txs.flatMap((t) => (from.get(t.id) ? [{ tx: t, place: from.get(t.id)! }] : []));
    const before = new Map(known.map((r) => this.key(r.place, r.tx.incoming!.asset)).map((k) => [k, (this.open.get(k) ?? []).map((o) => ({ ...o }))]));
    const asked = this.askWhichDeposit(tx, known);
    const surplus: { tx: Transaction; place: WalletId; amount: AssetAmount }[] = [];
    for (const row of txs) {
      this.done.add(row.id);
      run.lots.setContext({ txId: row.id, timestamp: row.timestamp });
      const place = from.get(row.id);
      if (!place) {
        unknown(row);
        continue;
      }
      const more = this.bringBack(row, place).toDecimalPlaces(18);
      if (!isDust(more, new Decimal(row.incoming!.amount))) surplus.push({ tx: row, place, amount: amt(row.incoming!.asset, more) });
      if (row.fee) run.feePaid({ ...rowOf(row), fee: row.fee, paidFor: 'network', ...(surplus.at(-1)?.tx === row ? { valueIsOf: 'coins' } : {}) });
    }
    for (const place of new Set(known.map((r) => r.place))) {
      const rows = known.filter((r) => r.place === place);
      const more = surplus.filter((s) => s.place === place);
      if (more.length > 0) this.settle(tx, place, rows, more, regime, before, asked);
      this.leaveBehind(rows);
    }
  }

  /** More came back of some coin: a pool that kept some of another one exchanged them, else it is the yield. */
  private settle(
    tx: Transaction,
    place: WalletId,
    rows: Row[],
    surplus: { tx: Transaction; amount: AssetAmount }[],
    regime: 'capital' | undefined,
    before: ReadonlyMap<string, OpenDeposit[]>,
    asked: boolean,
  ): void {
    const { run } = this;
    const kept = [...new Set(rows.map((r) => r.tx.incoming!.asset))]
      .map((asset) => amt(asset, this.held.get(this.key(place, asset)) ?? ZERO))
      .filter((a) => new Decimal(a.amount).greaterThan(0));
    if (kept.length > 0) {
      if (!asked) this.askWhichPool(rows, surplus, kept, before);
      exchangeInPool(run, {
        missing: kept.map((amount) => ({ amount, wallet: place })),
        surplus: surplus.map((s) => ({ amount: s.amount, txId: s.tx.id, of: s.tx.incoming! })),
        txId: surplus[0]!.tx.id,
        timestamp: tx.timestamp,
        wallet: tx.wallet,
        assumed: true,
      });
      for (const k of kept) this.change(tx.id, place, k.asset, new Decimal(k.amount).negated());
      return;
    }
    const valued = surplus.map((s) => ({ ...s, valuation: run.manual(s.tx.id, s.amount, s.tx.incoming!) ?? run.value(s.amount, tx.timestamp, s.tx.id, [{ kind: 'income' }]) }));
    for (const s of valued) {
      const sameCoin = valued.filter((v) => v.amount.asset === s.amount.asset);
      const confirmed = sameCoin.some((v) => run.confirmed(v.tx.id, 'protocol-surplus'));
      run.earn({
        txId: s.tx.id,
        timestamp: tx.timestamp,
        wallet: tx.wallet,
        amount: s.amount,
        category: 'defi',
        regime,
        fact: step('fact', 'protocol.surplus', { amount: s.amount, place }),
        more: confirmed ? [step('fact', 'issue.confirmed', { what: 'protocol-surplus' })] : [],
        rule: run.m.protocolIncome,
        valuation: s.valuation,
      });
      if (sameCoin[0] === s && !confirmed) this.askAbout(sameCoin, place);
    }
  }

  /** More came on top than had ever been there: hardly a yield, probably a deposit that is not in the data. Counted as income, and asked. */
  private askAbout(surplus: { tx: Transaction; amount: AssetAmount; valuation: Valuation }[], place: WalletId): void {
    const { run } = this;
    const { tx } = surplus[0]!;
    const amount = sumOf(surplus.map((s) => s.amount));
    const value = surplus.reduce((sum, s) => sum.plus(s.valuation.eur), ZERO);
    const most = this.most.get(this.key(place, amount.asset)) ?? ZERO;
    if (!new Decimal(amount.amount).greaterThan(most) || value.lessThan(ASKED_FROM_EUR)) return;
    run.issue('protocol-surplus', 'warning', surplus.map((s) => s.tx.id), tx.timestamp, [
      step('warning', 'issue.protocolSurplus', { amount, most: amt(amount.asset, most), place, value: value.toString() }, run.m.protocolIncome),
      step('assumption', 'issue.assumedProtocolYield', {}, run.m.protocolIncome),
      step('advice', 'advice.protocolSurplus', {}),
    ], { wallet: tx.wallet, asset: amount.asset, amount: amount.amount });
  }

  /** Moves back what the place holds; returns what came on top. */
  private bringBack(tx: Transaction, place: WalletId): Decimal {
    const inn = tx.incoming!;
    const nameless = this.placeOf(tx.wallet);
    let more = this.moveBack(tx, place, new Decimal(inn.amount));
    // far more than this protocol ever held: deposits whose protocol is not known may have been there too
    if (place !== nameless && more.greaterThan(this.most.get(this.key(place, inn.asset)) ?? ZERO) && this.isOpen(this.key(nameless, inn.asset))) more = this.moveBack(tx, nameless, more);
    return more;
  }

  private moveBack(tx: Transaction, place: WalletId, amount: Decimal): Decimal {
    const { run } = this;
    const { asset } = tx.incoming!;
    const k = this.key(place, asset);
    const back = min(amount, this.held.get(k) ?? ZERO);
    if (!back.greaterThan(0)) return amount;
    const moved = run.lots.move(place, tx.wallet, asset, back);
    this.change(tx.id, place, asset, back.negated());
    const named = this.protocolOf(tx) ?? null;
    const event = run.neutralEvent({
      kind: 'defi-withdrawal',
      txIds: [tx.id],
      timestamp: tx.timestamp,
      wallet: place,
      toWallet: tx.wallet,
      amount: amt(asset, back),
      explanation: [
        step('fact', 'protocol.withdrawal', { amount: amt(asset, back), wallet: tx.wallet, place }),
        ...this.namedByHand(tx),
        ...(place === this.placeOf(tx.wallet, named ?? undefined) ? [] : [step('assumption', 'protocol.otherPlace', { named, place })]),
        ...(run.confirmed(tx.id, 'protocol-mix') ? [step('fact', 'issue.confirmed', { what: 'protocol-mix' })] : []),
        step('rule', 'protocol.rule', {}, run.m.protocol),
      ],
      slices: moved.slices,
    });
    this.lastReturn.set(k, { tx, place, event });
    return amount.minus(back);
  }

  /* Several deposits, one place ----------------------------------------------- */

  /**
   * Several deposits of a coin are open and the data do not say in which protocol each is: when what comes back is one of
   * them and a little more, it may be that deposit with its yield — then the yield counts now, not when everything is
   * back. Counted as one protocol, and asked once.
   */
  private askWhichDeposit(tx: Transaction, rows: Row[]): boolean {
    const { run } = this;
    for (const asset of new Set(rows.map((r) => r.tx.incoming!.asset))) {
      const back = rows.filter((r) => r.tx.incoming!.asset === asset && r.place === this.placeOf(tx.wallet));
      const k = this.key(this.placeOf(tx.wallet), asset);
      if (back.length === 0 || !this.unsettled(k, back)) continue;
      const amount = sumOf(back.map((r) => r.tx.incoming!));
      const returned = new Decimal(amount.amount);
      const deposits = momentsOf(this.open.get(k) ?? []);
      const held = this.held.get(k) ?? ZERO;
      if (deposits.length < 2 || !returned.lessThan(held) || isDust(held.minus(returned), held) || deposits.some((o) => isDust(o.left.minus(returned), returned))) continue;
      const meant = deposits.filter((o) => o.left.lessThan(returned) && returned.lessThanOrEqualTo(o.left.times(2)));
      if (meant.length === 0) continue;
      // the yield if it was the deposit nearest to it
      const yielded = meant.map((o) => amt(asset, returned.minus(o.left))).reduce((a, b) => (new Decimal(b.amount).lessThan(a.amount) ? b : a));
      const value = run.market(yielded, tx.timestamp, back[0]!.tx.id);
      if (isPriced(value) && value.eur.lessThan(ASKED_FROM_EUR)) continue;
      this.ask(k, back, amount, meant, [step('warning', 'issue.protocolMix', { amount, place: back[0]!.place, yield: yielded, value: isPriced(value) ? value.eur.toString() : null }, run.m.protocolIncome)], { yieldEur: isPriced(value) ? value.eur : null });
      return true;
    }
    return false;
  }

  /** The same for a pool: what it kept of one coin may belong to another deposit. */
  private askWhichPool(rows: Row[], surplus: { tx: Transaction; amount: AssetAmount }[], kept: AssetAmount[], before: ReadonlyMap<string, OpenDeposit[]>): void {
    const { run } = this;
    const { tx, place } = rows[0]!;
    if (place !== this.placeOf(tx.wallet)) return;
    for (const { asset } of kept) {
      const k = this.key(place, asset);
      const back = rows.filter((r) => r.tx.incoming!.asset === asset);
      const deposits = momentsOf(before.get(k) ?? []);
      if (deposits.length < 2 || !this.unsettled(k, back)) continue;
      const values = surplus.map((s) => run.market(s.amount, tx.timestamp, s.tx.id));
      if (values.every(isPriced) && values.reduce((sum, v) => sum.plus(v.eur), ZERO).lessThan(ASKED_FROM_EUR)) return;
      const amount = sumOf(back.map((r) => r.tx.incoming!));
      this.ask(k, back, amount, deposits, [step('warning', 'issue.protocolMixPool', { amount, place, kept }, run.m.liquidityPool)], { all: rows });
      return;
    }
  }

  /** Not asked yet, and the user has not said that all of it is one protocol. */
  private unsettled(k: string, back: Row[]): boolean {
    if (back.some((r) => this.run.confirmed(r.tx.id, 'protocol-mix'))) this.settled.add(k);
    return !this.settled.has(k);
  }

  private ask(k: string, back: Row[], amount: AssetAmount, deposits: OpenDeposit[], steps: ExplanationStep[], { all = back, ...more }: { all?: Row[]; yieldEur?: Decimal | null } = {}): void {
    this.settled.add(k);
    const { tx } = back[0]!;
    this.run.issue('protocol-mix', 'warning', [...new Set([...back, ...all].map((r) => r.tx.id))], tx.timestamp, [
      ...steps,
      step('assumption', 'issue.assumedOneProtocol', {}),
      step('advice', 'advice.protocolMix', {}),
    ], {
      wallet: tx.wallet,
      asset: amount.asset,
      amount: amount.amount,
      deposits: deposits.map((o): ProtocolDeposit => ({ txIds: [...(this.putIn.get(o.moment) ?? [])], timestamp: o.timestamp, amount: o.left.toString() })),
      ...more,
    });
  }

  /* What stays behind --------------------------------------------------------- */

  /** What the user says will not come back leaves the place with its lots, lost. */
  private leaveBehind(rows: Row[]): void {
    const { run } = this;
    for (const { tx, place } of rows) {
      const { asset } = tx.incoming!;
      const rest = this.held.get(this.key(place, asset)) ?? ZERO;
      if (!rest.greaterThan(0) || !run.confirmed(tx.id, 'protocol-gone')) continue;
      const amount = amt(asset, rest);
      const steps = [step('fact', 'protocol.gone', { amount, place }), step('fact', 'issue.confirmed', { what: 'protocol-gone' })];
      if (run.jurisdiction.treatment({ ...tx, label: 'lost' }, run.settings).kind === 'disposal') {
        run.dispose({ txId: tx.id, timestamp: tx.timestamp, wallet: place, amount, kind: 'lost', proceeds: ZERO, fees: ZERO, steps });
      } else {
        const { slices } = run.lots.consume(place, asset, rest);
        run.neutralEvent({ kind: 'lost', txIds: [tx.id], timestamp: tx.timestamp, wallet: place, amount, explanation: [...steps, step('rule', 'neutral.lost', { amount, wallet: place }, run.m.lost)], slices });
      }
      this.change(tx.id, place, asset, rest.negated());
    }
  }

  /** At the end: most of a deposit came back and nothing after it. The rest counts as still there, and is asked about. */
  finish(): void {
    const { run } = this;
    for (const [k, { tx, place, event }] of this.lastReturn) {
      const { asset } = tx.incoming!;
      const rest = this.held.get(k) ?? ZERO;
      const most = this.most.get(k) ?? ZERO;
      if (!this.isOpen(k) || !rest.times(2).lessThan(most)) continue;
      if (run.confirmed(tx.id, 'protocol-rest')) {
        event.explanation.push(step('fact', 'issue.confirmed', { what: 'protocol-rest' }));
        continue;
      }
      // a pooled cost basis does not know places: the average cost of all units
      const lots = run.lots.lotsOf(place, asset);
      const units = lots.reduce((sum, l) => sum.plus(l.remaining), ZERO);
      const cost = units.isZero() ? ZERO : lots.reduce((sum, l) => sum.plus(l.remainingCost), ZERO).times(rest).dividedBy(units);
      if (cost.lessThan(ASKED_FROM_EUR)) continue;
      run.issue('protocol-rest', 'info', [tx.id], tx.timestamp, [
        step('warning', 'issue.protocolRest', { rest: amt(asset, rest), most: amt(asset, most), place, date: berlinDateOf(tx.timestamp), costEur: cost.toString() }, run.m.protocol),
        step('assumption', 'issue.assumedStillThere', {}, run.m.protocol),
        step('advice', 'advice.protocolRest', {}),
      ], { wallet: tx.wallet, asset, amount: rest.toString() });
    }
  }

  /** What the protocols of a wallet hold of a coin, as far as {@link takeFrom} finds it. */
  holding(wallet: WalletId, asset: AssetSymbol): Decimal {
    if (this.run.settings.costBasisScope === 'universal') return ZERO;
    return (this.places.get(wallet) ?? []).reduce((sum, place) => sum.plus(this.held.get(this.key(place, asset)) ?? ZERO), ZERO);
  }

  /**
   * Coins left the wallet that are still in its protocols according to the data (liquidated
   * collateral, a withdrawal straight to somewhere else): they come from there. `pledged`: a
   * liquidation, which takes them whether or not the wallet has others.
   */
  takeFrom(wallet: WalletId, asset: AssetSymbol, need: Decimal, txId: string, why: 'missing' | 'pledged' = 'missing'): { slices: LotSlice[]; steps: ExplanationStep[] } {
    const taken: { slices: LotSlice[]; steps: ExplanationStep[] } = { slices: [], steps: [] };
    if (this.run.settings.costBasisScope === 'universal') return taken;
    let open = need;
    for (const place of this.places.get(wallet) ?? []) {
      const part = min(open, this.held.get(this.key(place, asset)) ?? ZERO);
      if (!part.greaterThan(0)) continue;
      taken.slices.push(...this.run.lots.consume(place, asset, part).slices);
      this.change(txId, place, asset, part.negated());
      this.movements.push({ txId, wallet, asset, change: part });
      taken.steps.push(step('assumption', why === 'pledged' ? 'protocol.tookPledged' : 'protocol.tookFrom', { amount: amt(asset, part), place }, this.run.m.protocol));
      open = open.minus(part);
    }
    return taken;
  }
}

/** Coins put in at one moment in several rows are one deposit. */
function momentsOf(deposits: readonly OpenDeposit[]): OpenDeposit[] {
  const moments = new Map<string, OpenDeposit>();
  for (const o of deposits) {
    const same = moments.get(o.moment);
    moments.set(o.moment, same ? { ...same, left: same.left.plus(o.left) } : { ...o });
  }
  return [...moments.values()];
}
