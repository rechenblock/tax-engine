import { Decimal, ZERO, berlinDateOf, isFiat, type AssetAmount, type LocalDate, type Transaction } from '../model/index.js';
import { validGiftOrigins } from '../corrections.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import type { NeutralEvent, PayKind, UserOverrides } from '../types.js';
import { isPriced, valuationStep } from '../valuation/valuate.js';
import type { Fees } from './fees.js';
import type { Forks } from './forks.js';
import { eventOf, rowOf, type EngineRun } from './run.js';

/** Coins that arrive without a trade and without being income: airdrops, gifts, pay, hard forks, deposits nobody knows the origin of. */
export class Acquisitions {
  constructor(
    private readonly run: EngineRun,
    private readonly fees: Fees,
    private readonly forks: Forks,
    private readonly answers: Pick<UserOverrides, 'airdropAnswers' | 'giftOrigins'>,
  ) {}

  free(tx: Transaction, origin: 'airdrop' | 'gift', newHoldingReceipt = false): void {
    const { run } = this;
    if (origin === 'gift') return this.gift(tx);
    const inn = tx.incoming!;
    const lot = run.acquire({ ...rowOf(tx), amount: inn, cost: ZERO, origin });
    const marketValue = run.market(inn, tx.timestamp, tx.id);
    const taxFreeFrom = run.jurisdiction.taxFreeFrom(lot, run.settings);
    // what the user answered, if anything ("service" has made it a bounty already)
    const answer = newHoldingReceipt ? undefined : this.answers.airdropAnswers?.[tx.id];
    const event = run.neutralEvent({
      ...eventOf(tx),
      kind: 'airdrop',
      amount: inn,
      explanation: [
        ...(answer === 'nothing' ? [step('fact', 'neutral.airdropAnswerNothing', {})] : []),
        ...(answer === 'raffle' ? [step('fact', 'neutral.airdropAnswerRaffle', {})] : []),
        newHoldingReceipt
          ? step('rule', 'neutral.freeReceipt', { amount: inn, wallet: tx.wallet }, run.m.newHoldings)
          : step('rule', 'neutral.airdrop', { amount: inn, wallet: tx.wallet, taxFreeFrom }, run.m.airdrop),
      ],
      valueEur: isPriced(marketValue) ? marketValue.eur : undefined,
    });
    this.fees.ofReceipt(tx, [lot], event.explanation);
    // not answered: ask, where it has a value and something done for it would make it income
    const asIncome = run.jurisdiction.treatment({ ...tx, label: 'bounty' }, run.settings).kind === 'income';
    if (!newHoldingReceipt && answer === undefined && isPriced(marketValue) && marketValue.eur.gt(0) && asIncome) {
      run.issue('airdrop-question', 'info', [tx.id], tx.timestamp, [
        step('fact', 'issue.airdropQuestion', { amount: inn, wallet: tx.wallet, value: marketValue.eur.toString() }),
        step('assumption', 'issue.assumedNoService', {}, run.m.airdrop),
        step('advice', 'advice.airdropQuestion', {}),
      ], { wallet: tx.wallet, asset: inn.asset });
    }
  }

  /**
   * A gift received: with the giver's purchases as the user entered them, else at 0 € on the day it arrived, money at its value that day
   * (an issue).
   */
  private gift(tx: Transaction): void {
    const { run } = this;
    const inn = tx.incoming!;
    const money = isFiat(inn.asset);
    const entered = this.answers.giftOrigins?.[tx.id];
    const parts = entered && validGiftOrigins(entered, inn.amount, berlinDateOf(tx.timestamp)) ? entered : undefined;
    if (parts) {
      const lots = parts.map((p) =>
        run.acquire({
          ...rowOf(tx),
          amount: { asset: inn.asset, amount: p.amount },
          cost: new Decimal(p.costEur),
          origin: 'gift',
          acquiredAt: middayOf(p.acquiredDate),
        }),
      );
      const event = run.neutralEvent({
        ...eventOf(tx),
        kind: 'gift-in',
        amount: inn,
        explanation: [
          step('rule', 'neutral.giftInFromGiver', { amount: inn, wallet: tx.wallet, parts: parts.length }, run.m.gift),
          ...parts.map((p, i) =>
            step('fact', 'neutral.giftPart', {
              amount: { asset: inn.asset, amount: p.amount },
              date: p.acquiredDate,
              cost: p.costEur,
              taxFreeFrom: run.jurisdiction.taxFreeFrom(lots[i]!, run.settings),
            }),
          ),
        ],
      });
      if (money) this.feeNoCost(tx);
      else this.fees.ofReceipt(tx, lots, event.explanation);
      return;
    }
    // a cost of 0 € would make a gain of all the money, though its rate hardly moved
    const v = money ? (run.manual(tx.id, inn) ?? run.value(inn, tx.timestamp, tx.id, [{ kind: 'cost', asset: inn.asset }])) : undefined;
    const lot = run.acquire({ ...rowOf(tx), amount: inn, cost: v?.eur ?? ZERO, origin: 'gift' });
    const event = run.neutralEvent({
      ...eventOf(tx),
      kind: 'gift-in',
      amount: inn,
      explanation: v
        ? [step('rule', 'neutral.giftOfMoney', { amount: inn, wallet: tx.wallet, value: v.eur.toString() }, run.m.gift), valuationStep(v, run.m.valuation)]
        : [step('rule', 'neutral.giftIn', { amount: inn, wallet: tx.wallet }, run.m.gift)],
      valueEur: v?.eur,
    });
    run.issue('gift-received', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.giftReceived', { amount: inn, wallet: tx.wallet }, run.m.gift),
      // entered, but not usable: the parts do not add up to the gift, or a part is dated after it arrived
      ...(entered ? [step('warning', 'issue.giftOriginNotApplied', {}, run.m.gift)] : []),
      step('assumption', money ? 'issue.assumedGiftOfMoney' : 'issue.assumedGift', {}, run.m.gift),
      step('advice', 'advice.giftReceived', {}),
    ], { wallet: tx.wallet, asset: inn.asset });
    if (money) this.feeNoCost(tx);
    else this.fees.ofReceipt(tx, [lot], event.explanation);
  }

  /** A fee that is no part of what the row's amount cost: in money (e.g. of a bank transfer in USD) it reduces the balance, in coins it is a sale of them. */
  private feeNoCost(tx: Transaction): void {
    if (!tx.fee) return;
    if (!isFiat(tx.fee.asset)) this.fees.ofReceipt(tx);
    else if (this.run.tracked(tx.fee.asset)) this.run.removeNeutral(tx.wallet, tx.fee, tx.id, tx.timestamp);
  }

  atMarket(tx: Transaction, origin: 'deposit-unknown' | 'non-taxable-in' | 'pay', pay?: PayKind): void {
    const { run } = this;
    const inn = tx.incoming!;
    const fiat = isFiat(inn.asset);
    // a fee of moving coins is no part of what coins of unknown origin cost
    if (origin === 'deposit-unknown' && !fiat) {
      this.arrivedFromNowhere(tx, inn);
      this.feeNoCost(tx);
      return;
    }
    const v = run.manual(tx.id, inn) ?? run.value(inn, tx.timestamp, tx.id, run.tracked(inn.asset) ? [{ kind: 'cost', asset: inn.asset }] : []);
    const lot = run.acquire({ ...rowOf(tx), amount: inn, cost: v.eur, origin });
    let event: NeutralEvent;
    if (origin === 'pay' && pay) {
      event = run.neutralEvent({
        ...eventOf(tx),
        kind: 'pay-received',
        pay,
        amount: inn,
        explanation: [
          step('fact', pay === 'wage' ? 'neutral.wageReceived' : 'neutral.businessPayReceived', { amount: inn, wallet: tx.wallet, value: v.eur.toString() }, run.m.pay),
          step('rule', pay === 'wage' ? 'neutral.wageElsewhere' : 'neutral.businessPayElsewhere', {}, run.m.pay),
          ...(pay === 'business' ? [step('assumption', 'neutral.businessPayWithdrawn', {}, run.m.pay), step('advice', 'advice.businessPay', {})] : []),
          valuationStep(v, run.m.valuation),
        ],
        valueEur: v.eur,
      });
    } else {
      event = run.neutralEvent({
        ...eventOf(tx),
        kind: 'non-taxable-in',
        amount: inn,
        explanation: [
          step('fact', 'neutral.nonTaxableIn', { amount: inn, wallet: tx.wallet, value: v.eur.toString() }, fiat ? run.m.foreignCurrency : run.m.nonTaxableIn),
          valuationStep(v, run.m.valuation),
        ],
        valueEur: v.eur,
      });
    }
    if (fiat || (tx.fee && isFiat(tx.fee.asset))) this.feeNoCost(tx);
    else this.fees.ofReceipt(tx, [lot], event.explanation);
  }

  /**
   * Coins nobody knows the origin of: bought that day at the market, and asked about. `about` says that they are what arrived
   * beyond a transfer; a value the user stated for the whole deposit counts for them in proportion.
   */
  arrivedFromNowhere(tx: Transaction, inn: AssetAmount, about: ExplanationStep[] = []): void {
    const { run } = this;
    const v = run.manual(tx.id, inn, tx.incoming!) ?? run.value(inn, tx.timestamp, tx.id, [{ kind: 'cost', asset: inn.asset }]);
    run.acquire({ ...rowOf(tx), amount: inn, cost: v.eur, origin: 'deposit-unknown' });
    run.neutralEvent({
      ...eventOf(tx),
      kind: 'unmatched-deposit',
      amount: inn,
      explanation: [
        ...about,
        step('assumption', 'neutral.unmatchedDeposit', { amount: inn, wallet: tx.wallet, value: v.eur.toString() }, run.m.unknownDeposit),
        valuationStep(v, run.m.valuation),
      ],
      valueEur: v.eur,
    });
    run.issue('unmatched-deposit', 'warning', [tx.id], tx.timestamp, [
      ...about,
      step('warning', 'issue.unmatchedDeposit', { amount: inn, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }, run.m.unknownDeposit),
      step('assumption', 'issue.assumedMarketPurchase', { value: isPriced(v) ? v.eur.toString() : null }, run.m.unknownDeposit),
      step('advice', about.length > 0 ? 'advice.arrivedMore' : 'advice.unmatchedDeposit', {}),
    ], { wallet: tx.wallet, asset: inn.asset, ...(about.length > 0 ? { amount: inn.amount } : {}) });
  }

  hardFork(tx: Transaction): void {
    const { run } = this;
    const inn = tx.incoming!;
    const taken = this.forks.credited(tx);
    if (taken) {
      const event = run.neutralEvent({ ...eventOf(tx), kind: 'hard-fork', amount: inn, explanation: taken.explanation, pricedAt: taken.at });
      this.fees.ofReceipt(tx, taken.lots, event.explanation);
    } else {
      const lot = run.acquire({ ...rowOf(tx), amount: inn, cost: ZERO, origin: 'hard-fork' });
      const event = run.neutralEvent({ ...eventOf(tx), kind: 'hard-fork', amount: inn, explanation: [step('assumption', 'neutral.hardForkUnknown', { amount: inn, wallet: tx.wallet }, run.m.hardFork)] });
      if (run.confirmed(tx.id, 'hard-fork-simplified')) event.explanation.push(step('fact', 'issue.confirmed', { what: 'hard-fork-simplified' }));
      else
        run.issue('hard-fork-simplified', 'warning', [tx.id], tx.timestamp, [
          step('warning', 'issue.hardForkSimplified', { amount: inn, wallet: tx.wallet }, run.m.hardFork),
        ], { wallet: tx.wallet, asset: inn.asset });
      this.fees.ofReceipt(tx, [lot], event.explanation);
    }
  }
}

/** A moment of a Berlin calendar day that is that day in Germany in every season (for ordering lots by their date). */
const middayOf = (date: LocalDate): number => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), 11);
