import { berlinDateOf, berlinTimeOf, compatibleLabels, isManualEntry, pushTo, type AssetAmount, type Transaction, type TxLabel } from '../model/index.js';
import { entryOf } from '../model/records.js';
import { isPossibleFee, movesOnly, timeOf } from '../corrections.js';
import { step, type Explanation, type ExplanationStep } from '../explain/explanation.js';
import { leftOutIds, reasonText, type CapitalIncomeRecord, type Disposal, type IncomeRecord, type Issue, type NeutralEvent, type UserOverrides } from '../types.js';
import { usableAmounts, type UnusableRow } from './amounts.js';
import { withoutWithheldFees, type WithheldFee } from './withheld-fees.js';

/** What a calculation made of the transactions: everything that carries an explanation of its own. */
interface Results {
  disposals: readonly Disposal[];
  incomes: readonly IncomeRecord[];
  capital: readonly CapitalIncomeRecord[];
  neutral: readonly NeutralEvent[];
  issues: readonly Omit<Issue, 'impact'>[];
}

/**
 * Transactions replaced with an entry that does not count either: it is not in the data, the user left it out, or its own
 * replacement leads back to it. The amounts of both are missing then, and somebody has to be told. Of a chain only the one at
 * its end is named: with that settled, the others are.
 */
function replacedByNothing(all: readonly Transaction[], { replacements, ignoredTransactionIds = [] }: UserOverrides): Transaction[] {
  if (!replacements) return [];
  const ignored = new Set(ignoredTransactionIds);
  const there = new Set(all.flatMap((t) => (ignored.has(t.id) ? [] : [t.id])));
  const leadsBack = (id: string): boolean => {
    const seen = new Set<string>();
    for (let at = entryOf(replacements, id); at !== undefined && !seen.has(at); at = entryOf(replacements, at)) {
      if (at === id) return true;
      seen.add(at);
    }
    return false;
  };
  return all.filter(({ id }) => {
    const entry = entryOf(replacements, id);
    return entry !== undefined && !ignored.has(id) && (!there.has(entry) || leadsBack(id));
  });
}

/**
 * The transactions as the calculation sees them: without what the user left out, with the user's corrections applied and
 * without the commissions kept back from rewards. What was changed is remembered: it is the first thing every result made
 * of such a transaction says ({@link explain}; BMF Rz. 90: own entries and corrections are visible).
 *
 * The order matters: a corrected fee before the amounts are checked, types before times (what is said about a type that
 * does not fit names the recorded day), and all of it before transfers are matched, which depends on types and times.
 */
export class PreparedInput {
  readonly transactions: Transaction[];
  /** Left out: an amount none can have. */
  readonly unusable: UnusableRow[];
  /** Types the user chose that need sides the transaction lacks: it keeps its own. */
  readonly impossibleLabels: { tx: Transaction; to: TxLabel }[] = [];
  /** The type of transactions that lack a side it needs, or have one it has no use for: nothing is calculated with them. */
  private readonly unfitting = new Map<string, TxLabel>();

  /** The user's own entries and the imported transactions each stands in for. */
  private readonly replaced = new Map<string, Transaction[]>();
  /** Transactions left out for an entry of the user's that does not count either ({@link replacedByNothing}). */
  readonly replacedByNothing: readonly Transaction[];
  /** What a transaction moved of coins the user called spam, where only its fee is left. */
  private readonly spamMoved = new Map<string, AssetAmount[]>();
  private readonly fees = new Map<string, { recorded: AssetAmount | null; corrected: AssetAmount | null }>();
  private readonly labels = new Map<string, { from: TxLabel; to: TxLabel; rawLabel: string }>();
  /** Airdrops the user said they did something for: calculated as received for a service. */
  private readonly airdropService = new Set<string>();
  private readonly times = new Map<string, { recorded: number; corrected: number }>();
  /** Commissions kept back from rewards: the transactions show what arrived. */
  private readonly withheld: ReadonlyMap<string, WithheldFee>;
  /** Entries by hand among the transactions, and links the user rejected. */
  private readonly manual: ReadonlyMap<string, { wallet: string; note: string }>;
  private readonly rejected: ReadonlyMap<string, ExplanationStep[]>;

  constructor(
    all: readonly Transaction[],
    private readonly overrides: UserOverrides,
  ) {
    const leftOut = leftOutIds(overrides);
    this.noteReplaced(all);
    this.replacedByNothing = replacedByNothing(all, overrides);
    const { usable, unusable } = usableAmounts(this.withoutSpam(this.withFees(all.filter((t) => !leftOut.has(t.id)))));
    this.unusable = unusable;
    const { transactions, kept } = withoutWithheldFees(this.withTimes(this.withoutUnfitting(this.withLabels(usable))));
    this.transactions = transactions;
    this.withheld = kept;
    this.manual = new Map(transactions.filter(isManualEntry).map((t) => [t.id, { wallet: t.wallet, note: t.comment ?? '' }]));
    this.rejected = rejectedLinks(transactions, overrides);
  }

  /** The user gave it a type that says what it was: a link by hand, possible only for plain withdrawals and deposits, came before. */
  retyped(id: string): boolean {
    const to = this.labels.get(id)?.to;
    return to !== undefined && to !== 'withdrawal' && to !== 'deposit';
  }

  /** The type a transaction was left out for ({@link withoutUnfitting}). */
  unfittingType(id: string): TxLabel | undefined {
    return this.unfitting.get(id);
  }

  /** What the platform credited, a part of which it kept back. */
  credited(id: string): AssetAmount | undefined {
    return this.withheld.get(id)?.credited;
  }

  /**
   * Puts what was entered, corrected or kept back before the explanation of every result, and `noted`: what the run found out
   * about a transaction as a whole.
   */
  explain({ disposals, incomes, capital, neutral, issues }: Results, noted: ReadonlyMap<string, ExplanationStep> = new Map()): void {
    const first = (explanation: Explanation, steps: ExplanationStep[]) => {
      if (steps.length > 0) explanation.unshift(...steps);
    };
    // once for the two rows of a transfer
    const note = (ids: string[]) => ids.flatMap((id) => noted.get(id) ?? []).slice(0, 1);
    for (const r of [...disposals, ...incomes]) first(r.explanation, [...this.facts(r.txId), ...this.withheldFact(r.txId), ...note([r.txId])]);
    for (const n of neutral) first(n.explanation, [...n.txIds.flatMap((id) => this.facts(id)), ...n.txIds.flatMap((id) => this.withheldFact(id)), ...note(n.txIds)]);
    for (const c of capital) first(c.explanation, [...this.facts(c.txId), ...note([c.txId])]);
    // a type that was not applied: the issue says so itself, the other corrections have nothing to do with it
    for (const i of issues) first(i.explanation, i.txIds.flatMap((id) => (i.code === 'label-correction-ignored' ? this.origin(id) : this.facts(id))));
  }

  /** What the user entered or corrected about a transaction. */
  private facts(id: string): ExplanationStep[] {
    const time = this.times.get(id);
    const fee = this.fees.get(id);
    const label = this.labels.get(id);
    return [
      ...this.entered(id),
      ...(this.airdropService.has(id) ? [step('fact', 'correction.airdropService', {})] : []),
      ...(time ? [timeStep(time, reasonText(this.overrides, id, 'time'))] : []),
      ...(fee ? [step('fact', 'correction.fee', { ...fee, reason: reasonText(this.overrides, id, 'fee') })] : []),
      ...(label ? [step('fact', 'correction.label', label)] : []),
      ...this.spam(id),
      ...(this.rejected.get(id) ?? []),
    ];
  }

  /** Where it comes from: the user's own hand, a transaction with spam in it. */
  private origin(id: string): ExplanationStep[] {
    return [...this.entered(id), ...this.spam(id)];
  }

  private entered(id: string): ExplanationStep[] {
    const entry = this.manual.get(id);
    return [...(entry ? [step('fact', 'source.manualEntry', entry)] : []), ...(this.replaced.get(id) ?? []).map((tx) => replacedStep(tx, reasonText(this.overrides, id, 'replacement')))];
  }

  private spam(id: string): ExplanationStep[] {
    return (this.spamMoved.get(id) ?? []).map((amount) => step('fact', 'correction.spam', { amount }));
  }

  private withheldFact(id: string): ExplanationStep[] {
    const kept = this.withheld.get(id);
    return kept ? [step('fact', 'receipt.feeWithheld', { credited: kept.credited, fee: kept.fee, arrived: kept.arrived ?? null })] : [];
  }

  /* -- applying ----------------------------------------------------------------- */

  private noteReplaced(all: readonly Transaction[]): void {
    const by = this.overrides.replacements;
    if (!by) return;
    for (const tx of all) {
      const entry = by[tx.id];
      if (entry !== undefined) pushTo(this.replaced, entry, tx);
    }
  }

  private withFees(transactions: Transaction[]): Transaction[] {
    const fees = this.overrides.fees;
    if (!fees) return transactions;
    return transactions.map((tx) => {
      const to = fees[tx.id];
      if (to === undefined || !isPossibleFee(tx, to)) return tx;
      const recorded = tx.fee ?? null;
      if (recorded?.asset === to?.asset && recorded?.amount === to?.amount) return tx;
      this.fees.set(tx.id, { recorded, corrected: to });
      const { fee: _, feeWithheld, ...rest } = tx;
      // only a fee in the coin credited can have been kept back from it
      const withheld = feeWithheld && to !== null && to.asset === tx.incoming?.asset;
      return { ...rest, ...(to ? { fee: to } : {}), ...(withheld ? { feeWithheld } : {}) };
    });
  }

  /**
   * Leaves out what moves only coins the user called spam. The fee of such a transaction, paid in another coin, left the
   * wallet: it stays as a fee. A transaction that gave or got another coin for them is a real trade and counts as it is.
   */
  private withoutSpam(transactions: Transaction[]): Transaction[] {
    const spam = new Set(this.overrides.spamAssets ?? []);
    if (spam.size === 0) return transactions;
    return transactions.flatMap((t) => {
      if (!movesOnly(t, spam)) return [t];
      if (!t.fee || spam.has(t.fee.asset)) return [];
      this.spamMoved.set(t.id, [t.outgoing, t.incoming].filter((s) => s !== undefined));
      const { incoming: _in, outgoing: _out, ...rest } = t;
      return [{ ...rest, label: 'fee' as const }];
    });
  }

  private withLabels(transactions: Transaction[]): Transaction[] {
    return transactions.map((tx) => {
      const to = entryOf(this.overrides.labels, tx.id);
      if (!to || to === tx.label) return this.withAirdropAnswer(tx);
      if (!compatibleLabels(tx).includes(to)) {
        this.impossibleLabels.push({ tx, to });
        return tx;
      }
      this.labels.set(tx.id, { from: tx.label, to, rawLabel: tx.source.rawLabel });
      return this.withAirdropAnswer({ ...tx, label: to });
    });
  }

  /**
   * Coins received for which a type says that they were given: what happened is not known, so it is asked about and nothing
   * is calculated. After the user's own types, one of which may be the answer. A trade with one side says so itself
   * (`Trades.row`), and a transfer within a wallet changes nothing, whatever it names.
   */
  private withoutUnfitting(transactions: Transaction[]): Transaction[] {
    return transactions.map((tx) => {
      if (tx.label === 'trade' || tx.label === 'transfer' || compatibleLabels(tx).includes(tx.label)) return tx;
      this.unfitting.set(tx.id, tx.label);
      return { ...tx, label: 'unsupported' };
    });
  }

  /** An airdrop the user says they did something for is one received for a service: its type is "bounty". */
  private withAirdropAnswer(tx: Transaction): Transaction {
    if (tx.label !== 'airdrop' || this.overrides.airdropAnswers?.[tx.id] !== 'service') return tx;
    this.airdropService.add(tx.id);
    return { ...tx, label: 'bounty' };
  }

  /** Calculated at another moment than recorded: two records' clocks differ. */
  private withTimes(transactions: Transaction[]): Transaction[] {
    return transactions.map((tx) => {
      const to = timeOf(tx, this.overrides);
      if (to === tx.timestamp) return tx;
      this.times.set(tx.id, { recorded: tx.timestamp, corrected: to });
      return { ...tx, timestamp: to };
    });
  }
}

function replacedStep(tx: Transaction, reason: string): ExplanationStep {
  return step('fact', 'correction.replaces', {
    date: berlinDateOf(tx.timestamp),
    time: berlinTimeOf(tx.timestamp),
    wallet: tx.wallet,
    file: tx.source.fileName,
    line: tx.source.line,
    outgoing: tx.outgoing ?? null,
    incoming: tx.incoming ?? null,
    fee: tx.fee ?? null,
    reason,
  });
}

function timeStep({ recorded, corrected }: { recorded: number; corrected: number }, reason: string): ExplanationStep {
  return step('fact', 'correction.time', {
    recordedDate: berlinDateOf(recorded),
    recordedTime: berlinTimeOf(recorded),
    correctedDate: berlinDateOf(corrected),
    correctedTime: berlinTimeOf(corrected),
    seconds: Math.round((corrected - recorded) / 1000),
    reason,
  });
}

/** Per transaction: "you rejected the automatic link with …" for each rejected pair it belongs to. */
function rejectedLinks(transactions: readonly Transaction[], overrides: UserOverrides): Map<string, ExplanationStep[]> {
  const facts = new Map<string, ExplanationStep[]>();
  const links = overrides.rejectedTransferLinks ?? [];
  if (links.length === 0) return facts;
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const add = (id: string, other: Transaction, side: AssetAmount) =>
    pushTo(facts, id, step('fact', 'correction.transferRejected', { amount: side, wallet: other.wallet, date: berlinDateOf(other.timestamp) }));
  for (const link of links) {
    const w = byId.get(link.withdrawalId);
    const dep = byId.get(link.depositId);
    if (!w?.outgoing || !dep?.incoming) continue;
    add(w.id, dep, dep.incoming);
    add(dep.id, w, w.outgoing);
  }
  return facts;
}
