import { Decimal, MARKET_POSITION, ZERO, berlinDateOf, yearOf, type AssetAmount, type Transaction } from '../model/index.js';
import { step, type Explanation, type ExplanationStep } from '../explain/explanation.js';
import type { Treatment } from '../jurisdictions/types.js';
import type { CapitalIncomeRecord, PriceUse } from '../types.js';
import { valuationStep, type Valuation } from '../valuation/valuate.js';
import { amt, eventOf, feeOnArrival, type EngineRun } from './run.js';

type Derivative = Extract<Treatment, { kind: 'derivative' }>;
type Prediction = Extract<Treatment, { kind: 'prediction' }>;

/** The result of a position in a prediction market, for the year's question about the view. */
export interface PredictionResult {
  txId: string;
  timestamp: number;
  year: number;
  result: Decimal;
}

/**
 * Positions known only by their result: a derivative, a bet on a prediction market. The position itself is not in the
 * data, only what was paid out (profit), taken from the collateral (loss) or charged (fee). The coins a result is settled
 * in move like any other coins: a payout is an acquisition at market value, coins given up leave as a disposal or
 * neutrally (the jurisdiction decides via `lossSettlement`). What the result itself counts as differs.
 */
export class SettledResults {
  /** Results that are capital income. */
  readonly records: CapitalIncomeRecord[] = [];
  readonly predictions: PredictionResult[] = [];

  constructor(private readonly run: EngineRun) {}

  /** The result is capital income; `prediction`: of a prediction-market position, in the view that sees one here. */
  derivative(tx: Transaction, t: Derivative, prediction = false): void {
    const { m } = this.run;
    const date = berlinDateOf(tx.timestamp);
    const main = t.result === 'profit' ? tx.incoming : t.result === 'loss' ? tx.outgoing : (tx.outgoing ?? tx.fee);
    if (!main) return this.incomplete(tx, m.derivative);
    // A fee-only record's fee is `main`; any other fee is charged on top of the result.
    const extraFee = t.result === 'fee' && !tx.outgoing ? undefined : tx.fee;
    const v = this.valueOf(tx, main, [{ kind: 'derivative', sign: t.result === 'profit' ? 1 : -1 }, settledIn(main, t.result === 'profit')]);
    const unitEur = v.eur.dividedBy(main.amount);
    const sameAsset = extraFee !== undefined && extraFee.asset === main.asset;
    const extraFeeEur = !extraFee ? ZERO : sameAsset ? unitEur.times(extraFee.amount) : this.run.value(extraFee, tx.timestamp, tx.id).eur;

    const resultEur = t.result === 'profit' ? v.eur : t.result === 'loss' ? v.eur.negated() : ZERO;
    const feesEur = (t.result === 'fee' ? v.eur : ZERO).plus(extraFeeEur);
    const netEur = resultEur.minus(feesEur);
    const factKey = prediction
      ? t.result === 'profit' ? 'prediction.profit' : 'prediction.loss'
      : ({ profit: 'derivative.profit', loss: 'derivative.loss', fee: 'derivative.fee' } as const)[t.result];
    const explanation: Explanation = [
      step('fact', factKey, { amount: main, wallet: tx.wallet, date, rawLabel: tx.source.rawLabel }),
      valuationStep(v, m.valuation),
      ...(prediction ? [step('rule', 'prediction.asDerivative', {}, m.prediction)] : []),
    ];
    if (extraFee) explanation.push(step('fact', 'derivative.feePaid', { fee: extraFee, feeEur: extraFeeEur.toString() }));
    explanation.push(step('rule', 'derivative.rule', {}, m.derivative));
    if (feesEur.greaterThan(0)) explanation.push(step('rule', 'derivative.costs', { fees: feesEur.toString() }, m.derivativeCosts));
    explanation.push(step('calculation', 'derivative.result', { result: resultEur.toString(), fees: feesEur.toString(), net: netEur.toString() }, m.derivative));

    if (t.result === 'profit') {
      const { left, rest } = feeOnArrival(new Decimal(main.amount), new Decimal(sameAsset ? extraFee.amount : 0));
      explanation.push(...this.paidOut(tx, amt(main.asset, left), sameAsset ? v.eur.minus(extraFeeEur) : v.eur, 'derivative'));
      if (rest.greaterThan(0)) {
        const beyond = amt(main.asset, rest);
        explanation.push(step('fact', 'fee.beyondArrival', { fee: extraFee!, arrived: main, rest: beyond }, m.fees), ...this.giveUp(tx, beyond, unitEur.times(rest), t.lossSettlement));
      }
    } else {
      const out = sameAsset ? amt(main.asset, new Decimal(main.amount).plus(extraFee.amount)) : main;
      explanation.push(...this.giveUp(tx, out, sameAsset ? v.eur.plus(extraFeeEur) : v.eur, t.lossSettlement, v));
    }
    if (extraFee && !sameAsset) explanation.push(...this.giveUp(tx, extraFee, extraFeeEur, t.lossSettlement));

    const outside = this.run.jurisdiction.outsideLiability?.(date, this.run.settings);
    if (outside) explanation.push(outside);
    this.records.push({
      id: this.run.nextId('K'),
      txId: tx.id,
      timestamp: tx.timestamp,
      date,
      taxYear: yearOf(date),
      wallet: tx.wallet,
      kind: ({ profit: 'derivative-profit', loss: 'derivative-loss', fee: 'derivative-fee' } as const)[t.result],
      asset: main.asset,
      amount: main.amount,
      resultEur: resultEur.toString(),
      feesEur: feesEur.toString(),
      netEur: netEur.toString(),
      ...(outside ? { outsideLiability: true as const } : {}),
      explanation,
    });
  }

  /**
   * The result of a prediction-market position, in the view the settings chose: a private sale of the position (its
   * result the gain or loss), a forward transaction ({@link derivative}), or a bet (no income).
   */
  prediction(tx: Transaction, t: Prediction): void {
    const { m } = this.run;
    const profit = t.result === 'profit';
    const main = profit ? tx.incoming : tx.outgoing;
    const date = berlinDateOf(tx.timestamp);
    if (main) {
      // the market value without a second issue for a missing price (the valuation below raises it)
      const value = (this.run.manual(tx.id, main) ?? this.run.market(main, tx.timestamp, tx.id)).eur;
      this.predictions.push({ txId: tx.id, timestamp: tx.timestamp, year: yearOf(date), result: profit ? value : value.negated() });
    }
    if (t.view === 'derivative') return this.derivative(tx, { kind: 'derivative', result: t.result, lossSettlement: t.lossSettlement }, true);
    if (!main) return this.incomplete(tx, m.prediction);
    const v = this.valueOf(tx, main, [settledIn(main, profit)]);
    // A fee in the coin of the result is taken from it; one in another coin is paid like any trade's fee.
    const fee = tx.fee;
    const sameAsset = fee !== undefined && fee.asset === main.asset;
    const feeEur = !fee ? ZERO : sameAsset ? v.eur.times(fee.amount).dividedBy(main.amount) : this.run.feePaid(fee, tx.wallet, tx.timestamp, tx.id, 'trade');
    const steps: Explanation = [
      step('fact', profit ? 'prediction.profit' : 'prediction.loss', { amount: main, wallet: tx.wallet, date, rawLabel: tx.source.rawLabel }),
      valuationStep(v, m.valuation),
      ...(fee ? [step('fact', 'derivative.feePaid', { fee, feeEur: feeEur.toString() })] : []),
    ];
    const position = amt(MARKET_POSITION, new Decimal(1));
    if (profit) {
      const { left, rest } = feeOnArrival(new Decimal(main.amount), new Decimal(sameAsset ? fee.amount : 0));
      steps.push(...this.paidOut(tx, amt(main.asset, left), sameAsset ? v.eur.minus(feeEur) : v.eur, 'prediction'));
      if (rest.greaterThan(0) && this.run.tracked(main.asset)) {
        const beyond = amt(main.asset, rest);
        const note = step('fact', 'fee.beyondArrival', { fee: fee!, arrived: main, rest: beyond }, m.fees);
        steps.push(note);
        this.run.feePaid(beyond, tx.wallet, tx.timestamp, tx.id, 'trade', false, [note]);
      }
    } else if (this.run.tracked(main.asset)) {
      // the stake lost paid for the position: its coins are given for it at market value
      const out = sameAsset ? amt(main.asset, new Decimal(main.amount).plus(fee.amount)) : main;
      this.run.dispose({
        txId: tx.id,
        timestamp: tx.timestamp,
        wallet: tx.wallet,
        amount: out,
        kind: 'swap',
        proceeds: sameAsset ? v.eur.plus(feeEur) : v.eur,
        fees: ZERO,
        counter: position,
        steps: [step('fact', 'prediction.stake', { amount: out }, m.prediction), valuationStep(v, m.valuation)],
      });
      steps.push(step('rule', 'prediction.stakeGiven', { amount: out, wallet: tx.wallet }, m.prediction));
    }
    if (t.view === 'bet') {
      steps.push(step('rule', 'prediction.asBet', {}, m.prediction));
      this.run.neutralEvent({ ...eventOf(tx), kind: 'prediction-bet', amount: main, explanation: steps, valueEur: v.eur });
      return;
    }
    // closing the position: profit = what was paid out, loss = the stake (its cost); the fee a cost of the sale
    this.run.dispose({
      txId: tx.id,
      timestamp: tx.timestamp,
      wallet: tx.wallet,
      amount: position,
      kind: 'position',
      proceeds: profit ? v.eur : ZERO,
      fees: feeEur,
      counter: profit ? main : undefined,
      steps,
      position: { cost: profit ? ZERO : v.eur },
    });
  }

  /** A result without the amount it is about cannot be calculated. */
  private incomplete(tx: Transaction, rule: string): void {
    this.run.issue('unsupported-transaction', 'error', [tx.id], tx.timestamp, [
      step('warning', 'issue.incompleteDerivative', { rawLabel: tx.source.rawLabel, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }, rule),
    ], { wallet: tx.wallet });
  }

  private valueOf(tx: Transaction, main: AssetAmount, uses: PriceUse[]): Valuation {
    return this.run.manual(tx.id, main) ?? this.run.value(main, tx.timestamp, tx.id, uses);
  }

  /** The coins of a profit arrive at their market value (`cost`: less a fee taken from them). */
  private paidOut(tx: Transaction, amount: AssetAmount, cost: Decimal, origin: 'derivative' | 'prediction'): ExplanationStep[] {
    const { m, jurisdiction, settings } = this.run;
    if (!this.run.tracked(amount.asset) || !new Decimal(amount.amount).greaterThan(0)) return [];
    const lot = this.run.acquire({ txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet, amount, cost, origin });
    const arrived = { amount, value: cost.toString(), taxFreeFrom: jurisdiction.taxFreeFrom(lot, settings) };
    return [origin === 'prediction' ? step('rule', 'prediction.paidOut', arrived, m.prediction) : step('rule', 'derivative.newLot', arrived, m.derivativeSettlement)];
  }

  /**
   * Coins given up from the collateral for a derivative loss or fee: a disposal at market value or a neutral outflow. EUR
   * (and untracked fiat) just leave. Returns the step for the derivative's own explanation.
   */
  private giveUp(tx: Transaction, amount: AssetAmount, valueEur: Decimal, how: 'disposal' | 'neutral', valuation?: Valuation): ExplanationStep[] {
    const { m } = this.run;
    if (!this.run.tracked(amount.asset)) return [];
    if (how === 'disposal') {
      this.run.dispose({
        txId: tx.id,
        timestamp: tx.timestamp,
        wallet: tx.wallet,
        amount,
        kind: 'settlement',
        proceeds: valueEur,
        fees: ZERO,
        steps:
          valuation && valuation.eur.equals(valueEur)
            ? [valuationStep(valuation, m.valuation)]
            : [step('calculation', 'derivative.settlementValue', { amount, value: valueEur.toString() }, m.valuation)],
      });
      return [step('rule', 'derivative.settledDisposal', { amount, wallet: tx.wallet }, m.derivativeSettlement)];
    }
    const { slices, steps } = this.run.removeNeutral(tx.wallet, amount, tx.id, tx.timestamp);
    this.run.neutralEvent({
      ...eventOf(tx),
      kind: 'derivative-settlement',
      amount,
      explanation: [step('rule', 'neutral.derivativeSettlement', { amount, wallet: tx.wallet }, m.derivativeSettlement), ...steps],
      valueEur,
      slices,
    });
    return [step('rule', 'derivative.settledNeutral', { amount, wallet: tx.wallet }, m.derivativeSettlement)];
  }
}

/** What the value of the coins counts for besides the result: what they cost, or what they brought. */
const settledIn = ({ asset }: AssetAmount, profit: boolean): PriceUse => (profit ? { kind: 'cost', asset } : { kind: 'proceeds', asset });
