import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { simulateSale } from '../../src/planning/simulate.js';
import { taxFreeSchedule } from '../../src/planning/schedule.js';
import { prices, ts, tx } from '../helpers.js';
import type { EngineSettings } from '../../src/types.js';

/**
 * 2027 reform draft (Referentenentwurf 30.09.2026, not law): coins acquired from
 * 01.01.2027 (Berlin date) are new holdings whose gains are capital income; the
 * switch is off by default.
 */

const draft: Partial<EngineSettings> = { cryptoReform2027: 'draft' };

describe('switch off (default): current law for every lot', () => {
  it('a lot bought in 2027 and sold within a year is a § 23 sale with a tax-free date', () => {
    const buy = tx('2027-02-01', 'Ex', 'trade', { out: '30000 EUR', in: '1 BTC' });
    const sell = tx('2027-06-01', 'Ex', 'trade', { out: '0.5 BTC', in: '20000 EUR' });
    const r = calculate({ transactions: [buy, sell], prices: prices([]) });
    expect(r.settings.cryptoReform2027).toBe('off');
    expect(r.disposals[0]!.matches[0]).toMatchObject({ taxable: true, taxFreeFrom: '2028-02-02' });
    expect(r.disposals[0]!.matches[0]!.regime).toBeUndefined();
    expect(r.years[0]!.privateSales.netEur).toBe('5000');
    expect(r.openLots[0]!.taxFreeFrom).toBe('2028-02-02');
  });
});

describe('switch "draft"', () => {
  // 22:30 UTC = 23:30 Berlin on 31.12.2026 (old holding); 23:30 UTC = 00:30 Berlin on 01.01.2027 (new holding)
  const oldLot = tx('2026-12-31T22:30:00Z', 'Ex', 'trade', { out: '20000 EUR', in: '1 BTC' });
  const newLot = tx('2026-12-31T23:30:00Z', 'Ex', 'trade', { out: '21000 EUR', in: '1 BTC' });

  it('the cut-off is the Berlin calendar day: 31.12.2026 23:30 is old, 01.01.2027 00:30 is new', () => {
    const r = calculate({ transactions: [oldLot, newLot], prices: prices([]), settings: draft });
    expect(r.openLots.map((l) => [l.acquiredDate, l.taxFreeFrom])).toEqual([
      ['2026-12-31', '2028-01-01'],
      ['2027-01-01', null],
    ]);
  });

  it('a mixed disposal takes the old lot first (FIFO): tax-free part + capital part', () => {
    const sell = tx('2028-06-01', 'Ex', 'trade', { out: '1.5 BTC', in: '45000 EUR' });
    const r = calculate({ transactions: [oldLot, newLot, sell], prices: prices([]), settings: draft });
    const d = r.disposals[0]!;
    expect(d.matches.map((m) => [m.acquiredDate, m.amount, m.taxable, m.regime ?? null, m.taxFreeFrom])).toEqual([
      ['2026-12-31', '1', false, null, '2028-01-01'],
      ['2027-01-01', '0.5', false, 'capital', null],
    ]);
    // 30,000 − 20,000 = 10,000 tax-free; 15,000 − 10,500 = 4,500 capital income
    expect(d).toMatchObject({ taxableGainEur: '0', taxFreeGainEur: '10000', capitalGainEur: '4500' });
    expect(d.matches[1]!.holding).toMatchObject({ rule: 'DE.REFORM_2027', message: { key: 'holding.newHolding' } });
    expect(d.explanation.map((s) => s.message.key)).toContain('disposal.capitalPart');

    const y = r.years.find((x) => x.year === 2028)!;
    expect(y.privateSales).toMatchObject({ netEur: '0', taxFreeGainEur: '10000' });
    expect(y.capitalIncome).toMatchObject({ disposalIds: [d.id], netEur: '4500', allowanceUsedEur: '1000', taxableEur: '3500' });
    expect(y.capitalIncome.cryptoSales).toMatchObject({ gainsEur: '4500', lossesEur: '0', netEur: '4500' });
    // Anlage KAP 2028: provisional 2026 layout, with a warning that these lines exist only under the draft
    const foreign = y.capitalIncome.formLines[1]!;
    expect([foreign.line, foreign.valueEur]).toEqual(['Zeile 16', '4500']);
    expect(foreign.explanation.map((s) => s.message.key)).toEqual(expect.arrayContaining(['kap.reformDraft', 'form.provisionalKap']));
  });

  it('a new holding sold within a year is not a § 23 sale and stays outside the Freigrenze', () => {
    const buy = tx('2027-03-01', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' });
    const sell = tx('2027-05-01', 'Ex', 'trade', { out: '1 ETH', in: '1500 EUR' });
    const r = calculate({ transactions: [buy, sell], prices: prices([]), settings: draft });
    expect(r.years[0]!.privateSales).toMatchObject({ netEur: '0', totalNetEur: '0' });
    expect(r.years[0]!.formLines).toEqual([]);
    expect(r.years[0]!.capitalIncome).toMatchObject({ netEur: '500', taxableEur: '0', allowanceUsedEur: '500' });
  });

  it('staking rewards from 2027 are capital income; rewards up to 2026 stay § 22 Nr. 3', () => {
    const p = prices([
      { asset: 'ETH', date: '2026-12-20', eur: '3000' },
      { asset: 'ETH', date: '2027-01-05', eur: '3000' },
    ]);
    const r = calculate({
      transactions: [tx('2026-12-20', 'Ex', 'staking', { in: '0.1 ETH' }), tx('2027-01-05', 'Ex', 'staking', { in: '0.1 ETH' })],
      prices: p,
      settings: draft,
    });
    expect(r.incomes.map((i) => [i.date, i.regime ?? null])).toEqual([
      ['2026-12-20', null],
      ['2027-01-05', 'capital'],
    ]);
    const [y26, y27] = r.years;
    expect(y26!.otherIncome.totalEur).toBe('300');
    expect(y27!.otherIncome.totalEur).toBe('0');
    expect(y27!.capitalIncome).toMatchObject({ cryptoIncomeEur: '300', netEur: '300' });
    expect(r.incomes[1]!.explanation.map((s) => s.message.key)).toEqual(expect.arrayContaining(['income.ruleCapital', 'income.newLot']));
    // the 2027 reward is a new holding, the 2026 one is not
    expect(r.openLots.map((l) => l.taxFreeFrom)).toEqual(['2027-12-21', null]);
  });

  it('a reward earned over the turn of the year: what counts as received in 2026 stays § 22 Nr. 3, only the rest is capital income', () => {
    // 20 SUI in 20 days, claimed at the end of the 10th of January: 10 by 31 December, worth 5 € each, 10 after it, 6 € each
    const claim = { ...tx('2027-01-10T23:00:00Z', 'Sui', 'staking', { in: '20 SUI' }), accruedSince: ts('2026-12-21T23:00:00Z') };
    const p = prices([{ asset: 'SUI', date: '2026-12-31T22:59:59.999Z', eur: '5' }, { asset: 'SUI', date: '2027-01-10T23:00:00Z', eur: '6' }]);
    const run = (settings: Partial<EngineSettings>) => calculate({ transactions: [claim], prices: p, settings });
    const r = run(draft);
    expect(r.incomes.map((i) => [i.date, i.regime ?? null, Number(i.valueEur).toFixed(2)])).toEqual([['2026-12-31', null, '50.00'], ['2027-01-11', 'capital', '60.00']]);
    expect(r.years.map((y) => [y.year, Number(y.otherIncome.totalEur).toFixed(2), Number(y.capitalIncome.netEur).toFixed(2)])).toEqual([[2026, '50.00', '0.00'], [2027, '0.00', '60.00']]);
    expect(r.openLots.map((l) => [l.acquiredDate, l.taxFreeFrom])).toEqual([['2026-12-31', '2028-01-01'], ['2027-01-11', null]]);
    // nothing of 2026 depends on the draft
    expect(r.years[0]).toEqual(run({}).years[0]);
  });

  it('a bounty from 2027 is received at 0 € and taxed on sale, not as income', () => {
    const r = calculate({ transactions: [tx('2027-04-01', 'Ex', 'bounty', { in: '50 XYZ' })], prices: prices([]), settings: draft });
    expect(r.incomes).toEqual([]);
    expect(r.openLots[0]).toMatchObject({ remainingCostEur: '0', taxFreeFrom: null });
    expect(r.neutralEvents[0]!.explanation[0]).toMatchObject({ rule: 'DE.REFORM_2027', message: { key: 'neutral.freeReceipt' } });
  });

  it('foreign currency bought in 2027 stays a § 23 asset', () => {
    const r = calculate({ transactions: [tx('2027-02-01', 'Ex', 'trade', { out: '900 EUR', in: '1000 USD' })], prices: prices([]), settings: draft });
    expect(r.openLots[0]!.taxFreeFrom).toBe('2028-02-02');
  });
});

describe('planner with the draft switched on', () => {
  const buyOld = tx('2026-06-01', 'Ex', 'trade', { out: '10000 EUR', in: '1 BTC' });
  const buyNew = tx('2027-02-01', 'Ex', 'trade', { out: '30000 EUR', in: '1 BTC' });

  it('the tax-free schedule promises no date for new holdings', () => {
    const r = calculate({ transactions: [buyOld, buyNew], prices: prices([]), settings: draft });
    const [btc] = taxFreeSchedule(r.openLots, '2027-03-01');
    expect(btc).toMatchObject({ amount: '2', taxFreeAmount: '0', taxableAmount: '1', capitalAmount: '1', fullyTaxFreeFrom: '2027-06-02' });
    expect(btc!.unlocks.map((u) => [u.date, u.amount])).toEqual([['2027-06-02', '1']]);
    const off = taxFreeSchedule(calculate({ transactions: [buyOld, buyNew], prices: prices([]) }).openLots, '2027-03-01');
    expect(off[0]).toMatchObject({ capitalAmount: '0', fullyTaxFreeFrom: '2028-02-02' });
  });

  it('a simulated sale reports the § 20 part and the capital-income effect of the year', () => {
    const input = { transactions: [buyOld, buyNew], prices: prices([]), settings: draft };
    const sim = simulateSale(input, { asset: 'BTC', amount: '2', timestamp: ts('2027-08-01'), priceEur: '40000' });
    if (sim.status !== 'ok') throw new Error(sim.status);
    // old lot: held > 1 year → 30,000 tax-free; new lot: 10,000 capital income
    expect(sim).toMatchObject({ taxableGainEur: '0', taxFreeGainEur: '30000', capitalGainEur: '10000', capitalAmount: '1', taxFreeAmount: '1', fullyTaxFreeFrom: null });
    expect(sim.capital).toEqual({ taxableBeforeEur: '0', taxableAfterEur: '9000', taxBeforeEur: '0', taxAfterEur: '2373.75' });
    expect(sim.explanation.map((s) => s.message.key)).toContain('simulation.capital');
  });
});
