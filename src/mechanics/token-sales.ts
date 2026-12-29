import { berlinDateOf, Decimal, isFiat, ZERO, type AssetSymbol, type Transaction } from '../model/index.js';
import { byText } from '../model/order.js';
import { isPossibleDelivery, isPossiblePayment } from '../corrections.js';
import { step, type Explanation, type ExplanationStep } from '../explain/explanation.js';
import type { PriceUse, TokenSale } from '../types.js';
import { valuationStep, type Valuation } from '../valuation/valuate.js';
import { amt, rowOf, type Coins, type Law, type Results, type Values } from './run.js';

/** A sale as it can be calculated: its transactions found and checked. */
interface Sale {
  payment: Transaction;
  /** In order of time. */
  deliveries: Transaction[];
  token: AssetSymbol;
  /** Coins bought in all: the total the user entered, or what arrived. */
  bought: Decimal;
  delivered: Decimal;
  contractDate: boolean;
  /** Input of the user that did not fit (a total below what arrived). */
  notes: ExplanationStep[];
  /** What was paid, valued once (a missing price is one issue, not one per delivery). */
  value?: Valuation;
}

/**
 * Coins bought and delivered later (`UserOverrides.tokenSales`): a token sale, a launchpad, tokens that vest. The payment
 * gives up what was paid (coins: a swap at their market value; money: no sale); each delivery is a purchase of its coins
 * for their share of the price. The holding period of a delivery starts when it arrived, or on the day the purchase was
 * agreed where the user says documents show that day — the jurisdiction's rule says what each means.
 */
export class TokenSales {
  private readonly byTx = new Map<string, Sale>();

  constructor(
    private readonly run: Law & Values & Coins & Results,
    sales: readonly TokenSale[],
    transactions: readonly Transaction[],
  ) {
    const byId = new Map(transactions.map((t) => [t.id, t]));
    for (const s of sales) {
      const payment = byId.get(s.paymentId);
      if (!isPossiblePayment(payment) || this.byTx.has(payment.id)) continue;
      const candidates = [...new Set(s.deliveryIds)]
        .flatMap((id) => byId.get(id) ?? [])
        .filter((t) => isPossibleDelivery(t) && !this.byTx.has(t.id));
      const token = candidates[0]?.incoming!.asset;
      if (!token || token === payment.outgoing.asset || isFiat(token)) continue;
      const deliveries = candidates.filter((t) => t.incoming!.asset === token).sort((a, b) => a.timestamp - b.timestamp || byText(a.id, b.id));
      const delivered = deliveries.reduce((sum, t) => sum.plus(t.incoming!.amount), ZERO);
      const entered = totalOf(s.total);
      const notes =
        entered && entered.lessThan(delivered)
          ? [step('warning', 'tokenSale.totalBelow', { bought: amt(token, entered), delivered: amt(token, delivered) }, run.m.tokenSale)]
          : [];
      const sale: Sale = {
        payment,
        deliveries,
        token,
        bought: entered && entered.greaterThan(delivered) ? entered : delivered,
        delivered,
        contractDate: s.contractDate === true,
        notes,
      };
      for (const t of [payment, ...deliveries]) this.byTx.set(t.id, sale);
    }
  }

  /** Is this transaction part of a sale (then it is neither a transfer nor a trade of its own)? */
  has(txId: string): boolean {
    return this.byTx.has(txId);
  }

  get size(): number {
    return this.byTx.size;
  }

  process(tx: Transaction): void {
    const sale = this.byTx.get(tx.id)!;
    if (tx.id === sale.payment.id) this.paid(sale);
    else this.delivered(sale, tx);
  }

  private valueOf(sale: Sale): Valuation {
    if (!sale.value) {
      const { payment, token } = sale;
      const out = payment.outgoing!;
      const uses: PriceUse[] = [{ kind: 'cost', asset: token }, ...(this.run.tracked(out.asset) ? [{ kind: 'proceeds' as const, asset: out.asset }] : [])];
      sale.value = this.run.manual(payment.id, out) ?? this.run.value(out, payment.timestamp, payment.id, uses);
    }
    return sale.value;
  }

  /**
   * What the payment's own fee was worth: part of the price of every delivery, also of one recorded before the payment or
   * at the same moment. The fee itself is paid, and its price asked for, with the payment.
   */
  private feeOf({ payment }: Sale): Decimal {
    return payment.fee ? this.run.market(payment.fee, payment.timestamp, payment.id).eur : ZERO;
  }

  private open(sale: Sale) {
    const rest = sale.bought.minus(sale.delivered);
    return rest.greaterThan(0) ? amt(sale.token, rest) : null;
  }

  private paid(sale: Sale): void {
    const { run } = this;
    const tx = sale.payment;
    const out = tx.outgoing!;
    const v = this.valueOf(sale);
    const steps: Explanation = [
      step('fact', 'tokenSale.paid', { amount: out, wallet: tx.wallet, bought: amt(sale.token, sale.bought), deliveries: sale.deliveries.length, open: this.open(sale) }, run.m.tokenSale),
      ...sale.notes,
      valuationStep(v, run.m.valuation),
    ];
    if (run.tracked(out.asset)) {
      run.dispose({ ...rowOf(tx), amount: out, kind: 'swap', proceeds: v.eur, fees: ZERO, counter: amt(sale.token, sale.bought), steps });
    } else {
      run.neutralEvent({ kind: 'token-sale-paid', txIds: [tx.id], timestamp: tx.timestamp, wallet: tx.wallet, amount: out, explanation: steps, valueEur: v.eur });
    }
    if (tx.fee) run.feePaid({ ...rowOf(tx), fee: tx.fee, paidFor: 'trade' });
  }

  private delivered(sale: Sale, tx: Transaction): void {
    const { run } = this;
    const inn = tx.incoming!;
    const paid = this.valueOf(sale).eur;
    const fee = this.feeOf(sale);
    const price = paid.plus(fee);
    const cost = price.times(inn.amount).dividedBy(sale.bought);
    const acquiredAt = sale.contractDate ? sale.payment.timestamp : tx.timestamp;
    const lot = run.acquire({
      ...rowOf(tx),
      amount: inn,
      cost,
      fees: fee.times(inn.amount).dividedBy(sale.bought),
      origin: isFiat(sale.payment.outgoing!.asset) ? 'purchase' : 'swap',
      acquiredAt,
    });
    const explanation: Explanation = [
      step('fact', 'tokenSale.delivered', {
        amount: inn,
        wallet: tx.wallet,
        part: sale.deliveries.indexOf(tx) + 1,
        of: sale.deliveries.length,
        paid: sale.payment.outgoing!,
        paidDate: berlinDateOf(sale.payment.timestamp),
        open: this.open(sale),
      }, run.m.tokenSale),
      step('calculation', 'tokenSale.cost', { paid: paid.toString(), fee: fee.toString(), amount: inn, bought: amt(sale.token, sale.bought), cost: cost.toString() }, run.m.tokenSale),
      step('rule', sale.contractDate ? 'tokenSale.fromContract' : 'tokenSale.fromDelivery', {
        date: berlinDateOf(acquiredAt),
        taxFreeFrom: run.jurisdiction.taxFreeFrom(lot, run.settings),
      }, run.m.tokenSale),
    ];
    // what claiming the coins cost (the network fee) is part of their price
    if (tx.fee) {
      const feeEur = run.feePaid({ ...rowOf(tx), fee: tx.fee, paidFor: 'receipt' });
      run.lots.addCost([lot], feeEur);
      explanation.push(step('rule', 'receipt.feeInCost', { fee: tx.fee, feeEur: feeEur.toString() }, run.m.fees));
    }
    run.neutralEvent({ kind: 'token-sale-delivery', txIds: [tx.id], timestamp: tx.timestamp, wallet: tx.wallet, amount: inn, explanation, valueEur: cost });
  }
}

/** The total the user entered, if it is a positive number. */
function totalOf(total: string | undefined): Decimal | undefined {
  if (total === undefined) return undefined;
  try {
    const n = new Decimal(total);
    return n.isFinite() && n.greaterThan(0) ? n : undefined;
  } catch {
    return undefined;
  }
}
