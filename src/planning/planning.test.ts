import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { collectPriceRequests } from '../price-requests.js';
import { LANGUAGES, createFormatter, renderExplanation } from '../explain/render.js';
import { EMPTY_PRICE_BOOK } from '../valuation/price-book.js';
import { ts, tx } from '../../test/helpers.js';
import type { EngineInput, SaleSimulationOk } from '../types.js';
import { simulateSale } from './simulate.js';
import { taxFreeSchedule, thresholdHeadroom } from './schedule.js';

const fmt = createFormatter('de-DE');
const text = (e: Parameters<typeof renderExplanation>[0]) => renderExplanation(e, fmt).join('\n');

/** Two BTC lots: 1 BTC bought 2025-03-15 at 10,000 €, 1 BTC bought 2026-02-01 at 40,000 €. */
const input: EngineInput = {
  transactions: [
    tx('2025-03-15', 'Ex', 'trade', { out: '10000 EUR', in: '1 BTC' }),
    tx('2026-02-01', 'Ex', 'trade', { out: '40000 EUR', in: '1 BTC' }),
  ],
  prices: EMPTY_PRICE_BOOK,
};

function ok(r: ReturnType<typeof simulateSale>): SaleSimulationOk {
  if (r.status !== 'ok') throw new Error(`expected ok, got ${r.status}`);
  return r;
}

describe('simulateSale', () => {
  it('splits a sale across the holding-period boundary (FIFO) and reports the wait date', () => {
    const r = ok(simulateSale(input, { asset: 'BTC', amount: '1.5', priceEur: '50000', timestamp: ts('2026-06-01') }));
    expect(r.lots).toHaveLength(2);
    expect(r.lots[0]).toMatchObject({ acquiredDate: '2025-03-15', amount: '1', taxable: false, wallet: 'Ex' });
    expect(r.lots[1]).toMatchObject({ acquiredDate: '2026-02-01', amount: '0.5', taxable: true, taxFreeFrom: '2027-02-02' });
    expect(r.proceedsEur).toBe('75000');
    expect(r.costEur).toBe('30000');
    expect(r.taxFreeGainEur).toBe('40000'); // 50,000 − 10,000
    expect(r.taxableGainEur).toBe('5000'); // 25,000 − 20,000 (partial lot)
    expect(r.taxableAmount).toBe('0.5');
    expect(r.taxFreeAmount).toBe('1');
    expect(r.fullyTaxFreeFrom).toBe('2027-02-02');
    expect(r.legs).toEqual([{ wallet: 'Ex', amount: '1.5' }]);
    const t = text(r.explanation);
    expect(t).toContain('What-if: selling 1,5 BTC on 01.06.2026');
    expect(t).toContain('Selling on or after 02.02.2027 would make the whole sale tax-free');
    expect(t).not.toContain('taken directly from the euro amount'); // the price step replaces the trade's EUR leg
  });

  it('shows the Freigrenze cliff when a sale crosses the limit', () => {
    // 1.25 BTC: 1 BTC long-term + 0.25 BTC of the 2026 lot (cost 10,000 €); the 0.25 BTC get 20 % of the proceeds
    const below = ok(simulateSale(input, { asset: 'BTC', amount: '1.25', priceEur: '40640', timestamp: ts('2026-06-01') }));
    expect(below.year.before).toMatchObject({ amountEur: '0', status: 'below', headroomEur: '1000' });
    expect(below.year.after).toMatchObject({ amountEur: '160', status: 'below', headroomEur: '840', taxableEur: '0' });

    // 0.25 BTC: 12,000 − 10,000 = 2,000 € → limit reached, everything taxable
    const above = ok(simulateSale(input, { asset: 'BTC', amount: '1.25', priceEur: '48000', timestamp: ts('2026-06-01') }));
    expect(above.year.after).toMatchObject({ amountEur: '2000', status: 'reached', excessEur: '1000', taxableEur: '2000' });
    const t = text(above.explanation);
    expect(t).toMatch(/so the whole 2\.000,00\s€ becomes taxable/);
  });

  it('a short-term loss can bring a year back below the limit', () => {
    const withGain: EngineInput = {
      ...input,
      transactions: [
        ...input.transactions,
        tx('2026-03-01', 'Other', 'trade', { out: '1000 EUR', in: '1 ETH' }),
        tx('2026-04-01', 'Other', 'trade', { out: '1 ETH', in: '2500 EUR' }), // +1,500 € taxable
      ],
    };
    const before = thresholdHeadroom(calculate(withGain), 2026);
    expect(before).toMatchObject({ status: 'reached', amountEur: '1500', excessEur: '500' });
    // sell 0.1 BTC of the 2026 lot (cost 4,000 €) for 3,000 € → −1,000 €
    const r = ok(simulateSale(withGain, { asset: 'BTC', amount: '1.1', priceEur: '30000', timestamp: ts('2026-06-01') }));
    expect(r.year.after).toMatchObject({ amountEur: '500', status: 'below', taxableEur: '0' });
    expect(text(r.explanation)).toContain('so the year becomes tax-free');
  });

  it('rejects selling more than the wallet holds, before the last transaction, or nonsense input', () => {
    const tooMuch = simulateSale(input, { asset: 'BTC', amount: '3', priceEur: '50000', timestamp: ts('2026-06-01') });
    expect(tooMuch).toMatchObject({ status: 'insufficient-balance', availableAmount: '2' });
    expect(text(tooMuch.explanation)).toContain('your wallets hold only 2 BTC');

    const wrongWallet = simulateSale(input, { asset: 'BTC', amount: '1', priceEur: '50000', timestamp: ts('2026-06-01'), wallet: 'Ledger' });
    expect(wrongWallet).toMatchObject({ status: 'insufficient-balance', availableAmount: '0' });

    expect(simulateSale(input, { asset: 'BTC', amount: '1', priceEur: '50000', timestamp: ts('2026-01-01') }).status).toBe('before-last-transaction');
    expect(simulateSale(input, { asset: 'BTC', amount: '0', priceEur: '50000', timestamp: ts('2026-06-01') }).status).toBe('invalid-amount');
    expect(simulateSale(input, { asset: 'BTC', amount: 'x', priceEur: '50000', timestamp: ts('2026-06-01') }).status).toBe('invalid-amount');
    expect(simulateSale(input, { asset: 'BTC', amount: '1', priceEur: '-1', timestamp: ts('2026-06-01') }).status).toBe('invalid-price');
  });

  it('without a wallet sells from the largest holdings first; a chosen wallet uses only its own lots', () => {
    const two: EngineInput = {
      transactions: [
        tx('2024-01-10', 'Small', 'trade', { out: '1000 EUR', in: '0.1 BTC' }),
        tx('2026-01-10', 'Big', 'trade', { out: '40000 EUR', in: '1 BTC' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    };
    const auto = ok(simulateSale(two, { asset: 'BTC', amount: '1.05', priceEur: '50000', timestamp: ts('2026-06-01') }));
    expect(auto.legs).toEqual([
      { wallet: 'Big', amount: '1' },
      { wallet: 'Small', amount: '0.05' },
    ]);
    expect(text(auto.explanation)).toContain('sold from Big, Small');

    const chosen = ok(simulateSale(two, { asset: 'BTC', amount: '0.1', priceEur: '50000', timestamp: ts('2026-06-01'), wallet: 'Small' }));
    expect(chosen.taxableGainEur).toBe('0'); // the 2024 lot is long-term
    expect(chosen.taxFreeGainEur).toBe('4000');

    const pooled = ok(simulateSale({ ...two, settings: { costBasisScope: 'universal' } }, { asset: 'BTC', amount: '0.1', priceEur: '50000', timestamp: ts('2026-06-01'), wallet: 'Big' }));
    expect(pooled.lots[0]!.acquiredDate).toBe('2024-01-10'); // oldest of all wallets
  });

  it('reports other years changed by loss carry-back', () => {
    const lastYear: EngineInput = {
      transactions: [
        tx('2025-01-10', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' }),
        tx('2025-05-10', 'Ex', 'trade', { out: '1 ETH', in: '4000 EUR' }), // 2025: +3,000 € taxable
        tx('2026-01-10', 'Ex', 'trade', { out: '5000 EUR', in: '1 SOL' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    };
    const r = ok(simulateSale(lastYear, { asset: 'SOL', amount: '1', priceEur: '3000', timestamp: ts('2026-06-01') })); // −2,000 €
    expect(r.otherYears).toEqual([{ year: 2025, taxableBeforeEur: '3000', taxableAfterEur: '1000' }]);
    expect(r.fullyTaxFreeFrom).toBe('2027-01-11');
    expect(text(r.explanation)).toContain('the loss would no longer count');
  });

  it('a corrected time counts for what the last transaction is', () => {
    const buy = tx('2025-01-10', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' });
    const sale = { asset: 'ETH', amount: '1', priceEur: '3000' };
    const at = (corrected: string): EngineInput => ({ transactions: [buy], prices: EMPTY_PRICE_BOOK, overrides: { timestamps: { [buy.id]: ts(corrected) } } });
    expect(simulateSale(at('2025-03-10'), { ...sale, timestamp: ts('2025-02-10') }).status).toBe('before-last-transaction');
    expect(ok(simulateSale(at('2024-12-10'), { ...sale, timestamp: ts('2024-12-20') })).taxableGainEur).toBe('2000');
  });

  it('needs no prices for the hypothetical sale and does not change the baseline', () => {
    const baseline = calculate(input);
    const before = JSON.stringify(baseline);
    ok(simulateSale(input, { asset: 'BTC', amount: '1', priceEur: '50000', timestamp: ts('2026-06-01') }, baseline));
    expect(JSON.stringify(baseline)).toBe(before);
    expect(collectPriceRequests({ transactions: input.transactions })).toEqual([]);
  });

  it('renders in every language', () => {
    const r = ok(simulateSale(input, { asset: 'BTC', amount: '1.5', priceEur: '50000', timestamp: ts('2026-06-01') }));
    for (const lang of LANGUAGES) {
      const lines = renderExplanation(r.explanation, fmt, lang);
      expect(lines.every((l) => l.length > 0 && !l.includes('undefined'))).toBe(true);
    }
  });
});

describe('thresholdHeadroom', () => {
  it('a year without disposals has the full limit (600 € through 2023, 1,000 € from 2024)', () => {
    const r = calculate(input);
    expect(thresholdHeadroom(r, 2023)).toMatchObject({ limitEur: '600', headroomEur: '600', status: 'below' });
    const h = thresholdHeadroom(r, 2026);
    expect(h).toMatchObject({ limitEur: '1000', amountEur: '0', headroomEur: '1000', excessEur: '0' });
    const t = text(h.explanation);
    expect(t).toContain('is a limit, not an allowance');
    expect(t).toContain('none are entered for this year');
  });

  it('other private sales entered by the user count', () => {
    const r = calculate({ ...input, taxInputs: { years: { 2026: { otherPrivateSalesEur: '700' } } } });
    expect(thresholdHeadroom(r, 2026)).toMatchObject({ amountEur: '700', headroomEur: '300', status: 'below' });
  });
});

describe('taxFreeSchedule', () => {
  it('groups lots by the day they become tax-free', () => {
    const r = calculate({
      transactions: [
        ...input.transactions,
        tx('2026-02-01', 'Cold', 'trade', { out: '4000 EUR', in: '0.1 BTC' }),
        tx('2026-05-01', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' }),
      ],
      prices: EMPTY_PRICE_BOOK,
    });
    const s = taxFreeSchedule(r.openLots, '2026-06-01');
    expect(s.map((a) => a.asset)).toEqual(['BTC', 'ETH']); // largest cost first
    const btc = s[0]!;
    expect(btc).toMatchObject({ amount: '2.1', taxFreeAmount: '1', taxableAmount: '1.1', fullyTaxFreeFrom: '2027-02-02' });
    expect(btc.unlocks).toEqual([
      { date: '2027-02-02', asset: 'BTC', amount: '1.1', costEur: '44000', lotIds: expect.any(Array), wallets: ['Cold', 'Ex'] },
    ]);
    expect(taxFreeSchedule(r.openLots, '2026-06-01', '2026-12-31').find((a) => a.asset === 'BTC')!.unlocks).toEqual([]);
    expect(taxFreeSchedule(r.openLots, '2027-06-01').every((a) => a.fullyTaxFreeFrom === null)).toBe(true);
  });
});
