import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { collectPriceRequests } from '../price-requests.js';
import { LANGUAGES, createFormatter, renderExplanation } from '../explain/render.js';
import { EMPTY_PRICE_BOOK } from '../valuation/price-book.js';
import { ts, tx } from '../../test/helpers.js';
import type { EngineInput, SaleSimulationOk } from '../types.js';
import { simulateSale, simulateSales } from './simulate.js';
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

  it('on the day of the last transaction the sale comes after it, whatever the time asked for', () => {
    const buy = { ...tx('2025-01-10', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' }), timestamp: Date.parse('2025-01-10T20:15:00Z') };
    const at = (timestamp: number) => simulateSale({ transactions: [buy], prices: EMPTY_PRICE_BOOK }, { asset: 'ETH', amount: '1', priceEur: '3000', timestamp });
    expect(ok(at(Date.parse('2025-01-10T11:00:00Z')))).toMatchObject({ date: '2025-01-10', taxableGainEur: '2000' });
    expect(at(Date.parse('2025-01-09T11:00:00Z')).status).toBe('before-last-transaction');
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

describe('the fee of a sale', () => {
  it('lowers the gain as with a real sale, shared by the wallets that sell', () => {
    const sale = { asset: 'BTC', amount: '1.25', priceEur: '48000', timestamp: ts('2026-06-01') };
    const r = ok(simulateSale(input, { ...sale, feeEur: '100' }));
    const real = calculate({ ...input, transactions: [...input.transactions, tx('2026-06-01', 'Ex', 'trade', { out: '1.25 BTC', in: '60000 EUR', fee: '100 EUR' })] });
    expect(r.gainEur).toBe(real.disposals[0]!.gainEur);
    expect(r.taxableGainEur).toBe('1980'); // a fifth of the units, a fifth of the fee
    for (const lang of LANGUAGES) expect(renderExplanation(r.explanation, fmt, lang)[0]).toMatch(/100,00/);
    const two: EngineInput = { ...input, transactions: [...input.transactions, tx('2026-02-02', 'Other', 'trade', { out: '40000 EUR', in: '1 BTC' })] };
    const both = ok(simulateSale(two, { ...sale, amount: '3', feeEur: '300' }));
    expect(both.gainEur).toBe('53700'); // 144,000 − 90,000 − 300
  });

  it('is refused below zero', () => {
    expect(simulateSale(input, { asset: 'BTC', amount: '1', priceEur: '50000', feeEur: '-1', timestamp: ts('2026-06-01') }).status).toBe('invalid-fee');
  });
});

describe('simulateSales', () => {
  /** 1 ETH and 1 SOL bought this year for 1,000 € each. */
  const short: EngineInput = {
    transactions: [tx('2026-01-10', 'Ex', 'trade', { out: '1000 EUR', in: '1 ETH' }), tx('2026-01-11', 'Ex', 'trade', { out: '1000 EUR', in: '1 SOL' })],
    prices: EMPTY_PRICE_BOOK,
  };
  const sell = (asset: string, date: string, extra = {}) => ({ asset, amount: '1', priceEur: '1600', timestamp: ts(date), ...extra });

  it('two sales below the limit cross it together', () => {
    const r = simulateSales(short, [sell('SOL', '2026-06-02'), sell('ETH', '2026-06-01')]);
    expect(r.sales.map((s) => [s.input.asset, ok(s.simulation).year.after.status])).toEqual([['ETH', 'below'], ['SOL', 'reached']]);
    expect(r).toMatchObject({ gainEur: '1200', taxableGainEur: '1200', taxFreeGainEur: '0', proceedsEur: '3200' });
    expect(r.years).toEqual([{ year: 2026, before: expect.objectContaining({ amountEur: '0' }), after: expect.objectContaining({ amountEur: '1200', status: 'reached', taxableEur: '1200' }) }]);
  });

  it('is what the calculation gives once they are made', () => {
    const r = simulateSales(short, [sell('ETH', '2026-06-01'), sell('SOL', '2027-03-02')]);
    const made = calculate({
      ...short,
      transactions: [...short.transactions, tx('2026-06-01', 'Ex', 'trade', { out: '1 ETH', in: '1600 EUR' }), tx('2027-03-02', 'Ex', 'trade', { out: '1 SOL', in: '1600 EUR' })],
    });
    expect(r.years.map((y) => [y.year, y.after.amountEur])).toEqual(made.years.filter((y) => y.year >= 2026).map((y) => [y.year, y.privateSales.netEur]));
    expect(r.taxFreeGainEur).toBe('600');
  });

  it('the same coins are not sold twice, and what is not possible changes nothing', () => {
    const r = simulateSales(short, [sell('ETH', '2026-06-01'), sell('ETH', '2026-06-01'), sell('SOL', '2026-06-01', { amount: '0' }), sell('SOL', '2026-06-01')]);
    expect(r.sales.map((s) => s.simulation.status)).toEqual(['ok', 'insufficient-balance', 'invalid-amount', 'ok']);
    expect(r.gainEur).toBe('1200');
  });

  it('without sales nothing', () => {
    expect(simulateSales(short, [])).toEqual({ sales: [], proceedsEur: '0', gainEur: '0', taxableGainEur: '0', taxFreeGainEur: '0', years: [] });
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

describe('losses of earlier years', () => {
  /** −5,000 € in 2025; 1 BTC of 2026 for 38,000 €. */
  const carried: EngineInput = {
    transactions: [
      tx('2025-01-10', 'Ex', 'trade', { out: '6000 EUR', in: '1 ETH' }),
      tx('2025-05-10', 'Ex', 'trade', { out: '1 ETH', in: '1000 EUR' }),
      tx('2026-01-10', 'Ex', 'trade', { out: '38000 EUR', in: '1 BTC' }),
    ],
    prices: EMPTY_PRICE_BOOK,
  };
  const sell = (priceEur: string, extra: Partial<EngineInput> = {}) => ok(simulateSale({ ...carried, ...extra }, { asset: 'BTC', amount: '1', priceEur, timestamp: ts('2026-06-01') }));

  it('a gain over the limit that they cover is not taxed; what it costs is the loss carry-forward', () => {
    const { year, explanation } = sell('40000');
    expect(year.before).toMatchObject({ status: 'below', taxableEur: '0', lossesUsedEur: '0', lossesLeftEur: '5000' });
    expect(year.after).toMatchObject({ status: 'reached', amountEur: '2000', taxableEur: '0', lossesUsedEur: '2000', lossesLeftEur: '3000' });
    expect(text(explanation)).toMatch(/Losses set off take 2\.000,00\s€ off the year’s gain: 0,00\s€ are taxed/);
    expect(text(explanation)).toMatch(/at the end of 2026: 5\.000,00\s€ without this sale, 3\.000,00\s€ with it/);
  });

  it('below the limit nothing is used up, and a loss adds to them', () => {
    expect(sell('38500').year.after).toMatchObject({ status: 'below', taxableEur: '0', lossesUsedEur: '0', lossesLeftEur: '5000' });
    expect(sell('37000').year.after).toMatchObject({ status: 'below', amountEur: '-1000', lossesLeftEur: '6000' });
  });

  it('cover a part of a larger gain', () => {
    expect(sell('45000').year.after).toMatchObject({ amountEur: '7000', taxableEur: '2000', lossesUsedEur: '5000', lossesLeftEur: '0' });
  });

  it('a year without data begins with the latest notice, or with what the last year left', () => {
    const at = (year: number, lossCarryForward?: Record<number, string>) => thresholdHeadroom(calculate({ ...carried, ...(lossCarryForward ? { taxInputs: { lossCarryForward } } : {}) }), year).lossesLeftEur;
    expect(at(2026)).toBe('5000');
    expect(at(2028)).toBe('5000');
    expect(at(2026, { 2025: '4800' })).toBe('4800');
    expect(at(2026, { 2024: '700' })).toBe('5700');
    expect(at(2024)).toBe('0');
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

describe('coins in staking, lending or a protocol', () => {
  const eth = (sale: Partial<Parameters<typeof simulateSale>[1]>) => ({ asset: 'ETH', amount: '4', priceEur: '2000', timestamp: ts('2026-12-01'), ...sale });
  const bought = tx('2025-01-10', 'Ex', 'trade', { out: '6000 EUR', in: '4 ETH' });
  const staked = (amount: string, protocol?: string) => ({ ...tx('2026-05-10', 'Ex', 'defi-deposit', { out: `${amount} ETH` }), ...(protocol ? { protocol } : {}) });
  const back = (amount: string) => tx('2026-11-30', 'Ex', 'defi-withdrawal', { in: `${amount} ETH` });
  const on = (...transactions: EngineInput['transactions']): EngineInput => ({ transactions, prices: EMPTY_PRICE_BOOK });

  it('keep their purchase date and cost: 4 ETH of 2025, 3 of them staked, are tax-free', () => {
    const r = ok(simulateSale(on(bought, staked('3')), eth({})));
    expect(r).toMatchObject({ taxFreeGainEur: '2000', taxableGainEur: '0', costEur: '6000', fullyTaxFreeFrom: null });
    // they come back first, the wallet sells
    expect(r.legs).toEqual([{ wallet: 'Ex', amount: '4' }]);
    expect(r.broughtBack).toEqual([{ wallet: 'Ex · DeFi', amount: '3' }]);
    expect(text(r.explanation)).toContain('3 ETH are in “Ex · DeFi”');
  });

  it('give what the sale gives after they were taken back', () => {
    const mixed = [bought, staked('3', 'Lido'), tx('2026-06-01', 'Ex', 'trade', { out: '3000 EUR', in: '1 ETH' })];
    for (const amount of ['1', '2', '3.5', '5']) {
      const locked = ok(simulateSale(on(...mixed), eth({ amount })));
      // two are free: what the sale needs beyond them comes back
      const needed = Number(amount) - 2;
      const free = ok(simulateSale(on(...mixed, ...(needed > 0 ? [back(String(needed))] : [])), eth({ amount })));
      expect([amount, locked.taxableGainEur, locked.taxFreeGainEur]).toEqual([amount, free.taxableGainEur, free.taxFreeGainEur]);
    }
  });

  it('stay where they are as long as the free coins are enough', () => {
    const r = ok(simulateSale(on(bought, staked('3')), eth({ amount: '1' })));
    expect(r.legs).toEqual([{ wallet: 'Ex', amount: '1' }]);
    expect(r.broughtBack).toEqual([]);
    // the wallet alone has one, the place gives up to three
    expect(simulateSale(on(bought, staked('3')), eth({ amount: '2', wallet: 'Ex' }))).toMatchObject({ status: 'insufficient-balance', availableAmount: '1' });
    const place = ok(simulateSale(on(bought, staked('3')), eth({ amount: '3', wallet: 'Ex · DeFi' })));
    expect(place).toMatchObject({ taxFreeGainEur: '1500', taxableGainEur: '0', legs: [{ wallet: 'Ex', amount: '3' }], broughtBack: [{ wallet: 'Ex · DeFi', amount: '3' }] });
  });

  it('come from the place of their protocol, each of several', () => {
    const two = on(bought, staked('1', 'Aave'), staked('2', '0x3434343434343434343434343434343434343434'), tx('2026-06-01', 'Cold', 'trade', { out: '9000 EUR', in: '3 ETH' }));
    expect(ok(simulateSale(two, eth({ amount: '7' }))).broughtBack).toEqual([
      { wallet: 'Ex · DeFi: 0x3434…3434', amount: '2' },
      { wallet: 'Ex · DeFi: Aave', amount: '1' },
    ]);
    const one = ok(simulateSale(two, eth({ amount: '1', wallet: 'Ex · DeFi: Aave' })));
    expect(one).toMatchObject({ taxFreeGainEur: '500', broughtBack: [{ wallet: 'Ex · DeFi: Aave', amount: '1' }] });
    // a pooled cost basis has one queue whatever the place
    const pooled = ok(simulateSale({ ...two, settings: { costBasisScope: 'universal' } }, eth({ amount: '7' })));
    expect(pooled).toMatchObject({ costEur: '15000', taxFreeGainEur: '2000' });
  });
});
