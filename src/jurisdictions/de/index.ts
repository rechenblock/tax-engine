import type { Jurisdiction, MechanicsRules } from '../types.js';
import { accrualCuts } from './accrual.js';
import { assessHolding, assessShortSale } from './assess.js';
import { germanOtherViews } from './other-views.js';
import { explainWay } from './other-ways.js';
import { reportableTrade } from './awv.js';
import { germanExchangeValues, germanFeeIsSale, germanTradeFee } from './fees.js';
import { taxFreeFrom } from './holding-period.js';
import { germanTaxEffect } from './impact.js';
import { germanPlanning } from './planning.js';
import { isNewHolding } from './reform.js';
import { isSecurityToken } from '../../securities.js';
import { buildGermanYearReports } from './report.js';
import { DE_RULES, type DeRuleId } from './rules.js';
import { germanTreatment } from './treatment.js';
import { step } from './step.js';
import { yearOfReceipt } from './year-of-receipt.js';

export { DE_RULES, type DeRuleId } from './rules.js';
export { DE_RULE_TEXTS_DE } from './rules.de.js';
export { DE_RULE_TEXTS_RU } from './rules.ru.js';
export { DE_RULE_TEXTS_TR } from './rules.tr.js';
export { deRuleText } from './rule-text.js';
export { taxFreeFrom, HOLDING_PERIOD_YEARS } from './holding-period.js';
export { privateSalesLimit, otherIncomeLimit, saverAllowance } from './thresholds.js';
export { againstLimit, type AgainstLimit } from './freigrenze.js';
export { anlageKapLayout, anlageSoLayout, type AnlageKapLayout, type AnlageSoLayout } from './forms.js';
export * from './joint.js';
export type { JointFormLine } from './joint-form.js';
export { isAfterReformCutoff, isNewHolding, REFORM_2027_DRAFT_URL, REFORM_2027_NEW_HOLDINGS_FROM } from './reform.js';

export const germany: Jurisdiction = {
  id: 'DE',
  name: 'Germany (private investor, Privatvermögen)',
  rules: DE_RULES,
  mechanics: {
    disposal: 'DE.23.DISPOSAL',
    swap: 'DE.23.SWAP',
    costBasisOrder: 'DE.23.FIFO_PER_WALLET',
    gain: 'DE.23.GAIN',
    fees: 'DE.23.FEES',
    networkFee: 'DE.NETWORK_FEE',
    valuation: 'DE.VALUATION',
    transfer: 'DE.TRANSFER',
    income: 'DE.22.3.INCOME',
    incomeAcquisition: 'DE.22.3.ACQUISITION',
    airdrop: 'DE.AIRDROP',
    hardFork: 'DE.HARD_FORK',
    gift: 'DE.GIFT',
    redeemed: 'DE.UTILITY_TOKEN',
    lost: 'DE.LOST',
    liquidation: 'DE.23.LIQUIDATION',
    missingHistory: 'DE.MISSING_HISTORY',
    unknownDeposit: 'DE.UNKNOWN_DEPOSIT',
    nonTaxableIn: 'DE.NON_TAXABLE_IN',
    foreignCurrency: 'DE.FOREIGN_CURRENCY',
    moneyInterest: 'DE.20.MONEY_INTEREST',
    tokenMigration: 'DE.TOKEN_MIGRATION',
    derivative: 'DE.20.DERIVATIVES',
    derivativeCosts: 'DE.20.COSTS',
    derivativeSettlement: 'DE.20.SETTLEMENT',
    newHoldings: 'DE.REFORM_2027',
    securityToken: 'DE.20.SECURITY_TOKEN',
    pay: 'DE.PAY',
    margin: 'DE.23.MARGIN',
    shortSale: 'DE.23.SHORT_SALE',
    loan: 'DE.LOAN',
    receiptToken: 'DE.RECEIPT_TOKEN',
    liquidityPool: 'DE.LIQUIDITY_POOL',
    protocol: 'DE.PROTOCOL',
    protocolIncome: 'DE.22.3.PROTOCOL',
    nft: 'DE.23.NFT',
    tokenSale: 'DE.23.TOKEN_SALE',
    prediction: 'DE.PREDICTION',
    incomeOf: { interest: 'DE.22.3.LENDING' },
    businessOf: { mining: 'DE.MINING', masternode: 'DE.MINING' },
    accrual: 'DE.22.3.ACCRUAL',
  } satisfies MechanicsRules<DeRuleId>,

  treatment: germanTreatment,
  tradeFee: germanTradeFee,
  feeIsSale: germanFeeIsSale,
  exchangeValues: germanExchangeValues,
  reportableTrade,
  accrualCuts,
  explainWay,
  otherViews: germanOtherViews,
  outsideLiability: (date, settings) =>
    settings.residentSince !== undefined && date < settings.residentSince ? step('rule', 'income.beforeResidence', { date, residentSince: settings.residentSince }, 'DE.RESIDENCE') : undefined,
  // Securities in token form and new holdings under the 2027 reform draft never become tax-free, borrowed coins were never
  // bought. Coins of an airdrop were never bought either: where their sale is not taxable, it is not from the first day.
  taxFreeFrom: (lot, settings) => {
    if (lot.origin === 'loan' || isSecurityToken(lot.asset, settings) || isNewHolding(lot, settings)) return null;
    return lot.origin === 'airdrop' && !settings.airdropSaleTaxable ? lot.acquiredDate : taxFreeFrom(lot.acquiredDate);
  },

  assessHolding,
  assessShortSale,

  yearOfReceipt,
  buildYearReports: buildGermanYearReports,
  taxEffect: germanTaxEffect,
  planning: germanPlanning,
};
