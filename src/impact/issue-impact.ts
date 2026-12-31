import { acceptedBy } from '../checks/accepted.js';
import { Decimal, ZERO, berlinDateOf, isFiat, yearOf, type AssetAmount, type Transaction } from '../model/index.js';
import { step, type ExplanationStep } from '../explain/explanation.js';
import { jurisdictionFor } from '../jurisdictions/registry.js';
import type { Jurisdiction } from '../jurisdictions/types.js';
import type {
  BalanceCheck,
  CapitalIncomeRecord,
  Disposal,
  EngineResult,
  EngineSettings,
  Issue,
  IssueCode,
  IssueEffect,
  IssueImpact,
  IssueImpactLevel,
  IncomeRecord,
  LotHistory,
  LotMatch,
  LotMovement,
  LotOrigin,
  NeutralEvent,
  PriceBook,
  PriceUse,
  TaxPot,
  TaxYearReport,
  UserOverrides,
  YearRange,
} from '../types.js';
import { onlyRounding } from '../prepare/transfers.js';
import { priceChoiceKey } from '../types.js';
import { isPriced, manualValuation, valueAmount } from '../valuation/valuate.js';
import { Replay, type OtherAnswer } from './replay.js';
import { mattersAtAnEnd, movesOf, yearRanges, type OpenQuestion, type PartChange, type PotMove } from './result-range.js';

/**
 * Rates every data issue by what it can do to the tax result.
 *
 * The generic part (here) finds the euro amount behind an issue: the gain that rests on an
 * assumption ("bought for 0 €"), the income a deposit would be if it was a reward, the taxable
 * gain a withdrawal would be if it was a sale. Whether that amount changes what is taxable is law
 * (exemption limits, allowances) and asked from the jurisdiction (`taxEffect`).
 *
 *   'changes-tax'  an assumption the engine made moves a taxable amount
 *   'may-change'   the assumption creates no tax, but the real facts would move a taxable amount
 *   'unknown'      the amount is not known (missing price, transaction not calculated)
 *   'none'         no tax amount moves, whatever the facts; where one fact would, the explanation names it
 *
 * 'none' is a promise, so it is given last: a change that moves nothing alone, but does at an end of its year's range, where the
 * other open questions get their other answer too, 'may-change' (`together`). A Freigrenze applies to the sum of a year.
 *
 * It holds for the other sales, too: another purchase date gives coins another place in the queue, and the sales after it take other
 * units (replay.ts). It is looked at where the coins asked about show no effect themselves.
 *
 * A doubtful price ('uncertain-price') is a possibility too: the other exchange's price would
 * change the proceeds, an income or the purchase price of coins sold later. An old price
 * nothing confirms ('old-price') moves the same parts, but nobody knows how far: 'unknown'.
 *
 * A rating names the parts of the result its answer would change (`PartChange`), and nothing else: the
 * effects per year and pot are their sums, and result-range.ts makes the range of each year's result of them.
 */

/** An issue before it is rated. */
export type PendingIssue = Omit<Issue, 'impact'> & {
  /**
   * For the rating only, never part of the result. "protocol-mix": what the coins on top are worth, if one deposit came back
   * with its yield; null: no price. Absent: a pool kept some coins, there is no yield to speak of.
   */
  yieldEur?: Decimal | null;
};

export interface ImpactContext {
  jurisdiction: Jurisdiction;
  settings: EngineSettings;
  years: TaxYearReport[];
  disposals: Disposal[];
  incomes: IncomeRecord[];
  capital: CapitalIncomeRecord[];
  neutral: NeutralEvent[];
  transactions: Map<string, Transaction>;
  prices: PriceBook;
  overrides: UserOverrides;
  balanceChecks: BalanceCheck[];
  /** Every lot there was, to see which coins came with a transaction and moved on since. */
  lots: readonly LotHistory[];
  /** What the other view of a disputed treatment would move, by the question about it (checks/other-views.ts). */
  views?: ReadonlyMap<IssueCode, readonly PotMove[]>;
}

/** Strength of a level, for "the strongest effect" and sorting. */
export const IMPACT_ORDER: Record<IssueImpactLevel, number> = { 'changes-tax': 3, unknown: 2, 'may-change': 1, none: 0 };

export function assessIssues(issues: PendingIssue[], ctx: ImpactContext): { issues: Issue[]; ranges: YearRange[] } {
  const years = new Map(ctx.years.map((y) => [y.year, y]));
  // Deposits that probably are the coins of a purchase paid from another wallet (cross-wallet trade suggestion).
  const purchased = new Set(issues.filter((i) => i.code === 'possible-cross-wallet-trade').map((i) => i.txIds[1]!));
  const worth = worthSomething(ctx);
  const replay = new Replay(ctx.lots, ctx.disposals, ctx.settings.costBasisScope, ({ acquiredDate, origin }, sale) =>
    potOf(ctx.jurisdiction.assessHolding({ acquiredDate, origin, asset: sale.asset }, sale.date, ctx.settings)),
  );
  const questions = issues.map((pending): OpenQuestion => {
    const { impact, changes } = new IssueRating(pending, ctx, years, purchased, worth, replay).rate();
    const { yieldEur: _, ...issue } = pending;
    return { issue: { ...issue, impact }, changes };
  });
  const left = acceptedBy(ctx.overrides);
  const isLeft = new Set(questions.filter((q) => left(q.issue)));
  const ranges = yearRanges(questions.filter((q) => !isLeft.has(q)), ctx);
  const matters = mattersAtAnEnd(ranges, (year, pot, delta) => ctx.jurisdiction.taxEffect(year, years.get(year), pot, delta).taxableAfter);
  return {
    issues: questions.map((q) =>
      isLeft.has(q)
        ? { ...q.issue, explanation: [...q.issue.explanation, step('fact', 'issue.accepted', {})], accepted: true as const }
        : { ...q.issue, impact: withTheOthers(q.issue.impact, (e) => matters(q.issue, e)) },
    ),
    ranges,
  };
}

/** Transactions whose coins are worth something for the tax. On the others only the fee is, and a value entered for them is that of the fee. */
function worthSomething(ctx: ImpactContext): ReadonlySet<string> {
  return new Set([
    ...ctx.disposals.filter((d) => d.kind !== 'fee').map((d) => d.txId),
    ...ctx.incomes.map((i) => i.txId),
    ...ctx.capital.map((c) => c.txId),
    ...ctx.lots.filter((l) => !l.movedFrom).map((l) => l.originTxId),
    ...[...ctx.transactions.values()].filter((t) => t.label === 'unsupported').map((t) => t.id),
  ]);
}

/** The effects that move nothing alone, but do together with the year's other open questions. */
function withTheOthers(impact: IssueImpact, matters: (e: IssueEffect) => boolean): IssueImpact {
  const effects = impact.effects.map((e) => (e.level === 'none' && matters(e) ? inCompany(e) : e));
  const found = effects.filter((e, i) => e !== impact.effects[i]);
  if (found.length === 0) return impact;
  const years = [...new Set(found.map((e) => e.year))].map((year) => step('fact', 'impact.together', { year }));
  return { ...impact, level: strongest([impact.level, 'may-change']), effects, explanation: [...impact.explanation, ...years] };
}

const inCompany = (e: IssueEffect): IssueEffect => ({ ...e, level: 'may-change', together: true, explanation: [...e.explanation, step('fact', 'impact.together', { year: e.year })] });
const strongest = (levels: IssueImpactLevel[]) => levels.reduce<IssueImpactLevel>((l, x) => (IMPACT_ORDER[x] > IMPACT_ORDER[l] ? x : l), 'none');

/**
 * The impact of several issues taken together — e.g. 52 weekly deposits that may all be rewards:
 * each alone stays below an exemption limit, together they may not. Deltas are added per year, pot
 * and basis and rated again. What one of them may change, all of them may: an issue whose amount nobody knows, or two whose
 * amounts cancel each other out, do not vanish among the others.
 */
export function combineImpacts(issues: Pick<Issue, 'impact'>[], result: Pick<EngineResult, 'years' | 'settings'>): IssueImpact {
  const j = jurisdictionFor(result.settings);
  const reports = new Map(result.years.map((y) => [y.year, y]));
  const sums = new Map<string, { year: number; pot: TaxPot; basis: Basis; delta: Decimal; together: boolean }>();
  const counted = new Set<string>();
  for (const e of issues.flatMap((i) => i.impact.effects)) {
    const key = `${e.year}|${e.pot}|${e.basis}`;
    if (e.shared) {
      if (counted.has(`${key}|${e.shared}`)) continue;
      counted.add(`${key}|${e.shared}`);
    }
    const prev = sums.get(key);
    sums.set(key, { year: e.year, pot: e.pot, basis: e.basis, delta: (prev?.delta ?? ZERO).plus(e.deltaEur), together: (prev?.together ?? false) || e.together === true });
  }
  const effects: IssueEffect[] = [...sums.values()]
    .filter((s) => !s.delta.isZero())
    .map((s) => {
      const effect = effectOf(j, s.year, reports.get(s.year), s.pot, s.delta, s.basis);
      return s.together && effect.level === 'none' ? inCompany(effect) : effect;
    })
    .sort((a, b) => a.year - b.year);
  const level = levelOf(effects, issues.map((i) => i.impact.level));
  // the effects do not say how much is at stake where the amount is not known
  const about = level === 'unknown' ? issues.filter((i) => i.impact.level === 'unknown') : effects.length > 0 ? [] : issues;
  const amounts = about.map((i) => i.impact.amountEur).filter((a): a is string => a !== undefined);
  const amount = amounts.length > 0 ? amounts.reduce((s, a) => s.plus(a), ZERO) : level === 'unknown' ? undefined : largestChange(effects);
  return {
    level,
    ...(amount !== undefined ? { amountEur: amount.toString() } : {}),
    effects,
    explanation: effects.flatMap((e) => e.explanation),
  };
}

function effectOf(j: Jurisdiction, year: number, report: TaxYearReport | undefined, pot: TaxPot, delta: Decimal, basis: Basis): IssueEffect {
  const t = j.taxEffect(year, report, pot, delta);
  return {
    year,
    pot,
    basis,
    deltaEur: delta.toString(),
    level: !t.changes ? 'none' : basis === 'assumption' ? 'changes-tax' : 'may-change',
    taxableBeforeEur: t.taxableBefore.toString(),
    taxableAfterEur: t.taxableAfter.toString(),
    explanation: [t.explanation],
  };
}

function largestChange(effects: IssueEffect[]): Decimal | undefined {
  return effects.reduce<Decimal | undefined>((m, e) => {
    const a = new Decimal(e.deltaEur).abs();
    return m === undefined || a.greaterThan(m) ? a : m;
  }, undefined);
}

type Basis = IssueEffect['basis'];

/** The level of effects and of what stands beside them: an unknown amount counts where no known one changes anything. */
function levelOf(effects: readonly IssueEffect[], beside: readonly IssueImpactLevel[]): IssueImpactLevel {
  const known = strongest([...effects.map((e) => e.level), ...beside.filter((l) => l !== 'unknown')]);
  return known === 'none' ? strongest([...beside]) : known;
}

/** The forms take whole euros: what brought less moves no result that counts. */
const WHOLE_EURO = new Decimal(1);

/** Before any coin was traded: a purchase of which nothing is known stands first in every queue, and its year is over. */
const LONG_AGO = { acquiredAt: Date.UTC(2009, 0, 3), acquiredDate: '2009-01-03', origin: 'purchase' } as const;

/** The pot a sold lot counts in; undefined if it is tax-free. */
const potOf = (m: Pick<LotMatch, 'regime' | 'taxable'>): TaxPot | undefined => (m.regime === 'capital' ? 'capital-income' : m.taxable ? 'private-sales' : undefined);

const incomePotOf = (r: IncomeRecord): TaxPot => (r.regime === 'capital' ? 'capital-income' : 'other-income');

/** Questions about an assumption that is in the result already; the others ask about something that is not in it. */
const ASSUMED: ReadonlySet<IssueCode> = new Set(['missing-history', 'gift-received', 'hard-fork-simplified', 'protocol-surplus', 'unknown-loan']);

/** With the other answer these lots of a sale would give no result. A sale outside the country's tax has none in any case. */
function gone(d: Disposal, lots: readonly LotMatch[]): PartChange[] {
  if (d.outsideLiability) return [];
  return lots.flatMap((m) => {
    const pot = potOf(m);
    return pot ? [{ year: d.taxYear, pot, part: m, now: new Decimal(m.gainEur), change: 'gone' as const }] : [];
  });
}

/** The gain that falls away with these parts, per year; a year without any is left out. */
function gainsOf(lost: readonly PartChange[]): Map<number, Decimal> {
  const years = new Map<number, Decimal>();
  for (const m of movesOf(lost)) years.set(m.year, (years.get(m.year) ?? ZERO).minus(m.delta));
  return years;
}

const sum = (amounts: Iterable<Decimal>): Decimal => [...amounts].reduce((s, a) => s.plus(a), ZERO);

/** Units of a lot. */
interface Units {
  lot: LotMovement;
  amount: Decimal;
}

/** What a year's result gets from some sales now, and with another answer. */
type Moved = Map<number, { now: Decimal; then: Decimal }>;

/** Takes units off the front of a queue, as many as there are. */
function takeUnits(queue: Units[], amount: Decimal): Units[] {
  const taken: Units[] = [];
  for (let open = amount; open.greaterThan(0) && queue.length > 0; ) {
    const first = queue[0]!;
    const part = Decimal.min(open, first.amount);
    taken.push({ lot: first.lot, amount: part });
    open = open.minus(part);
    first.amount = first.amount.minus(part);
    if (first.amount.isZero()) queue.shift();
  }
  return taken;
}

/** How a movement without a counterpart stands in the result, and what a link would change: of coins, and of foreign money. */
const COINS = { left: 'unmatched-withdrawal', arrived: 'deposit-unknown', linked: 'impact.linked', notSold: 'impact.linkedNotSold' } as const;
const MONEY = { left: 'non-taxable-out', arrived: 'non-taxable-in', linked: 'impact.moneyLinked', notSold: 'impact.moneyLinkedNotSold' } as const;

class IssueRating {
  private readonly about: ExplanationStep[] = [];
  /** What the other answer would change in the result. */
  private readonly changes: PartChange[] = [];
  /** … and what another answer would change that is no matter of the assumption: the same coins as an income. */
  private readonly besides: PartChange[] = [];

  constructor(
    private readonly issue: PendingIssue,
    private readonly ctx: ImpactContext,
    private readonly years: Map<number, TaxYearReport>,
    private readonly purchased: ReadonlySet<string>,
    private readonly worth: ReadonlySet<string>,
    private readonly replay: Replay,
  ) {}

  rate(): { impact: IssueImpact; changes: PartChange[] } {
    const fallback = this.assess();
    const basis = ASSUMED.has(this.issue.code) ? 'assumption' : 'possibility';
    const effectsOf = (changes: readonly PartChange[], basis: Basis) =>
      movesOf(changes).map((m): IssueEffect => ({ ...effectOf(this.ctx.jurisdiction, m.year, this.years.get(m.year), m.pot, m.delta, basis), ...(this.shared ? { shared: this.issue.code } : {}) }));
    const effects = [...effectsOf(this.changes, basis), ...effectsOf(this.besides, 'possibility')];
    // the level of the kind stands where there is no effect; an amount nobody knows also where the known ones change nothing
    const level = levelOf(effects, effects.length === 0 || fallback.level === 'unknown' ? [fallback.level] : []);
    const amount = level === 'unknown' ? fallback.amount : (largestChange(effects) ?? fallback.amount);
    return {
      impact: {
        level,
        ...(amount !== undefined ? { amountEur: amount.toString() } : {}),
        effects,
        explanation: [...this.about, ...effects.flatMap((e) => e.explanation)],
      },
      changes: [...this.changes, ...this.besides],
    };
  }

  /** The other answer is a setting: it settles every question of this kind. */
  private get shared(): boolean {
    return this.issue.code === 'foreign-currency';
  }

  /** Records what the other answer would change; returns the level and amount to use when that is nothing. */
  private assess(): { level: IssueImpactLevel; amount?: Decimal } {
    const i = this.issue;
    switch (i.code) {
      case 'missing-history':
        return this.missingHistory();
      case 'gift-received':
      case 'hard-fork-simplified':
        return this.zeroCostLots(i.code === 'gift-received' ? 'gift' : 'hard-fork');
      case 'unmatched-deposit':
        return this.unmatchedDeposit();
      case 'airdrop-question':
        return this.airdropQuestion();
      case 'security-token':
        return this.securityToken();
      case 'lost-coins':
        return this.lostCoins();
      case 'forced-liquidation':
        return this.forcedLiquidation();
      case 'prediction-market':
        return this.prediction();
      case 'loan-view':
      case 'pool-view':
        return this.otherView(i.code === 'loan-view' ? 'loan' : 'pool');
      case 'unmatched-withdrawal':
        return this.unmatchedWithdrawal();
      case 'possible-cross-wallet-trade':
        return this.crossWalletTrade();
      case 'possible-delisting-trade':
        return this.delistingTrade();
      case 'possible-money-transfer':
        return this.moneyTransfer();
      case 'ambiguous-transfer':
        return this.ambiguousTransfer();
      case 'came-back':
        return this.cameBack();
      case 'unusual-trade-price': {
        // which number is wrong is not known: what is at stake is the gap between the two sides
        const difference = new Decimal(i.amount ?? 0);
        this.about.push(step('fact', i.sides?.counted ? 'impact.onePriceForBoth' : 'impact.unusualTradePrice', { difference: difference.toString() }));
        return { level: 'may-change', amount: difference };
      }
      case 'missing-price':
        this.about.push(step('fact', i.asset !== undefined && isFiat(i.asset) ? 'impact.unknownRate' : 'impact.unknownValue', {}));
        return { level: 'unknown' };
      case 'money-interest':
      case 'unsupported-transaction': {
        const value = this.sideValue(i.txIds[0]);
        this.about.push(step('fact', 'impact.notCalculated', { value: value?.toString() ?? null }));
        return { level: 'unknown', amount: value };
      }
      case 'replacement-missing': {
        // not among the transactions that count: its value comes from what the question names
        const value = i.asset !== undefined && i.amount !== undefined ? this.knownValue(i.txIds[0]!, undefined, { asset: i.asset, amount: i.amount }, i.timestamp) : undefined;
        this.about.push(step('fact', 'impact.notCalculated', { value: value?.toString() ?? null }));
        return { level: 'unknown', amount: value };
      }
      case 'label-correction-ignored':
        this.about.push(step('fact', 'impact.labelIgnored', {}));
        return { level: 'unknown' };
      case 'protocol-surplus':
        return this.protocolSurplus();
      case 'protocol-mix':
        return this.protocolMix();
      case 'transfer-loss':
        return this.transferLoss();
      case 'same-coin-trade':
        this.about.push(step('fact', 'impact.sameCoinTrade', { value: this.sideValue(i.txIds[0])?.toString() ?? '0' }));
        return { level: 'unknown' };
      case 'business-question':
        return this.business();
      case 'balance-mismatch':
        return this.balanceMismatch();
      case 'uncertain-price':
        return this.priceDoubt();
      case 'old-price':
        return this.oldPrice();
      case 'open-short-sale':
        return this.openShort();
      case 'unknown-loan':
        return this.unknownLoan();
      case 'foreign-currency':
        return this.foreignMoney();
      case 'negative-fiat-balance':
        return this.missingMoney();
      case 'protocol-rest':
        this.about.push(step('fact', 'impact.protocolRest', {}));
        return { level: 'none' };
      case 'reportable-trade':
        this.about.push(step('fact', 'impact.noTaxEffect', {}));
        return { level: 'none' };
    }
  }

  /* -- assumptions in the result ------------------------------------------- */

  /** Sold more than held: the missing units count as bought for 0 € on the day of sale. */
  private missingHistory() {
    const i = this.issue;
    const disposal = this.ctx.disposals.find(
      (d) => d.txId === i.txIds[0] && d.asset === i.asset && d.matches.some((m) => m.origin === 'missing-history' && m.amount === i.amount),
    );
    if (!disposal) {
      // Coins that left without a sale (transfer, gift, lost): a missing purchase changes only what other sales took, a missing reward is income.
      const older = this.olderFirst(i.asset!, this.missingCoins());
      if (this.settled(older.changes)) this.about.push(step('fact', 'impact.noDisposal', {}));
      else this.queueChanges(older);
      return this.missingReward();
    }
    const lost = gone(disposal, disposal.matches.filter((m) => m.origin === 'missing-history'));
    const gains = gainsOf(lost);
    if (gains.size === 0) {
      // money counts without a gain; what it was bought for is not known, and the year before the rate was another one
      const money = isFiat(i.asset!) && !this.abroad() && !new Decimal(disposal.proceedsEur).isZero();
      this.about.push(money ? step('fact', 'impact.missingMoney', { year: disposal.taxYear }) : step('fact', 'impact.noGainAssumed', {}));
      return { level: money ? ('unknown' as const) : ('none' as const) };
    }
    const gain = sum(gains.values());
    this.about.push(step('assumption', 'impact.missingHistory', { gain: gain.toString(), year: disposal.taxYear }));
    if (!this.settled(lost)) {
      this.changes.push(...lost);
      return { level: 'none' as const };
    }
    // the assumed gain is below a limit of its own; that of other income is lower, and a purchase for more gives a loss
    const older = this.olderFirst(i.asset!, this.missingCoins());
    if (this.settled(older.changes)) this.changes.push(...lost);
    else this.queueChanges(older);
    const reward = this.missingReward(gain);
    return reward.level === 'none' ? this.costOpen(gain) : reward;
  }

  /** The coins a wallet lacked as bought long before, and gone with the transaction that lacked them. */
  private missingCoins(): OtherAnswer {
    const { wallet, asset, amount, txIds } = this.issue;
    const [txId, depositId] = txIds as [string, string?];
    const arrived = depositId === undefined ? undefined : this.ctx.transactions.get(depositId);
    const units = new Decimal(amount!);
    return {
      coins: isFiat(asset!) ? [] : [{ ...LONG_AGO, amount: units, costEur: ZERO, asked: true, wallet: wallet!, since: LONG_AGO.acquiredAt }],
      more: { txId, wallet: wallet!, at: this.issue.timestamp, amount: units, ...(arrived ? { to: { wallet: arrived.wallet, since: arrived.timestamp, txId: arrived.id } } : {}) },
    };
  }

  /** What is missing need not be a purchase: as a reward the coins would be income. The day is not known; the latest is that on which they left. */
  private missingReward(soldFor?: Decimal): { level: IssueImpactLevel; amount?: Decimal } {
    const i = this.issue;
    if (isFiat(i.asset!) || this.abroad()) return { level: 'none' };
    const value = this.knownValue(i.txIds[0]!, undefined, { asset: i.asset!, amount: i.amount! }, i.timestamp) ?? soldFor;
    if (value === undefined) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' };
    }
    const year = yearOf(berlinDateOf(i.timestamp));
    this.about.push(step('fact', 'impact.possibleRewardMissing', { value: value.toString(), year }));
    this.besides.push({ year, pot: 'other-income', part: this.issue.id, now: ZERO, change: value });
    return { level: 'none', amount: value };
  }

  /**
   * More money left an account than was there. A payment from the bank changes no tax; what foreign money was bought for does, once
   * it was spent or exchanged. The money may be that of a sale of coins, too: that sale would be taxed.
   */
  private missingMoney() {
    const { wallet, asset, timestamp } = this.issue;
    const spent = this.ctx.disposals.some((d) => d.wallet === wallet && d.asset === asset && d.timestamp >= timestamp && !d.outsideLiability && new Decimal(d.proceedsEur).greaterThanOrEqualTo(WHOLE_EURO));
    this.about.push(step('fact', spent ? 'impact.missingMoneySpent' : 'impact.missingMoneyIn', { asset: asset! }));
    return { level: spent ? ('unknown' as const) : ('none' as const) };
  }

  /** Money for money is not counted; with the setting that counts it, every exchange of the data is, and what was paid with it. */
  private foreignMoney() {
    const moves = this.ctx.views?.get('foreign-currency');
    this.about.push(moves?.length === 0 ? step('fact', 'impact.noTaxEffect', {}) : step('fact', 'impact.foreignMoney', {}));
    if (!moves) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' as const };
    }
    for (const m of moves) this.changes.push({ year: m.year, pot: m.pot, part: 'foreign-currency', now: ZERO, change: m.delta, once: true });
    return { level: 'none' as const };
  }

  /** Borrowed coins sold and not replaced: the result counts as 0 € until it is known. */
  private openShort() {
    const open = this.ctx.disposals.filter((d) => d.txId === this.issue.txIds[0]).flatMap((d) => d.matches.filter((m) => m.short === 'open'));
    const proceeds = open.reduce((s, m) => s.plus(m.proceedsEur), ZERO);
    this.about.push(step('fact', 'impact.openShort', { proceeds: proceeds.toString() }));
    // the result belongs to the year of the sale, whenever the coins are bought back
    if (this.abroad()) return { level: 'none' as const, amount: proceeds };
    return { level: 'unknown' as const, amount: proceeds };
  }

  /** A repayment without its loan counts as a sale; with the loan it would be none. */
  private unknownLoan() {
    const disposal = this.ctx.disposals.find((d) => d.txId === this.issue.txIds[0] && d.kind === 'payment');
    const lost = disposal ? gone(disposal, disposal.matches) : [];
    this.about.push(step('assumption', 'impact.unknownLoan', { gain: sum(gainsOf(lost).values()).toString() }));
    // the user's own coins would still be there, and later sales take them
    const later = disposal && this.settled(lost) ? this.olderFirst(disposal.asset, { coins: [], stays: disposal.txId }) : undefined;
    if (!later || this.settled(later.changes)) this.changes.push(...lost);
    else this.queueChanges(later, 'impact.loanLater');
    return { level: 'none' as const };
  }

  /** As a business's, the rewards and the sales of their coins would leave this calculation: what they are, not what they cost. */
  private business() {
    const i = this.issue;
    const own = this.ctx.disposals.flatMap((d) => d.matches.filter((m) => m.origin === 'income' && i.txIds.includes(m.originTxId)));
    const gain = own.reduce((s, m) => s.plus(m.gainEur), ZERO);
    this.about.push(step('fact', 'impact.businessQuestion', { value: i.amount ?? '0', year: yearOf(berlinDateOf(i.timestamp)), gain: gain.toString(), sold: own.length > 0 }));
    return { level: 'unknown' as const };
  }

  /** What came back on top counts as income; with the missing deposit in the data it would be the user's own coins. */
  private protocolSurplus() {
    const incomes = this.ctx.incomes.filter((r) => this.issue.txIds.includes(r.txId) && r.category === 'defi' && r.asset === this.issue.asset);
    const value = incomes.reduce((s, r) => s.plus(r.valueEur), ZERO);
    if (this.abroad()) return { level: 'none' as const, amount: value };
    const year = yearOf(berlinDateOf(this.issue.timestamp));
    this.about.push(step('assumption', 'impact.protocolSurplus', { value: value.toString(), year }));
    for (const r of incomes) {
      this.changes.push({ year: r.taxYear, pot: incomePotOf(r), part: r, now: new Decimal(r.valueEur), change: 'gone' });
    }
    return { level: 'none' as const, amount: value };
  }

  /**
   * Gift or hard fork without the original data: 0 € cost, acquired on the day of receipt; given money at its value that day. Matters
   * once coins are sold: these, or others that would have stayed because these are older.
   */
  private zeroCostLots(origin: Extract<LotOrigin, 'gift' | 'hard-fork'>) {
    const [txId] = this.issue.txIds as [string];
    const lost = this.soldLots(txId, origin);
    const gains = gainsOf(lost);
    const money = isFiat(this.issue.asset!);
    const told = { gain: sum(gains.values()).toString(), years: [...gains.keys()].join(', ') };
    const older = this.settled(lost) ? this.olderFirst(this.issue.asset!, this.receivedEarlier(txId)) : undefined;
    if (!older || this.settled(older.changes)) this.changes.push(...lost);
    else this.queueChanges(older);
    if (lost.length > 0 && (money || gains.size > 0)) this.about.push(step('assumption', money ? 'impact.givenMoneySpent' : 'impact.zeroCostSold', told));
    else if (!older || (this.settled(older.changes) && older.openEur.lessThan(WHOLE_EURO))) this.about.push(step('fact', money ? 'impact.givenMoneyNotSpent' : 'impact.zeroCostNotSold', {}));
    return older ? this.costOpen(older.openEur) : { level: 'none' as const };
  }

  /** What a transaction brought as bought long before it, by whoever gave it. */
  private receivedEarlier(txId: string): OtherAnswer {
    const tx = this.ctx.transactions.get(txId);
    if (!tx?.incoming) return { coins: [] };
    return { coins: [{ ...LONG_AGO, amount: new Decimal(tx.incoming.amount), costEur: ZERO, asked: true, wallet: tx.wallet, since: tx.timestamp, instead: txId }] };
  }

  /** What every sale of the coin gives with another answer, and for how much units were sold within a year whose cost nobody knows. */
  private olderFirst(asset: string, answer: OtherAnswer): { changes: PartChange[]; years: Moved; openEur: Decimal } {
    const changes: PartChange[] = [];
    const years: Moved = new Map();
    let openEur = ZERO;
    for (const { sale, now, then } of this.replay.changed(asset, answer)) {
      openEur = openEur.plus(Decimal.min(then.askedEur, now.taxedEur));
      for (const pot of new Set([...now.pots.keys(), ...then.pots.keys()])) {
        const [before, after] = [now.pots.get(pot) ?? ZERO, then.pots.get(pot) ?? ZERO];
        if (before.equals(after)) continue;
        const year = years.get(sale.taxYear) ?? { now: ZERO, then: ZERO };
        years.set(sale.taxYear, { now: year.now.plus(before), then: year.then.plus(after) });
        changes.push({ year: sale.taxYear, pot, part: `${this.issue.id}|${sale.id}|${pot}`, now: ZERO, change: after.minus(before) });
      }
    }
    return { changes, years, openEur };
  }

  /** Writes down what other sales would give, and why. */
  private queueChanges({ changes, years }: { changes: PartChange[]; years: Moved }, why: 'impact.olderFirst' | 'impact.loanLater' = 'impact.olderFirst'): void {
    this.besides.push(...changes);
    for (const [year, { now, then }] of [...years].sort(([a], [b]) => a - b)) this.about.push(step('fact', why, { year, now: now.toString(), then: then.toString() }));
  }

  /** Units sold within a year for `soldEur`, and nobody knows what they had cost: bought for more, the sale is a loss that counts. */
  private costOpen(soldEur: Decimal): { level: IssueImpactLevel } {
    if (soldEur.lessThan(WHOLE_EURO)) return { level: 'none' };
    this.about.push(step('fact', 'impact.costOpen', { sold: soldEur.toString() }));
    return { level: 'unknown' };
  }

  /* -- possibilities that are not in the result ------------------------------ */

  /** Counted as one protocol. Had one deposit come back in full, what came on top would be income now, and so much less later. */
  private protocolMix() {
    const { yieldEur: value, timestamp } = this.issue;
    if (!value) {
      this.about.push(value === null ? step('fact', 'impact.unknownValue', {}) : step('fact', 'impact.protocolMixPool', {}));
      return { level: 'unknown' as const };
    }
    if (!this.abroad()) {
      const year = yearOf(berlinDateOf(timestamp));
      this.about.push(step('fact', 'impact.protocolMix', { value: value.toString(), year }));
      this.added(year, 'other-income', value);
    }
    return { level: 'none' as const, amount: value };
  }

  /** Counted as a purchase at market value. Could be a reward (income) or own coins from elsewhere (other cost and date). */
  private unmatchedDeposit() {
    const txId = this.issue.txIds[0]!;
    const event = this.ctx.neutral.find((n) => n.kind === 'unmatched-deposit' && n.txIds.includes(txId));
    const value = this.knownValue(txId, event?.valueEur);
    if (value === undefined) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' as const };
    }
    const resold = this.issue.links !== undefined && this.linked(this.issue.links, txId, COINS);
    // Probably the purchase the cross-wallet question is about; until that is answered it may be anything else.
    if (!resold && this.purchased.has(txId)) this.about.push(step('fact', 'impact.purchasedElsewhere', { value: value.toString() }));
    if (!this.abroad()) {
      const year = yearOf(berlinDateOf(this.issue.timestamp));
      this.about.push(step('fact', 'impact.possibleIncome', { value: value.toString(), year }));
      this.added(year, 'other-income', value);
    }
    // the link says what becomes of the coins sold; without one only that their gain rests on an assumption
    const lost = resold ? [] : this.soldLots(txId, 'deposit-unknown');
    for (const [year, gain] of gainsOf(lost)) this.about.push(step('fact', 'impact.depositSold', { gain: gain.toString(), year }));
    this.changes.push(...lost);
    return { level: 'none' as const, amount: value };
  }

  /**
   * The coins that arrived, linked with those that left: each unit sold as one bought at the market on arrival gets the date
   * and the price of the unit that had left instead, the oldest first. Later sales of the wallet's other coins may take
   * other units then; only a calculation with the link says that to the cent. False if nothing changes. `depositId`: the arrival
   * asked about.
   */
  private linked(links: NonNullable<Issue['links']>, depositId: string, kind: typeof COINS | typeof MONEY): boolean {
    const movedOf = (txId: string) => this.ctx.neutral.find((n) => n.kind === kind.left && n.txIds.includes(txId))?.lots ?? [];
    const left = [...new Set(links.map((l) => l.withdrawalId))].flatMap(movedOf).map((lot) => ({ lot, amount: new Decimal(lot.amount) }));
    const years: Moved = new Map();
    for (const id of new Set(links.map((l) => l.depositId))) {
      const own = takeUnits(left, new Decimal(this.ctx.transactions.get(id)?.incoming?.amount ?? 0));
      if (id !== depositId) continue;
      for (const d of this.ctx.disposals) {
        for (const m of d.matches) if (m.originTxId === id && m.origin === kind.arrived) this.resold(d, m, takeUnits(own, new Decimal(m.amount)), years);
      }
    }
    for (const [year, { now, then }] of years) if (!now.equals(then)) this.about.push(step('fact', kind.linked, { year, now: now.toString(), then: then.toString() }));
    if (this.changes.length > 0) return true;
    this.about.push(step('fact', kind.notSold, {}));
    return false;
  }

  /** Foreign money that arrived counts as acquired that day; linked with what left another wallet, it keeps its day and its cost. */
  private moneyTransfer() {
    const depositId = this.issue.txIds[1]!;
    this.linked(this.issue.links!, depositId, MONEY);
    return { level: 'none' as const, amount: this.sideValue(depositId) };
  }

  /** Units of a sale counted with other purchases: what they add to each part of the result then, instead of now. */
  private resold(d: Disposal, m: LotMatch, sold: readonly Units[], years: Moved): void {
    if (d.outsideLiability) return;
    const units = new Decimal(m.amount);
    const proceeds = new Decimal(m.proceedsEur).minus(m.feesEur);
    const covered = sum(sold.map((s) => s.amount));
    const then = new Map<TaxPot, Decimal>();
    const add = (pot: TaxPot | undefined, gain: Decimal) => pot && then.set(pot, (then.get(pot) ?? ZERO).plus(gain));
    // what nothing that left covers stays as it is
    add(potOf(m), new Decimal(m.gainEur).times(units.minus(covered)).dividedBy(units));
    for (const { lot, amount } of sold) {
      const holding = this.ctx.jurisdiction.assessHolding({ acquiredDate: lot.acquiredDate, origin: lot.origin, asset: d.asset }, d.date, this.ctx.settings);
      const cost = new Decimal(lot.costEur).times(amount).dividedBy(lot.amount);
      add(potOf(holding), proceeds.times(amount).dividedBy(units).minus(cost));
    }
    const pot = potOf(m);
    for (const p of new Set([...(pot ? [pot] : []), ...then.keys()])) {
      const now = p === pot ? new Decimal(m.gainEur) : ZERO;
      const change = (then.get(p) ?? ZERO).minus(now);
      const year = years.get(d.taxYear) ?? { now: ZERO, then: ZERO };
      years.set(d.taxYear, { now: year.now.plus(now), then: year.then.plus(now).plus(change) });
      if (!change.isZero()) this.changes.push({ year: d.taxYear, pot: p, part: p === pot ? m : `${this.issue.id}|${d.id}|${m.lotId}`, now, change });
    }
  }

  /** Counted as the same coins. Were they others, what arrived would have been bought at the market that day, or be a reward, and what left may be sold. */
  private cameBack() {
    const arrived = this.ctx.transactions.get(this.issue.txIds[1]!);
    const value = arrived?.incoming && this.knownValue(arrived.id, undefined, arrived.incoming, arrived.timestamp);
    if (!arrived?.incoming || value === undefined) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' as const };
    }
    this.about.push(step('fact', 'impact.cameBack', { value: value.toString(), date: berlinDateOf(arrived.timestamp) }));
    this.changes.push(...this.asTwo(arrived, arrived.incoming, value));
    return { level: 'none' as const, amount: value };
  }

  /**
   * A transfer that is none: what is sold later has other purchases, and each end has a question of its own, as every movement
   * without a counterpart. What left may have been a sale, what arrived a reward.
   */
  private asTwo(arrived: Transaction, coins: AssetAmount, value: Decimal): PartChange[] {
    const [withdrawalId, depositId] = this.issue.txIds as [string, string];
    const date = berlinDateOf(arrived.timestamp);
    const bought = { amount: new Decimal(coins.amount), costEur: value, acquiredAt: arrived.timestamp, acquiredDate: date, origin: 'deposit-unknown' } as const;
    const { changes } = this.olderFirst(coins.asset, { coins: [{ ...bought, wallet: arrived.wallet, since: arrived.timestamp }], apart: { withdrawalId, depositId, wallet: this.issue.wallet!, at: this.issue.timestamp, amount: bought.amount } });
    if (this.abroad()) return changes;
    const event = this.ctx.neutral.find((n) => n.kind === 'transfer' && n.txIds[0] === withdrawalId && n.txIds[1] === depositId);
    const soldFor = event && this.knownValue(withdrawalId, undefined, event, event.timestamp);
    const sold = event && soldFor ? this.ifSold(event, soldFor) : new Map<TaxPot, Decimal>();
    const income = yearOf(date);
    for (const [pot, gain] of sold) if (!gain.isZero()) changes.push({ year: event!.taxYear, pot, part: this.issue.id, now: ZERO, change: gain });
    changes.push({ year: income, pot: 'other-income', part: this.issue.id, now: ZERO, change: value });
    this.about.push(step('fact', 'impact.asTwo', { income: value.toString(), incomeYear: income, gain: sold.size > 0 ? sum(sold.values()).toString() : null, gainYear: event?.taxYear ?? income }));
    return changes;
  }

  /** Counted as received without a service. Had the user done something for it, its value would be income (and its cost). */
  private airdropQuestion() {
    const txId = this.issue.txIds[0]!;
    const event = this.ctx.neutral.find((n) => n.kind === 'airdrop' && n.txIds.includes(txId));
    if (event?.valueEur === undefined) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' as const };
    }
    const value = new Decimal(event.valueEur);
    if (!this.abroad()) {
      const year = yearOf(berlinDateOf(this.issue.timestamp));
      this.about.push(step('fact', 'impact.airdropService', { value: value.toString(), year }));
      this.added(year, 'other-income', value);
    }
    this.airdropCost(txId, value);
    return { level: 'none' as const, amount: value };
  }

  /**
   * Received for a service, the coins cost their value on arrival instead of 0 €: the gain of those sold within a year is
   * lower — or counts at all, where the settings leave the sale of an airdrop untaxed.
   */
  private airdropCost(txId: string, value: Decimal): void {
    const received = new Decimal(this.ctx.transactions.get(txId)?.incoming?.amount ?? 0);
    if (received.isZero()) return;
    for (const d of this.ctx.disposals) {
      if (d.outsideLiability) continue;
      for (const m of d.matches) {
        if (m.originTxId !== txId || m.origin !== 'airdrop') continue;
        const holding = this.ctx.jurisdiction.assessHolding({ acquiredDate: m.acquiredDate, origin: 'income', asset: d.asset }, d.date, this.ctx.settings);
        const pot = potOf(holding);
        if (!pot) continue;
        const now = potOf(m) ? new Decimal(m.gainEur) : ZERO;
        const change = value.times(m.amount).dividedBy(received).negated().plus(m.gainEur).minus(now);
        this.changes.push({ year: d.taxYear, pot, part: m, now, change });
      }
    }
  }

  /**
   * Counted as a security: its sales are capital income. Were it a crypto asset, the units held one year or less would
   * give private sales instead, the others nothing.
   */
  private securityToken() {
    const asset = this.issue.asset!;
    const settings = this.ctx.settings;
    const asCrypto = { ...settings, securityTokens: { ...settings.securityTokens, [asset]: false } };
    const sales = this.ctx.disposals.filter((d) => d.asset === asset && !d.outsideLiability);
    for (const d of sales) {
      const lots = d.matches.filter((m) => m.regime === 'capital');
      this.changes.push(...gone(d, lots));
      for (const m of lots) {
        const holding = m.short
          ? this.ctx.jurisdiction.assessShortSale({ acquiredDate: m.acquiredDate, asset }, d.date, asCrypto)
          : this.ctx.jurisdiction.assessHolding({ acquiredDate: m.acquiredDate, origin: m.origin, asset }, d.date, asCrypto);
        if (holding.taxable) this.changes.push({ year: d.taxYear, pot: 'private-sales', part: m, now: ZERO, change: new Decimal(m.gainEur) });
      }
    }
    this.about.push(step('fact', sales.length === 0 ? 'impact.securityNotSold' : 'impact.securityToken', {}));
    return { level: 'none' as const };
  }

  /**
   * A year's prediction-market results: under the view of the settings they count in one pot (or none, as bets). What
   * the next view would change: from private sales to capital income, from there back to private sales; bets would be
   * private sales again (the default).
   */
  private prediction() {
    const result = new Decimal(this.issue.amount ?? 0);
    // one question per year: its first result's day gives the year
    const taxYear = yearOf(berlinDateOf(this.issue.timestamp));
    this.about.push(step('fact', 'impact.prediction', { result: result.toString(), year: taxYear }));
    const view = this.ctx.settings.predictionMarkets;
    const moves: [TaxPot, Decimal][] =
      view === 'private-sale'
        ? [['private-sales', result.negated()], ['capital-income', result]]
        : view === 'derivative'
          ? [['capital-income', result.negated()], ['private-sales', result]]
          : [['private-sales', result]];
    for (const [pot, delta] of moves) this.added(taxYear, pot, delta);
    return { level: 'none' as const, amount: result.abs() };
  }

  /** The years as a second calculation under the other view gives them. */
  private otherView(view: 'loan' | 'pool') {
    this.about.push(step('fact', 'impact.otherView', { view }));
    for (const m of this.ctx.views?.get(this.issue.code) ?? []) this.added(m.year, m.pot, m.delta);
    return { level: 'none' as const };
  }

  /** Coins lost within their holding period: the other view deducts what they cost as a loss in the year of the loss. */
  private lostCoins() {
    const event = this.ctx.neutral.find((n) => n.kind === 'lost' && n.txIds.includes(this.issue.txIds[0]!));
    if (!event || this.abroad()) return { level: 'none' as const };
    let privateLoss = ZERO;
    let capitalLoss = ZERO;
    for (const lot of event.lots ?? []) {
      const holding = this.ctx.jurisdiction.assessHolding({ acquiredDate: lot.acquiredDate, origin: lot.origin, asset: event.asset }, event.date, this.ctx.settings);
      if (holding.regime === 'capital') capitalLoss = capitalLoss.plus(lot.costEur);
      else if (holding.taxable) privateLoss = privateLoss.plus(lot.costEur);
    }
    const loss = privateLoss.plus(capitalLoss);
    this.about.push(step('fact', 'impact.lostCoins', { loss: loss.toString(), year: event.taxYear }));
    this.added(event.taxYear, 'private-sales', privateLoss.negated());
    this.added(event.taxYear, 'capital-income', capitalLoss.negated());
    return { level: 'none' as const, amount: loss };
  }

  /** Collateral sold by the platform: in the other view it is no sale, and its result counts nowhere. */
  private forcedLiquidation() {
    const disposal = this.ctx.disposals.find((d) => d.kind === 'liquidation' && d.txId === this.issue.txIds[0]);
    if (!disposal) return { level: 'none' as const };
    const lost = gone(disposal, disposal.matches);
    const total = sum(gainsOf(lost).values());
    this.about.push(step('fact', 'impact.liquidation', { gain: total.toString(), year: disposal.taxYear }));
    this.changes.push(...lost);
    return { level: 'none' as const, amount: total.abs() };
  }

  /** The coins that did not arrive count as not sold; as the fee of the transfer they would be. */
  private transferLoss() {
    const i = this.issue;
    const [id] = i.txIds as [string];
    const tx = this.ctx.transactions.get(id);
    const event = this.ctx.neutral.find((n) => n.kind === 'unmatched-withdrawal' && n.txIds.includes(id) && n.amount === i.amount);
    if (!tx || !event || this.ctx.settings.cryptoFeeTreatment !== 'disposal') {
      this.about.push(step('fact', 'impact.noTaxEffect', {}));
      return { level: 'none' as const };
    }
    const value = this.knownValue(id, undefined, event, tx.timestamp);
    if (value === undefined) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' as const };
    }
    if (this.abroad()) return { level: 'none' as const, amount: value };
    const pots = this.ifSold(event, value);
    this.about.push(pots.size === 0 ? step('fact', 'impact.notTaxedAsFee', {}) : step('fact', 'impact.transferLoss', { gain: sum(pots.values()).toString(), year: event.taxYear }));
    for (const [pot, gain] of pots) this.added(event.taxYear, pot, gain);
    if (this.settled(this.changes)) this.besides.push(...this.ifNoTransfer());
    return { level: 'none' as const, amount: value };
  }

  /** Far less arrived than was sent: they may be two movements that have nothing to do with each other. */
  private ifNoTransfer(): PartChange[] {
    const arrived = this.ctx.transactions.get(this.issue.txIds[1] ?? '');
    const value = arrived?.incoming && this.knownValue(arrived.id, undefined, arrived.incoming, arrived.timestamp);
    if (!arrived?.incoming || value === undefined) return [];
    this.about.push(step('fact', 'impact.noTransfer', {}));
    return this.asTwo(arrived, arrived.incoming, value);
  }

  /**
   * Units that left without a sale, had they been sold for `value`: the gain that would count, by its place in the result.
   * What the wallet did not hold would count as in every sale: as bought that day for 0 €.
   */
  private ifSold(event: NeutralEvent, value: Decimal): Map<TaxPot, Decimal> {
    const pots = new Map<TaxPot, Decimal>();
    const unheld = this.unheldOf(event, value);
    const lots: Pick<LotMovement, 'acquiredDate' | 'origin' | 'amount' | 'costEur'>[] = [...(event.lots ?? [])];
    if (unheld) lots.push({ acquiredDate: event.date, origin: 'missing-history', amount: unheld.toString(), costEur: '0' });
    for (const lot of lots) {
      const holding = this.ctx.jurisdiction.assessHolding({ acquiredDate: lot.acquiredDate, origin: lot.origin, asset: event.asset }, event.date, this.ctx.settings);
      const pot = potOf(holding);
      if (pot) pots.set(pot, (pots.get(pot) ?? ZERO).plus(value.times(lot.amount).dividedBy(event.amount)).minus(lot.costEur));
    }
    return pots;
  }

  /** How much of what left the wallet did not hold, beyond a difference of rounding. */
  private unheldOf(event: NeutralEvent, value: Decimal): Decimal | undefined {
    const rest = new Decimal(event.amount).minus(sum((event.lots ?? []).map((l) => new Decimal(l.amount))));
    return isFiat(event.asset) || onlyRounding(rest, value.times(rest).dividedBy(event.amount)) ? undefined : rest;
  }

  /** Counted as a move to an own wallet. Had it been a sale, the units held one year or less would give a taxable gain. */
  private unmatchedWithdrawal() {
    const i = this.issue;
    const tx = this.ctx.transactions.get(i.txIds[0]!);
    const event = this.ctx.neutral.find((n) => n.kind === 'unmatched-withdrawal' && n.txIds.includes(i.txIds[0]!));
    if (!tx?.outgoing || !event) return { level: 'unknown' as const };
    // of a withdrawal of which a part arrived, only the rest
    const value = this.knownValue(tx.id, undefined, event, tx.timestamp);
    if (value === undefined) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' as const };
    }
    if (i.links) this.about.push(step('fact', 'impact.linkedArrival', {}));
    if ((event.lots ?? []).length === 0) {
      // The wallet held none of these coins according to the data: there is no purchase to compute a gain from.
      this.about.push(step('fact', 'impact.withdrawalWithoutHoldings', {}));
      return { level: 'unknown' as const, amount: value };
    }
    if (this.abroad()) return { level: 'none' as const, amount: value };
    // a sale would have had its fee as costs; the fee of a transfer that arrived in part belongs to the transfer
    const pots = this.ifSold(event, value.minus(tx.fee && !i.links ? this.feeValue(tx, tx.fee) : ZERO));
    if (pots.size === 0) {
      this.about.push(step('fact', 'impact.possibleSaleTaxFree', { value: value.toString() }));
      return { level: 'none' as const, amount: value };
    }
    this.about.push(step('fact', 'impact.possibleSale', { value: value.toString(), gain: sum(pots.values()).toString(), year: event.taxYear }));
    const unheld = this.unheldOf(event, value);
    if (unheld) this.about.push(step('assumption', 'impact.possibleSaleUnheld', { amount: { asset: event.asset, amount: unheld.toString() } }));
    for (const [pot, gain] of pots) this.added(event.taxYear, pot, gain);
    // what was really paid nobody knows but the user
    if (this.settled(this.changes)) this.about.push(step('fact', 'impact.otherSalePrice', {}));
    return { level: 'none' as const, amount: value };
  }

  /** Fiat left one wallet and coins arrived in another at once: the coins count at market value, not at the price paid. */
  private crossWalletTrade() {
    const [outId, inId] = this.issue.txIds;
    const out = this.ctx.transactions.get(outId!);
    const inn = this.ctx.transactions.get(inId!);
    if (!out?.outgoing || !inn?.incoming) return { level: 'unknown' as const };
    const paid = this.knownValue(out.id, undefined, out.outgoing, out.timestamp);
    const market = this.knownValue(inn.id, undefined, inn.incoming, inn.timestamp);
    if (paid === undefined || market === undefined) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' as const };
    }
    const difference = paid.minus(market);
    this.about.push(step('fact', 'impact.crossWalletPrice', { paid: paid.toString(), market: market.toString() }));
    // A higher purchase price lowers the gain of the units sold since, where it counts (and the other way round).
    for (const d of this.ctx.disposals) {
      for (const m of d.matches) {
        if (m.originTxId === inn.id && m.origin === 'deposit-unknown') this.changed(d, m, difference.times(m.amount).dividedBy(inn.incoming.amount).negated());
      }
    }
    return { level: difference.abs().lessThan('0.01') ? ('none' as const) : ('may-change' as const), amount: difference.abs() };
  }

  /**
   * Taken on delisting, the coin counts as sold at its market value; linked, it is sold for what was paid for it, valued like
   * the linked trade: on the day the coins left, whenever the payment came.
   */
  private delistingTrade() {
    const [outId, inId] = this.issue.txIds;
    const out = this.ctx.transactions.get(outId!);
    const inn = this.ctx.transactions.get(inId!);
    if (!out?.outgoing || !inn?.incoming) return { level: 'unknown' as const };
    const market = this.knownValue(out.id, undefined, out.outgoing, out.timestamp);
    const paid = this.knownValue(out.id, undefined, inn.incoming, out.timestamp);
    if (paid === undefined) {
      this.about.push(step('fact', 'impact.unknownValue', {}));
      return { level: 'unknown' as const };
    }
    // a coin nobody trades any more has no price: its sale counts with 0 € then
    const difference = paid.minus(market ?? ZERO);
    this.about.push(
      market === undefined
        ? step('fact', 'impact.delistingUnpriced', { coin: out.outgoing.asset, paid: paid.toString() })
        : step('fact', 'impact.delistingPrice', { paid: paid.toString(), market: market.toString() }),
    );
    // The proceeds of the units whose gain counts change by the difference; paid in a later year, the sale counts there.
    const sale = { sold: berlinDateOf(out.timestamp), received: berlinDateOf(inn.timestamp), proceeds: inn.incoming };
    const later = this.ctx.jurisdiction.yearOfReceipt?.(sale, this.ctx.settings)?.taxYear;
    if (later !== undefined) this.about.push(step('fact', 'impact.delistingYear', { year: later, soldYear: yearOf(sale.sold) }));
    for (const d of this.ctx.disposals) {
      if (d.txId !== out.id) continue;
      const units = new Decimal(d.amount);
      if (units.isZero()) continue;
      for (const m of d.matches) {
        const change = difference.times(m.amount).dividedBy(units);
        if (later === undefined) this.changed(d, m, change);
        else for (const c of gone(d, [m])) this.changes.push(c, { year: later, pot: c.pot, part: `${this.issue.id}|${d.id}|${m.lotId}`, now: ZERO, change: c.now.plus(change) });
      }
    }
    return { level: difference.abs().lessThan('0.01') ? ('none' as const) : ('may-change' as const), amount: difference.abs() };
  }

  /** A withdrawal was linked to one deposit, another fits too and counts as a purchase at market value. */
  private ambiguousTransfer() {
    const other = this.ctx.transactions.get(this.issue.txIds[2]!);
    if (!other?.incoming) return { level: 'unknown' as const };
    const value = this.knownValue(other.id, undefined, other.incoming, other.timestamp);
    this.about.push(step('fact', 'impact.ambiguousDeposit', { value: value?.toString() ?? null }));
    return { level: value === undefined ? ('unknown' as const) : ('may-change' as const), amount: value };
  }

  /** The real balance differs: incoming coins (rewards? purchases?) or outgoing ones (sales?) are missing. */
  private balanceMismatch() {
    const i = this.issue;
    const check = this.ctx.balanceChecks.find((c) => c.wallet === i.wallet && c.asset === i.asset && c.at === i.timestamp && c.status !== 'match');
    const value = check?.differenceEur ?? null;
    this.about.push(step('fact', check?.status === 'more' ? 'impact.balanceMore' : 'impact.balanceLess', { value }));
    return value === null ? { level: 'unknown' as const } : { level: 'may-change' as const, amount: new Decimal(value) };
  }

  /**
   * Two exchanges disagree about the price used. With the other price: proceeds change the
   * gain of the coins disposed of, an income its amount, a purchase price the gain of the
   * coins sold later (in the tax year of each sale); a derivative result its capital income.
   */
  private priceDoubt() {
    const doubt = this.issue.price;
    if (!doubt) return { level: 'unknown' as const };
    const txId = this.issue.txIds[0]!;
    const delta = new Decimal(doubt.checkValueEur).minus(doubt.valueEur);
    this.about.push(step('fact', 'impact.priceDoubt', { value: doubt.valueEur, checkValue: doubt.checkValueEur }));
    this.otherPrice(txId, doubt.uses, delta, new Decimal(doubt.point.check.eur).minus(doubt.point.eur));
    return { level: 'none' as const, amount: delta.abs() };
  }

  /** What the coins were really worth is not known, only which results rest on the old price: any other one moves them. */
  private oldPrice(): { level: IssueImpactLevel } {
    const old = this.issue.oldPrice;
    if (!old) return { level: 'unknown' };
    const before = this.changes.length;
    this.otherPrice(this.issue.txIds[0]!, old.uses, new Decimal(old.valueEur), new Decimal(old.point.eur));
    const moved = this.changes.splice(before).length > 0;
    this.about.push(step('fact', moved ? 'impact.oldPrice' : 'impact.oldPriceHeld', { value: old.valueEur }));
    return { level: moved ? 'unknown' : 'none' };
  }

  /** What changes if the coins valued were worth `delta` more, `perUnit` for each of them. */
  private otherPrice(txId: string, uses: readonly PriceUse[], delta: Decimal, perUnit: Decimal): void {
    const i = this.issue;
    const tx = this.ctx.transactions.get(txId);
    const received = tx?.incoming ? new Decimal(tx.incoming.amount) : ZERO;
    for (const use of uses) {
      switch (use.kind) {
        case 'proceeds':
          for (const d of this.ctx.disposals) {
            if (d.txId !== txId || d.asset !== use.asset) continue;
            // the coins valued are the ones disposed of (payment, fee): per unit; else (a trade) the whole value
            const change = use.asset === i.asset ? perUnit.times(d.amount) : delta;
            const total = new Decimal(d.amount);
            if (total.isZero()) continue;
            for (const m of d.matches) this.changed(d, m, change.times(m.amount).dividedBy(total));
          }
          break;
        case 'income':
          for (const r of this.ctx.incomes) {
            if (r.txId !== txId || r.outsideLiability) continue;
            this.changes.push({ year: r.taxYear, pot: incomePotOf(r), part: r, now: new Decimal(r.valueEur), change: delta });
          }
          if (tx?.incoming) this.costChange(txId, tx.incoming.asset, delta, received);
          break;
        case 'cost':
          this.costChange(txId, use.asset, delta, received);
          break;
        case 'derivative':
          for (const c of this.ctx.capital) {
            if (c.txId !== txId || c.outsideLiability) continue;
            this.changes.push({ year: c.taxYear, pot: 'capital-income', part: c, now: new Decimal(c.netEur), change: delta.times(use.sign) });
          }
          break;
      }
    }
  }

  /** A different purchase price of the coins `txId` brought in: the opposite change of the gain of each taxable sale of them. */
  private costChange(txId: string, asset: string, delta: Decimal, received: Decimal): void {
    if (received.isZero()) return;
    for (const d of this.ctx.disposals) {
      if (d.asset !== asset) continue;
      for (const m of d.matches) if (m.originTxId === txId) this.changed(d, m, delta.times(m.amount).dividedBy(received).negated());
    }
  }

  /* -- helpers ---------------------------------------------------------------- */

  /** None of these changes moves what is taxed in its year. */
  private settled(changes: readonly PartChange[]): boolean {
    return movesOf(changes).every((m) => !this.ctx.jurisdiction.taxEffect(m.year, this.years.get(m.year), m.pot, m.delta).changes);
  }

  /** What falls away if the lots `txId` created with `origin` would give no result when sold. */
  private soldLots(txId: string, origin: LotOrigin): PartChange[] {
    return this.ctx.disposals.flatMap((d) => gone(d, d.matches.filter((m) => m.originTxId === txId && m.origin === origin)));
  }

  /** With the other answer the gain of a sold lot would change by `change`. */
  private changed(d: Disposal, m: LotMatch, change: Decimal): void {
    const pot = d.outsideLiability ? undefined : potOf(m);
    if (pot) this.changes.push({ year: d.taxYear, pot, part: m, now: new Decimal(m.gainEur), change });
  }

  /** It happened outside the country's tax (before the move here), where no answer brings anything into the result: says so. */
  private abroad(): boolean {
    const outside = this.ctx.jurisdiction.outsideLiability?.(berlinDateOf(this.issue.timestamp), this.ctx.settings);
    if (outside) this.about.push(outside);
    return outside !== undefined;
  }

  /** With the other answer the issue itself would bring `amount` into the result. */
  private added(year: number, pot: TaxPot, amount: Decimal): void {
    if (!amount.isZero()) this.changes.push({ year, pot, part: this.issue.id, now: ZERO, change: amount });
  }

  /**
   * Euro value of a transaction side, or of a part of it: its share of the value the user entered, a value already computed, or
   * the market price.
   */
  private knownValue(txId: string, computed?: string, side?: { asset: string; amount: string }, timestamp?: number): Decimal | undefined {
    const tx = this.ctx.transactions.get(txId);
    const amount = side ?? tx?.incoming ?? tx?.outgoing;
    if (!amount) return undefined;
    const manual = this.ctx.overrides.transactionValuesEur?.[txId];
    const whole = [tx?.incoming, tx?.outgoing].find((s) => s?.asset === amount.asset);
    if (manual !== undefined && (!tx || (this.worth.has(txId) && (whole || tx.fee?.asset !== amount.asset)))) return manualValuation(amount, manual, '', whole).eur;
    if (computed !== undefined && !new Decimal(computed).isZero()) return new Decimal(computed);
    const v = valueAmount(amount, timestamp ?? tx!.timestamp, this.ctx.prices, this.ctx.overrides.priceChoices?.[priceChoiceKey(txId, amount.asset)]);
    return isPriced(v) ? v.eur : undefined;
  }

  /** A fee at its own market price: a value the user gave the transaction is that of its coins. Without a price it costs nothing, as where it is paid. */
  private feeValue(tx: Transaction, fee: AssetAmount): Decimal {
    const v = valueAmount(fee, tx.timestamp, this.ctx.prices, this.ctx.overrides.priceChoices?.[priceChoiceKey(tx.id, fee.asset)]);
    return isPriced(v) ? v.eur : ZERO;
  }

  /** Value of the side a not-calculated transaction moves (incoming first). */
  private sideValue(txId: string | undefined): Decimal | undefined {
    const tx = txId ? this.ctx.transactions.get(txId) : undefined;
    const side = tx?.incoming ?? tx?.outgoing;
    return tx && side ? this.knownValue(tx.id, undefined, side, tx.timestamp) : undefined;
  }
}
