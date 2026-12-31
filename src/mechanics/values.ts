import { berlinDateOf, type AssetAmount } from '../model/index.js';
import { step } from '../explain/explanation.js';
import type { PendingIssue } from '../impact/issue-impact.js';
import { priceChoiceKey, reasonText, type PriceBook, type PriceUse, type UserOverrides } from '../types.js';
import { doubtedBy, isPriced, manualValuation, restsOnOldPrice, valueAmount, type Valuation } from '../valuation/valuate.js';
import type { Law, Questions, Values } from './run.js';

/** What amounts are worth during the calculation: the word of the user first, then the price book. What is missing or doubtful is asked. */
export class EuroValues implements Values {
  /** "uncertain-price" and "old-price" issues by transaction and coin (one per pair, its uses collected). */
  private readonly doubts = new Map<string, PendingIssue>();
  /** Transactions and assets that were valued at 0 € because nobody knows a price. */
  private readonly unknown = new Set<string>();

  constructor(
    private readonly run: Law & Questions,
    private readonly prices: PriceBook,
    private readonly overrides: UserOverrides,
    /** What the platform credited, where it kept back a part of it. */
    private readonly credited: (txId: string) => AssetAmount | undefined,
  ) {}

  market(amount: AssetAmount, timestamp: number, txId: string): Valuation {
    return valueAmount(amount, timestamp, this.prices, this.overrides.priceChoices?.[priceChoiceKey(txId, amount.asset)]);
  }

  value(amount: AssetAmount, timestamp: number, txId: string, uses: PriceUse[] = []): Valuation {
    const { run } = this;
    const v = this.market(amount, timestamp, txId);
    if (!isPriced(v)) {
      this.unknown.add(priceChoiceKey(txId, amount.asset));
      run.issue('missing-price', 'error', [txId], timestamp, [
        step('warning', 'issue.missingPrice', { amount, date: berlinDateOf(timestamp) }, run.m.valuation),
        step('advice', 'advice.missingPrice', {}),
      ], { asset: amount.asset });
    }
    this.doubt(v, txId, timestamp, uses);
    return v;
  }

  /**
   * A second exchange's price far from the one used (valuate.ts, PRICE_CHECK_TOLERANCE)
   * becomes an "uncertain-price" issue with both prices, unless the user already chose
   * one; an old price nothing confirms becomes an "old-price" issue. `uses` says where the
   * value counts, for the impact; a value that counts nowhere (e.g. a fee left neutrally)
   * raises nothing.
   */
  doubt(v: Valuation, txId: string, timestamp: number, uses: PriceUse[]): void {
    const { run } = this;
    const point = v.price;
    const other = doubtedBy(v);
    if (uses.length === 0 || !point || (other === undefined && !restsOnOldPrice(v))) return;
    const key = priceChoiceKey(txId, v.amount.asset);
    const known = this.doubts.get(key);
    if (known) {
      // the same coins valued again in the transaction (e.g. a payment and its fee): same price, more uses
      const all = (known.price ?? known.oldPrice)!.uses;
      const seen = new Set(all.map((u) => JSON.stringify(u)));
      all.push(...uses.filter((u) => !seen.has(JSON.stringify(u))));
      return;
    }
    const { provider, pair, quietSince = null } = point.source;
    if (other === undefined || !point.check) {
      const params = { amount: v.amount, date: berlinDateOf(timestamp), provider, pair, unitPrice: point.eur, eur: v.eur.toString(), quietSince: quietSince! };
      const issue = run.issue('old-price', 'warning', [txId], timestamp, [step('warning', 'issue.oldPrice', params, run.m.valuation), step('advice', 'advice.oldPrice', {})], {
        asset: v.amount.asset,
        amount: v.amount.amount,
        oldPrice: { point, valueEur: v.eur.toString(), uses: [...uses] },
      });
      this.doubts.set(key, issue);
      return;
    }
    const check = point.check;
    const issue = run.issue(
      'uncertain-price',
      'warning',
      [txId],
      timestamp,
      [
        step(
          'warning',
          'issue.uncertainPrice',
          {
            amount: v.amount,
            date: berlinDateOf(timestamp),
            provider,
            pair,
            unitPrice: point.eur,
            eur: v.eur.toString(),
            quietSince,
            checkProvider: check.provider,
            checkPair: check.pair,
            checkUnitPrice: check.eur,
            checkEur: other.toString(),
            deviation: check.deviation,
          },
          run.m.valuation,
        ),
        step('advice', 'advice.uncertainPrice', {}),
      ],
      { asset: v.amount.asset, amount: v.amount.amount, price: { point: { ...point, check }, valueEur: v.eur.toString(), checkValueEur: other.toString(), uses: [...uses] } },
    );
    this.doubts.set(key, issue);
  }

  /** What came with this transaction has no known value: its cost of 0 € says nothing. */
  isUnknown(txId: string, asset: string): boolean {
    return this.unknown.has(priceChoiceKey(txId, asset));
  }

  /** The price of this coin in this transaction is asked about: two exchanges disagree, or it is an old one. */
  isDoubted(txId: string, asset: string): boolean {
    return this.doubts.has(priceChoiceKey(txId, asset));
  }

  manual(txId: string, amount: AssetAmount, whole: AssetAmount = amount): Valuation | undefined {
    const eur = this.overrides.transactionValuesEur?.[txId];
    if (eur === undefined) return undefined;
    // … and for all the platform credited, a part of which it kept back
    return manualValuation(amount, eur, reasonText(this.overrides, txId, 'value'), this.credited(txId) ?? whole);
  }
}
