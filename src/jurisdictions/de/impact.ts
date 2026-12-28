import { Decimal, ZERO } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';
import type { TaxPot, TaxYearReport } from '../../types.js';
import type { TaxEffect } from '../types.js';
import { otherIncomeLimit, privateSalesLimit, saverAllowance } from './thresholds.js';
import { againstLimit } from './freigrenze.js';
import { step } from './step.js';

/** The forms take whole euros: a smaller change of a taxable amount changes nothing. */
const MATERIAL = new Decimal(1);
const material = (before: Decimal, after: Decimal) => after.minus(before).abs().greaterThanOrEqualTo(MATERIAL);

/**
 * What a different net result of a pot would mean for the taxable amount of a year — used to rate
 * data issues ("does this assumption change my tax?"). Loss offsets across years are left out on
 * purpose: the question is whether the year's own result moves, not the whole loss chain.
 *
 * § 23 and § 22 Nr. 3 have exemption limits (Freigrenzen): below the limit nothing is taxable, at
 * or above it everything. A loss from sales stays a loss (it is declared and carried). § 20 has an allowance:
 * only the part above it is taxable. A change below 1 € (the forms take whole euros) changes nothing.
 */
export function germanTaxEffect(year: number, report: TaxYearReport | undefined, pot: TaxPot, delta: Decimal): TaxEffect {
  switch (pot) {
    case 'private-sales': {
      const before = new Decimal(report?.privateSales.totalNetEur ?? 0);
      const limit = privateSalesLimit(year);
      return limitEffect(before, euroTotal(before.plus(delta)), limit, (p) => step('rule', 'impact.taxPrivateSales', { year, ...p }, 'DE.23.FREIGRENZE'));
    }
    case 'other-income': {
      const before = new Decimal(report?.otherIncome.netEur ?? 0);
      const limit = otherIncomeLimit(year);
      return limitEffect(before, euroTotal(before.plus(delta)), limit, (p) => step('rule', 'impact.taxOtherIncome', { year, ...p }, 'DE.22.3.FREIGRENZE'), false);
    }
    case 'capital-income': {
      const before = new Decimal(report?.capitalIncome.totalNetEur ?? 0);
      const after = euroTotal(before.plus(delta));
      const allowance = saverAllowance(year).minus(report?.capitalIncome.allowanceUsedElsewhereEur ?? 0);
      const taxable = (x: Decimal) => (x.lessThan(0) ? x : Decimal.max(ZERO, x.minus(allowance)));
      const taxableBefore = taxable(before);
      const taxableAfter = taxable(after);
      const changes = material(taxableBefore, taxableAfter);
      return {
        changes,
        taxableBefore,
        taxableAfter,
        explanation: step(
          'rule',
          'impact.taxCapital',
          {
            year,
            changes,
            before: before.toString(),
            after: after.toString(),
            allowance: allowance.toString(),
            taxableBefore: taxableBefore.toString(),
            taxableAfter: taxableAfter.toString(),
          },
          'DE.20.ALLOWANCE',
        ),
      };
    }
  }
}

type LimitParams = { before: string; after: string; limit: string; taxableBefore: string; taxableAfter: string; changes: boolean };

/** Against a Freigrenze; a loss counts where it is offset (§ 23). */
function limitEffect(before: Decimal, after: Decimal, limit: Decimal, explain: (p: LimitParams) => TaxEffect['explanation'], lossCounts = true): TaxEffect {
  const taxable = (x: Decimal) => {
    const { outcome, taxableGain } = againstLimit(x, limit);
    return outcome === 'loss' && lossCounts ? x : taxableGain;
  };
  const taxableBefore = taxable(before);
  const taxableAfter = taxable(after);
  const changes = material(taxableBefore, taxableAfter);
  return {
    changes,
    taxableBefore,
    taxableAfter,
    explanation: explain({
      changes,
      before: before.toString(),
      after: after.toString(),
      limit: limit.toString(),
      taxableBefore: taxableBefore.toString(),
      taxableAfter: taxableAfter.toString(),
    }),
  };
}
