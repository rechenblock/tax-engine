import { Decimal, ZERO, knownTokenisedSecurity, min, type AssetSymbol } from '../../model/index.js';
import { euroTotal } from '../../model/euros.js';
import type { ExplanationStep } from '../../explain/explanation.js';
import { securityAnswer } from '../../securities.js';
import type { Disposal, EngineSettings, NotCalculated, TaxYearReport } from '../../types.js';
import { step } from './step.js';
import { LOSS_CAP } from './thresholds.js';

/**
 * Rules that would change a year's taxable amount and are not part of the calculation. Whoever looks only at one year has
 * to learn there that its figure is not the final one: each stands in `TaxYearReport.notCalculated` and in the
 * explanation of its pot.
 *
 *   services-loss  § 22 Nr. 3 Satz 4: costs above the income reduce the income of this kind of the year before or of later
 *                  years. Needs the tax office's notice and a waiver of its own, as for § 23.
 *   loss-cap       § 10d Abs. 1, 2: a carry-back of 1 million € at most; a carry-forward without limit only up to 1 million €
 *                  of income, above it in part.
 *   share-losses   § 20 Abs. 6 Satz 4: losses on shares only against gains on shares. The user says that a token is a
 *                  security, not which kind; certificates and contracts are assumed.
 */
export function withNotCalculated(years: TaxYearReport[], disposals: readonly Disposal[], settings: Pick<EngineSettings, 'securityTokens'>): TaxYearReport[] {
  const services = servicesLosses(years);
  const shares = shareLosses(years, disposals, settings);
  return years.map((y): TaxYearReport => {
    const { losses } = y.privateSales;
    const capped = [losses.usedEur, losses.carriedBackInEur, losses.carriedBackOutEur, losses.spouseLossesEur ?? 0, losses.usedBySpouseEur ?? 0].some((v) => new Decimal(v).greaterThan(LOSS_CAP));
    const service = services.get(y.year);
    const share = shares.get(y.year);
    const open: NotCalculated[] = [
      // the losses' own explanation has this step already
      ...(capped ? [{ code: 'loss-cap' as const, pot: 'private-sales' as const, explanation: [step('warning', 'losses.limit', {}, 'DE.23.LOSS_CARRYOVER')] }] : []),
      ...(service ? [{ code: 'services-loss' as const, pot: 'other-income' as const, explanation: [service] }] : []),
      ...(share ? [{ code: 'share-losses' as const, pot: 'capital-income' as const, explanation: [share] }] : []),
    ];
    if (open.length === 0) return y;
    return {
      ...y,
      otherIncome: service ? { ...y.otherIncome, explanation: [...y.otherIncome.explanation, service] } : y.otherIncome,
      capitalIncome: share ? { ...y.capitalIncome, explanation: [...y.capitalIncome.explanation, share] } : y.capitalIncome,
      notCalculated: open,
    };
  });
}

/** Years whose taxable income from services a loss of another year would reduce, first the year before the loss, then the later ones. */
function servicesLosses(years: readonly TaxYearReport[]): Map<number, ExplanationStep> {
  const taxable = new Map(years.map((y) => [y.year, new Decimal(y.otherIncome.freigrenze.taxableEur)]));
  const off = new Map<number, Decimal>();
  /** Takes as much of a loss off a year as fits; returns the rest. */
  const deduct = (loss: Decimal, year: number): Decimal => {
    const open = (taxable.get(year) ?? ZERO).minus(off.get(year) ?? ZERO);
    const part = min(loss, open);
    if (part.greaterThan(0)) off.set(year, part.plus(off.get(year) ?? ZERO));
    return loss.minus(part);
  };
  let forward = ZERO;
  for (const y of years) {
    forward = deduct(forward, y.year);
    const net = new Decimal(y.otherIncome.netEur);
    if (net.isNegative()) forward = forward.plus(deduct(net.negated(), y.year - 1));
  }
  return new Map([...off].map(([year, amount]) => [year, step('warning', 'report.income.lossOfOtherYear', { amount: amount.toString(), taxable: taxable.get(year)!.toString() }, 'DE.22.3.FREIGRENZE')]));
}

/** Years with a loss on tokens the user calls securities without a known kind, and later ones that use up such a loss. */
function shareLosses(years: readonly TaxYearReport[], disposals: readonly Disposal[], settings: Pick<EngineSettings, 'securityTokens'>): Map<number, ExplanationStep> {
  const maybeShare = (asset: AssetSymbol) => {
    const known = knownTokenisedSecurity(asset);
    return known ? known.kind === 'share' : securityAnswer(asset, settings) === true;
  };
  const out = new Map<number, ExplanationStep>();
  let carried = false;
  for (const { year, capitalIncome: c } of years) {
    const sold = disposals.filter((d) => d.taxYear === year && maybeShare(d.asset));
    const net = euroTotal(sold.reduce((sum, d) => sum.plus(d.capitalGainEur ?? 0), ZERO));
    if (net.isNegative()) {
      out.set(year, step('warning', 'capital.shareLosses', { loss: net.negated().toString(), assets: [...new Set(sold.map((d) => d.asset))].sort().join(', ') }, 'DE.20.SECURITY_TOKEN'));
      carried = true;
    } else if (carried && new Decimal(c.lossUsedEur).greaterThan(0)) out.set(year, step('warning', 'capital.shareLossesCarried', { used: c.lossUsedEur }, 'DE.20.SECURITY_TOKEN'));
    if (new Decimal(c.lossRemainingEur).isZero()) carried = false;
  }
  return out;
}
