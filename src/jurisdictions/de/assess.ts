import type { AssetSymbol, LocalDate } from '../../model/index.js';
import { step } from '../../explain/explanation.js';
import { isSecurityToken, securityAnswer } from '../../securities.js';
import type { EngineSettings } from '../../types.js';
import type { HoldingAssessment, Jurisdiction } from '../types.js';
import { daysHeld, holdingPeriodEnd, isWithinHoldingPeriod, taxFreeFrom } from './holding-period.js';
import { isNewHolding, REFORM_2027_NEW_HOLDINGS_FROM } from './reform.js';

/** What the sale of a lot on a day counts as. */
export function assessHolding(lot: Parameters<Jurisdiction['assessHolding']>[0], disposalDate: LocalDate, settings: EngineSettings): HoldingAssessment {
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
}

/** § 23 Abs. 1 S. 1 Nr. 3 EStG: sold before bought — taxable, there is no holding period. */
export function assessShortSale(lot: Parameters<Jurisdiction['assessShortSale']>[0], disposalDate: LocalDate, settings: EngineSettings): HoldingAssessment {
  const days = daysHeld(disposalDate, lot.acquiredDate);
  // sold before the move to Germany: no German income, as with coins that were owned
  if (settings.residentSince !== undefined && disposalDate < settings.residentSince) {
    return {
      taxable: false,
      taxFreeFrom: null,
      daysHeld: 0,
      explanation: step('rule', 'holding.beforeResidence', { disposed: disposalDate, residentSince: settings.residentSince }, 'DE.RESIDENCE'),
    };
  }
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
  return {
    taxable: true,
    taxFreeFrom: null,
    daysHeld: 0,
    explanation: step('rule', 'holding.short', { sold: disposalDate, acquired: lot.acquiredDate, days }, 'DE.23.SHORT_SALE'),
  };
}

/** A security in token form (a certificate, a derivative contract, a share): capital income, whenever it is sold. */
function securityHolding(asset: AssetSymbol, days: number, settings: EngineSettings): HoldingAssessment {
  const answered = securityAnswer(asset, settings) === true;
  return { taxable: false, regime: 'capital', taxFreeFrom: null, daysHeld: days, explanation: step('rule', 'holding.security', { asset, days, answered }, 'DE.20.SECURITY_TOKEN') };
}
