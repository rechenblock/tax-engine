import { isNumber } from '../corrections.js';
import { isLocalDate } from '../model/index.js';
import type { EngineInput } from '../types.js';

/**
 * Settings and figures of the year that are none: a day no calendar has, an amount that is no number. Compared or added all
 * the same they would give a result that looks like one ("2025-1-1" is, as text, after every day of 2025). Each with the
 * place it stands at; the calculation throws them, for they are a mistake of whoever calls it, not a gap in the data.
 */
export function impossibleFigures({ settings = {}, taxInputs = {} }: Pick<EngineInput, 'settings' | 'taxInputs'>): string[] {
  const { residentSince } = settings;
  const { years = {}, lossCarryForward } = taxInputs;
  const amounts: [place: string, eur: string][] = [
    ...Object.entries(years).flatMap(([year, { waiveLossCarryBack: _, ...figures }]) => Object.entries(figures).map(([name, eur]): [string, string] => [`years.${year}.${name}`, eur])),
    ...(lossCarryForward ? [['lossCarryForward.amountEur', lossCarryForward.amountEur] satisfies [string, string]] : []),
  ];
  return [
    ...(residentSince === undefined || isLocalDate(residentSince) ? [] : [`settings.residentSince: "${residentSince}" is no day (2025-01-31)`]),
    ...amounts.filter(([, eur]) => (eur as string | undefined) !== undefined && !isNumber(eur)).map(([place, eur]) => `taxInputs.${place}: "${eur}" is no amount of euros (1234.56)`),
  ];
}
