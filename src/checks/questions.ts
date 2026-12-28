import { type Decimal, ZERO, berlinDateOf, isFiat, pushTo, type AssetSymbol, type Transaction } from '../model/index.js';
import { step, type Explanation } from '../explain/explanation.js';
import { amt, type EngineRun } from '../mechanics/run.js';
import type { PredictionResult } from '../mechanics/settled-result.js';
import { unansweredSecurity } from '../securities.js';
import type { Disposal, IncomeRecord, NeutralEvent, PriceBook } from '../types.js';
import { valueAmount } from '../valuation/valuate.js';

/*
 * Results that are right as far as the data go, but rest on a view or a fact only the user knows: disputed points, a
 * coin that may be a security, rewards that may be a business's. And what has to be reported beside the tax.
 */

/**
 * Coins known as securities in token form that the user has not answered for: counted as securities (the jurisdiction
 * says what that means), asked once per coin.
 */
export function flagSecurityTokens(run: EngineRun, transactions: readonly Transaction[]): void {
  const byAsset = new Map<AssetSymbol, Transaction[]>();
  for (const tx of transactions) {
    const assets = new Set([tx.incoming?.asset, tx.outgoing?.asset, tx.fee?.asset]);
    for (const asset of assets) {
      if (asset === undefined || !unansweredSecurity(asset, run.settings)) continue;
      pushTo(byAsset, asset, tx);
    }
  }
  for (const [asset, txs] of byAsset) {
    const known = unansweredSecurity(asset, run.settings)!;
    const sorted = [...txs].sort((a, b) => a.timestamp - b.timestamp);
    run.issue(
      'security-token',
      'info',
      sorted.map((t) => t.id),
      sorted[0]!.timestamp,
      [
        step('fact', 'issue.securityToken', { asset, issuer: known.issuer, kind: known.kind, underlying: known.underlying }),
        step('assumption', 'issue.securityAssumed', {}, run.m.securityToken),
        step('advice', 'advice.securityToken', {}),
      ],
      { asset },
    );
  }
}

/**
 * Coins lost or stolen (neutral, the default) while some of them were in their holding period: a loss the other view
 * would deduct. A loss after the holding period would count under neither view and needs no question.
 */
export function flagLostCoins(run: EngineRun, events: readonly NeutralEvent[]): void {
  for (const event of events) {
    if (event.kind !== 'lost' || !event.lots) continue;
    let amount = ZERO;
    let cost = ZERO;
    for (const lot of event.lots) {
      const holding = run.jurisdiction.assessHolding({ acquiredDate: lot.acquiredDate, origin: lot.origin, asset: event.asset }, event.date, run.settings);
      if (!holding.taxable && holding.regime !== 'capital') continue;
      amount = amount.plus(lot.amount);
      cost = cost.plus(lot.costEur);
    }
    if (!cost.greaterThan(0)) continue;
    if (run.confirmed(event.txIds[0]!, 'lost-coins')) {
      event.explanation.push(step('fact', 'issue.confirmed', { what: 'lost-coins' }));
      continue;
    }
    const lost = { asset: event.asset, amount: event.amount };
    run.issue('lost-coins', 'info', event.txIds, event.timestamp, [
      step('fact', 'issue.lostCoins', { amount: lost, wallet: event.wallet, date: event.date, inPeriod: { asset: event.asset, amount: amount.toString() }, costEur: cost.toString() }),
      step('assumption', 'issue.lostAssumed', {}, run.m.lost),
      step('advice', 'advice.lostCoins', {}),
    ], { wallet: event.wallet, asset: event.asset });
  }
}

/**
 * A liquidation counted as a sale raises a question when the data do not say what the coins brought, or when its
 * result is taxable: the other view (`forcedLiquidation: 'neutral'`) would count nothing.
 */
export function flagLiquidations(run: EngineRun, disposals: readonly Disposal[], atMarketValue: ReadonlySet<string>): void {
  for (const sale of disposals) {
    if (sale.kind !== 'liquidation') continue;
    const taxed = sale.matches.filter((m) => m.taxable || m.regime === 'capital');
    if (taxed.length === 0) continue;
    const gain = taxed.reduce((s, m) => s.plus(m.gainEur), ZERO);
    const atMarket = atMarketValue.has(sale.txId);
    if (gain.isZero() && !atMarket) continue;
    // what the coins brought stays open, whoever is right about the sale
    if (!atMarket && run.confirmed(sale.txId, 'forced-liquidation')) {
      sale.explanation.push(step('fact', 'issue.confirmed', { what: 'forced-liquidation' }));
      continue;
    }
    run.issue('forced-liquidation', atMarket ? 'warning' : 'info', [sale.txId], sale.timestamp, [
      step('fact', 'issue.liquidation', { amount: { asset: sale.asset, amount: sale.amount }, wallet: sale.wallet, date: sale.date, gainEur: gain.toString() }),
      ...(atMarket ? [step('assumption', 'liquidation.marketValue', {}, run.m.liquidation)] : []),
      step('rule', 'disposal.liquidationRule', {}, run.m.liquidation),
      ...(atMarket ? [step('advice', 'advice.liquidationValue', {})] : []),
      step('advice', 'advice.liquidationView', {}),
    ], { wallet: sale.wallet, asset: sale.asset });
  }
}

/**
 * Prediction markets are a disputed point: one question per year with all its positions' results, in the view the
 * settings chose; the other views are a click away. Positions for which the user keeps that view (`records`: where they count)
 * are asked about no more.
 */
export function flagPredictions(run: EngineRun, results: readonly PredictionResult[], records: readonly { txId: string; explanation: Explanation }[]): void {
  const years = new Map<number, { txIds: string[]; timestamp: number; result: Decimal }>();
  for (const p of results) {
    if (run.confirmed(p.txId, 'prediction-market')) {
      for (const r of records) if (r.txId === p.txId) r.explanation.push(step('fact', 'issue.confirmed', { what: 'prediction-market' }));
      continue;
    }
    const y = years.get(p.year) ?? { txIds: [], timestamp: p.timestamp, result: ZERO };
    y.txIds.push(p.txId);
    y.result = y.result.plus(p.result);
    years.set(p.year, y);
  }
  const view = run.settings.predictionMarkets;
  for (const [year, y] of years) {
    run.issue('prediction-market', 'info', y.txIds, y.timestamp, [
      step('fact', 'issue.prediction', { count: y.txIds.length, year, result: y.result.toString() }),
      step('assumption', 'issue.predictionView', { view }, run.m.prediction),
      step('advice', 'advice.prediction', { view }),
    ], { amount: y.result.toString() });
  }
}

/**
 * Income that may be a business's (in Germany mining, a node of one's own): said on every reward and on every sale of
 * its coins, and asked once per year; what the user says is none stays a fact on the rewards.
 */
export function flagBusiness(run: EngineRun, incomes: readonly IncomeRecord[], disposals: readonly Disposal[]): void {
  const ruleOf = run.m.businessOf ?? {};
  const years = new Map<number, { records: IncomeRecord[]; rule: string }>();
  const open = new Map<string, string>();
  for (const r of incomes) {
    const rule = ruleOf[r.category];
    if (!rule || r.outsideLiability) continue;
    if (run.confirmed(r.txId, 'business-question')) {
      r.explanation.push(step('fact', 'issue.confirmed', { what: 'business-question' }));
      continue;
    }
    r.explanation.push(step('warning', 'income.maybeBusiness', {}, rule));
    open.set(r.txId, rule);
    const y = years.get(r.taxYear) ?? { records: [], rule };
    y.records.push(r);
    years.set(r.taxYear, y);
  }
  if (years.size === 0) return;
  for (const sale of disposals) {
    const own = sale.matches.filter((m) => m.origin === 'income' && open.has(m.originTxId));
    if (own.length === 0) continue;
    const amount = amt(sale.asset, own.reduce((s, m) => s.plus(m.amount), ZERO));
    const gain = own.reduce((s, m) => s.plus(m.gainEur), ZERO);
    sale.explanation.push(step('warning', 'disposal.maybeBusiness', { amount, gain: gain.toString() }, open.get(own[0]!.originTxId)!));
  }
  for (const [year, { records, rule }] of years) {
    const value = records.reduce((s, r) => s.plus(r.valueEur), ZERO).toString();
    const txIds = [...new Set(records.map((r) => r.txId))];
    run.issue('business-question', 'warning', txIds, records[records.length - 1]!.timestamp, [
      step('warning', 'issue.businessQuestion', { count: txIds.length, year, value }, rule),
      step('assumption', 'issue.assumedNoBusiness', {}, rule),
      step('advice', 'advice.businessQuestion', {}),
    ], { amount: value });
  }
}

/** Trades that may have to be reported beside the tax (in Germany to the Bundesbank): a hint, never part of the tax. */
export function flagReportableTrades(run: EngineRun, transactions: readonly Transaction[], prices: PriceBook): void {
  if (!run.jurisdiction.reportableTrade) return;
  for (const tx of transactions) {
    if (!tx.outgoing || !tx.incoming || run.jurisdiction.treatment(tx, run.settings).kind !== 'trade') continue;
    // the money side if there is one, else what was received
    const side = [tx.outgoing, tx.incoming].find((a) => isFiat(a.asset)) ?? tx.incoming;
    const value = valueAmount(side, tx.timestamp, prices);
    if (value.method === 'missing') continue;
    const reportable = run.jurisdiction.reportableTrade(tx, value.eur);
    if (!reportable || run.confirmed(tx.id, 'reportable-trade')) continue;
    run.issue('reportable-trade', 'info', [tx.id], tx.timestamp, [
      step('fact', 'issue.reportableTrade', {
        out: tx.outgoing,
        inn: tx.incoming,
        wallet: tx.wallet,
        date: berlinDateOf(tx.timestamp),
        value: value.eur.toString(),
        threshold: reportable.threshold,
      }, reportable.rule),
      step('advice', 'advice.reportableTrade', {}),
    ], { wallet: tx.wallet });
  }
}
