import { Decimal, ZERO, berlinDateOf, min, type AssetAmount, type AssetSymbol, type Transaction } from '../model/index.js';
import { step, type Explanation, type ExplanationStep } from '../explain/explanation.js';
import type { LotSlice } from '../lots/lot-book.js';
import { chainName } from '../prepare/chains.js';
import { ROUNDING_EXCESS, acrossChains, carriesFees, roundingExcess } from '../prepare/transfers.js';
import type { TransferMatch } from '../types.js';
import { isPriced } from '../valuation/valuate.js';
import type { Acquisitions } from './acquisitions.js';
import type { Departures } from './departures.js';
import type { Outflows } from './outflows.js';
import { amt, feesTogether, rowOf, type EngineRun } from './run.js';

const HOUR_MS = 60 * 60 * 1000;
/** Between a withdrawal and its deposit a network fee takes little: more than this part of the coins… */
const TRANSFER_LOSS_RATIO = 0.01;
/** …and coins worth more than this are no fee until the user says so. */
const TRANSFER_LOSS_MIN_EUR = 10;

/** Coins move between own wallets with their purchase dates and costs. What does not arrive, or arrives on top, has an end or a beginning of its own. */
export class Transfers {
  /** Coins that left a wallet with one record and arrive with another, later one (`isAway`), by their pair. */
  private readonly away = new Map<TransferMatch, LotSlice[]>();

  constructor(
    private readonly run: EngineRun,
    private readonly outflows: Outflows,
    private readonly departures: Departures,
    private readonly acquisitions: Acquisitions,
  ) {}

  /**
   * Coins move between own wallets, or leave one and come back. `away`: they arrive later, in an event of its own
   * ({@link arrive}); until then they are in no wallet, and nothing sold there is one of them.
   */
  move(w: Transaction, dep: Transaction, match: TransferMatch, away: boolean): void {
    const { run } = this;
    const asset = w.outgoing!.asset;
    // the pair's own amounts: in a split, its part of the shared end
    const sent = new Decimal(match.sent);
    const received = new Decimal(match.received);
    // what arrived beyond that is no part of what left (`arrival`)
    const moved = this.outflows.toMove(w, min(sent, received));
    if (away) this.away.set(match, moved.slices);
    else this.putIn(dep, asset, moved.slices, received.minus(sent));
    const across = acrossChains(w, dep);
    const bridge = across && { from: chainName(across.from), to: chainName(across.to) };
    const excess = roundingExcess(sent, received);
    const assumed = match.cameBack === true && match.how === 'auto';
    const confirmed = assumed && run.confirmed(w.id, 'came-back');
    const explanation: Explanation = [
      ...(match.how === 'manual' ? [step('fact', 'correction.transferLinked', {})] : []),
      ...(match.byHash ? [step('fact', 'transfer.sameHash', { hash: w.externalId!.trim() })] : []),
      ...(match.split ? [this.splitStep(match, w, dep)] : []),
      ...(match.late ? [step('assumption', 'transfer.late', { hours: Math.round((dep.timestamp - w.timestamp) / HOUR_MS) }, run.m.transfer)] : []),
      this.moveStep(w, dep, match, moved.slices, bridge),
      ...(bridge && w.wallet !== dep.wallet ? [step('fact', 'transfer.network', bridge)] : []),
      ...(excess.greaterThan(0) ? [step('fact', 'transfer.rounding', { sent: amt(asset, sent), received: amt(asset, received), excess: amt(asset, excess) })] : []),
      ...(assumed ? [confirmed ? step('fact', 'issue.confirmed', { what: 'came-back' }) : step('assumption', 'issue.assumedCameBack', {}, run.m.transfer)] : []),
      step('rule', 'transfer.rule', {}, run.m.transfer),
      ...moved.steps,
    ];
    if (moved.shortfall.greaterThan(0)) explanation.push(this.outflows.movedMoreThanHeld([w.id, dep.id], w.wallet, amt(asset, moved.shortfall), w.timestamp));
    run.neutralEvent({ kind: 'transfer', txIds: [w.id, dep.id], timestamp: w.timestamp, wallet: w.wallet, toWallet: dep.wallet, amount: amt(asset, min(sent, received).plus(excess)), explanation, slices: moved.slices });
    if (assumed && !confirmed) this.askAboutReturn(w, dep, amt(asset, sent), amt(asset, received));

    // What did not arrive: the network fee, or with far more missing coins that are still where they went; plus an explicit fee.
    const missing = amt(asset, sent.minus(received));
    const fee = carriesFees(match).withdrawal ? w.fee : undefined;
    const together = feesTogether(missing, fee);
    let lost = false;
    if (sent.greaterThan(received)) {
      if (match.restOutside) this.departures.leftForUnknown(w, missing, [step('fact', 'transfer.restOutside', { sent: amt(asset, sent), received: amt(asset, received), rest: missing })]);
      else lost = this.lostOnTheWay(w, dep, amt(asset, sent), missing, together);
    }
    if (fee) run.feePaid({ ...rowOf(w), fee, paidFor: 'network', ...(lost ? { valueIsOf: together } : {}) });
    if (!away) this.feeOfArrival(dep, match);
  }

  /** The other end of a transfer whose coins were away for a while: they come in now, with their purchase dates. */
  arrive(dep: Transaction, match: TransferMatch): void {
    this.putIn(dep, match.asset, this.away.get(match) ?? [], new Decimal(match.received).minus(match.sent));
    this.feeOfArrival(dep, match);
  }

  private feeOfArrival(dep: Transaction, match: TransferMatch): void {
    const { run } = this;
    if (!dep.fee || !carriesFees(match).deposit) return;
    // coins that came on top are worth something themselves (`putIn`)
    const more = !new Decimal(match.received).minus(match.sent).lessThan(ROUNDING_EXCESS);
    run.feePaid({ ...rowOf(dep), fee: dep.fee, paidFor: 'network', ...(more ? { valueIsOf: 'coins' } : {}) });
  }

  /** How the coins moved: between two wallets, inside one, or out of it and back. */
  private moveStep(w: Transaction, dep: Transaction, match: TransferMatch, slices: LotSlice[], bridge: { from: string; to: string } | undefined): ExplanationStep {
    const amount = amt(match.asset, min(new Decimal(match.sent), new Decimal(match.received)).plus(roundingExcess(new Decimal(match.sent), new Decimal(match.received))));
    if (match.cameBack) return step('fact', 'transfer.cameBack', { amount, wallet: w.wallet, left: berlinDateOf(w.timestamp), back: berlinDateOf(dep.timestamp) });
    if (w.wallet === dep.wallet) return bridge ? step('fact', 'transfer.bridge', { amount, wallet: w.wallet, ...bridge }) : step('fact', 'transfer.ownAddresses', { amount, wallet: w.wallet });
    return step('fact', 'transfer.moved', {
      amount,
      from: w.wallet,
      to: dep.wallet,
      lots: slices.length,
      oldest: slices[0]?.lot.acquiredDate ?? null,
      newest: slices[slices.length - 1]?.lot.acquiredDate ?? null,
    });
  }

  /** One of several pairs of one blockchain transaction: the whole, and this pair's part of it. */
  private splitStep(match: TransferMatch, w: Transaction, dep: Transaction): ExplanationStep {
    const { shared, of, total } = match.split!;
    const asset = match.asset;
    return shared === 'withdrawal'
      ? step('fact', 'transfer.splitOut', { total: amt(asset, new Decimal(total)), wallet: w.wallet, count: of, part: amt(asset, new Decimal(match.received)), to: dep.wallet })
      : step('fact', 'transfer.splitIn', { total: amt(asset, new Decimal(total)), wallet: dep.wallet, count: of, part: amt(asset, new Decimal(match.sent)), from: w.wallet });
  }

  /** Nothing but time and amount says that these are the same coins: counted so, and asked about. */
  private askAboutReturn(w: Transaction, dep: Transaction, sent: AssetAmount, received: AssetAmount): void {
    const { run } = this;
    run.issue('came-back', 'warning', [w.id, dep.id], w.timestamp, [
      step('warning', 'issue.cameBack', { sent, received, wallet: w.wallet, left: berlinDateOf(w.timestamp), back: berlinDateOf(dep.timestamp) }, run.m.transfer),
      step('assumption', 'issue.assumedCameBack', {}, run.m.transfer),
      step('advice', 'advice.cameBack', {}),
    ], { wallet: w.wallet, asset: sent.asset, amount: received.amount });
  }

  /**
   * What did not arrive counts as the network fee, which is a sale of these coins. Far more than a fee takes is no sale until
   * the user says that it was the fee: nothing in the data shows that anybody got the coins for something. `fees`: it and the
   * withdrawal's own fee, which share a value entered for the row. Returns whether it counts as a fee.
   */
  private lostOnTheWay(w: Transaction, dep: Transaction, sent: AssetAmount, missing: AssetAmount, fees: AssetAmount): boolean {
    const { run } = this;
    const asFee = (more: ExplanationStep[] = []): true => {
      run.feePaid({ ...rowOf(w), fee: missing, paidFor: 'network', more, valueIsOf: fees });
      return true;
    };
    const large = new Decimal(missing.amount).greaterThan(new Decimal(sent.amount).times(TRANSFER_LOSS_RATIO));
    if (!large) return asFee();
    const said = (['transfer-loss', 'transfer-rest'] as const).find((what) => run.confirmed(w.id, what));
    const answer = said ? [step('fact', 'issue.confirmed', { what: said })] : [];
    if (said === 'transfer-loss') return asFee(answer);
    const v = run.manual(w.id, missing, fees) ?? run.market(missing, w.timestamp, w.id);
    const value = isPriced(v) ? v.eur : null;
    if (!said && value?.lessThanOrEqualTo(TRANSFER_LOSS_MIN_EUR)) return asFee();
    const received = amt(missing.asset, new Decimal(sent.amount).minus(missing.amount));
    this.departures.staysOutside(w, missing, [step('fact', 'transfer.restOutside', { sent, received, rest: missing }), ...answer]);
    if (!said) this.askAboutTransferLoss(w, dep, sent, missing, value);
    return false;
  }

  /** Far more than a network fee was lost on the way: a fee, or coins that are somewhere else. */
  private askAboutTransferLoss(w: Transaction, dep: Transaction, sent: AssetAmount, missing: AssetAmount, value: Decimal | null): void {
    const { run } = this;
    const share = new Decimal(missing.amount).dividedBy(sent.amount).times(100).toDecimalPlaces(1).toString();
    run.issue('transfer-loss', 'warning', [w.id, dep.id], w.timestamp, [
      step('warning', 'issue.transferLoss', { missing, sent, from: w.wallet, to: dep.wallet, value: value?.toString() ?? null, share }, run.m.networkFee),
      step('assumption', 'issue.assumedNoTransferFee', {}, run.m.transfer),
      step('advice', 'advice.transferLoss', {}),
    ], { wallet: w.wallet, asset: missing.asset, amount: missing.amount });
  }

  /** Coins on their way arrive. What came beyond them is a difference of rounding, or coins of unknown origin. */
  private putIn(dep: Transaction, asset: AssetSymbol, slices: LotSlice[], beyond: Decimal): void {
    const { run } = this;
    const arrival = { txId: dep.id, timestamp: dep.timestamp };
    for (const s of slices) run.lots.rebook(s, { asset, wallet: dep.wallet, amount: s.amount, wraps: s.lot.wraps, arrival });
    if (!beyond.greaterThan(0)) return;
    if (beyond.lessThan(ROUNDING_EXCESS)) return this.growArrival(dep, asset, slices, beyond);
    this.acquisitions.arrivedFromNowhere(dep, amt(asset, beyond), [step('fact', 'transfer.arrivedMore', { received: dep.incoming!, more: amt(asset, beyond) })]);
  }

  /**
   * The units that arrived beyond what left by rounding join the last lot that moved, at no cost. In a universal pool
   * nothing moves: they come in as a lot of their own with the purchase date of the lot that leaves the pool next (a lot
   * that gave up pieces cannot grow without changing their cost). Without either (no coins were known to the sender) they
   * are left to the receiving wallet's missing history, like the coins that came with them.
   */
  private growArrival(dep: Transaction, asset: AssetSymbol, slices: LotSlice[], excess: Decimal): void {
    const { run } = this;
    const lots = run.lots.lotsOf(dep.wallet, asset);
    if (run.settings.costBasisScope === 'universal') {
      const next = lots[0];
      if (next) {
        const { acquiredAt, acquiredDate, acquiredIn, origin, originTxId } = next;
        run.lots.add({ asset, wallet: dep.wallet, acquiredAt, acquiredDate, acquiredIn, origin, originTxId, amount: excess, cost: ZERO, arrival: { txId: dep.id, timestamp: dep.timestamp } });
      }
      return;
    }
    const arrived = new Set(slices.map((s) => s.outflow.movedTo));
    const lot = [...lots].reverse().find((l) => arrived.has(l.id));
    if (lot) run.lots.grow(lot, excess);
  }
}
