import { BASE_CURRENCY, TX_LABELS, berlinDateOf, dec, isFiat, yearOf, type AssetAmount, type AssetSymbol, type Transaction, type WalletId } from './model/index.js';
import { usableOverrides } from './corrections.js';
import { flagBalanceMismatches, flagNegativeFiat } from './checks/balances.js';
import { flagAmbiguousTransfers, flagCrossWalletTrades, flagDelistingTrades, flagMoneyTransfers, proposeLinks } from './checks/links.js';
import { flagOtherViews, foreignMoneyMoves, type Recalculate } from './checks/other-views.js';
import { flagBusiness, flagLiquidations, flagLostCoins, flagPredictions, flagReportableTrades, flagSecurityTokens } from './checks/questions.js';
import { flagUnusualMoneyPrices } from './checks/market.js';
import { flagImpossibleLabels, flagMissingReplacements, flagUnusable, flagUnusualManualPrices } from './checks/rows.js';
import { step, type Explanation } from './explain/explanation.js';
import { assessIssues, type PendingIssue } from './impact/issue-impact.js';
import { jurisdictionFor } from './jurisdictions/registry.js';
import type { Jurisdiction, Treatment } from './jurisdictions/types.js';
import { LotBook, type InternalLot, type LotSlice } from './lots/lot-book.js';
import { Acquisitions } from './mechanics/acquisitions.js';
import { Departures } from './mechanics/departures.js';
import { Disposals } from './mechanics/disposals.js';
import { Fees } from './mechanics/fees.js';
import { Forks } from './mechanics/forks.js';
import { Income } from './mechanics/income.js';
import { Loans } from './mechanics/loans.js';
import { MarginCosts } from './mechanics/margin.js';
import { Migrations } from './mechanics/migrations.js';
import { Outflows } from './mechanics/outflows.js';
import { Protocols } from './mechanics/protocols.js';
import { Receipts, groupRows } from './mechanics/receipts.js';
import type { AcquisitionInput, DisposalInput, EngineRun, FeeInput, IncomeInput, IssueDetails, NeutralInput, TakenNeutrally } from './mechanics/run.js';
import { SettledResults } from './mechanics/settled-result.js';
import { Arrivals } from './mechanics/shortfall.js';
import { TokenSales } from './mechanics/token-sales.js';
import { Trades } from './mechanics/trades.js';
import { Transfers } from './mechanics/transfers.js';
import { EuroValues } from './mechanics/values.js';
import { checkBalances } from './prepare/balance-checks.js';
import { buildEvents, type EngineEvent } from './prepare/events.js';
import { impossibleFigures } from './prepare/figures-given.js';
import { PreparedInput } from './prepare/input.js';
import { buildLedger } from './prepare/ledger.js';
import { takeInOrder } from './prepare/moments.js';
import { matchTransfers } from './prepare/transfers.js';
import {
  DEFAULT_SETTINGS,
  confirmKey,
  type ConfirmedAssumption,
  type Disposal,
  type EngineInput,
  type EngineResult,
  type EngineSettings,
  type IssueCode,
  type IssueSeverity,
  type LotMovement,
  type NeutralEvent,
  type PriceBook,
  type PriceUse,
  type TaxYearReport,
  type TransferMatch,
  type UserOverrides,
} from './types.js';
import { withManualPrices } from './valuation/manual-prices.js';
import { withTokenPrices } from './valuation/token-prices.js';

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

export function calculate(input: EngineInput): EngineResult {
  return calculateOnce(input, (change) => calculateOnce({ ...input, settings: { ...input.settings, ...change } }));
}

/**
 * The same figures without the questions about disputed views, for which {@link calculate} runs again under the other one:
 * for calculations made only to be compared with another.
 */
export function calculateOnce(input: EngineInput, underOtherView?: Recalculate): EngineResult {
  return new CalculationRun(input).execute(underOtherView);
}

/** One calculation: what the mechanics share, and the order in which everything happens. */
class CalculationRun implements EngineRun {
  readonly settings: EngineSettings;
  readonly jurisdiction: Jurisdiction;
  readonly lots: LotBook;
  private readonly overrides: UserOverrides;
  private readonly prepared: PreparedInput;
  private readonly prices: PriceBook;

  private readonly values: EuroValues;
  private readonly outflows: Outflows;
  private readonly disposals: Disposals;
  private readonly fees: Fees;
  private readonly income: Income;
  private readonly acquisitions: Acquisitions;
  private readonly departures: Departures;
  private readonly transfers: Transfers;
  private readonly trades: Trades;
  private readonly migrations: Migrations;
  private readonly loans: Loans;
  private readonly margin: MarginCosts;
  private readonly settled: SettledResults;
  private readonly receipts: Receipts;
  private readonly protocols: Protocols;
  private readonly forks: Forks;
  private readonly sales: TokenSales;

  private readonly neutral: NeutralEvent[] = [];
  private readonly issues: PendingIssue[] = [];
  private counter = 0;

  constructor(private readonly input: EngineInput) {
    const impossible = impossibleFigures(input);
    if (impossible.length > 0) throw new Error(impossible.join('; '));
    const overrides = (this.overrides = usableOverrides(input.overrides ?? {}));
    this.settings = { ...DEFAULT_SETTINGS, ...input.settings };
    this.jurisdiction = jurisdictionFor(this.settings);
    this.prepared = new PreparedInput(input.transactions, overrides);
    const { transactions } = this.prepared;
    const places = new Map(transactions.map((t, i) => [t.id, i]));
    this.lots = new LotBook(this.settings.costBasisScope, input.lotOrder, (txId) => places.get(txId) ?? transactions.length);

    // what the data say as a whole: read before the first event
    this.sales = new TokenSales(this, overrides.tokenSales ?? [], transactions);
    this.receipts = new Receipts(this, transactions);
    this.protocols = new Protocols(
      this,
      groupRows(transactions, (t) => (t.label === 'defi-withdrawal' && t.incoming && this.tracked(t.incoming.asset) ? Protocols.rowKey(t) : undefined)),
      new Set(transactions.map((t) => t.wallet)),
      (txId) => overrides.protocols?.[txId],
    );
    this.forks = new Forks(this, this.withoutSales.filter((t) => t.incoming && this.jurisdiction.treatment(t, this.settings).kind === 'hard-fork'));
    this.loans = new Loans(this);
    this.margin = new MarginCosts(this, this.loans, new Set(transactions.filter((t) => t.label === 'margin-trade').map((t) => t.wallet)));

    // the user's own prices first; a token no exchange trades takes that of its coin, also one set by hand
    this.prices = withTokenPrices(withManualPrices(input.prices, overrides.manualPrices), this.receipts.rates);
    this.values = new EuroValues(this, this.prices, overrides, (txId) => this.prepared.credited(txId));

    const arrivals = new Arrivals(this, transactions);
    this.outflows = new Outflows(this, this.protocols, arrivals);
    this.disposals = new Disposals(this, this.values, this.outflows, arrivals, this.loans);
    this.fees = new Fees(this);
    this.income = new Income(this, this.fees);
    this.settled = new SettledResults(this);
    this.acquisitions = new Acquisitions(this, this.fees, this.forks, overrides);
    this.departures = new Departures(this, this.outflows, this.margin);
    this.migrations = new Migrations(this, this.fees);
    this.transfers = new Transfers(this, this.outflows, this.departures, this.acquisitions);
    this.trades = new Trades(this, this.values, this.outflows, this.departures, this.loans, this.margin);
  }

  /* The order of everything ---------------------------------------------------- */

  execute(underOtherView?: Recalculate): EngineResult {
    const { overrides, prepared } = this;
    const { transactions } = prepared;
    const free = this.withoutSales;
    const transfers = this.matchedTransfers(free);

    flagUnusable(this, prepared.unusable);
    flagMissingReplacements(this, prepared.replacedByNothing);
    flagImpossibleLabels(this, prepared.impossibleLabels);
    flagCrossWalletTrades(this, free, transfers, overrides);
    flagDelistingTrades(this, free, overrides);
    flagAmbiguousTransfers(this, free, transfers, overrides);
    flagMoneyTransfers(this, free, transfers, overrides);
    flagUnusualManualPrices(this, transactions, overrides);
    flagUnusualMoneyPrices(this, transactions, overrides, this.input.marketPrices);

    const { reordered, waited } = this.processAll(transfers);
    flagReportableTrades(this, transactions);
    this.margin.finish();
    this.loans.finish();
    this.protocols.finish();

    const ledger = buildLedger(transactions, this.protocols.movements, reordered);
    flagNegativeFiat(this, ledger, transactions, this.margin.wallets);
    const balanceChecks = checkBalances([...(overrides.statedBalances ?? []), ...(this.input.fileBalances ?? [])], ledger, this.prices);
    flagBalanceMismatches(this, balanceChecks);

    const { neutral, issues } = this;
    const [disposals, incomes, capital] = [this.disposals.records, this.income.records, this.settled.records];
    prepared.explain({ disposals, incomes, capital, neutral, issues }, new Map([...waited].map((id) => [id, step('fact', 'order.sameMoment', {}, this.m.missingHistory)])));
    proposeLinks(this, transactions, issues, overrides);
    // after `explain`: these ask about a coin or a whole year, a correction of one transaction is not their beginning
    flagSecurityTokens(this, transactions);
    flagLostCoins(this, neutral);
    flagLiquidations(this, disposals, this.departures.liquidatedAtMarket);
    flagPredictions(this, this.settled.predictions, [...disposals.filter((s) => s.kind === 'position'), ...capital, ...neutral.map((n) => ({ txId: n.txIds[0]!, explanation: n.explanation }))]);
    flagBusiness(this, incomes, disposals);

    issues.sort((a, b) => a.timestamp - b.timestamp);
    let years = this.yearReports();
    const views = underOtherView ? flagOtherViews(this, transactions, { years, issues, neutral }, underOtherView) : undefined;
    if (views && views.size > 0) {
      // the reports name the questions of their year
      issues.sort((a, b) => a.timestamp - b.timestamp);
      years = this.yearReports();
    }
    const foreignMoney = underOtherView && foreignMoneyMoves({ years, issues }, underOtherView);
    const lotHistory = this.lots.history((l) => this.jurisdiction.taxFreeFrom(l, this.settings));
    const rated = assessIssues(issues, {
      jurisdiction: this.jurisdiction,
      settings: this.settings,
      years,
      disposals,
      incomes,
      capital,
      neutral,
      transactions: new Map(transactions.map((t) => [t.id, t])),
      prices: this.prices,
      overrides,
      balanceChecks,
      lots: lotHistory,
      ...(views || foreignMoney ? { views: new Map([...(views ?? []), ...(foreignMoney ? [['foreign-currency' as const, foreignMoney] as const] : [])]) } : {}),
    });
    return {
      settings: this.settings,
      taxInputs: this.input.taxInputs ?? {},
      transfers,
      disposals,
      incomes,
      capitalIncome: capital,
      neutralEvents: neutral,
      loans: this.loans.records(),
      openLots: this.lots.snapshot((l) => this.jurisdiction.taxFreeFrom(l, this.settings)),
      tokenRates: this.receipts.rates,
      lotHistory,
      ledger,
      balanceChecks,
      issues: rated.issues,
      ranges: rated.ranges,
      years,
    };
  }

  /** The payment and the deliveries of a token sale are neither transfers nor trades of their own. */
  private get withoutSales(): Transaction[] {
    const { transactions } = this.prepared;
    return this.sales.size === 0 ? transactions : transactions.filter((t) => !this.sales.has(t.id));
  }

  private matchedTransfers(free: Transaction[]): TransferMatch[] {
    const { overrides, prepared } = this;
    const links = (overrides.manualTransferLinks ?? []).filter((l) => !prepared.retyped(l.withdrawalId) && !prepared.retyped(l.depositId));
    return matchTransfers(free, this.settings, links, overrides.rejectedTransferLinks);
  }

  /** Every event, one after the other. */
  private processAll(transfers: TransferMatch[]): ReturnType<typeof takeInOrder> {
    const links = (this.overrides.manualTradeLinks ?? []).filter((l) => ![l.outgoingId, l.incomingId].some((id) => this.sales.has(id) || this.prepared.retyped(id)));
    return takeInOrder(buildEvents(this.prepared.transactions, transfers, links), {
      tracked: (asset) => this.tracked(asset),
      queue: (wallet, asset) => this.lots.key(wallet, asset),
      holds: (wallet, asset, amount) => !this.lots.missing(wallet, asset, amount).greaterThan(this.protocols.holding(wallet, asset)),
      borrows: (tx) => tx.label === 'margin-trade' || (tx.label === 'liquidation' && this.margin.trades(tx.wallet)),
    }, (event) => {
      this.forks.advance(event.timestamp);
      this.process(event);
    });
  }

  private yearReports(): TaxYearReport[] {
    return this.jurisdiction.buildYearReports({
      disposals: this.disposals.records,
      incomes: this.income.records,
      capitalIncome: this.settled.records,
      issues: this.issues,
      pay: this.neutral.filter((e) => e.kind === 'pay-received'),
      settings: this.settings,
      taxInputs: this.input.taxInputs ?? {},
      ...(this.input.spouse ? { spouse: this.input.spouse } : {}),
    });
  }

  /* Who does what -------------------------------------------------------------- */

  private process(event: EngineEvent): void {
    const tx = event.type === 'tx' ? event.tx : event.type === 'linked-trade' ? event.outgoingTx : event.type === 'arrival' ? event.deposit : event.withdrawal;
    this.lots.setContext({ txId: tx.id, timestamp: event.timestamp });
    switch (event.type) {
      case 'transfer':
      case 'departure':
        return this.transfers.move(event.withdrawal, event.deposit, event.match, event.type === 'departure');
      case 'arrival':
        return this.transfers.arrive(event.deposit, event.match);
      case 'linked-trade':
        return this.trades.linked(event.outgoingTx, event.incomingTx, event.timestamp);
      case 'tx':
        if (this.sales.has(tx.id)) return this.sales.process(tx);
        return this.single(tx, this.jurisdiction.treatment(tx, this.settings));
    }
  }

  /** The jurisdiction has said what the transaction is; the mechanics do it. */
  private single(tx: Transaction, t: Treatment): void {
    switch (t.kind) {
      case 'trade':
        return this.trades.row(tx, t);
      case 'income':
        return this.income.received(tx, t.category, t.regime);
      case 'free-acquisition':
        return this.acquisitions.free(tx, t.origin, t.newHoldingReceipt === true);
      case 'acquire-at-market':
        return t.origin === 'pay' ? this.acquisitions.atMarket(tx, t.origin, t.pay) : this.acquisitions.atMarket(tx, t.origin);
      case 'hard-fork':
        return this.acquisitions.hardFork(tx);
      case 'migration':
        return this.isExchange(tx) ? this.trades.row(tx) : this.migrations.process(tx, tx.outgoing!, tx.incoming!);
      case 'disposal':
        return this.departures.disposal(tx, t.disposalKind);
      case 'neutral-outflow':
        return this.departures.neutral(tx, t.neutralKind);
      case 'derivative':
        return this.settled.derivative(tx, t);
      case 'prediction':
        return this.settled.prediction(tx, t);
      case 'margin-fee': {
        // a fee beside the charge: both were paid
        const [fee, beside] = tx.outgoing ? [tx.outgoing, tx.fee] : [tx.fee];
        // No coins are bought and sold on margin here: the fee belongs to results settled in cash.
        if (!fee || !this.margin.trades(tx.wallet)) return this.settled.derivative(tx, { kind: 'derivative', result: 'fee', lossSettlement: t.lossSettlement });
        return this.margin.charged(tx, fee, beside);
      }
      case 'loan':
        return t.direction === 'received' ? this.loans.received(tx) : this.loans.repaid(tx);
      case 'receipt':
        return this.isExchange(tx) ? this.trades.row(tx) : this.receipts.process(tx, t.pool, t.incomeRegime);
      case 'protocol':
        return t.direction === 'in' ? this.protocols.deposit(tx) : this.protocols.withdrawal(tx, t.incomeRegime, (row) => this.acquisitions.atMarket(row, 'deposit-unknown'));
      case 'money-interest':
        return this.income.moneyInterest(tx);
      case 'ignore':
        // Euros need no record; coins and foreign money paid as a fee on their row do.
        if (tx.fee && this.tracked(tx.fee.asset)) this.fees.ofReceipt(tx);
        return;
      case 'unsupported':
        return this.unsupported(tx);
    }
  }

  /**
   * A token given or got for coins, or replaced by its successor, that is none: with euros on one side it is bought or sold,
   * for 0 of a currency as well, and one coin in two amounts is asked about like any such trade.
   */
  private isExchange({ outgoing, incoming }: Transaction): boolean {
    const [out, inn] = [outgoing!, incoming!];
    if (out.asset === inn.asset) return !dec(out.amount).equals(inn.amount);
    return [out, inn].some((side) => !this.tracked(side.asset) || dec(side.amount).isZero());
  }

  private unsupported(tx: Transaction): void {
    const at = { wallet: tx.wallet, date: berlinDateOf(tx.timestamp) };
    const type = this.prepared.unfittingType(tx.id);
    this.issue('unsupported-transaction', 'error', [tx.id], tx.timestamp, type
      ? [step('warning', 'issue.typeWithoutSide', { type, needs: TX_LABELS[type].direction, ...at }), step('advice', 'advice.typeWithoutSide', {})]
      : [step('warning', 'issue.unsupported', { rawLabel: tx.source.rawLabel, ...at })],
    { wallet: tx.wallet });
  }

  /* What the mechanics share (mechanics/run.ts) --------------------------------- */

  get m() {
    return this.jurisdiction.mechanics;
  }

  nextId(prefix: string): string {
    return `${prefix}${++this.counter}`;
  }

  issue(code: IssueCode, severity: IssueSeverity, txIds: string[], timestamp: number, explanation: Explanation, extra: IssueDetails = {}): PendingIssue {
    const issue = { id: this.nextId('I'), code, severity, txIds, timestamp, explanation, ...extra };
    this.issues.push(issue);
    return issue;
  }

  confirmed(txId: string, what: ConfirmedAssumption): boolean {
    return this.overrides.confirmed?.[confirmKey(txId, what)] === true;
  }

  market(amount: AssetAmount, timestamp: number, txId: string) {
    return this.values.market(amount, timestamp, txId);
  }

  value(amount: AssetAmount, timestamp: number, txId: string, uses?: PriceUse[]) {
    return this.values.value(amount, timestamp, txId, uses);
  }

  manual(txId: string, amount: AssetAmount, whole?: AssetAmount) {
    return this.values.manual(txId, amount, whole);
  }

  tracked(asset: AssetSymbol): boolean {
    if (asset === BASE_CURRENCY) return false;
    return !isFiat(asset) || this.settings.trackForeignFiat;
  }

  acquire(p: AcquisitionInput): InternalLot {
    return this.lots.add({
      asset: p.amount.asset,
      wallet: p.wallet,
      acquiredAt: p.acquiredAt ?? p.timestamp,
      amount: dec(p.amount.amount),
      cost: p.cost,
      fees: p.fees,
      origin: p.origin,
      originTxId: p.txId,
    });
  }

  removeNeutral(wallet: WalletId, amount: AssetAmount, txId: string, timestamp: number): TakenNeutrally {
    return this.outflows.removeNeutral(wallet, amount, txId, timestamp);
  }

  dispose(p: DisposalInput): Disposal {
    return this.disposals.dispose(p);
  }

  earn(p: IncomeInput): void {
    this.income.earn(p);
  }

  feePaid(p: FeeInput) {
    return this.fees.paid(p);
  }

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
}

const toMovement = (s: LotSlice): LotMovement => ({
  lotId: s.lot.id,
  amount: s.amount.toString(),
  costEur: s.cost.toString(),
  acquiredIn: s.lot.acquiredIn,
  acquiredAt: s.lot.acquiredAt,
  acquiredDate: s.lot.acquiredDate,
  origin: s.lot.origin,
});
