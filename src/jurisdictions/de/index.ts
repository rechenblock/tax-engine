import { step } from '../../explain/explanation.js';
import type { AssetSymbol } from '../../model/index.js';
import type { EngineSettings } from '../../types.js';
import type { HoldingAssessment, Jurisdiction } from '../types.js';
import { accrualCuts } from './accrual.js';
import { explainWay } from './other-ways.js';
import { reportableTrade } from './awv.js';
import { germanTradeFee } from './fees.js';
import { daysHeld, holdingPeriodEnd, isWithinHoldingPeriod, taxFreeFrom } from './holding-period.js';
import { germanTaxEffect } from './impact.js';
import { germanPlanning } from './planning.js';
import { isNewHolding, REFORM_2027_NEW_HOLDINGS_FROM } from './reform.js';
import { isSecurityToken, securityAnswer } from '../../securities.js';
import { buildGermanYearReports } from './report.js';
import { DE_RULES } from './rules.js';
import { germanTreatment } from './treatment.js';

export { DE_RULES, type DeRuleId } from './rules.js';
export { DE_RULE_TEXTS_DE } from './rules.de.js';
export { DE_RULE_TEXTS_RU } from './rules.ru.js';
export { DE_RULE_TEXTS_TR } from './rules.tr.js';
export { deRuleText } from './rule-text.js';
export { taxFreeFrom, HOLDING_PERIOD_YEARS } from './holding-period.js';
export { privateSalesLimit, otherIncomeLimit, saverAllowance } from './thresholds.js';
export { anlageKapLayout, anlageSoLayout, type AnlageKapLayout } from './forms.js';
export * from './joint.js';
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
  },

  treatment: germanTreatment,
  tradeFee: germanTradeFee,
  reportableTrade,
  accrualCuts,
  explainWay,
  outsideLiability: (date, settings) =>
    settings.residentSince !== undefined && date < settings.residentSince ? step('rule', 'income.beforeResidence', { date, residentSince: settings.residentSince }, 'DE.RESIDENCE') : undefined,
  // Securities in token form and new holdings under the 2027 reform draft never become tax-free, borrowed coins were never
  // bought.
  taxFreeFrom: (lot, settings) =>
    lot.origin === 'loan' || isSecurityToken(lot.asset, settings) || isNewHolding(lot, settings) ? null : taxFreeFrom(lot.acquiredDate),

  assessHolding(lot, disposalDate, settings) {
    const days = daysHeld(lot.acquiredDate, disposalDate);
    // sold before the move to Germany: no German income (the year's report gives the figure for the tax rate)
    if (settings.residentSince !== undefined && disposalDate < settings.residentSince) {
      return {
        taxable: false,
        taxFreeFrom: taxFreeFrom(lot.acquiredDate),
        daysHeld: days,
        explanation: step('rule', 'holding.beforeResidence', { disposed: disposalDate, residentSince: settings.residentSince }, 'DE.RESIDENCE'),
      };
    }
    // Borrowed units were never bought: what-if sales of them are short sales (the engine books real ones itself).
    if (lot.origin === 'loan') {
      return { taxable: true, taxFreeFrom: null, daysHeld: days, explanation: step('rule', 'holding.borrowed', { received: lot.acquiredDate }, 'DE.23.SHORT_SALE') };
    }
    if (isSecurityToken(lot.asset, settings)) return securityHolding(lot.asset, days, settings);
    if (isNewHolding(lot, settings)) {
      return {
        taxable: false,
        regime: 'capital',
        taxFreeFrom: null,
        daysHeld: days,
        explanation: step('rule', 'holding.newHolding', { acquired: lot.acquiredDate, from: REFORM_2027_NEW_HOLDINGS_FROM, days }, 'DE.REFORM_2027'),
      };
    }
    // A prediction market's position, known only by its result: when it was opened is not known.
    if (lot.origin === 'position') {
      return { taxable: true, taxFreeFrom: null, daysHeld: 0, explanation: step('assumption', 'holding.position', {}, 'DE.PREDICTION') };
    }
    const freeFrom = taxFreeFrom(lot.acquiredDate);
    const within = isWithinHoldingPeriod(lot.acquiredDate, disposalDate);
    if (lot.origin === 'airdrop' && !settings.airdropSaleTaxable) {
      return {
        taxable: false,
        taxFreeFrom: freeFrom,
        daysHeld: days,
        explanation: step('rule', 'holding.airdropNotTaxable', { acquired: lot.acquiredDate }, 'DE.AIRDROP'),
      };
    }
    return {
      taxable: within,
      taxFreeFrom: freeFrom,
      daysHeld: days,
      explanation: within
        ? step(
            'rule',
            'holding.within',
            { acquired: lot.acquiredDate, disposed: disposalDate, periodEnd: holdingPeriodEnd(lot.acquiredDate), days },
            'DE.23.HOLDING_PERIOD',
          )
        : step(
            'rule',
            'holding.outside',
            { acquired: lot.acquiredDate, disposed: disposalDate, taxFreeFrom: freeFrom, days },
            'DE.23.HOLDING_PERIOD',
          ),
    };
  },

  // § 23 Abs. 1 S. 1 Nr. 3 EStG: sold before bought — taxable, there is no holding period.
  assessShortSale(lot, disposalDate, settings) {
    const days = daysHeld(disposalDate, lot.acquiredDate);
    if (isSecurityToken(lot.asset, settings)) return securityHolding(lot.asset, 0, settings);
    if (isNewHolding({ acquiredDate: disposalDate, asset: lot.asset }, settings)) {
      return {
        taxable: false,
        regime: 'capital',
        taxFreeFrom: null,
        daysHeld: 0,
        explanation: step('rule', 'holding.newHolding', { acquired: lot.acquiredDate, from: REFORM_2027_NEW_HOLDINGS_FROM, days: 0 }, 'DE.REFORM_2027'),
      };
    }
    // sold before the move to Germany: no German income, as with coins that were owned
    if (settings.residentSince !== undefined && disposalDate < settings.residentSince) {
      return {
        taxable: false,
        taxFreeFrom: null,
        daysHeld: 0,
        explanation: step('rule', 'holding.beforeResidence', { disposed: disposalDate, residentSince: settings.residentSince }, 'DE.RESIDENCE'),
      };
    }
    return {
      taxable: true,
      taxFreeFrom: null,
      daysHeld: 0,
      explanation: step('rule', 'holding.short', { sold: disposalDate, acquired: lot.acquiredDate, days }, 'DE.23.SHORT_SALE'),
    };
  },

  buildYearReports: buildGermanYearReports,
  taxEffect: germanTaxEffect,
  planning: germanPlanning,
};

/** A security in token form (a certificate, a derivative contract, a share): capital income, whenever it is sold. */
function securityHolding(asset: AssetSymbol, days: number, settings: EngineSettings): HoldingAssessment {
  const answered = securityAnswer(asset, settings) === true;
  return { taxable: false, regime: 'capital', taxFreeFrom: null, daysHeld: days, explanation: step('rule', 'holding.security', { asset, days, answered }, 'DE.20.SECURITY_TOKEN') };
}
