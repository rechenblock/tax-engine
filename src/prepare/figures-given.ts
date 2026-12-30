import { isNumber, isPossibleValue } from '../corrections.js';
import { isLocalDate } from '../model/index.js';
import type { EngineInput, TaxYearInput } from '../types.js';

/** A calendar year, written as one. */
export const isYear = (value: unknown): boolean => Number.isInteger(value) && Number(value) >= 1900 && Number(value) < 3000;

/** As the name of an entry: " 2025" and "2025.0" would be asked for by nobody, and what stands there would be lost. */
export const isYearName = (name: string): boolean => isYear(Number(name)) && String(Number(name)) === name;

/** Entered without a sign, and none has one below zero: the opposite would add to the income what is meant to lower it. */
const NEVER_NEGATIVE: ReadonlySet<string> = new Set<keyof TaxYearInput>(['servicesCostsEur', 'allowanceUsedElsewhereEur']);

/**
 * Settings and figures of the year that are none: a day or a year no calendar has, an amount that is no number, costs or a loss
 * below zero. Compared or added all the same they would give a result that looks like one ("2025-1-1" is, as text, after every day of 2025). Each with the
 * place it stands at; the calculation throws them, for they are a mistake of whoever calls it, not a gap in the data.
 */
export function impossibleFigures({ settings = {}, taxInputs = {}, spouse }: Pick<EngineInput, 'settings' | 'taxInputs' | 'spouse'>): string[] {
  const { residentSince } = settings;
  const { years = {} } = taxInputs;
  const notices = [['taxInputs', taxInputs.lossCarryForward], ['spouse.figures', spouse?.figures.lossCarryForward]].flatMap(([whose, byYear = {}]) =>
    Object.entries(byYear).map(([year, eur]) => ({ place: `${whose}.lossCarryForward`, year, eur })),
  );
  const amounts: [place: string, eur: string, possible: (eur: string) => boolean][] = [
    ...Object.entries(years).flatMap(([year, { waiveLossCarryBack: _, ...figures }]) =>
      Object.entries(figures).map(([name, eur]): [string, string, (eur: string) => boolean] => [`taxInputs.years.${year}.${name}`, eur, NEVER_NEGATIVE.has(name) ? isPossibleValue : isNumber]),
    ),
    ...notices.filter(({ year }) => isYearName(year)).map(({ place, year, eur }): [string, string, (eur: string) => boolean] => [`${place}.${year}`, eur, isPossibleValue]),
  ];
  return [
    ...(residentSince === undefined || isLocalDate(residentSince) ? [] : [`settings.residentSince: "${residentSince}" is no day (2025-01-31)`]),
    ...Object.keys(years).filter((year) => !isYearName(year)).map((year) => `taxInputs.years.${year} is no year`),
    ...notices.filter(({ year }) => !isYearName(year)).map(({ place, year }) => `${place}.${year} is no year: the notices are given by year ({ "2023": "1200" })`),
    ...amounts
      .filter(([, eur, possible]) => (eur as string | undefined) !== undefined && !possible(eur))
      .map(([place, eur]) => `${place}: "${eur}" is ${isNumber(eur) ? 'below 0 €: it is entered without a sign' : 'no amount of euros (1234.56)'}`),
  ];
}
