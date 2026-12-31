/**
 * @rechenblock/tax-engine: pure, deterministic crypto tax calculation with explanations. docs/architecture.md describes the
 * pipeline, docs/rules-de.md the German rules, docs/integration.md how an application uses this module.
 */
export { calculate } from './engine.js';
export { ENGINE_VERSION } from './version.js';
export { UNUSUAL_PRICE_MIN_EUR, UNUSUAL_PRICE_RATIO } from './mechanics/swap-prices.js';
export { acceptedKey, acceptedQuestion } from './checks/accepted.js';
export { moneyTrades, type MoneyTrade } from './checks/market.js';
export { combineImpacts, IMPACT_ORDER } from './impact/issue-impact.js';
export { issueYears } from './impact/issue-year.js';
export { collectPriceRequests } from './price-requests.js';
export { compareOwnFigures, PRICE_TOLERANCE, type CompareOptions, type WayCache } from './compare/search.js';
export { monthOf, salesOfYear, sameWithin } from './compare/figures.js';
export { coinsLeftAt, type CoinsLeft, type CoinsLeftHint } from './compare/coins-left.js';
export { figureKey, type FigureComparison, type FigureKey, type OtherWay, type OwnFigures, type SaleFigure, type WayId, type WayReason } from './compare/types.js';
export { createPriceBook, EMPTY_PRICE_BOOK } from './valuation/price-book.js';
export { createPriceTable, type PriceTable, type PriceTableSource } from './valuation/price-table.js';
export { withTokenPrices, withTokenRequests } from './valuation/token-prices.js';
export { withManualPrices, isManualPrice, MANUAL_PRICE_METHOD } from './valuation/manual-prices.js';
export { matchTransfers, findAmbiguousTransfers, carriesFees, amountsFit, roundingExcess, CANDIDATE_WINDOW_MS, LATE_MATCH_WINDOW_MS, SAME_AMOUNT, ROUNDING_EXCESS, type TransferLink, type AmbiguousTransfer } from './prepare/transfers.js';
export { findTransferCandidates, LATE_WINDOW_MS, type TransferCandidate, type TransferFit } from './prepare/transfer-candidates.js';
export { buildLedger } from './prepare/ledger.js';
export { suggestDelistingLinks, suggestTradeLinks } from './prepare/events.js';
export { simulateSale, simulateSales, SIMULATION_SOURCE } from './planning/simulate.js';
export { taxFreeSchedule, thresholdHeadroom } from './planning/schedule.js';
export { lotChanges, lotPositionsAt, lotsAt, type LotAt, type LotChange, type LotPosition } from './lots/positions.js';
export { planLossHarvest } from './planning/harvest.js';
export { saleAmounts } from './planning/amounts.js';
export * from './types.js';
export { correctedTransactions, correctionsByTransaction, correctionsOf, movesOnly, validGiftOrigins, type Correction, type TransactionCorrection } from './corrections.js';
export { isSecurityToken, securityAnswer, unansweredSecurity } from './securities.js';
export type { Explanation, ExplanationStep, Message, StepKind } from './explain/explanation.js';
export { en as messagesEn, TX_LABEL_NAMES_EN, type Formatter, type MessageKey, type MessageParams } from './explain/messages.js';
export { createFormatter, renderExplanation, renderMessage } from './explain/render.js';
export { describeResult, type DescribeOptions } from './text/describe.js';
export { formLinesToEnter, formNotes } from './text/form-lines.js';
export { LANGUAGES, type Language } from './explain/languages.js';
export { de as messagesDe, PRICE_METHODS_DE, TX_LABEL_NAMES_DE } from './explain/messages.de.js';
export { ru as messagesRu, TX_LABEL_NAMES_RU } from './explain/messages.ru.js';
export { tr as messagesTr, TX_LABEL_NAMES_TR } from './explain/messages.tr.js';
export type { Jurisdiction, RuleDefinition, LegalReference } from './jurisdictions/types.js';
export { germany, DE_RULES, DE_RULE_TEXTS_DE, DE_RULE_TEXTS_RU, DE_RULE_TEXTS_TR, deRuleText, taxFreeFrom, HOLDING_PERIOD_YEARS, privateSalesLimit, otherIncomeLimit, againstLimit, type AgainstLimit, saverAllowance, anlageSoLayout, anlageKapLayout, type AnlageKapLayout, type AnlageSoLayout, type DeRuleId, isAfterReformCutoff, isNewHolding, REFORM_2027_DRAFT_URL, REFORM_2027_NEW_HOLDINGS_FROM } from './jurisdictions/de/index.js';
export {
  assessJointly,
  personFigures,
  type JointCapital,
  type JointFormLine,
  type JointIncome,
  type JointNotCalculated,
  type JointPerson,
  type JointSales,
  type JointYear,
  type OfBoth,
  type PersonFigures,
  type PersonYear,
} from './jurisdictions/de/index.js';
export { traceFunds, fundsPriceRequests, type FundsInput } from './funds/trace.js';
export type * from './funds/types.js';
