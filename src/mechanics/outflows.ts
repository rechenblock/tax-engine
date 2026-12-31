import { Decimal, ZERO, isFiat, type AssetAmount, type AssetSymbol, type Transaction, type WalletId } from '../model/index.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { ConsumeResult, LotSelection, LotSlice } from '../lots/lot-book.js';
import { onlyRounding } from '../prepare/transfers.js';
import type { Protocols } from './protocols.js';
import { amt, type Coins, type Law, type Questions, type TakenNeutrally } from './run.js';
import { askAboutShortfall, heldLess, type Arrivals } from './shortfall.js';

/** Which lots leave a wallet: its own, and what its protocols still hold of the coin if it has too few. */
export class Outflows {
  constructor(
    private readonly run: Law & Questions & Pick<Coins, 'lots'>,
    private readonly protocols: Protocols,
    private readonly arrivals: Arrivals,
  ) {}

  /**
   * Units of a wallet, and what its protocols still hold if the wallet has too few. A lender's liquidation takes the
   * coins pledged to it first (`pledgedFirst`), whatever else is in the wallet.
   */
  take(wallet: WalletId, asset: AssetSymbol, amount: Decimal, txId: string, how: { select?: LotSelection | undefined; pledgedFirst?: boolean } = {}): TakenNeutrally {
    const { run } = this;
    const pledged = how.pledgedFirst ? this.protocols.takeFrom(wallet, asset, amount, txId, 'pledged') : { slices: [], steps: [] };
    const rest = amount.minus(sumOfSlices(pledged.slices));
    const own = run.lots.consume(wallet, asset, rest, how.select);
    const slices = [...pledged.slices, ...own.slices];
    const steps = [...pledged.steps, ...this.stillUnderway(wallet, asset, own)];
    if (!own.shortfall.greaterThan(0)) return { slices, shortfall: own.shortfall, steps };
    const more = this.protocols.takeFrom(wallet, asset, own.shortfall, txId);
    return {
      slices: [...slices, ...more.slices],
      shortfall: own.shortfall.minus(sumOfSlices(more.slices)),
      steps: [...steps, ...more.steps],
    };
  }

  /** The wallet had to give coins that by their record come later: said, because the times of the two records decide it. */
  private stillUnderway(wallet: WalletId, asset: AssetSymbol, { ahead }: Pick<ConsumeResult, 'ahead'>): ExplanationStep[] {
    return ahead ? [step('assumption', 'transfer.stillUnderway', { amount: amt(asset, ahead.amount), wallet, seconds: Math.round(ahead.by / 1000) }, this.run.m.transfer)] : [];
  }

  /** Coins leave without a disposal (gift, lost, transfer out of scope, neutral fee, conversion). */
  removeNeutral(wallet: WalletId, amount: AssetAmount, txId: string, timestamp: number, pledgedFirst = false): TakenNeutrally {
    const { run } = this;
    const taken = this.take(wallet, amount.asset, new Decimal(amount.amount), txId, { pledgedFirst });
    if (taken.shortfall.greaterThan(0) && !isFiat(amount.asset)) {
      if (onlyRounding(taken.shortfall)) return { ...taken, steps: [...taken.steps, heldLess(run, wallet, amt(amount.asset, taken.shortfall))] };
      const later = this.arrivals.after(wallet, amount.asset, timestamp, taken.shortfall);
      askAboutShortfall(run, [txId], wallet, amt(amount.asset, taken.shortfall), timestamp, later);
    }
    return taken;
  }

  /** Takes the oldest coins out of a wallet to move them; what it lacks may still be in one of its protocols. In a pool of all wallets nothing moves. */
  toMove(w: Transaction, amount: Decimal): TakenNeutrally {
    const { run } = this;
    const asset = w.outgoing!.asset;
    const taken: ConsumeResult = run.settings.costBasisScope === 'universal' ? { slices: [], shortfall: run.lots.missing(w.wallet, asset, amount) } : run.lots.consume(w.wallet, asset, amount);
    const steps = this.stillUnderway(w.wallet, asset, taken);
    if (!taken.shortfall.greaterThan(0)) return { ...taken, steps };
    const more = this.protocols.takeFrom(w.wallet, asset, taken.shortfall, w.id);
    const rest = more.slices.reduce((left, s) => left.minus(s.amount), taken.shortfall);
    return { slices: [...taken.slices, ...more.slices], shortfall: rest, steps: [...steps, ...more.steps] };
  }

  /** More was moved than the wallet held: asked about, unless it is a difference of rounding; the step for the move's own explanation. */
  movedMoreThanHeld(txIds: string[], wallet: WalletId, missing: AssetAmount, timestamp: number): ExplanationStep {
    const { run } = this;
    if (onlyRounding(new Decimal(missing.amount))) return heldLess(run, wallet, missing);
    const later = this.arrivals.after(wallet, missing.asset, timestamp, new Decimal(missing.amount));
    askAboutShortfall(run, txIds, wallet, missing, timestamp, later);
    return step('warning', 'transfer.shortfall', { amount: missing, wallet }, run.m.missingHistory);
  }
}

const sumOfSlices = (slices: readonly LotSlice[]): Decimal => slices.reduce((sum, s) => sum.plus(s.amount), ZERO);
