import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { prices, tx } from '../helpers.js';
import type { EngineResult } from '../../src/types.js';

/**
 * Prediction markets (docs/rules-de.md, "Prediction markets"): an export that shows only the result of a position
 * counts, by default, as the closing of a position bought within the year; the other views are settings.
 */

const usdc = (date: string, eur: string) => ({ asset: 'USDC', date, eur });

const buyUsdc = tx('2024-01-02', 'Market', 'trade', { out: '500 EUR', in: '500 USDC' });
const profit = tx('2024-03-01', 'Market', 'prediction-profit', { in: '200 USDC', fee: '2 USDC' });
const loss = tx('2024-04-01', 'Market', 'prediction-loss', { out: '50 USDC' });
const p = prices([usdc('2024-03-01', '0.9'), usdc('2024-04-01', '1')]);
const run = (view?: 'private-sale' | 'derivative' | 'bet'): EngineResult =>
  calculate({ transactions: [buyUsdc, profit, loss], prices: p, ...(view ? { settings: { predictionMarkets: view } } : {}) });

const balance = (r: EngineResult) => r.openLots.filter((l) => l.asset === 'USDC').reduce((a, l) => a + Number(l.remainingAmount), 0);

describe('prediction markets', () => {
  it('by default a private sale: the position closed for what was paid out, or for nothing after a stake lost', () => {
    const r = run();
    const positions = r.disposals.filter((d) => d.kind === 'position');
    expect(positions.map((d) => [d.date, d.asset, d.proceedsEur, d.costEur, d.feesEur, d.gainEur, d.taxableGainEur])).toEqual([
      ['2024-03-01', 'Position', '180', '0', '1.8', '178.2', '178.2'],
      ['2024-04-01', 'Position', '0', '50', '0', '-50', '-50'],
    ]);
    const steps = positions[0]!.explanation;
    expect(steps.map((s) => s.message.key)).toEqual(expect.arrayContaining(['disposal.position', 'prediction.profit', 'prediction.paidOut', 'prediction.asSale']));
    expect(positions[0]!.matches[0]!.holding).toMatchObject({ kind: 'assumption', rule: 'DE.PREDICTION' });
    expect(r.years.find((y) => y.year === 2024)!.privateSales.netEur).toBe('128.2');
  });

  it('the coins paid out are bought at market value, a fee in them taken off; the stake lost is given for the position', () => {
    const r = run();
    const lot = r.openLots.find((l) => l.origin === 'prediction')!;
    expect(lot).toMatchObject({ originalAmount: '198', acquiredDate: '2024-03-01', taxFreeFrom: '2025-03-02', remainingCostEur: '178.2' });
    const stake = r.disposals.find((d) => d.kind === 'swap' && d.counterAsset === 'Position')!;
    expect([stake.amount, stake.proceedsEur, stake.gainEur]).toEqual(['50', '50', '0']);
    expect(balance(r)).toBeCloseTo(500 + 198 - 50, 8);
  });

  it('one question a year names the view and what the other views would change', () => {
    const r = run();
    const q = r.issues.filter((i) => i.code === 'prediction-market');
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ severity: 'info', txIds: [profit.id, loss.id], amount: '130' });
    expect(q[0]!.impact.effects.map((e) => [e.year, e.pot, e.deltaEur])).toEqual([
      [2024, 'private-sales', '-130'],
      [2024, 'capital-income', '130'],
    ]);
  });

  it('as a forward transaction: capital income, the coins as with a derivative', () => {
    const r = run('derivative');
    expect(r.disposals.filter((d) => d.kind === 'position')).toEqual([]);
    expect(r.capitalIncome.map((c) => [c.kind, c.resultEur, c.feesEur, c.netEur])).toEqual([
      ['derivative-profit', '180', '1.8', '178.2'],
      ['derivative-loss', '-50', '0', '-50'],
    ]);
    expect(r.capitalIncome[0]!.explanation.map((s) => s.message.key)).toEqual(expect.arrayContaining(['prediction.profit', 'prediction.asDerivative']));
    expect(balance(r)).toBeCloseTo(500 + 198 - 50, 8);
  });

  it('as a bet: no income, no loss; the coins still come and go', () => {
    const r = run('bet');
    expect(r.disposals.filter((d) => d.kind === 'position')).toEqual([]);
    expect(r.capitalIncome).toEqual([]);
    const bets = r.neutralEvents.filter((n) => n.kind === 'prediction-bet');
    expect(bets.map((b) => [b.date, b.amount, b.valueEur])).toEqual([
      ['2024-03-01', '200', '180'],
      ['2024-04-01', '50', '50'],
    ]);
    expect(r.years.find((y) => y.year === 2024)!.privateSales.netEur).toBe('0');
    expect(balance(r)).toBeCloseTo(500 + 198 - 50, 8);
  });

  it('an export without them changes nothing', () => {
    const r = calculate({ transactions: [buyUsdc], prices: p });
    expect(r.issues.filter((i) => i.code === 'prediction-market')).toEqual([]);
  });
});
