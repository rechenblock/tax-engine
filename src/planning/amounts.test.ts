import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { createFormatter, renderExplanation } from '../explain/render.js';
import { EMPTY_PRICE_BOOK } from '../valuation/price-book.js';
import { ts, tx } from '../../test/helpers.js';
import type { EngineInput, SaleAmountsInput, SaleSimulationInput } from '../types.js';
import { saleAmounts } from './amounts.js';
import { simulateSale, simulateSales } from './simulate.js';

const fmt = createFormatter('de-DE');
const buy = (day: string, wallet: string, coin: string, eur: number) => tx(day, wallet, 'trade', { out: `${eur} EUR`, in: coin });
const input = (...transactions: EngineInput['transactions']): EngineInput => ({ transactions, prices: EMPTY_PRICE_BOOK });
const sale = (extra: Partial<SaleAmountsInput> = {}): SaleAmountsInput => ({ asset: 'BTC', priceEur: '40000', timestamp: ts('2026-06-01'), ...extra });
const amounts = (data: EngineInput, asked = sale(), others: SaleSimulationInput[] = []) => saleAmounts(data, asked, calculate(data), others);

describe('saleAmounts', () => {
  /** 0.4 BTC bought 2025-01-10 (tax-free by June), 1 BTC bought 2026-02-01 for 30,000 €: 10,000 € of gain at 40,000 €. */
  const mixed = input(buy('2025-01-10', 'Ex', '0.4 BTC', 8000), buy('2026-02-01', 'Ex', '1 BTC', 30000));

  it('up to the first coin whose gain counts, and up to one cent below the limit', () => {
    const r = amounts(mixed);
    // 999.99 € of room ÷ 10,000 € a coin
    expect(r).toMatchObject({ availableAmount: '1.4', taxFreeAmount: '0.4', belowLimitAmount: '0.499999' });
    const text = renderExplanation(r.explanation, fmt).join('\n');
    expect(text).toContain('the first 0,4 BTC have been held for more than a year');
    expect(text).toMatch(/exemption limit of 1\.000,00\s€ is 0,499999 BTC\. A fee/);
  });

  it('is what the simulated sale gives: below the limit with it, at the limit with a little more', () => {
    const at = (amount: string) => simulateSale(mixed, { ...sale(), amount });
    expect(at('0.499999')).toMatchObject({ status: 'ok', year: { after: { status: 'below', amountEur: '999.99' } } });
    expect(at('0.5')).toMatchObject({ status: 'ok', year: { after: { status: 'reached' } } });
  });

  it('with room for a higher price the year stays below the limit at that price, too', () => {
    const r = amounts(mixed, sale({ priceMargin: '0.05' }));
    // 42,000 € at the highest: 12,000 € of gain a coin
    expect(r.belowLimitAmount).toBe('0.4833325');
    expect(simulateSale(mixed, { ...sale(), amount: r.belowLimitAmount!, priceEur: '42000' })).toMatchObject({ year: { after: { status: 'below' } } });
    expect(renderExplanation(r.explanation, fmt).join('\n')).toContain('also if the price is up to 5 % higher by then');
  });

  it('all of it, where nothing of it counts or the gain is too small', () => {
    expect(amounts(input(buy('2025-01-10', 'Ex', '1 BTC', 8000)))).toMatchObject({ taxFreeAmount: '1', belowLimitAmount: '1' });
    expect(amounts(input(buy('2026-02-01', 'Ex', '1 BTC', 39500)))).toMatchObject({ taxFreeAmount: '0', belowLimitAmount: '1' });
    expect(amounts(input(buy('2026-02-01', 'Ex', '1 BTC', 45000)))).toMatchObject({ taxFreeAmount: '0', belowLimitAmount: '1' });
  });

  it('a loss behind the gain makes room again', () => {
    // +10,000 € on the first coin, −9,500 € on the second
    expect(amounts(input(buy('2026-01-10', 'Ex', '1 BTC', 30000), buy('2026-02-10', 'Ex', '1 BTC', 49500))).belowLimitAmount).toBe('2');
  });

  describe('borrowed coins', () => {
    const borrow = (day: string, wallet = 'Ex') => tx(day, wallet, 'loan-received', { in: '1 BTC' });
    const texts = (r: ReturnType<typeof amounts>) => renderExplanation(r.explanation, fmt).join('\n');

    it('in front of the own ones are sold first: no amount is tax-free, and the reason is named', () => {
      const data = input(borrow('2025-01-02'), buy('2025-01-03', 'Ex', '1 BTC', 8000));
      const r = amounts(data);
      expect(r).toMatchObject({ availableAmount: '2', taxFreeAmount: '0', belowLimitAmount: '0' });
      expect(simulateSale(data, { ...sale(), amount: '1' })).toMatchObject({ taxFreeAmount: '0', lots: [{ origin: 'loan', short: 'open' }] });
      expect(texts(r)).toContain('Borrowed coins stand in this order as well, here 1 BTC at its very beginning.');
      expect(texts(r)).not.toContain('have not been held for more than a year');
    });

    it('behind them end the amounts', () => {
      const r = amounts(input(buy('2025-01-02', 'Ex', '1 BTC', 8000), borrow('2025-01-03'), buy('2025-01-04', 'Ex', '1 BTC', 8000)));
      expect(r).toMatchObject({ availableAmount: '3', taxFreeAmount: '1', belowLimitAmount: '1' });
      expect(texts(r)).toContain('here 1 BTC after the first 1 BTC.');
    });

    it('do not hold up another wallet, and are not named where the amounts end before them', () => {
      expect(amounts(input(borrow('2025-01-02'), buy('2025-01-03', 'Ex', '1 BTC', 8000), buy('2025-01-03', 'Own', '1 BTC', 8000))).taxFreeIn).toEqual({ wallet: 'Own', amount: '1' });
      const early = amounts(input(buy('2026-02-01', 'Ex', '1 BTC', 30000), tx('2026-02-02', 'Ex', 'loan-received', { in: '1 BTC' })));
      expect(early).toMatchObject({ taxFreeAmount: '0', belowLimitAmount: '0.099999' });
      expect(texts(early)).not.toContain('orrowed');
    });
  });

  it('none where the year has reached the limit, or another planned sale does', () => {
    const reached = input(...mixed.transactions, buy('2026-03-01', 'Ex', '1 ETH', 1000), tx('2026-04-01', 'Ex', 'trade', { out: '1 ETH', in: '3000 EUR' }));
    expect(amounts(reached)).toMatchObject({ taxFreeAmount: '0.4', belowLimitAmount: null });
    const eth = input(...mixed.transactions, buy('2026-03-01', 'Ex', '1 ETH', 1000));
    const other = { asset: 'ETH', amount: '1', timestamp: ts('2026-06-01'), priceEur: '1500' };
    expect(amounts(eth).belowLimitAmount).toBe('0.499999');
    expect(amounts(eth, sale(), [other]).belowLimitAmount).toBe('0.449999');
    expect(amounts(eth, sale(), [{ ...other, priceEur: '3000' }]).belowLimitAmount).toBeNull();
  });

  it('names the wallet whose coins are tax-free where the largest holding is not', () => {
    const two = input(buy('2025-01-10', 'Small', '0.4 BTC', 8000), buy('2026-02-01', 'Big', '1 BTC', 30000));
    const r = amounts(two);
    expect(r).toMatchObject({ taxFreeAmount: '0', taxFreeIn: { wallet: 'Small', amount: '0.4' } });
    expect(simulateSale(two, { ...sale({ wallet: 'Small' }), amount: '0.4' })).toMatchObject({ taxableAmount: '0' });
    expect(renderExplanation(r.explanation, fmt).join('\n')).toContain('From “Small” alone 0,4 BTC could be sold before a gain counts');
    expect(amounts(mixed).taxFreeIn).toBeNull();
    expect(amounts({ ...two, settings: { costBasisScope: 'universal' } }).taxFreeIn).toBeNull();
  });

  it('takes wallet after wallet as the simulator does, or only the one chosen', () => {
    const two = input(buy('2025-01-10', 'Small', '0.4 BTC', 8000), buy('2025-01-11', 'Big', '0.5 BTC', 9000), buy('2026-02-01', 'Big', '1 BTC', 30000));
    expect(amounts(two)).toMatchObject({ availableAmount: '1.9', taxFreeAmount: '0.5', belowLimitAmount: '0.599999' });
    expect(amounts(two, sale({ wallet: 'Small' }))).toMatchObject({ availableAmount: '0.4', taxFreeAmount: '0.4', taxFreeIn: null, belowLimitAmount: '0.4' });
    expect(amounts({ ...two, settings: { costBasisScope: 'universal' } }, sale({ wallet: 'Small' }))).toMatchObject({ availableAmount: '1.9', taxFreeAmount: '0.9' });
    expect(amounts(two, sale({ asset: 'ETH' }))).toMatchObject({ availableAmount: '0', taxFreeAmount: '0', belowLimitAmount: '0' });
  });
});

describe('simulateSales and saleAmounts', () => {
  it('a sale of the amount found stays below the limit together with the others', () => {
    const data = input(buy('2026-02-01', 'Ex', '1 BTC', 30000), buy('2026-03-01', 'Ex', '1 ETH', 1000));
    const other = { asset: 'ETH', amount: '1', timestamp: ts('2026-06-01'), priceEur: '1500' };
    const amount = amounts(data, sale(), [other]).belowLimitAmount!;
    expect(simulateSales(data, [other, { ...sale(), amount }]).years).toMatchObject([{ year: 2026, after: { status: 'below', amountEur: '999.99' } }]);
  });
});
