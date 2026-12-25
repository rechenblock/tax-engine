import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';
import type { EngineSettings } from '../../src/types.js';

/**
 * Pay for work received in coins (DE.PAY): wages and business income are declared elsewhere, so they are in no total
 * of this report; the coins count as bought at their market value on the day they arrive.
 */

const PRICES = prices([
  { asset: 'BTC', date: '2025-01-31', eur: '50000' },
  { asset: 'BTC', date: '2025-02-28', eur: '60000' },
  { asset: 'USDC', date: '2025-03-15', eur: '0.95' },
  { asset: 'BTC', date: '2025-06-30', eur: '70000' },
  { asset: 'BTC', date: '2026-03-01', eur: '80000' },
]);
const january = tx('2025-01-31', 'Ledger', 'salary', { in: '0.04 BTC' }); // 2,000 €
const february = tx('2025-02-28', 'Ledger', 'salary', { in: '0.04 BTC' }); // 2,400 €
const invoice = tx('2025-03-15', 'Kraken', 'business-income', { in: '1000 USDC' }); // 950 €
const soldInJune = tx('2025-06-30', 'Ledger', 'trade', { out: '0.04 BTC', in: '2800 EUR' });
const soldNextYear = tx('2026-03-01', 'Ledger', 'trade', { out: '0.04 BTC', in: '3200 EUR' });
const history = [january, february, invoice, soldInJune, soldNextYear];

const run = (transactions = history, settings: Partial<EngineSettings> = {}) => calculate({ transactions, prices: PRICES, settings });

describe('pay for work received in coins', () => {
  it('is no income of this report: no income record, the year has no other income', () => {
    const r = run();
    expect(r.incomes).toEqual([]);
    expect(r.years.find((y) => y.year === 2025)!.otherIncome.totalEur).toBe('0');
  });

  it('the coins count as bought at market value on receipt: the cost of the June sale is the January wage', () => {
    const r = run();
    const sale = r.disposals.find((d) => d.txId === soldInJune.id)!;
    expect(sale.matches).toHaveLength(1);
    expect(sale.matches[0]).toMatchObject({ costEur: '2000', taxable: true, gainEur: '800' });
    // the February coins, sold after more than a year, are tax-free
    const next = r.disposals.find((d) => d.txId === soldNextYear.id)!;
    expect(next.matches[0]).toMatchObject({ costEur: '2400', taxable: false });
  });

  it('records each receipt with what it was, its value and the rule; business pay states the withdrawal assumed', () => {
    const r = run();
    const events = r.neutralEvents.filter((n) => n.kind === 'pay-received');
    expect(events.map((e) => [e.txIds[0], e.pay, e.valueEur])).toEqual([
      [january.id, 'wage', '2000'],
      [february.id, 'wage', '2400'],
      [invoice.id, 'business', '950'],
    ]);
    expect(events[0]!.explanation.map((s) => [s.kind, s.message.key])).toEqual([
      ['fact', 'neutral.wageReceived'],
      ['rule', 'neutral.wageElsewhere'],
      ['fact', 'valuation.market'],
    ]);
    expect(events[2]!.explanation.map((s) => [s.kind, s.message.key]).slice(0, 4)).toEqual([
      ['fact', 'neutral.businessPayReceived'],
      ['rule', 'neutral.businessPayElsewhere'],
      ['assumption', 'neutral.businessPayWithdrawn'],
      ['advice', 'advice.businessPay'],
    ]);
    expect(events[2]!.explanation.find((s) => s.kind === 'assumption')).toMatchObject({ rule: 'DE.PAY' });
    expect(r.openLots.find((l) => l.asset === 'USDC')).toMatchObject({ origin: 'pay', remainingCostEur: '950', acquiredDate: '2025-03-15', taxFreeFrom: '2026-03-16' });
  });

  it('the year lists the pay received, in no total', () => {
    const y = run().years.find((x) => x.year === 2025)!;
    expect(y.payReceived).toMatchObject({ wageEur: '4400', businessEur: '950' });
    expect(y.payReceived!.eventIds).toHaveLength(3);
    expect(y.payReceived!.explanation.map((s) => s.message.key)).toEqual(['report.payReceived', 'report.payElsewhere']);
    expect(y.privateSales.netEur).toBe('800');
    expect(run().years.find((x) => x.year === 2026)!.payReceived).toBeUndefined();
  });

  it('a year with only pay has a year report (to list it) with nothing to tax', () => {
    const y = run([january]).years;
    expect(y.map((x) => x.year)).toEqual([2025]);
    expect(y[0]!.payReceived).toMatchObject({ wageEur: '2000', businessEur: '0' });
    expect(y[0]!.privateSales.netEur).toBe('0');
    expect(y[0]!.formLines.every((l) => l.valueEur === '0' || l.valueEur === undefined)).toBe(true);
  });

  it('pay received before moving to Germany is not listed; the coins keep their cost', () => {
    const r = run(history, { residentSince: '2025-03-01' });
    expect(r.years.find((x) => x.year === 2025)!.payReceived).toMatchObject({ wageEur: '0', businessEur: '950' });
    expect(r.disposals.find((d) => d.txId === soldInJune.id)!.matches[0]).toMatchObject({ costEur: '2000' });
  });

  it('wages paid in euros are only money: no event', () => {
    const r = run([tx('2025-01-31', 'Bank', 'salary', { in: '3000 EUR' })]);
    expect(r.neutralEvents.filter((n) => n.kind === 'pay-received')).toEqual([]);
    expect(r.years).toEqual([]);
  });
});
