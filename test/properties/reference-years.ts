import { Decimal } from '../../src/model/index.js';

/*
 * Test-only: what remains taxable of a year's results, calculated a second time — limits, losses of other years, the
 * saver's allowance, for one person or for two assessed together. Written from docs/rules-de.md (DE.23.FREIGRENZE,
 * DE.23.LOSS_CARRYOVER, DE.22.3.FREIGRENZE, DE.20.LOSSES, DE.20.ALLOWANCE, DE.JOINT.*) and sharing no code with the
 * engine. It keeps every loss as an item of its own with the year it was made in, where the engine keeps a sum: a loss
 * used twice or lost on the way would show.
 */

export interface YearResults {
  year: number;
  /** § 23: the net result of all private sales of the year. */
  sales: Decimal;
  /** The loss of this year must not go back to the year before. */
  waived: boolean;
  /** § 22 Nr. 3, after costs. */
  income: Decimal;
  /** § 20: the net result of the year. */
  capital: Decimal;
  /** § 20 Abs. 9: what banks used of the allowance for other income; of a joint exemption order perhaps more than a half. */
  usedByBanks: Decimal;
}

export interface PersonResults {
  years: YearResults[];
  /** The tax office's notices: the loss from private sales left at the end of these years. */
  notices: { year: number; amount: Decimal }[];
}

export interface TaxedYear {
  year: number;
  sales: Decimal;
  salesLossLeft: Decimal;
  income: Decimal;
  capital: Decimal;
  capitalLossLeft: Decimal;
  allowance: Decimal;
}

interface Item {
  owner: number;
  year: number;
  left: Decimal;
}

const NONE = new Decimal(0);
const total = (items: Item[]) => items.reduce((a, x) => a.plus(x.left), NONE);

/** One list of years per person. With two persons, the years from `together` on are assessed jointly. */
export function taxedYears(persons: PersonResults[], together = Infinity): TaxedYear[][] {
  const known = persons.flatMap((p) => p.years.map((y) => y.year));
  const first = Math.min(...known, ...persons.flatMap((p) => p.notices.map((n) => n.year)));
  const last = Math.max(...known);
  const calendar = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const of = (owner: number, year: number): YearResults =>
    persons[owner]!.years.find((y) => y.year === year) ?? { year, sales: NONE, waived: false, income: NONE, capital: NONE, usedByBanks: NONE };
  const owners = persons.map((_, i) => i);
  const joint = (year: number) => persons.length === 2 && year >= together;

  /** Takes what it can from the losses for one gain. */
  const offset = (gain: Item, losses: Item[]) => {
    for (const loss of losses) {
      const x = Decimal.min(gain.left, loss.left);
      gain.left = gain.left.minus(x);
      loss.left = loss.left.minus(x);
    }
  };

  /* § 23 */
  const limitOf = (year: number) => (year < 2024 ? 600 : 1000);
  /** The sales of all years; `staying` holds what of the loss of an owner's year (`owner year`) does not go back, in cents. */
  const salesOver = (staying: Map<string, number>) => {
    // a gain below the limit is no gain any more, a loss is one from the start
    const gains: Item[] = [];
    const losses: Item[] = [];
    const leftAt = new Map<string, Decimal>();
    for (const year of calendar) {
      const limit = limitOf(year);
      for (const owner of owners) {
        const result = of(owner, year).sales;
        if (result.greaterThanOrEqualTo(limit)) gains.push({ owner, year, left: result });
        if (result.isNegative()) losses.push({ owner, year, left: result.negated() });
      }
      const gainsOf = (y: number, owner: number) => gains.filter((g) => g.year === y && g.owner === owner);
      const made = (owner: number, when: (y: number) => boolean) => losses.filter((l) => l.owner === owner && when(l.year));
      // the losses of the same year first: a person's own are in the net result already, those of the spouse are not
      if (joint(year)) for (const owner of owners) for (const gain of gainsOf(year, owner)) offset(gain, made(1 - owner, (y) => y === year));
      // then those brought along, the own before the spouse's
      for (const owner of owners) for (const gain of gainsOf(year, owner)) offset(gain, made(owner, (y) => y < year));
      if (joint(year)) for (const owner of owners) for (const gain of gainsOf(year, owner)) offset(gain, made(1 - owner, (y) => y < year));
      // what is left of this year's goes one year back, the own gain before the spouse's
      const mayGoBack = owners.map((owner) => {
        if (of(owner, year).waived) return NONE;
        return Decimal.max(0, total(made(owner, (y) => y === year)).minus(new Decimal(staying.get(`${owner} ${year}`) ?? 0).dividedBy(100)));
      });
      const back = (gain: Item, owner: number) => {
        const part = Decimal.min(gain.left, mayGoBack[owner]!);
        mayGoBack[owner] = mayGoBack[owner]!.minus(part);
        const share: Item = { owner, year, left: part };
        offset(share, made(owner, (y) => y === year));
        gain.left = gain.left.minus(part);
      };
      for (const owner of owners) for (const gain of gainsOf(year - 1, owner)) back(gain, owner);
      if (joint(year) && joint(year - 1)) for (const owner of owners) for (const gain of gainsOf(year - 1, owner)) back(gain, 1 - owner);
      for (const owner of owners) {
        leftAt.set(`${owner} ${year}`, total(made(owner, () => true)));
        // from the notice on, the office's figure stands for every loss up to its year
        const notice = persons[owner]!.notices.find((n) => n.year === year);
        if (notice) {
          for (const loss of made(owner, () => true)) loss.left = NONE;
          losses.push({ owner, year, left: notice.amount });
        }
      }
    }
    return { gains, leftAt };
  };
  /*
   * A loss a notice names is still there, so it did not go back as well (§ 10d Abs. 4 S. 2: left is the loss less what was deducted
   * the year before). As long as less is left than the notice says, a cent more of a loss stays, first of the last one before it. The
   * amounts of these histories are whole cents, so the right number of them can be found by halving.
   */
  const staying = new Map<string, number>();
  for (const year of calendar) {
    // the notices of one year, each without the other
    const decided = owners.map((owner) => {
      const mine = new Map(staying);
      const notice = persons[owner]!.notices.find((n) => n.year === year);
      if (!notice) return mine;
      const reached = () => salesOver(mine).leftAt.get(`${owner} ${year}`)!.greaterThanOrEqualTo(notice.amount);
      const before = Math.max(first - 1, ...persons[owner]!.notices.map((n) => n.year).filter((y) => y < year));
      for (let y = year; y > before && !reached(); y--) {
        const loss = Math.max(0, of(owner, y).sales.times(-100).toNumber());
        const key = `${owner} ${y}`;
        mine.set(key, loss);
        if (!reached()) continue;
        let [tooFew, enough] = [-1, loss];
        while (enough - tooFew > 1) {
          const cents = Math.floor((tooFew + enough) / 2);
          mine.set(key, cents);
          if (reached()) enough = cents;
          else tooFew = cents;
        }
        mine.set(key, enough);
      }
      return mine;
    });
    for (const mine of decided) for (const [key, cents] of mine) staying.set(key, Math.max(cents, staying.get(key) ?? 0));
  }
  const { gains, leftAt } = salesOver(staying);

  /* § 20 */
  const capital = new Map<string, { taxable: Decimal; lossLeft: Decimal; allowance: Decimal }>();
  const capitalLosses: Item[] = [];
  for (const year of calendar) {
    const half = new Decimal(year < 2023 ? 801 : 1000);
    const now = owners.map((owner): Item => ({ owner, year, left: Decimal.max(0, of(owner, year).capital) }));
    for (const gain of now) offset(gain, capitalLosses.filter((l) => l.owner === gain.owner));
    // the allowance: a half each, less what banks used of it; what one does not need of theirs is the other's
    const needs = now.map((gain) => gain.left);
    const used = owners.map((owner) => of(owner, year).usedByBanks);
    const forBoth = Decimal.max(0, half.times(2).minus(used[0]!).minus(used[1] ?? 0));
    const parts = owners.map((owner) => {
      const part = Decimal.max(0, half.minus(used[owner]!));
      return joint(year) ? Decimal.min(part, forBoth) : part;
    });
    const allowance = owners.map((owner) => {
      const spare = joint(year) ? Decimal.max(0, parts[1 - owner]!.minus(needs[1 - owner]!)) : NONE;
      return Decimal.min(needs[owner]!, parts[owner]!.plus(spare));
    });
    now.forEach((gain, owner) => (gain.left = gain.left.minus(allowance[owner]!)));
    const madeNow = owners.flatMap((owner): Item[] => (of(owner, year).capital.isNegative() ? [{ owner, year, left: of(owner, year).capital.negated() }] : []));
    // after the allowance, from 2022: the loss of the year of the one against the income of the other
    if (joint(year) && year >= 2022) for (const gain of now) offset(gain, madeNow.filter((l) => l.owner !== gain.owner));
    capitalLosses.push(...madeNow);
    for (const owner of owners) {
      capital.set(`${owner} ${year}`, { taxable: now[owner]!.left, lossLeft: total(capitalLosses.filter((l) => l.owner === owner)), allowance: allowance[owner]! });
    }
  }

  return persons.map((p, owner) =>
    p.years.map(({ year, income }) => {
      const c = capital.get(`${owner} ${year}`)!;
      return {
        year,
        sales: total(gains.filter((g) => g.owner === owner && g.year === year)),
        salesLossLeft: leftAt.get(`${owner} ${year}`)!,
        income: income.greaterThanOrEqualTo(256) ? income : NONE,
        capital: c.taxable,
        capitalLossLeft: c.lossLeft,
        allowance: c.allowance,
      };
    }),
  );
}
