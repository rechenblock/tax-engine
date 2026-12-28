import {
  BASE_CURRENCY,
  Decimal,
  ZERO,
  berlinDateOf,
  isFiat,
  min,
  isManualEntry,
  isNft,
  yearOf,
  type AssetAmount,
  type AssetSymbol,
  type LocalDate,
  type Transaction,
  type WalletId,
} from './model/index.js';
import { divideEuros } from './model/euros.js';
import { usableOverrides, validGiftOrigins } from './corrections.js';
import { flagBalanceMismatches, flagNegativeFiat } from './checks/balances.js';
import { flagAmbiguousTransfers, flagCrossWalletTrades, flagDelistingTrades } from './checks/links.js';
import { flagOtherViews, type Recalculate } from './checks/other-views.js';
import { flagBusiness, flagLiquidations, flagLostCoins, flagPredictions, flagReportableTrades, flagSecurityTokens } from './checks/questions.js';
import { flagImpossibleLabels, flagUnusable, flagUnusualManualPrices, flagUnusualSwapPrices } from './checks/rows.js';
import { step, type Explanation, type ExplanationStep } from './explain/explanation.js';
import { assessIssues, type PendingIssue } from './impact/issue-impact.js';
import { jurisdictionFor } from './jurisdictions/registry.js';
import type { Jurisdiction, Treatment } from './jurisdictions/types.js';
import { LotBook, type InternalLot, type LotSelection, type LotSlice } from './lots/lot-book.js';
import { accruedParts } from './mechanics/accrued.js';
import { openShortCost, resultOf } from './mechanics/disposal-result.js';
import { Forks } from './mechanics/forks.js';
import { Loans } from './mechanics/loans.js';
import { MarginCosts, isQuote } from './mechanics/margin.js';
import { Protocols } from './mechanics/protocols.js';
import { Receipts, groupRows } from './mechanics/receipts.js';
import { SettledResults } from './mechanics/settled-result.js';
import { TokenSales } from './mechanics/token-sales.js';
import { amt, eventOf, feeOnArrival, type AcquisitionInput, type DisposalInput, type EngineRun, type IncomeInput, type IssueDetails, type NeutralInput, type TakenNeutrally } from './mechanics/run.js';
import { chainName } from './prepare/chains.js';
import { buildEvents, type EngineEvent } from './prepare/events.js';
import { checkBalances } from './prepare/balance-checks.js';
import { buildLedger } from './prepare/ledger.js';
import { takeInOrder } from './prepare/moments.js';
import { suggestTransferLinks } from './prepare/transfer-candidates.js';
import { acrossChains, carriesFees, matchTransfers, onlyRounding, ROUNDING_EXCESS, roundingExcess } from './prepare/transfers.js';
import { PreparedInput } from './prepare/input.js';
import {
  DEFAULT_SETTINGS,
  type FileBalance,
  type Disposal,
  type EngineInput,
  type EngineResult,
  type EngineSettings,
  type IncomeCategory,
  type IncomeRecord,
  type IssueCode,
  type IssueSeverity,
  type LotMatch,
  type LotMovement,
  type LotOrder,
  type NeutralEvent,
  type PayKind,
  type PriceBook,
  type LaterArrival,
  type PriceUse,
  type TaxInputs,
  type TaxYearReport,
  type TokenRate,
  type TransferMatch,
  type ConfirmedAssumption,
  type UserOverrides,
  confirmKey,
  priceChoiceKey,
  reasonText,
} from './types.js';
import { withManualPrices } from './valuation/manual-prices.js';
import { withTokenPrices } from './valuation/token-prices.js';
import { doubtedBy, isPriced, manualValuation, valuationStep, valueAmount, type Valuation } from './valuation/valuate.js';

/**
 * The calculation pipeline:
 *
 *   transactions ─► transfer matching ─► events (chronological)
 *                ─► for each event: jurisdiction.treatment() decides what it is,
 *                   generic mechanics move lots / value amounts / record results
 *                ─► jurisdiction.buildYearReports()
 *
 * Every recorded result carries an explanation. The engine is pure: same input,
 * same output, no I/O, no clock.
 */

const toMovement = (s: LotSlice): LotMovement => ({
  lotId: s.lot.id,
  amount: s.amount.toString(),
  costEur: s.cost.toString(),
  acquiredIn: s.lot.acquiredIn,
  acquiredAt: s.lot.acquiredAt,
  acquiredDate: s.lot.acquiredDate,
  origin: s.lot.origin,
});
/** Between a withdrawal and its deposit a network fee takes little: more than this part of the coins… */
const TRANSFER_LOSS_RATIO = 0.01;
/** …and coins worth more than this are no fee until the user says so. */
const TRANSFER_LOSS_MIN_EUR = 10;

/** One trade as the engine calculates it: from one row, or from two linked by hand. */
interface TradeInput {
  txIds: string[];
  primaryId: string;
  timestamp: number;
  out: AssetAmount;
  outWallet: WalletId;
  inn: AssetAmount;
  inWallet: WalletId;
  /** One, or two when the trade was linked by hand from two rows; each leaves the wallet of its row. */
  fees: { amount: AssetAmount; wallet: WalletId }[];
  margin: boolean;
  /** A forced liquidation: the coins given are sold, or leave without a sale. */
  forced?: 'disposal' | 'neutral';
  /** Entered by hand: its prices were looked at before (`flagUnusualManualPrices`). */
  byHand?: boolean;
  /** Steps that come before the valuation (how the trade was put together). */
  steps?: ExplanationStep[];
}

const d = (v: string | undefined): Decimal => new Decimal(v ?? 0);

const HOUR_MS = 60 * 60 * 1000;
/** How long after a wallet lacked coins an arrival of the same coins is named: two records' clocks, a time zone. */
const CLOCK_GAP_MS = 2 * HOUR_MS;

type Arrival = { txId: string; timestamp: number; amount: Decimal };

/** Coins arriving in each wallet, by "<wallet>\u0000<asset>", in order of time. */
function arrivalsOf(transactions: Transaction[]): Map<string, Arrival[]> {
  const out = new Map<string, Arrival[]>();
  for (const t of transactions) {
    if (!t.incoming || t.label === 'unsupported' || isFiat(t.incoming.asset)) continue;
    const key = `${t.wallet}\u0000${t.incoming.asset}`;
    const list = out.get(key) ?? [];
    list.push({ txId: t.id, timestamp: t.timestamp, amount: d(t.incoming.amount) });
    out.set(key, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.timestamp - b.timestamp);
  return out;
}

/** A moment of a Berlin calendar day that is that day in Germany in every season (for ordering lots by their date). */
const middayOf = (date: LocalDate): number => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), 11);

export function calculate(input: EngineInput): EngineResult {
  return calculateOnce(input, (change) => calculateOnce({ ...input, settings: { ...input.settings, ...change } }));
}

/**
 * The same figures without the questions about disputed views, for which {@link calculate} runs again under the other one:
 * for calculations made only to be compared with another.
 */
export function calculateOnce(input: EngineInput, underOtherView?: Recalculate): EngineResult {
  const settings: EngineSettings = { ...DEFAULT_SETTINGS, ...input.settings };
  const run = new CalculationRun(settings, input.prices, usableOverrides(input.overrides ?? {}), input.taxInputs ?? {}, input.fileBalances ?? [], input.lotOrder);
  return run.execute(input.transactions, underOtherView);
}

const sumOfSlices = (slices: readonly LotSlice[]): Decimal => slices.reduce((sum, s) => sum.plus(s.amount), ZERO);

class CalculationRun implements EngineRun {
  readonly jurisdiction: Jurisdiction;
  readonly lots: LotBook;
  private readonly loans = new Loans(this);
  private readonly margin = new MarginCosts(this, this.loans);
  private readonly settled = new SettledResults(this);
  private receipts = new Receipts(this, []);
  private protocols = new Protocols(this, new Map());
  private sales = new TokenSales(this, [], []);
  private forks = new Forks(this, []);
  /** Wallets with margin trades in real coins: their margin fees are costs of those trades. */
  private marginWallets: ReadonlySet<WalletId> = new Set();
  private input = new PreparedInput([], {});
  private readonly disposals: Disposal[] = [];
  private readonly incomes: IncomeRecord[] = [];
  private readonly neutral: NeutralEvent[] = [];
  private readonly issues: PendingIssue[] = [];
  /** "uncertain-price" issues by transaction and coin (one per pair, its uses collected). */
  private readonly doubts = new Map<string, PendingIssue>();
  private readonly tokenRates: TokenRate[] = [];
  /** Liquidations whose proceeds are not in the data: counted at market value. */
  private readonly liquidatedAtMarket = new Set<string>();
  /** Tokens no exchange trades are valued by the coins they stand for. */
  private readonly prices: PriceBook;
  private counter = 0;
  /** Coins that left a wallet with one record and arrive with another, later one ({@link isAway}), by their pair. */
  private readonly away = new Map<TransferMatch, LotSlice[]>();
  /** Coins arriving in each wallet, in order of time ({@link arrivalsOf}): to name those that come just after a shortfall. */
  private arrivals = new Map<string, Arrival[]>();

  constructor(
    readonly settings: EngineSettings,
    prices: PriceBook,
    private readonly overrides: UserOverrides,
    private readonly taxInputs: TaxInputs,
    private readonly fileBalances: FileBalance[],
    lotOrder?: LotOrder,
  ) {
    this.jurisdiction = jurisdictionFor(settings);
    this.lots = new LotBook(settings.costBasisScope, lotOrder);
    // the user's own prices first; a token valued by its coin takes the coin's price set by hand too
    this.prices = withTokenPrices(withManualPrices(prices, overrides.manualPrices), this.tokenRates);
  }

  execute(all: Transaction[], underOtherView?: Recalculate): EngineResult {
    this.input = new PreparedInput(all, this.overrides);
    const { transactions } = this.input;
    flagUnusable(this, this.input.unusable);
    flagImpossibleLabels(this, this.input.impossibleLabels);
    // the payment and the deliveries of a token sale are neither transfers nor trades of their own
    this.sales = new TokenSales(this, this.overrides.tokenSales ?? [], transactions);
    const free = this.sales.size === 0 ? transactions : transactions.filter((t) => !this.sales.has(t.id));
    const transferLinks = (this.overrides.manualTransferLinks ?? []).filter((l) => !this.input.retyped(l.withdrawalId) && !this.input.retyped(l.depositId));
    const transfers = matchTransfers(free, this.settings, transferLinks, this.overrides.rejectedTransferLinks);
    const tradeLinks = (this.overrides.manualTradeLinks ?? []).filter((l) => ![l.outgoingId, l.incomingId].some((id) => this.sales.has(id) || this.input.retyped(id)));
    const events = buildEvents(transactions, transfers, tradeLinks);

    flagCrossWalletTrades(this, free, transfers, this.overrides);
    flagDelistingTrades(this, free, this.overrides);
    flagAmbiguousTransfers(this, free, transfers, this.overrides);
    flagUnusualManualPrices(this, transactions, this.overrides);
    this.marginWallets = new Set(transactions.filter((t) => t.label === 'margin-trade').map((t) => t.wallet));
    this.arrivals = arrivalsOf(transactions);
    this.receipts = new Receipts(this, transactions);
    this.protocols = new Protocols(this, groupRows(transactions, (t) => (t.label === 'defi-withdrawal' && t.incoming && this.tracked(t.incoming.asset) ? Protocols.rowKey(t) : undefined)), new Set(transactions.map((t) => t.wallet)), (txId) => this.overrides.protocols?.[txId]);
    this.forks = new Forks(this, free.filter((t) => t.incoming && this.jurisdiction.treatment(t, this.settings).kind === 'hard-fork'));
    const { reordered, waited } = takeInOrder(events, {
      tracked: (asset) => this.tracked(asset),
      queue: (wallet, asset) => this.lots.key(wallet, asset),
      holds: (wallet, asset, amount) => !this.lots.missing(wallet, asset, amount).greaterThan(this.protocols.holding(wallet, asset)),
      borrows: (tx) => tx.label === 'margin-trade' || (tx.label === 'liquidation' && this.marginWallets.has(tx.wallet)),
    }, (event) => {
      this.forks.advance(event.timestamp);
      this.process(event);
    });
    flagReportableTrades(this, transactions, this.prices);
    this.margin.finish();
    this.loans.finish();
    this.protocols.finish();
    const ledger = buildLedger(transactions, this.protocols.movements, reordered);
    flagNegativeFiat(this, ledger, transactions, this.marginWallets);
    const balanceChecks = checkBalances([...(this.overrides.statedBalances ?? []), ...this.fileBalances], ledger, this.prices);
    flagBalanceMismatches(this, balanceChecks);
    this.input.explain({ disposals: this.disposals, incomes: this.incomes, capital: this.settled.records, neutral: this.neutral, issues: this.issues }, new Map([...waited].map((id) => [id, step('fact', 'order.sameMoment', {}, this.m.missingHistory)])));
    this.proposeLinks(transactions);
    // after `explain`: these ask about a coin or a whole year, a correction of one transaction is not their beginning
    flagSecurityTokens(this, transactions);
    flagLostCoins(this, this.neutral);
    flagLiquidations(this, this.disposals, this.liquidatedAtMarket);
    flagPredictions(this, this.settled.predictions, [...this.disposals.filter((s) => s.kind === 'position'), ...this.settled.records, ...this.neutral.map((n) => ({ txId: n.txIds[0]!, explanation: n.explanation }))]);
    flagBusiness(this, this.incomes, this.disposals);

    this.issues.sort((a, b) => a.timestamp - b.timestamp);
    const lotHistory = this.lots.history((l) => this.jurisdiction.taxFreeFrom(l, this.settings));
    let years = this.yearReports();
    const views = underOtherView ? flagOtherViews(this, transactions, { years, issues: this.issues, neutral: this.neutral }, underOtherView) : undefined;
    if (views && views.size > 0) {
      // the reports name the questions of their year
      this.issues.sort((a, b) => a.timestamp - b.timestamp);
      years = this.yearReports();
    }
    const { issues, ranges } = assessIssues(this.issues, {
      jurisdiction: this.jurisdiction,
      settings: this.settings,
      years,
      disposals: this.disposals,
      incomes: this.incomes,
      capital: this.settled.records,
      neutral: this.neutral,
      transactions: new Map(transactions.map((t) => [t.id, t])),
      prices: this.prices,
      overrides: this.overrides,
      balanceChecks,
      lots: lotHistory,
      ...(views ? { views } : {}),
    });
    return {
      settings: this.settings,
      taxInputs: this.taxInputs,
      transfers,
      disposals: this.disposals,
      incomes: this.incomes,
      capitalIncome: this.settled.records,
      neutralEvents: this.neutral,
      loans: this.loans.records(),
      openLots: this.lots.snapshot((l) => this.jurisdiction.taxFreeFrom(l, this.settings)),
      tokenRates: this.tokenRates,
      lotHistory,
      ledger,
      balanceChecks,
      issues,
      ranges,
      years,
    };
  }

  private yearReports(): TaxYearReport[] {
    return this.jurisdiction.buildYearReports({
      disposals: this.disposals,
      incomes: this.incomes,
      capitalIncome: this.settled.records,
      issues: this.issues,
      pay: this.neutral.filter((e) => e.kind === 'pay-received'),
      settings: this.settings,
      taxInputs: this.taxInputs,
    });
  }

  /** Movements without a counterpart that fit together: named with the questions about them, linked only by the user. */
  private proposeLinks(transactions: readonly Transaction[]): void {
    const byId = new Map(transactions.map((t) => [t.id, t]));
    // an amount: only a part of the movement is without a counterpart, the rest of it is linked
    const open = this.issues.filter((i) => (i.code === 'unmatched-withdrawal' || i.code === 'unmatched-deposit') && i.amount === undefined);
    const sets = suggestTransferLinks(open.flatMap((i) => byId.get(i.txIds[0]!) ?? []), this.settings, this.overrides.rejectedTransferLinks);
    const setOf = new Map(sets.flatMap((links) => links.flatMap((l) => [l.withdrawalId, l.depositId].map((id) => [id, links] as const))));
    const rowsOf = (ids: string[]) => [...new Set(ids)].map((id) => {
      const t = byId.get(id)!;
      return { amount: (t.outgoing ?? t.incoming)!, wallet: t.wallet, date: berlinDateOf(t.timestamp) };
    });
    for (const issue of open) {
      const links = setOf.get(issue.txIds[0]!);
      if (!links) continue;
      issue.links = links;
      const advice = issue.explanation.findIndex((s) => s.kind === 'advice');
      issue.explanation.splice(advice, 0, step('fact', 'issue.fittingLinks', { left: rowsOf(links.map((l) => l.withdrawalId)), arrived: rowsOf(links.map((l) => l.depositId)) }), step('advice', 'advice.fittingLinks', {}));
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Helpers                                                                */
  /* ---------------------------------------------------------------------- */

  tokenRate(token: AssetAmount, coins: AssetAmount, timestamp: number): void {
    if (new Decimal(token.amount).isZero()) return;
    const perToken = new Decimal(coins.amount).dividedBy(token.amount).toSignificantDigits(18).toString();
    const last = this.tokenRates.filter((r) => r.token === token.asset).at(-1);
    if (last?.asset === coins.asset && last.perToken === perToken) return;
    this.tokenRates.push({ token: token.asset, asset: coins.asset, perToken, since: timestamp });
  }

  nextId(prefix: string): string {
    return `${prefix}${++this.counter}`;
  }

  get m() {
    return this.jurisdiction.mechanics;
  }

  /** Is this asset tracked with lots (crypto always, foreign fiat if enabled, EUR never)? */
  tracked(asset: AssetSymbol): boolean {
    if (asset === BASE_CURRENCY) return false;
    return !isFiat(asset) || this.settings.trackForeignFiat;
  }

  issue(
    code: IssueCode,
    severity: IssueSeverity,
    txIds: string[],
    timestamp: number,
    explanation: Explanation,
    extra: IssueDetails = {},
  ): PendingIssue {
    const issue = { id: this.nextId('I'), code, severity, txIds, timestamp, explanation, ...extra };
    this.issues.push(issue);
    return issue;
  }

  confirmed(txId: string, what: ConfirmedAssumption): boolean {
    return this.overrides.confirmed?.[confirmKey(txId, what)] === true;
  }

  /** Market value, with the price the user chose where two exchanges disagree. */
  market(amount: AssetAmount, timestamp: number, txId: string): Valuation {
    return valueAmount(amount, timestamp, this.prices, this.overrides.priceChoices?.[priceChoiceKey(txId, amount.asset)]);
  }

  /** Market value that must exist (a missing price is an issue); `uses` = what the value counts for (see `doubt`). */
  value(amount: AssetAmount, timestamp: number, txId: string, uses: PriceUse[] = []): Valuation {
    const v = this.market(amount, timestamp, txId);
    if (!isPriced(v)) {
      this.issue('missing-price', 'error', [txId], timestamp, [
        step('warning', 'issue.missingPrice', { amount, date: berlinDateOf(timestamp) }, this.m.valuation),
        step('advice', 'advice.missingPrice', {}),
      ], { asset: amount.asset });
    }
    this.doubt(v, txId, timestamp, uses);
    return v;
  }

  /**
   * A second exchange's price far from the one used (valuate.ts, PRICE_CHECK_TOLERANCE)
   * becomes an "uncertain-price" issue with both prices, unless the user already chose
   * one. `uses` says where the value counts, for the impact; a value that counts nowhere
   * (e.g. a fee left neutrally) raises nothing.
   */
  private doubt(v: Valuation, txId: string, timestamp: number, uses: PriceUse[]): void {
    const other = uses.length > 0 ? doubtedBy(v) : undefined;
    const point = v.price;
    if (other === undefined || !point?.check) return;
    const key = priceChoiceKey(txId, v.amount.asset);
    const known = this.doubts.get(key);
    if (known) {
      // the same coins valued again in the transaction (e.g. a payment and its fee): same price, more uses
      const seen = new Set(known.price!.uses.map((u) => JSON.stringify(u)));
      known.price!.uses.push(...uses.filter((u) => !seen.has(JSON.stringify(u))));
      return;
    }
    const check = point.check;
    const issue = this.issue(
      'uncertain-price',
      'warning',
      [txId],
      timestamp,
      [
        step(
          'warning',
          'issue.uncertainPrice',
          {
            amount: v.amount,
            date: berlinDateOf(timestamp),
            provider: point.source.provider,
            pair: point.source.pair,
            unitPrice: point.eur,
            eur: v.eur.toString(),
            checkProvider: check.provider,
            checkPair: check.pair,
            checkUnitPrice: check.eur,
            checkEur: other.toString(),
            deviation: check.deviation,
          },
          this.m.valuation,
        ),
        step('advice', 'advice.uncertainPrice', {}),
      ],
      { asset: v.amount.asset, amount: v.amount.amount, price: { point: { ...point, check }, valueEur: v.eur.toString(), checkValueEur: other.toString(), uses: [...uses] } },
    );
    this.doubts.set(key, issue);
  }

  manual(txId: string, amount: AssetAmount): Valuation | undefined {
    const eur = this.overrides.transactionValuesEur?.[txId];
    if (eur === undefined) return undefined;
    // the value was given for all the platform credited, a part of which it kept back
    const credited = this.input.credited(txId);
    return manualValuation(amount, credited ? new Decimal(eur).times(amount.amount).dividedBy(credited.amount).toString() : eur, reasonText(this.overrides, txId, 'value'));
  }

  /* ---------------------------------------------------------------------- */
  /* Event dispatch                                                         */
  /* ---------------------------------------------------------------------- */

  private process(event: EngineEvent): void {
    const tx = event.type === 'tx' ? event.tx : event.type === 'linked-trade' ? event.outgoingTx : event.type === 'arrival' ? event.deposit : event.withdrawal;
    this.lots.setContext({ txId: tx.id, timestamp: event.timestamp });
    switch (event.type) {
      case 'transfer':
      case 'departure': {
        const { withdrawal, deposit, match } = event;
        return this.transfer(withdrawal, deposit, match, event.type === 'departure');
      }
      case 'arrival':
        return this.arrival(event.deposit, event.match, this.away.get(event.match) ?? []);
      case 'linked-trade': {
        const given = berlinDateOf(event.outgoingTx.timestamp);
        const received = berlinDateOf(event.incomingTx.timestamp);
        const dated = given === received ? [] : [
          step('assumption', 'trade.linkedAcrossDays', {
            out: event.outgoingTx.outgoing!,
            outWallet: event.outgoingTx.wallet,
            inn: event.incomingTx.incoming!,
            inWallet: event.incomingTx.wallet,
            given,
            received,
          }),
        ];
        return this.trade({
          steps: dated,
          txIds: [event.outgoingTx.id, event.incomingTx.id],
          primaryId: event.outgoingTx.id,
          timestamp: event.timestamp,
          out: event.outgoingTx.outgoing!,
          outWallet: event.outgoingTx.wallet,
          inn: event.incomingTx.incoming!,
          inWallet: event.incomingTx.wallet,
          fees: [event.outgoingTx, event.incomingTx].flatMap((t) => (t.fee ? [{ amount: t.fee, wallet: t.wallet }] : [])),
          margin: false,
        });
      }
      case 'tx':
        if (this.sales.has(event.tx.id)) return this.sales.process(event.tx);
        return this.single(event.tx, this.jurisdiction.treatment(event.tx, this.settings));
    }
  }

  private single(tx: Transaction, t: Treatment): void {
    switch (t.kind) {
      case 'trade':
        if (!tx.outgoing || !tx.incoming) {
          this.issue('unsupported-transaction', 'error', [tx.id], tx.timestamp, [
            step('warning', 'issue.incompleteTrade', { wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }),
          ]);
          return;
        }
        return this.trade({
          txIds: [tx.id],
          primaryId: tx.id,
          timestamp: tx.timestamp,
          out: tx.outgoing,
          outWallet: tx.wallet,
          inn: tx.incoming,
          inWallet: tx.wallet,
          fees: tx.fee ? [{ amount: tx.fee, wallet: tx.wallet }] : [],
          // A liquidation closes what was traded on margin in the same wallet: its interest belongs to this sale.
          margin: t.margin === true || (t.forced !== undefined && this.marginWallets.has(tx.wallet)),
          ...(t.forced ? { forced: t.forced } : {}),
          byHand: isManualEntry(tx) && tx.label === 'trade',
        });
      case 'income':
        return this.income(tx, t.category, t.regime);
      case 'free-acquisition':
        return this.freeAcquisition(tx, t.origin, t.newHoldingReceipt === true);
      case 'acquire-at-market':
        return t.origin === 'pay' ? this.acquireAtMarket(tx, t.origin, t.pay) : this.acquireAtMarket(tx, t.origin);
      case 'hard-fork':
        return this.hardFork(tx);
      case 'migration':
        return this.migration(tx);
      case 'disposal':
        return this.standaloneDisposal(tx, t.disposalKind);
      case 'neutral-outflow':
        return this.neutralOutflow(tx, t.neutralKind);
      case 'derivative':
        return this.settled.derivative(tx, t);
      case 'prediction':
        return this.settled.prediction(tx, t);
      case 'margin-fee': {
        const fee = tx.outgoing ?? tx.fee;
        // No coins are bought and sold on margin here: the fee belongs to results settled in cash.
        if (!fee || !this.marginWallets.has(tx.wallet)) return this.settled.derivative(tx, { kind: 'derivative', result: 'fee', lossSettlement: t.lossSettlement });
        return this.margin.charged(tx, fee);
      }
      case 'loan':
        return t.direction === 'received' ? this.loans.received(tx) : this.loans.repaid(tx);
      case 'receipt':
        // Euros on one side: the token (or the coins) is bought or sold.
        if (!this.tracked(tx.outgoing!.asset) || !this.tracked(tx.incoming!.asset)) return this.single(tx, { kind: 'trade' });
        return this.receipts.process(tx, t.pool, t.incomeRegime);
      case 'protocol':
        return t.direction === 'in' ? this.protocols.deposit(tx) : this.protocols.withdrawal(tx, t.incomeRegime, (row) => this.acquireAtMarket(row, 'deposit-unknown'));
      case 'money-interest':
        return this.moneyInterest(tx);
      case 'ignore':
        // Euros need no record, coins paid as a fee on their row do.
        if (tx.fee && !isFiat(tx.fee.asset)) this.feeOfReceipt(tx);
        return;
      case 'unsupported':
        this.issue('unsupported-transaction', 'error', [tx.id], tx.timestamp, [
          step('warning', 'issue.unsupported', { rawLabel: tx.source.rawLabel, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }),
        ], { wallet: tx.wallet });
        return;
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Disposals (the heart of § 23)                                          */
  /* ---------------------------------------------------------------------- */

  dispose(p: DisposalInput): Disposal {
    const date = berlinDateOf(p.timestamp);
    const qty = d(p.amount.amount);
    const asset = p.amount.asset;
    const { slices, shortfall: lacking, steps: source } = p.position
      ? { slices: [this.unboughtSlice(p, qty, p.position.cost, 'position')], shortfall: ZERO, steps: [] }
      : this.take(p.wallet, asset, qty, p.txId, { select: p.select, pledgedFirst: p.kind === 'liquidation' && !p.margin });
    const explanation: Explanation = [];

    const whatKey = ({ sale: 'disposal.sale', swap: 'disposal.swap', payment: 'disposal.payment', fee: 'disposal.fee', settlement: 'disposal.settlement', liquidation: 'disposal.liquidation', lost: 'disposal.lost', position: 'disposal.position' } as const)[p.kind];
    explanation.push(step('fact', whatKey, { amount: p.amount, wallet: p.wallet, date, received: p.counter ?? null }));
    explanation.push(...p.steps);
    explanation.push(
      p.kind === 'swap'
        ? step('rule', 'disposal.swapRule', { received: p.counter ?? null }, this.m.swap)
        : p.kind === 'fee'
          ? step('rule', 'disposal.feeRule', {}, this.m.networkFee)
          : p.kind === 'settlement'
            ? step('rule', 'disposal.settlementRule', {}, this.m.derivativeSettlement)
            : p.kind === 'liquidation'
              ? step('rule', 'disposal.liquidationRule', {}, this.m.liquidation)
              : p.kind === 'lost'
                ? step('assumption', 'disposal.lostRule', {}, this.m.lost)
                : p.kind === 'position'
                  ? step('rule', 'prediction.asSale', {}, this.m.prediction)
                  : step('rule', 'disposal.saleRule', {}, this.m.disposal),
    );
    if (p.margin && p.kind !== 'fee') explanation.push(step('rule', 'margin.rule', {}, this.m.margin));
    if (p.fees.greaterThan(0)) explanation.push(step('calculation', 'disposal.fees', { fees: p.fees.toString() }, this.m.fees));
    explanation.push(...source);

    const parts: LotSlice[] = [...slices];
    // A difference of rounding belongs to the last coins sold; with none there at all it stays an assumption, but no error.
    const rounding = lacking.greaterThan(0) && onlyRounding(lacking, p.proceeds.times(lacking).dividedBy(qty));
    const last = rounding ? parts.pop() : undefined;
    const shortfall = last ? ZERO : lacking;
    if (last) {
      parts.push({ ...last, amount: last.amount.plus(lacking) });
      explanation.push(step('fact', 'disposal.heldLess', { amount: amt(asset, lacking), wallet: p.wallet }, this.m.missingHistory));
    }
    // Margin: what the wallet does not have was lent by the exchange. Otherwise its purchase is missing:
    // crypto counts as bought today for 0 € (conservative), fiat without a gain.
    const lent = p.margin === true && shortfall.greaterThan(0);
    const missing = !lent && shortfall.greaterThan(0);
    if (shortfall.greaterThan(0)) {
      const cost = missing && isFiat(asset) ? p.proceeds.times(shortfall).dividedBy(qty) : ZERO;
      parts.push(this.unboughtSlice(p, shortfall, cost, lent ? 'loan' : 'missing-history'));
    }
    if (missing) {
      const fiat = isFiat(asset);
      const later = fiat ? { steps: [] } : this.arrivedLater(p.wallet, asset, p.timestamp, shortfall);
      explanation.push(
        ...later.steps,
        step('assumption', fiat ? 'disposal.missingHistoryFiat' : 'disposal.missingHistory', { amount: amt(asset, shortfall), wallet: p.wallet }, this.m.missingHistory),
      );
      this.issue('missing-history', rounding ? 'info' : fiat ? 'warning' : 'error', [p.txId], p.timestamp, [
        step('warning', 'issue.missingHistory', { amount: amt(asset, shortfall), wallet: p.wallet, date }, this.m.missingHistory),
        ...later.steps,
        step('assumption', fiat ? 'issue.assumedNoCurrencyGain' : 'issue.assumedZeroCost', {}, this.m.missingHistory),
      ], { wallet: p.wallet, asset, amount: shortfall.toString(), ...(later.laterArrival ? { laterArrival: later.laterArrival } : {}) });
    }

    const amounts = parts.map((s) => s.amount);
    const [proceeds, fees] = [divideEuros(p.proceeds, amounts), divideEuros(p.fees, amounts)];
    const matches = parts.map((s, i) => this.match(p, date, s, proceeds[i]!, fees[i]!));
    const borrowed = matches.filter((x) => x.short === 'open');
    if (borrowed.length > 0) {
      const amount = amt(asset, borrowed.reduce((acc, x) => acc.plus(x.amount), ZERO));
      explanation.push(step('rule', 'short.sold', { amount, wallet: p.wallet, lender: lent ? 'exchange' : 'loan' }, this.m.shortSale));
    }
    if (isNft(asset)) explanation.push(step('rule', 'disposal.nft', { asset }, this.m.nft));
    else if (!p.position && slices.length > 1 && this.lots.isPoolShare(asset)) explanation.push(step('rule', 'disposal.poolShare', { asset }, this.m.liquidityPool));
    else if (!p.position && matches.some((x) => !x.short)) {
      explanation.push(
        step('rule', 'disposal.fifo', {
          lots: slices.length,
          wallet: this.settings.costBasisScope === 'per-wallet' ? p.wallet : null,
        }, this.m.costBasisOrder),
      );
    }

    explanation.push(...this.forkedCostSteps(asset, slices));

    const { result, steps } = resultOf(p.proceeds, p.fees, matches, this.m);
    explanation.push(...steps);
    const disposal: Disposal = {
      id: this.nextId('D'),
      txId: p.txId,
      timestamp: p.timestamp,
      date,
      taxYear: yearOf(date),
      wallet: p.wallet,
      asset,
      amount: p.amount.amount,
      kind: p.kind,
      ...(p.counter ? { counterAsset: p.counter.asset, counterAmount: p.counter.amount } : {}),
      proceedsEur: p.proceeds.toString(),
      feesEur: p.fees.toString(),
      ...result,
      matches,
      hasMissingHistory: missing,
      ...(this.jurisdiction.outsideLiability?.(date, this.settings) ? { outsideLiability: true as const } : {}),
      explanation,
    };
    this.disposals.push(disposal);
    for (const x of borrowed) this.loans.soldShort(disposal, x, lent && x.originTxId === p.txId);
    return disposal;
  }

  /** Coins that cost less than when they were bought, because a hard fork took part of the cost: each fork named once. */
  private forkedCostSteps(asset: AssetSymbol, slices: readonly LotSlice[]): ExplanationStep[] {
    const forks = new Map(slices.flatMap((s) => s.lot.splits ?? []).map((f) => [`${f.asset} ${f.date}`, f]));
    return [...forks.values()].map((f) => step('fact', 'disposal.forkedCost', { asset, coin: f.asset, date: f.date, share: f.share.toString() }, this.m.hardFork));
  }

  /** One lot's part of a disposal, with its part of the proceeds and fees. */
  private match(p: DisposalInput, date: LocalDate, s: LotSlice, proceeds: Decimal, fees: Decimal): LotMatch {
    const asset = p.amount.asset;
    const base = {
      lotId: s.lot.id,
      asset,
      amount: s.amount.toString(),
      acquiredIn: s.lot.acquiredIn,
      acquiredAt: s.lot.acquiredAt,
      acquiredDate: s.lot.acquiredDate,
      origin: s.lot.origin,
      originTxId: s.lot.originTxId,
      proceedsEur: proceeds.toString(),
      feesEur: fees.toString(),
    };
    if (s.lot.origin === 'loan') {
      // Borrowed units: what they cost is known when they are replaced (see mechanics/loans.ts).
      const holding = this.jurisdiction.assessShortSale({ acquiredDate: date, asset }, date, this.settings);
      return {
        ...base,
        costEur: openShortCost(base).toString(),
        gainEur: '0',
        daysHeld: 0,
        taxFreeFrom: null,
        taxable: holding.taxable,
        ...(holding.regime ? { regime: holding.regime } : {}),
        short: 'open',
        holding: step('assumption', 'holding.shortOpen', { sold: date }, this.m.shortSale),
      };
    }
    const holding = this.jurisdiction.assessHolding({ acquiredDate: s.lot.acquiredDate, origin: s.lot.origin, asset }, date, this.settings);
    return {
      ...base,
      costEur: s.cost.toString(),
      gainEur: proceeds.minus(s.cost).minus(fees).toString(),
      daysHeld: holding.daysHeld,
      taxFreeFrom: holding.taxFreeFrom,
      taxable: holding.taxable,
      ...(holding.regime ? { regime: holding.regime } : {}),
      holding: holding.explanation,
    };
  }

  /** Units sold without a lot: their purchase is missing in the data, or an exchange lent them. */
  private unboughtSlice(p: DisposalInput, amount: Decimal, cost: Decimal, origin: 'missing-history' | 'loan' | 'position'): LotSlice {
    return {
      amount,
      cost,
      outflow: { timestamp: p.timestamp, txId: p.txId, amount },
      lot: {
        id: this.nextId('M'),
        asset: p.amount.asset,
        wallet: p.wallet,
        acquiredIn: p.wallet,
        acquiredAt: p.timestamp,
        acquiredDate: berlinDateOf(p.timestamp),
        originalAmount: amount,
        remaining: ZERO,
        remainingCost: ZERO,
        origin,
        originTxId: p.txId,
        seq: 0,
        amount,
        cost,
        fees: ZERO,
        since: p.timestamp,
        sinceTxId: p.txId,
        outflows: [],
        costMoves: [],
      },
    };
  }

  acquire(p: AcquisitionInput) {
    return this.lots.add({
      asset: p.amount.asset,
      wallet: p.wallet,
      acquiredAt: p.acquiredAt ?? p.timestamp,
      amount: d(p.amount.amount),
      cost: p.cost,
      fees: p.fees,
      origin: p.origin,
      originTxId: p.txId,
    });
  }

  /**
   * Units of a wallet, and what its protocols still hold if the wallet has too few. A lender's liquidation takes the
   * coins pledged to it first (`pledgedFirst`), whatever else is in the wallet.
   */
  private take(wallet: WalletId, asset: AssetSymbol, amount: Decimal, txId: string, how: { select?: LotSelection | undefined; pledgedFirst?: boolean } = {}): TakenNeutrally {
    const pledged = how.pledgedFirst ? this.protocols.takeFrom(wallet, asset, amount, txId, 'pledged') : { slices: [], steps: [] };
    const rest = amount.minus(sumOfSlices(pledged.slices));
    const own = this.lots.consume(wallet, asset, rest, how.select);
    const slices = [...pledged.slices, ...own.slices];
    if (!own.shortfall.greaterThan(0)) return { slices, shortfall: own.shortfall, steps: pledged.steps };
    const more = this.protocols.takeFrom(wallet, asset, own.shortfall, txId);
    return {
      slices: [...slices, ...more.slices],
      shortfall: own.shortfall.minus(sumOfSlices(more.slices)),
      steps: [...pledged.steps, ...more.steps],
    };
  }

  /**
   * Coins of the asset that came into the wallet within {@link CLOCK_GAP_MS} after a moment it lacked them: the two
   * records' clocks may differ (a file read in another time zone, an exchange booking later), so the history need not be
   * incomplete. Named, never moved: the order of the data stays as it is.
   */
  /**
   * Coins of the asset arriving in the wallet soon after it lacked them: the step that names them and, when they cover
   * the shortfall, the moment just after the last one needed (for a time correction).
   */
  private arrivedLater(wallet: WalletId, asset: AssetSymbol, timestamp: number, shortfall: Decimal): { steps: ExplanationStep[]; laterArrival?: LaterArrival } {
    const soon = (this.arrivals.get(`${wallet}\u0000${asset}`) ?? []).filter((a) => a.timestamp > timestamp && a.timestamp - timestamp <= CLOCK_GAP_MS);
    if (soon.length === 0) return { steps: [] };
    const amount = soon.reduce((sum, a) => sum.plus(a.amount), ZERO);
    const steps = [step('fact', 'issue.arrivedLater', { amount: amt(asset, amount), wallet, seconds: Math.round((soon[0]!.timestamp - timestamp) / 1000) }, this.m.missingHistory)];
    let covered = ZERO;
    const needed: Arrival[] = [];
    for (const a of soon) {
      if (!covered.lessThan(shortfall)) break;
      needed.push(a);
      covered = covered.plus(a.amount);
    }
    if (covered.lessThan(shortfall)) return { steps };
    return { steps, laterArrival: { txIds: needed.map((a) => a.txId), at: needed.at(-1)!.timestamp + 1000 } };
  }

  /** Coins leave without a disposal (gift, lost, transfer out of scope, neutral fee, conversion). */
  removeNeutral(wallet: WalletId, amount: AssetAmount, txId: string, timestamp: number, pledgedFirst = false): TakenNeutrally {
    const taken = this.take(wallet, amount.asset, d(amount.amount), txId, { pledgedFirst });
    if (taken.shortfall.greaterThan(0) && !isFiat(amount.asset)) {
      if (onlyRounding(taken.shortfall)) return { ...taken, steps: [...taken.steps, this.heldLess(wallet, amt(amount.asset, taken.shortfall))] };
      const later = this.arrivedLater(wallet, amount.asset, timestamp, taken.shortfall);
      this.issue('missing-history', 'warning', [txId], timestamp, [
        step('warning', 'issue.outflowShortfall', { amount: amt(amount.asset, taken.shortfall), wallet, date: berlinDateOf(timestamp) }, this.m.missingHistory),
        ...later.steps,
      ], { wallet, asset: amount.asset, amount: taken.shortfall.toString(), ...(later.laterArrival ? { laterArrival: later.laterArrival } : {}) });
    }
    return taken;
  }

  /* ---------------------------------------------------------------------- */
  /* Trades                                                                 */
  /* ---------------------------------------------------------------------- */

  private trade(p: TradeInput): void {
    const { out, inn, timestamp } = p;
    const outTracked = this.tracked(out.asset);
    const inTracked = this.tracked(inn.asset);
    if (!outTracked && !inTracked) {
      if (out.asset !== inn.asset && !this.confirmed(p.primaryId, 'foreign-currency')) {
        this.issue('foreign-currency', 'info', p.txIds, timestamp, [
          step('fact', 'issue.fiatExchange', { out, inn }, this.m.foreignCurrency),
        ]);
      }
      // the money is not followed, coins paid as the fee are sold all the same
      for (const { amount, wallet } of p.fees) if (this.tracked(amount.asset)) this.feePaid(amount, wallet, timestamp, p.primaryId, 'trade', p.margin);
      return;
    }

    if (out.asset === inn.asset && !p.margin && !p.forced) return this.sameCoin(p);

    // 1. Value both legs. A euro leg is exact; otherwise market prices.
    const manual = this.manual(p.primaryId, out);
    const outV = out.asset === BASE_CURRENCY ? valueAmount(out, timestamp, this.prices) : undefined;
    const inV = inn.asset === BASE_CURRENCY ? valueAmount(inn, timestamp, this.prices) : undefined;
    const eurLeg = outV ?? inV;
    const fiatLeg = !eurLeg
      ? [out, inn].filter((a) => isFiat(a.asset)).map((a) => this.value(a, timestamp, p.primaryId))[0]
      : undefined;
    let proceedsV: Valuation; // what the disposed asset was sold for (BMF Rz. 58: market value of what was received)
    let costV: Valuation; // what the acquired asset cost (BMF Rz. 59: market value of what was given)
    // the user says that the two sides are right although they are worth very different amounts
    const kept = () => [step('fact', 'issue.confirmed', { what: 'unusual-trade-price' })];
    let looked: ExplanationStep[] = p.byHand && !manual && this.confirmed(p.primaryId, 'unusual-trade-price') ? kept() : [];
    if (manual) {
      proceedsV = costV = manual;
    } else if (eurLeg || fiatLeg) {
      proceedsV = costV = { ...(eurLeg ?? fiatLeg)!, method: eurLeg ? 'trade-eur-leg' : (fiatLeg!.method) };
    } else {
      const inMarket = this.market(inn, timestamp, p.primaryId);
      const outMarket = this.market(out, timestamp, p.primaryId);
      if (p.forced) {
        // The platform's price, in the coin it settles in, for both sides: at market value for the other side, a price
        // below the market would count as a loss twice (on the coins taken, and later on what they brought).
        const [price, other] = isQuote(out.asset) && !isQuote(inn.asset) ? [outMarket, inMarket] : [inMarket, outMarket];
        proceedsV = costV = isPriced(price) ? price : other;
      } else {
        proceedsV = isPriced(inMarket) ? inMarket : outMarket;
        costV = isPriced(outMarket) ? outMarket : inMarket;
      }
      if (!isPriced(proceedsV)) this.value(inn, timestamp, p.primaryId); // records the missing-price issue
      for (const v of new Set([proceedsV, costV])) {
        const uses: PriceUse[] = [];
        if (v === proceedsV && outTracked) uses.push({ kind: 'proceeds', asset: out.asset });
        if (v === costV && inTracked) uses.push({ kind: 'cost', asset: inn.asset });
        this.doubt(v, p.primaryId, timestamp, uses);
      }
      // two exchanges that disagree about one of the coins are asked about first: the answer may settle this, too
      const doubted = [out, inn].some((a) => this.doubts.has(priceChoiceKey(p.primaryId, a.asset)));
      if (!p.forced && !doubted) {
        const unusual = p.byHand ? undefined : flagUnusualSwapPrices(this, { txIds: p.txIds, timestamp, wallet: p.outWallet, out: outMarket, inn: inMarket });
        if (unusual && 'confirmed' in unusual) looked = kept();
        else if (unusual?.counted) {
          // no market price of these coins was found for the other side: that of the first counts for both (BMF Rz. 58 S. 3)
          proceedsV = costV = unusual.counted;
          looked = [unusual.assumed];
        }
      }
    }
    const valuationSteps: ExplanationStep[] = [...(p.steps ?? []), valuationStep(proceedsV, this.m.valuation)];
    if (costV !== proceedsV) valuationSteps.push(valuationStep(costV, this.m.valuation));
    valuationSteps.push(...looked);
    if (p.forced && !manual && !eurLeg && !fiatLeg) valuationSteps.push(step('rule', 'liquidation.price', {}, this.m.liquidation));
    if (!manual && (isNft(out.asset) || isNft(inn.asset))) valuationSteps.push(step('rule', 'trade.nft', { asset: isNft(inn.asset) ? inn.asset : out.asset }, this.m.nft));

    // 2. Fees. The coin of the fee decides how it is paid: same asset as given → part of what was given;
    //    same asset as received → fewer units received; EUR / third asset → valued separately.
    //    Who bears it is a question of law where something is sold and something bought.
    let disposeAmount = d(out.amount);
    let receiveAmount = d(inn.amount);
    let feeEur = ZERO;
    /** The part of `feeEur` that made the units received fewer. */
    let feeInUnitsEur = ZERO;
    let proceedsExtra = ZERO;
    const feeSteps: ExplanationStep[] = [];
    for (const { amount: fee, wallet } of p.fees) {
      const feeQty = d(fee.amount);
      let eur: Decimal;
      if (fee.asset === out.asset && outTracked && wallet === p.outWallet) {
        disposeAmount = disposeAmount.plus(feeQty);
        eur = proceedsV.eur.times(feeQty).dividedBy(d(out.amount));
        proceedsExtra = proceedsExtra.plus(eur);
        feeSteps.push(step('fact', 'trade.feeInGivenAsset', { fee, feeEur: eur.toString() }, this.m.fees));
      } else if (fee.asset === inn.asset && inTracked && wallet === p.inWallet) {
        const { taken, left, rest } = feeOnArrival(receiveAmount, feeQty);
        receiveAmount = left;
        eur = costV.eur.times(taken).dividedBy(d(inn.amount));
        feeInUnitsEur = feeInUnitsEur.plus(eur);
        if (taken.greaterThan(0)) feeSteps.push(step('fact', 'trade.feeInReceivedAsset', { fee: amt(fee.asset, taken), feeEur: eur.toString() }, this.m.fees));
        if (rest.greaterThan(0)) {
          const beyond = amt(fee.asset, rest);
          const note = step('fact', 'fee.beyondArrival', { fee, arrived: inn, rest: beyond }, this.m.fees);
          const restEur = this.feePaid(beyond, wallet, timestamp, p.primaryId, 'trade', p.margin, [note]);
          eur = eur.plus(restEur);
          feeSteps.push(note, step('fact', 'trade.feeSeparate', { fee: beyond, feeEur: restEur.toString() }, this.m.fees));
        }
      } else {
        eur = this.feePaid(fee, wallet, timestamp, p.primaryId, 'trade', p.margin);
        feeSteps.push(step('fact', 'trade.feeSeparate', { fee, feeEur: eur.toString() }, this.m.fees));
      }
      feeEur = feeEur.plus(eur);
    }

    const bearer = p.fees.length > 0 && outTracked && inTracked ? this.jurisdiction.tradeFee({ given: out.asset, received: inn.asset }, this.settings) : undefined;
    const feeIsSellingCost = bearer ? bearer.side === 'sale' : outTracked;
    if (bearer) feeSteps.push(step('rule', feeIsSellingCost ? 'trade.feeOfSale' : 'trade.feeOfPurchase', { asset: feeIsSellingCost ? out.asset : inn.asset }, bearer.rule));

    // 3. Dispose of what was given (if it is a tracked asset).
    if (outTracked && p.forced === 'neutral') {
      this.liquidatedNeutral(p.primaryId, timestamp, p.outWallet, amt(out.asset, disposeAmount), inn);
    } else if (outTracked) {
      const disposal = this.dispose({
        txId: p.primaryId,
        timestamp,
        wallet: p.outWallet,
        amount: amt(out.asset, disposeAmount),
        kind: p.forced ? 'liquidation' : isFiat(inn.asset) ? 'sale' : 'swap',
        proceeds: proceedsV.eur.plus(proceedsExtra),
        fees: feeIsSellingCost ? feeEur : ZERO,
        counter: inn,
        steps: [...valuationSteps, ...feeSteps],
        margin: p.margin,
      });
      if (p.margin) this.margin.sold(disposal);
    }

    // 4. Acquire what was received (if tracked).
    if (inTracked && receiveAmount.isZero() && !outTracked) {
      // Bought with money and gone at once: no lot and no sale would tell where the money went.
      const nothing = step('fact', 'trade.nothingLeft', { amount: inn, spent: costV.eur.toString() }, this.m.fees);
      this.neutralEvent({ kind: 'transfer-fee', txIds: p.txIds, timestamp, wallet: p.inWallet, amount: amt(inn.asset, ZERO), explanation: [...valuationSteps, ...feeSteps, nothing], valueEur: costV.eur });
    }
    if (inTracked && receiveAmount.greaterThan(0)) {
      // Fewer units arrived: they cost all that was given, or their share of it if the rest is a selling cost.
      // A fee paid beside them adds to their cost, unless it is a selling cost.
      const fees = feeIsSellingCost ? ZERO : feeEur.minus(feeInUnitsEur);
      const cost = feeIsSellingCost ? costV.eur.times(receiveAmount).dividedBy(d(inn.amount)) : costV.eur.plus(fees);
      const purchase = { txId: p.primaryId, timestamp, wallet: p.inWallet, amount: amt(inn.asset, receiveAmount), cost, fees, origin: isFiat(out.asset) ? ('purchase' as const) : ('swap' as const) };
      if (!p.margin) {
        this.acquire(purchase);
        return;
      }
      const own = this.loans.coverByPurchase(purchase);
      if (own.amount.greaterThan(0)) this.margin.boughtLot(this.acquire({ ...purchase, amount: amt(inn.asset, own.amount), cost: own.cost, fees: fees.times(own.amount).dividedBy(receiveAmount) }));
    }
  }

  /**
   * The same coin on both sides: an internal move recorded as a trade. No sale (nothing goes to somebody else or into
   * another coin); what is missing afterwards is the fee, what is more has an unknown source. Asked about.
   */
  private sameCoin(p: TradeInput): void {
    const { out, inn, timestamp, primaryId } = p;
    const difference = d(out.amount).minus(inn.amount);
    const moved = amt(out.asset, Decimal.min(d(out.amount), d(inn.amount)));
    const explanation: Explanation = [
      ...(p.steps ?? []),
      step('fact', 'issue.sameCoinTrade', { out, inn, wallet: p.outWallet, date: berlinDateOf(timestamp) }),
      step('rule', 'sameCoin.noSale', {}, this.m.swap),
    ];
    const lots = p.outWallet === p.inWallet ? undefined : this.lots.move(p.outWallet, p.inWallet, out.asset, d(moved.amount));
    if (lots?.shortfall.greaterThan(0)) explanation.push(this.movedMoreThanHeld(p.txIds, p.outWallet, amt(out.asset, lots.shortfall), timestamp));
    if (difference.greaterThan(0)) {
      const less = step('fact', 'sameCoin.less', { amount: amt(out.asset, difference) });
      explanation.push(less);
      this.feePaid(amt(out.asset, difference), p.outWallet, timestamp, primaryId, 'trade', false, [less]);
    } else if (difference.lessThan(0)) {
      const more = amt(out.asset, difference.negated());
      const v = this.value(more, timestamp, primaryId, [{ kind: 'cost', asset: more.asset }]);
      this.acquire({ txId: primaryId, timestamp, wallet: p.inWallet, amount: more, cost: v.eur, origin: 'deposit-unknown' });
      explanation.push(step('assumption', 'sameCoin.more', { amount: more, value: v.eur.toString() }, this.m.unknownDeposit));
    }
    for (const { amount, wallet } of p.fees) this.feePaid(amount, wallet, timestamp, primaryId, 'trade');
    const confirmed = this.confirmed(primaryId, 'same-coin-trade');
    if (confirmed) explanation.push(step('fact', 'issue.confirmed', { what: 'same-coin-trade' }));
    this.neutralEvent({ kind: 'transfer', txIds: p.txIds, timestamp, wallet: p.outWallet, toWallet: p.inWallet, amount: moved, explanation, ...(lots ? { slices: lots.slices } : {}) });
    if (confirmed) return;
    this.issue('same-coin-trade', 'warning', p.txIds, timestamp, [...explanation.map((s) => (s.message.key === 'issue.sameCoinTrade' ? { ...s, kind: 'warning' as const } : s)), step('advice', 'advice.sameCoinTrade', {})], { wallet: p.outWallet, asset: out.asset, amount: out.amount });
  }

  /** Collateral taken in a forced liquidation that counts as no sale (setting): it leaves with its lots, without a gain or loss. */
  private liquidatedNeutral(txId: string, timestamp: number, wallet: WalletId, amount: AssetAmount, received: AssetAmount | null): void {
    const { slices, steps } = this.removeNeutral(wallet, amount, txId, timestamp, !this.marginWallets.has(wallet));
    const explanation = [
      step('fact', 'disposal.liquidation', { amount, wallet, date: berlinDateOf(timestamp), received }),
      step('assumption', 'neutral.liquidation', {}, this.m.liquidation),
      ...steps,
    ];
    this.neutralEvent({ kind: 'liquidation', txIds: [txId], timestamp, wallet, amount, explanation, slices });
  }

  /**
   * A fee paid separately (EUR or another asset). Crypto / foreign fiat fees are
   * either a disposal of the fee coins or a neutral outflow (setting).
   * Returns the fee's euro value.
   */
  feePaid(fee: AssetAmount, wallet: WalletId, timestamp: number, txId: string, context: 'trade' | 'network' | 'receipt' = 'trade', margin = false, more: ExplanationStep[] = []): Decimal {
    if (fee.asset === BASE_CURRENCY) {
      // Euros paid for moving coins: no sale and no cost of one, but the user should not have to wonder where they went.
      if (context === 'network' && !margin) {
        this.neutralEvent({ kind: 'transfer-fee', txIds: [txId], timestamp, wallet, amount: fee, valueEur: d(fee.amount), explanation: [step('rule', 'fee.euroNotDeducted', { fee }, this.m.networkFee), ...more] });
      }
      return d(fee.amount);
    }
    // A manual value on a transfer/withdrawal can only mean its fee; on trades and receipts it means the trade or the coins received.
    const disposal = this.tracked(fee.asset) && this.settings.cryptoFeeTreatment === 'disposal' && !(isFiat(fee.asset) && context !== 'trade');
    const v = (context === 'network' ? this.manual(txId, fee) : undefined) ?? this.value(fee, timestamp, txId, disposal ? [{ kind: 'proceeds', asset: fee.asset }] : []);
    if (!this.tracked(fee.asset)) return v.eur;
    if (disposal) {
      this.dispose({
        txId,
        timestamp,
        wallet,
        amount: fee,
        kind: 'fee',
        proceeds: v.eur,
        fees: ZERO,
        steps: [valuationStep(v, this.m.valuation), step('fact', margin ? 'fee.margin' : context === 'trade' ? 'fee.trade' : 'fee.network', {}), ...more],
        margin,
      });
    } else {
      const { slices, steps } = this.removeNeutral(wallet, fee, txId, timestamp);
      this.neutralEvent({
        kind: 'transfer-fee',
        txIds: [txId],
        timestamp,
        wallet,
        amount: fee,
        explanation: [step('rule', 'neutral.feeNeutral', { amount: fee, wallet }, this.m.networkFee), ...more, ...steps],
        valueEur: v.eur,
        slices,
      });
    }
    return v.eur;
  }

  /* ---------------------------------------------------------------------- */
  /* Transfers & neutral movements                                          */
  /* ---------------------------------------------------------------------- */

  neutralEvent(p: NeutralInput): NeutralEvent {
    const date = berlinDateOf(p.timestamp);
    const event: NeutralEvent = {
      id: this.nextId('N'),
      txIds: p.txIds,
      timestamp: p.timestamp,
      date,
      taxYear: yearOf(date),
      kind: p.kind,
      wallet: p.wallet,
      ...(p.toWallet ? { toWallet: p.toWallet } : {}),
      asset: p.amount.asset,
      amount: p.amount.amount,
      ...(p.valueEur ? { valueEur: p.valueEur.toString() } : {}),
      ...(p.slices && p.slices.length > 0 ? { lots: p.slices.map(toMovement) } : {}),
      ...(p.pay ? { pay: p.pay } : {}),
      ...(p.pricedAt !== undefined && p.pricedAt !== p.timestamp ? { pricedAt: p.pricedAt } : {}),
      explanation: p.explanation,
    };
    this.neutral.push(event);
    return event;
  }

  /**
   * Coins move between own wallets, or leave one and come back. `away`: they arrive later, in an event of its own
   * ({@link arrival}); until then they are in no wallet, and nothing sold there is one of them.
   */
  private transfer(w: Transaction, dep: Transaction, match: TransferMatch, away: boolean): void {
    const asset = w.outgoing!.asset;
    // the pair's own amounts: in a split, its part of the shared end
    const sent = d(match.sent);
    const received = d(match.received);
    // what arrived beyond that is no part of what left (`arrival`)
    const moved = this.takeOut(w, min(sent, received));
    if (away) this.away.set(match, moved.slices);
    else this.putIn(dep, asset, moved.slices, received.minus(sent));
    const across = acrossChains(w, dep);
    const bridge = across && { from: chainName(across.from), to: chainName(across.to) };
    const excess = roundingExcess(sent, received);
    const assumed = match.cameBack === true && match.how === 'auto';
    const confirmed = assumed && this.confirmed(w.id, 'came-back');
    const explanation: Explanation = [
      ...(match.how === 'manual' ? [step('fact', 'correction.transferLinked', {})] : []),
      ...(match.byHash ? [step('fact', 'transfer.sameHash', { hash: w.externalId!.trim() })] : []),
      ...(match.split ? [this.splitStep(match, w, dep)] : []),
      ...(match.late ? [step('assumption', 'transfer.late', { hours: Math.round((dep.timestamp - w.timestamp) / HOUR_MS) }, this.m.transfer)] : []),
      this.moveStep(w, dep, match, moved.slices, bridge),
      ...(bridge && w.wallet !== dep.wallet ? [step('fact', 'transfer.network', bridge)] : []),
      ...(excess.greaterThan(0) ? [step('fact', 'transfer.rounding', { sent: amt(asset, sent), received: amt(asset, received), excess: amt(asset, excess) })] : []),
      ...(assumed ? [confirmed ? step('fact', 'issue.confirmed', { what: 'came-back' }) : step('assumption', 'issue.assumedCameBack', {}, this.m.transfer)] : []),
      step('rule', 'transfer.rule', {}, this.m.transfer),
      ...moved.steps,
    ];
    if (moved.shortfall.greaterThan(0)) explanation.push(this.movedMoreThanHeld([w.id, dep.id], w.wallet, amt(asset, moved.shortfall), w.timestamp));
    this.neutralEvent({ kind: 'transfer', txIds: [w.id, dep.id], timestamp: w.timestamp, wallet: w.wallet, toWallet: dep.wallet, amount: amt(asset, min(sent, received).plus(excess)), explanation, slices: moved.slices });
    if (assumed && !confirmed) this.askAboutReturn(w, dep, amt(asset, sent), amt(asset, received));

    // What did not arrive: the network fee, or with far more missing coins that are still where they went; plus an explicit fee.
    const missing = sent.minus(received);
    if (missing.greaterThan(0)) {
      if (match.restOutside) this.leftForUnknown(w, amt(asset, missing), [step('fact', 'transfer.restOutside', { sent: amt(asset, sent), received: amt(asset, received), rest: amt(asset, missing) })]);
      else this.lostOnTheWay(w, dep, amt(asset, sent), amt(asset, missing));
    }
    const fees = carriesFees(match);
    if (w.fee && fees.withdrawal) this.feePaid(w.fee, w.wallet, w.timestamp, w.id, 'network');
    if (!away) this.feeOfArrival(dep, match);
  }

  /** The other end of a transfer whose coins were away for a while: they come in now, with their purchase dates. */
  private arrival(dep: Transaction, match: TransferMatch, slices: LotSlice[]): void {
    this.putIn(dep, match.asset, slices, d(match.received).minus(match.sent));
    this.feeOfArrival(dep, match);
  }

  private feeOfArrival(dep: Transaction, match: TransferMatch): void {
    if (dep.fee && carriesFees(match).deposit) this.feePaid(dep.fee, dep.wallet, dep.timestamp, dep.id, 'network');
  }

  /** How the coins moved: between two wallets, inside one, or out of it and back. */
  private moveStep(w: Transaction, dep: Transaction, match: TransferMatch, slices: LotSlice[], bridge: { from: string; to: string } | undefined): ExplanationStep {
    const amount = amt(match.asset, min(d(match.sent), d(match.received)).plus(roundingExcess(d(match.sent), d(match.received))));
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

  /** Nothing but time and amount says that these are the same coins: counted so, and asked about. */
  private askAboutReturn(w: Transaction, dep: Transaction, sent: AssetAmount, received: AssetAmount): void {
    this.issue('came-back', 'warning', [w.id, dep.id], w.timestamp, [
      step('warning', 'issue.cameBack', { sent, received, wallet: w.wallet, left: berlinDateOf(w.timestamp), back: berlinDateOf(dep.timestamp) }, this.m.transfer),
      step('assumption', 'issue.assumedCameBack', {}, this.m.transfer),
      step('advice', 'advice.cameBack', {}),
    ], { wallet: w.wallet, asset: sent.asset, amount: received.amount });
  }

  /**
   * What did not arrive counts as the network fee, which is a sale of these coins. Far more than a fee takes is no sale until
   * the user says that it was the fee: nothing in the data shows that anybody got the coins for something.
   */
  private lostOnTheWay(w: Transaction, dep: Transaction, sent: AssetAmount, missing: AssetAmount): void {
    const large = d(missing.amount).greaterThan(d(sent.amount).times(TRANSFER_LOSS_RATIO));
    if (!large) return void this.feePaid(missing, w.wallet, w.timestamp, w.id, 'network');
    const said = (['transfer-loss', 'transfer-rest'] as const).find((what) => this.confirmed(w.id, what));
    const answer = said ? [step('fact', 'issue.confirmed', { what: said })] : [];
    if (said === 'transfer-loss') return void this.feePaid(missing, w.wallet, w.timestamp, w.id, 'network', false, answer);
    const v = this.manual(w.id, missing) ?? this.market(missing, w.timestamp, w.id);
    const value = isPriced(v) ? v.eur : null;
    if (!said && value?.lessThanOrEqualTo(TRANSFER_LOSS_MIN_EUR)) return void this.feePaid(missing, w.wallet, w.timestamp, w.id, 'network');
    const received = amt(missing.asset, d(sent.amount).minus(missing.amount));
    this.staysOutside(w, missing, [step('fact', 'transfer.restOutside', { sent, received, rest: missing }), ...answer]);
    if (!said) this.askAboutTransferLoss(w, dep, sent, missing, value);
  }

  /** Far more than a network fee was lost on the way: a fee, or coins that are somewhere else. */
  private askAboutTransferLoss(w: Transaction, dep: Transaction, sent: AssetAmount, missing: AssetAmount, value: Decimal | null): void {
    const share = d(missing.amount).dividedBy(sent.amount).times(100).toDecimalPlaces(1).toString();
    this.issue('transfer-loss', 'warning', [w.id, dep.id], w.timestamp, [
      step('warning', 'issue.transferLoss', { missing, sent, from: w.wallet, to: dep.wallet, value: value?.toString() ?? null, share }, this.m.networkFee),
      step('assumption', 'issue.assumedNoTransferFee', {}, this.m.transfer),
      step('advice', 'advice.transferLoss', {}),
    ], { wallet: w.wallet, asset: missing.asset, amount: missing.amount });
  }

  /** One of several pairs of one blockchain transaction: the whole, and this pair's part of it. */
  private splitStep(match: TransferMatch, w: Transaction, dep: Transaction): ExplanationStep {
    const { shared, of, total } = match.split!;
    const asset = match.asset;
    return shared === 'withdrawal'
      ? step('fact', 'transfer.splitOut', { total: amt(asset, d(total)), wallet: w.wallet, count: of, part: amt(asset, d(match.received)), to: dep.wallet })
      : step('fact', 'transfer.splitIn', { total: amt(asset, d(total)), wallet: dep.wallet, count: of, part: amt(asset, d(match.sent)), from: w.wallet });
  }

  /**
   * The units that arrived beyond what left by rounding join the last lot that moved, at no cost. In a universal pool
   * nothing moves: they come in as a lot of their own with the purchase date of the lot that leaves the pool next (a lot
   * that gave up pieces cannot grow without changing their cost). Without either (no coins were known to the sender) they
   * are left to the receiving wallet's missing history, like the coins that came with them.
   */
  private growArrival(dep: Transaction, asset: AssetSymbol, slices: LotSlice[], excess: Decimal): void {
    const lots = this.lots.lotsOf(dep.wallet, asset);
    if (this.settings.costBasisScope === 'universal') {
      const next = lots[0];
      if (next) {
        const { acquiredAt, acquiredDate, acquiredIn, origin, originTxId } = next;
        this.lots.add({ asset, wallet: dep.wallet, acquiredAt, acquiredDate, acquiredIn, origin, originTxId, amount: excess, cost: ZERO, arrival: { txId: dep.id, timestamp: dep.timestamp } });
      }
      return;
    }
    const arrived = new Set(slices.map((s) => s.outflow.movedTo));
    const lot = [...lots].reverse().find((l) => arrived.has(l.id));
    if (lot) this.lots.grow(lot, excess);
  }

  /** A wallet lacks no more of the coins that leave it than two records round differently: said, not asked about. */
  heldLess(wallet: WalletId, missing: AssetAmount): ExplanationStep {
    return step('fact', 'transfer.heldLess', { amount: missing, wallet }, this.m.missingHistory);
  }

  /** More was moved than the wallet held: asked about, unless it is a difference of rounding; the step for the move's own explanation. */
  private movedMoreThanHeld(txIds: string[], wallet: WalletId, missing: AssetAmount, timestamp: number): ExplanationStep {
    if (onlyRounding(d(missing.amount))) return this.heldLess(wallet, missing);
    const later = this.arrivedLater(wallet, missing.asset, timestamp, d(missing.amount));
    this.issue('missing-history', 'warning', txIds, timestamp, [
      step('warning', 'issue.outflowShortfall', { amount: missing, wallet, date: berlinDateOf(timestamp) }, this.m.missingHistory),
      ...later.steps,
    ], { wallet, asset: missing.asset, amount: missing.amount, ...(later.laterArrival ? { laterArrival: later.laterArrival } : {}) });
    return step('warning', 'transfer.shortfall', { amount: missing, wallet }, this.m.missingHistory);
  }

  /** Takes the oldest coins out of a wallet to move them; what it lacks may still be in one of its protocols. In a pool of all wallets nothing moves. */
  private takeOut(w: Transaction, amount: Decimal): TakenNeutrally {
    const asset = w.outgoing!.asset;
    const taken = this.settings.costBasisScope === 'universal' ? { slices: [], shortfall: this.lots.missing(w.wallet, asset, amount) } : this.lots.consume(w.wallet, asset, amount);
    if (!taken.shortfall.greaterThan(0)) return { ...taken, steps: [] };
    const more = this.protocols.takeFrom(w.wallet, asset, taken.shortfall, w.id);
    const rest = more.slices.reduce((left, s) => left.minus(s.amount), taken.shortfall);
    return { slices: [...taken.slices, ...more.slices], shortfall: rest, steps: more.steps };
  }

  /** Coins on their way arrive. What came beyond them is a difference of rounding, or coins of unknown origin. */
  private putIn(dep: Transaction, asset: AssetSymbol, slices: LotSlice[], beyond: Decimal): void {
    const arrival = { txId: dep.id, timestamp: dep.timestamp };
    for (const s of slices) this.lots.rebook(s, { asset, wallet: dep.wallet, amount: s.amount, wraps: s.lot.wraps, arrival });
    if (!beyond.greaterThan(0)) return;
    if (beyond.lessThan(ROUNDING_EXCESS)) return this.growArrival(dep, asset, slices, beyond);
    this.arrivedFromNowhere(dep, amt(asset, beyond), [step('fact', 'transfer.arrivedMore', { received: dep.incoming!, more: amt(asset, beyond) })]);
  }

  private neutralOutflow(tx: Transaction, kind: Extract<Treatment, { kind: 'neutral-outflow' }>['neutralKind']): void {
    const out = tx.outgoing!;
    if (kind === 'liquidation') {
      this.liquidatedNeutral(tx.id, tx.timestamp, tx.wallet, out, null);
      if (tx.fee) this.feePaid(tx.fee, tx.wallet, tx.timestamp, tx.id, 'network');
      return;
    }
    if (kind === 'unmatched-withdrawal') {
      this.leftForUnknown(tx, out);
      if (tx.fee) this.feePaid(tx.fee, tx.wallet, tx.timestamp, tx.id, 'network');
      return;
    }
    const { slices, steps } = this.removeNeutral(tx.wallet, out, tx.id, tx.timestamp);
    const key = ({
      'gift-out': 'neutral.giftOut',
      redeemed: 'neutral.redeemed',
      lost: 'neutral.lost',
      'non-taxable-out': 'neutral.nonTaxableOut',
    } as const)[kind];
    const own: Partial<Record<typeof kind, string>> = { 'gift-out': this.m.gift, redeemed: this.m.redeemed, lost: this.m.lost };
    const rule = own[kind] ?? (isFiat(out.asset) ? this.m.foreignCurrency : this.m.transfer);
    // No file says what a token was issued for: only the person knows.
    const basis = kind === 'redeemed' ? [step('assumption', 'neutral.redeemedBasis', {}, rule)] : [];
    this.neutralEvent({ ...eventOf(tx), kind, amount: out, explanation: [step('rule', key, { amount: out, wallet: tx.wallet }, rule), ...basis, ...steps], slices });
    if (tx.fee) this.feePaid(tx.fee, tx.wallet, tx.timestamp, tx.id, 'network');
  }

  /** Coins that went where the data do not follow: they leave with their purchase dates and costs, not sold. */
  private staysOutside(tx: Transaction, out: AssetAmount, about: ExplanationStep[] = []): void {
    const { slices, steps } = this.removeNeutral(tx.wallet, out, tx.id, tx.timestamp);
    this.neutralEvent({
      ...eventOf(tx),
      kind: 'unmatched-withdrawal',
      amount: out,
      explanation: [...about, step('rule', 'neutral.unmatchedWithdrawal', { amount: out, wallet: tx.wallet }, isFiat(out.asset) ? this.m.foreignCurrency : this.m.transfer), ...steps],
      slices,
    });
  }

  /** … and where they are is asked about. `about` says that it is the rest of a transfer. */
  private leftForUnknown(tx: Transaction, out: AssetAmount, about: ExplanationStep[] = []): void {
    this.staysOutside(tx, out, about);
    if (isFiat(out.asset)) return;
    this.issue('unmatched-withdrawal', 'warning', [tx.id], tx.timestamp, [
      ...about,
      step('warning', 'issue.unmatchedWithdrawal', { amount: out, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }, this.m.transfer),
      step('assumption', 'issue.assumedOwnWallet', {}, this.m.transfer),
      step('advice', about.length > 0 ? 'advice.restOutside' : 'advice.unmatchedWithdrawal', {}),
    ], { wallet: tx.wallet, asset: out.asset, ...(about.length > 0 ? { amount: out.amount } : {}) });
  }

  /* ---------------------------------------------------------------------- */
  /* Acquisitions without a trade                                           */
  /* ---------------------------------------------------------------------- */

  private income(tx: Transaction, category: IncomeCategory, regime?: 'capital'): void {
    const inn = tx.incoming!;
    // a reward claimed after cut-offs of the law (a value entered by the user is taken as it is)
    const cuts = tx.accruedSince !== undefined && this.overrides.transactionValuesEur?.[tx.id] === undefined ? (this.jurisdiction.accrualCuts?.(tx.accruedSince, tx.timestamp) ?? []) : [];
    if (cuts.length > 0) return this.accruedIncome(tx, category, regime, cuts);
    const { lot, explanation } = this.earn({
      txId: tx.id,
      timestamp: tx.timestamp,
      wallet: tx.wallet,
      amount: inn,
      category,
      regime,
      fact: step('fact', 'income.received', { category, amount: inn, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }),
      valuation: this.manual(tx.id, inn) ?? this.value(inn, tx.timestamp, tx.id, [{ kind: 'income' }]),
    });
    this.feeOfReceipt(tx, lot ? [lot] : [], explanation);
  }

  /**
   * A reward that grew past cut-offs of the law before it was claimed: the part earned up to each cut-off counts as
   * received then, at its value then, as a lot of its own; the claim takes the rest (`accruedParts`).
   */
  private accruedIncome(tx: Transaction, category: IncomeCategory, regime: 'capital' | undefined, cuts: number[]): void {
    const inn = tx.incoming!;
    const parts = accruedParts(tx, cuts);
    const lots: InternalLot[] = [];
    let last: Explanation = [];
    for (const part of parts) {
      const amount = { asset: inn.asset, amount: part.amount.toString() };
      const [from, to] = [berlinDateOf(part.from), berlinDateOf(part.to)];
      const { lot, explanation } = this.earn({
        txId: tx.id,
        timestamp: part.to,
        wallet: tx.wallet,
        amount,
        category,
        regime,
        fact: step('fact', 'income.accruedPart', { amount, wallet: tx.wallet, from, to }),
        valuation: this.value(amount, part.to, tx.id, [{ kind: 'income' }]),
      });
      explanation.splice(
        1,
        0,
        step('rule', 'income.accrualCut', { total: inn, since: berlinDateOf(tx.accruedSince!), claimed: berlinDateOf(tx.timestamp), parts: parts.length }, this.m.accrual),
        tx.accruedOn ? step('assumption', 'income.accruedWithStake', { share: part.share.toString(), from, to }) : step('assumption', 'income.accruedEvenly', {}),
      );
      if (lot) lots.push(lot);
      last = explanation;
    }
    this.feeOfReceipt(tx, lots, last);
  }

  /**
   * Network fee on the row of coins that arrive without a trade (claiming an airdrop, a reward): the fee coins leave,
   * and what they were worth is part of what the coins received cost.
   */
  private feeOfReceipt(tx: Transaction, received: InternalLot[] = [], explanation: Explanation = []): void {
    if (!tx.fee) return;
    const feeEur = this.feePaid(tx.fee, tx.wallet, tx.timestamp, tx.id, 'receipt');
    if (received.length === 0) return;
    this.lots.addCost(received, feeEur);
    explanation.push(step('rule', 'receipt.feeInCost', { fee: tx.fee, feeEur: feeEur.toString() }, this.m.fees));
    // a source that does not say who took the fee
    if (tx.fee.asset === tx.incoming?.asset) explanation.push(step('advice', 'advice.feeKeptBack', {}));
  }

  /** Interest on euros or dollars is no business of this calculation, but the user must know that it is missing. */
  private moneyInterest(tx: Transaction): void {
    const inn = tx.incoming!;
    const v = this.manual(tx.id, inn) ?? this.value(inn, tx.timestamp, tx.id, []);
    const lot = this.tracked(inn.asset) ? this.acquire({ txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet, amount: inn, cost: v.eur, origin: 'non-taxable-in' }) : undefined;
    this.feeOfReceipt(tx, lot ? [lot] : []);
    if (this.confirmed(tx.id, 'money-interest')) return;
    this.issue('money-interest', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.moneyInterest', { amount: inn, value: v.eur.toString(), wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }, this.m.moneyInterest),
      step('advice', 'advice.moneyInterest', {}),
    ], { wallet: tx.wallet, asset: inn.asset, amount: inn.amount });
  }

  earn({ txId, timestamp, wallet, amount, category, regime, fact, more = [], rule, valuation }: IncomeInput): { lot?: InternalLot; explanation: Explanation } {
    const date = berlinDateOf(timestamp);
    const value = valuation.eur.toString();
    // A reward paid in euros is income, but there is nothing to sell later.
    const lot = this.tracked(amount.asset) ? this.acquire({ txId, timestamp, wallet, amount, cost: valuation.eur, origin: 'income' }) : undefined;
    const explanation: Explanation = [
      fact,
      ...more,
      valuationStep(valuation, this.m.valuation),
      regime === 'capital'
        ? step('rule', 'income.ruleCapital', { value }, this.m.newHoldings)
        : step('rule', 'income.rule', { value }, rule ?? this.m.incomeOf?.[category] ?? this.m.income),
    ];
    if (lot) explanation.push(step('rule', 'income.newLot', { taxFreeFrom: this.jurisdiction.taxFreeFrom(lot, this.settings), value }, this.m.incomeAcquisition));
    const outside = this.jurisdiction.outsideLiability?.(date, this.settings);
    if (outside) explanation.push(outside);
    this.incomes.push({
      id: this.nextId('R'),
      txId,
      timestamp,
      date,
      taxYear: yearOf(date),
      wallet,
      asset: amount.asset,
      amount: amount.amount,
      category,
      valueEur: value,
      ...(regime ? { regime } : {}),
      ...(outside ? { outsideLiability: true as const } : {}),
      explanation,
    });
    return { ...(lot ? { lot } : {}), explanation };
  }

  private freeAcquisition(tx: Transaction, origin: 'airdrop' | 'gift', newHoldingReceipt = false): void {
    if (origin === 'gift') return this.giftIn(tx);
    const inn = tx.incoming!;
    const lot = this.acquire({ txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet, amount: inn, cost: ZERO, origin });
    const marketValue = this.market(inn, tx.timestamp, tx.id);
    const taxFreeFrom = this.jurisdiction.taxFreeFrom(lot, this.settings);
    // what the user answered, if anything ("service" has made it a bounty already)
    const answer = newHoldingReceipt ? undefined : this.overrides.airdropAnswers?.[tx.id];
    const event = this.neutralEvent({
      ...eventOf(tx),
      kind: 'airdrop',
      amount: inn,
      explanation: [
        ...(answer === 'nothing' ? [step('fact', 'neutral.airdropAnswerNothing', {})] : []),
        ...(answer === 'raffle' ? [step('fact', 'neutral.airdropAnswerRaffle', {})] : []),
        newHoldingReceipt
          ? step('rule', 'neutral.freeReceipt', { amount: inn, wallet: tx.wallet }, this.m.newHoldings)
          : step('rule', 'neutral.airdrop', { amount: inn, wallet: tx.wallet, taxFreeFrom }, this.m.airdrop),
      ],
      valueEur: isPriced(marketValue) ? marketValue.eur : undefined,
    });
    this.feeOfReceipt(tx, [lot], event.explanation);
    // not answered: ask, where it has a value and something done for it would make it income
    const asIncome = this.jurisdiction.treatment({ ...tx, label: 'bounty' }, this.settings).kind === 'income';
    if (!newHoldingReceipt && answer === undefined && isPriced(marketValue) && marketValue.eur.gt(0) && asIncome) {
      this.issue('airdrop-question', 'info', [tx.id], tx.timestamp, [
        step('fact', 'issue.airdropQuestion', { amount: inn, wallet: tx.wallet, value: marketValue.eur.toString() }),
        step('assumption', 'issue.assumedNoService', {}, this.m.airdrop),
        step('advice', 'advice.airdropQuestion', {}),
      ], { wallet: tx.wallet, asset: inn.asset });
    }
  }

  /** A gift received: with the giver's purchases as the user entered them, else at 0 € on the day it arrived (an issue). */
  private giftIn(tx: Transaction): void {
    const inn = tx.incoming!;
    const entered = this.overrides.giftOrigins?.[tx.id];
    const parts = entered && validGiftOrigins(entered, inn.amount, berlinDateOf(tx.timestamp)) ? entered : undefined;
    if (parts) {
      const lots = parts.map((p) =>
        this.acquire({
          txId: tx.id,
          timestamp: tx.timestamp,
          wallet: tx.wallet,
          amount: { asset: inn.asset, amount: p.amount },
          cost: d(p.costEur),
          origin: 'gift',
          acquiredAt: middayOf(p.acquiredDate),
        }),
      );
      const event = this.neutralEvent({
        ...eventOf(tx),
        kind: 'gift-in',
        amount: inn,
        explanation: [
          step('rule', 'neutral.giftInFromGiver', { amount: inn, wallet: tx.wallet, parts: parts.length }, this.m.gift),
          ...parts.map((p, i) =>
            step('fact', 'neutral.giftPart', {
              amount: { asset: inn.asset, amount: p.amount },
              date: p.acquiredDate,
              cost: p.costEur,
              taxFreeFrom: this.jurisdiction.taxFreeFrom(lots[i]!, this.settings),
            }),
          ),
        ],
      });
      this.feeOfReceipt(tx, lots, event.explanation);
      return;
    }
    const lot = this.acquire({ txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet, amount: inn, cost: ZERO, origin: 'gift' });
    const event = this.neutralEvent({ ...eventOf(tx), kind: 'gift-in', amount: inn, explanation: [step('rule', 'neutral.giftIn', { amount: inn, wallet: tx.wallet }, this.m.gift)] });
    this.issue('gift-received', 'warning', [tx.id], tx.timestamp, [
      step('warning', 'issue.giftReceived', { amount: inn, wallet: tx.wallet }, this.m.gift),
      // entered, but not usable: the parts do not add up to the gift, or a part is dated after it arrived
      ...(entered ? [step('warning', 'issue.giftOriginNotApplied', {}, this.m.gift)] : []),
      step('assumption', 'issue.assumedGift', {}, this.m.gift),
      step('advice', 'advice.giftReceived', {}),
    ], { wallet: tx.wallet, asset: inn.asset });
    this.feeOfReceipt(tx, [lot], event.explanation);
  }

  private acquireAtMarket(tx: Transaction, origin: 'deposit-unknown' | 'non-taxable-in' | 'pay', pay?: PayKind): void {
    const inn = tx.incoming!;
    const fiat = isFiat(inn.asset);
    // a fee of moving coins is no part of what coins of unknown origin cost
    if (origin === 'deposit-unknown' && !fiat) {
      this.arrivedFromNowhere(tx, inn);
      if (tx.fee && isFiat(tx.fee.asset)) {
        if (this.tracked(tx.fee.asset)) this.removeNeutral(tx.wallet, tx.fee, tx.id, tx.timestamp);
      } else this.feeOfReceipt(tx);
      return;
    }
    const v = this.manual(tx.id, inn) ?? this.value(inn, tx.timestamp, tx.id, this.tracked(inn.asset) ? [{ kind: 'cost', asset: inn.asset }] : []);
    const lot = this.acquire({ txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet, amount: inn, cost: v.eur, origin });
    let event: NeutralEvent;
    if (origin === 'pay' && pay) {
      event = this.neutralEvent({
        ...eventOf(tx),
        kind: 'pay-received',
        pay,
        amount: inn,
        explanation: [
          step('fact', pay === 'wage' ? 'neutral.wageReceived' : 'neutral.businessPayReceived', { amount: inn, wallet: tx.wallet, value: v.eur.toString() }, this.m.pay),
          step('rule', pay === 'wage' ? 'neutral.wageElsewhere' : 'neutral.businessPayElsewhere', {}, this.m.pay),
          ...(pay === 'business' ? [step('assumption', 'neutral.businessPayWithdrawn', {}, this.m.pay), step('advice', 'advice.businessPay', {})] : []),
          valuationStep(v, this.m.valuation),
        ],
        valueEur: v.eur,
      });
    } else {
      event = this.neutralEvent({
        ...eventOf(tx),
        kind: 'non-taxable-in',
        amount: inn,
        explanation: [
          step('fact', 'neutral.nonTaxableIn', { amount: inn, wallet: tx.wallet, value: v.eur.toString() }, fiat ? this.m.foreignCurrency : this.m.nonTaxableIn),
          valuationStep(v, this.m.valuation),
        ],
        valueEur: v.eur,
      });
    }
    // A fee on a deposit (e.g. bank transfer fee in USD) simply reduces the balance.
    if (tx.fee && isFiat(tx.fee.asset)) {
      if (this.tracked(tx.fee.asset)) this.removeNeutral(tx.wallet, tx.fee, tx.id, tx.timestamp);
    } else if (fiat) {
      this.feeOfReceipt(tx);
    } else {
      this.feeOfReceipt(tx, [lot], event.explanation);
    }
  }

  /**
   * Coins nobody knows the origin of: bought that day at the market, and asked about. `about` says that they are what arrived
   * beyond a transfer; a value the user stated for the whole deposit counts for them in proportion.
   */
  private arrivedFromNowhere(tx: Transaction, inn: AssetAmount, about: ExplanationStep[] = []): void {
    const whole = this.manual(tx.id, tx.incoming!);
    const v = whole ? { ...whole, amount: inn, eur: whole.eur.times(inn.amount).dividedBy(tx.incoming!.amount) } : this.value(inn, tx.timestamp, tx.id, [{ kind: 'cost', asset: inn.asset }]);
    this.acquire({ txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet, amount: inn, cost: v.eur, origin: 'deposit-unknown' });
    this.neutralEvent({
      ...eventOf(tx),
      kind: 'unmatched-deposit',
      amount: inn,
      explanation: [
        ...about,
        step('assumption', 'neutral.unmatchedDeposit', { amount: inn, wallet: tx.wallet, value: v.eur.toString() }, this.m.unknownDeposit),
        valuationStep(v, this.m.valuation),
      ],
      valueEur: v.eur,
    });
    this.issue('unmatched-deposit', 'warning', [tx.id], tx.timestamp, [
      ...about,
      step('warning', 'issue.unmatchedDeposit', { amount: inn, wallet: tx.wallet, date: berlinDateOf(tx.timestamp) }, this.m.unknownDeposit),
      step('assumption', 'issue.assumedMarketPurchase', { value: isPriced(v) ? v.eur.toString() : null }, this.m.unknownDeposit),
      step('advice', about.length > 0 ? 'advice.arrivedMore' : 'advice.unmatchedDeposit', {}),
    ], { wallet: tx.wallet, asset: inn.asset, ...(about.length > 0 ? { amount: inn.amount } : {}) });
  }

  private hardFork(tx: Transaction): void {
    const inn = tx.incoming!;
    const taken = this.forks.credited(tx);
    if (taken) {
      const event = this.neutralEvent({ ...eventOf(tx), kind: 'hard-fork', amount: inn, explanation: taken.explanation, pricedAt: taken.at });
      this.feeOfReceipt(tx, taken.lots, event.explanation);
    } else {
      const lot = this.acquire({ txId: tx.id, timestamp: tx.timestamp, wallet: tx.wallet, amount: inn, cost: ZERO, origin: 'hard-fork' });
      const event = this.neutralEvent({ ...eventOf(tx), kind: 'hard-fork', amount: inn, explanation: [step('assumption', 'neutral.hardForkUnknown', { amount: inn, wallet: tx.wallet }, this.m.hardFork)] });
      if (this.confirmed(tx.id, 'hard-fork-simplified')) event.explanation.push(step('fact', 'issue.confirmed', { what: 'hard-fork-simplified' }));
      else
        this.issue('hard-fork-simplified', 'warning', [tx.id], tx.timestamp, [
          step('warning', 'issue.hardForkSimplified', { amount: inn, wallet: tx.wallet }, this.m.hardFork),
        ], { wallet: tx.wallet, asset: inn.asset });
      this.feeOfReceipt(tx, [lot], event.explanation);
    }
  }

  private migration(tx: Transaction): void {
    if (!tx.outgoing || !tx.incoming) return this.single(tx, { kind: 'unsupported' });
    const out = tx.outgoing;
    const inn = tx.incoming;
    if (out.asset === inn.asset) {
      // Same asset on both sides (e.g. merged transfer inside one wallet): nothing happens but the fee.
      this.feeOfReceipt(tx);
      return;
    }
    const { slices, steps } = this.removeNeutral(tx.wallet, out, tx.id, tx.timestamp);
    const ratio = d(inn.amount).dividedBy(d(out.amount));
    for (const s of slices) this.lots.rebook(s, { asset: inn.asset, wallet: tx.wallet, amount: s.amount.times(ratio) });
    this.neutralEvent({
      ...eventOf(tx),
      kind: 'token-migration',
      amount: inn,
      explanation: [step('rule', 'neutral.migration', { from: out, to: inn, wallet: tx.wallet, lots: slices.length }, this.m.tokenMigration), ...steps],
      slices,
    });
    this.feeOfReceipt(tx);
  }

  private standaloneDisposal(tx: Transaction, kind: Extract<Treatment, { kind: 'disposal' }>['disposalKind']): void {
    const out = tx.outgoing ?? tx.fee;
    if (!out) return;
    if (kind === 'fee' || !tx.outgoing) {
      this.feePaid(out, tx.wallet, tx.timestamp, tx.id, 'network');
      return;
    }
    if (kind === 'lost') {
      // nothing came back for them: proceeds 0 €, whatever the coins were worth; a fee is a network fee, as when neutral
      this.dispose({
        txId: tx.id,
        timestamp: tx.timestamp,
        wallet: tx.wallet,
        amount: out,
        kind: 'lost',
        proceeds: ZERO,
        fees: ZERO,
        steps: [],
      });
      if (tx.fee) this.feePaid(tx.fee, tx.wallet, tx.timestamp, tx.id, 'network');
      return;
    }
    const v = this.manual(tx.id, out) ?? this.value(out, tx.timestamp, tx.id, [{ kind: 'proceeds', asset: out.asset }]);
    const feeEur = tx.fee ? this.feePaid(tx.fee, tx.wallet, tx.timestamp, tx.id) : ZERO;
    const forced = kind === 'liquidation';
    const margin = forced && this.marginWallets.has(tx.wallet);
    // What the platform counted for the collateral is not in the data (a value entered by the user is).
    const assumed = forced && v.method !== 'manual' ? [step('assumption', 'liquidation.marketValue', {}, this.m.liquidation), step('advice', 'advice.liquidationValue', {})] : [];
    if (assumed.length > 0) this.liquidatedAtMarket.add(tx.id);
    const disposal = this.dispose({
      txId: tx.id,
      timestamp: tx.timestamp,
      wallet: tx.wallet,
      amount: out,
      kind: forced ? 'liquidation' : 'payment',
      proceeds: v.eur,
      fees: feeEur,
      steps: [valuationStep(v, this.m.valuation), ...assumed],
      margin,
    });
    if (margin) this.margin.sold(disposal);
  }
}
