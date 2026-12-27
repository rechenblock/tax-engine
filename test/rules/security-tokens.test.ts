import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { simulateSale } from '../../src/planning/simulate.js';
import { prices, ts, tx } from '../helpers.js';
import type { EngineSettings } from '../../src/types.js';

/**
 * Shares and ETFs in token form (DE.20.SECURITY_TOKEN): a known one (TSLAX, a tracker certificate of xStocks) or one the
 * user calls a security is taxed as capital income without a holding period; a coin given for it is sold as usual.
 */

const usdc = (date: string, eur: string) => ({ asset: 'USDC', date, eur });
const PRICES = prices([usdc('2025-07-01', '0.9'), usdc('2026-08-03', '0.85'), usdc('2026-09-01', '0.86'), { asset: 'TSLAX', date: '2025-07-01', eur: '300' }]);
// 1,000 USDC → 3 TSLAX (2025-07-01: 900 €), sold after more than a year for 1,400 USDC (2026-08-03: 1,190 €)
const buy = tx('2025-07-01', 'Bybit', 'trade', { out: '1000 USDC', in: '3 TSLAX' });
const funded = tx('2025-06-01', 'Bybit', 'trade', { out: '850 EUR', in: '1000 USDC' });
const deposit = tx('2025-05-30', 'Bybit', 'non-taxable-in', { in: '850 EUR' });
const sell = tx('2026-08-03', 'Bybit', 'trade', { out: '3 TSLAX', in: '1400 USDC' });
const history = [deposit, funded, buy, sell];

const run = (settings: Partial<EngineSettings> = {}, transactions = history) => calculate({ transactions, prices: PRICES, settings });

describe('a known security token (TSLAX)', () => {
  it('is capital income when sold, after a year too: no holding period, not § 23, not tax-free', () => {
    const r = run();
    const d = r.disposals.find((x) => x.asset === 'TSLAX')!;
    expect(d.matches.map((m) => [m.amount, m.costEur, m.proceedsEur, m.taxable, m.regime, m.taxFreeFrom])).toEqual([['3', '900', '1190', false, 'capital', null]]);
    expect(d).toMatchObject({ taxableGainEur: '0', taxFreeGainEur: '0', capitalGainEur: '290' });
    expect(d.matches[0]!.holding).toMatchObject({ rule: 'DE.20.SECURITY_TOKEN', message: { key: 'holding.security', params: { asset: 'TSLAX', answered: false } } });

    const y = r.years.find((x) => x.year === 2026)!;
    expect(y.privateSales).toMatchObject({ taxFreeGainEur: '0' });
    expect(y.capitalIncome).toMatchObject({ securityDisposalIds: [d.id], disposalIds: [], netEur: '290', allowanceUsedEur: '290', taxableEur: '0' });
    expect(y.capitalIncome.securitySales).toMatchObject({ gainsEur: '290', lossesEur: '0', netEur: '290' });
    expect(y.capitalIncome.explanation.map((s) => s.message.key)).toContain('capital.securitySales');
    expect(y.capitalIncome.explanation.map((s) => s.message.key)).not.toContain('capital.cryptoSales');
  });

  it('the coins paid for it are sold as usual (§ 23), and the coins received for it are bought', () => {
    const r = run();
    const paid = r.disposals.find((x) => x.asset === 'USDC' && x.txId === buy.id)!;
    // 1,000 USDC bought for 850 €, given for 900 € worth of TSLAX: a § 23 gain of 50 €
    expect(paid).toMatchObject({ taxableGainEur: '50', proceedsEur: '900' });
    expect(r.openLots.find((l) => l.asset === 'USDC')).toMatchObject({ remainingAmount: '1400', remainingCostEur: '1190', acquiredDate: '2026-08-03' });
  });

  it('a held one never becomes tax-free', () => {
    const r = run({}, [deposit, funded, buy]);
    expect(r.openLots.find((l) => l.asset === 'TSLAX')).toMatchObject({ remainingAmount: '3', taxFreeFrom: null });
  });

  it('is asked about once, naming the issuer; the impact says what a crypto asset would change', () => {
    const r = run();
    const issues = r.issues.filter((i) => i.code === 'security-token');
    expect(issues).toHaveLength(1);
    const i = issues[0]!;
    expect(i).toMatchObject({ severity: 'info', asset: 'TSLAX', txIds: [buy.id, sell.id] });
    expect(i.explanation.map((s) => [s.kind, s.message.key, s.rule ?? null])).toEqual([
      ['fact', 'issue.securityToken', null],
      ['assumption', 'issue.securityAssumed', 'DE.20.SECURITY_TOKEN'],
      ['advice', 'advice.securityToken', null],
    ]);
    expect(i.explanation[0]!.message.params).toEqual({ asset: 'TSLAX', issuer: 'xStocks', kind: 'certificate', underlying: 'TSLA' });
    // held more than a year: as a crypto asset the gain would be tax-free; the capital income would fall by 290 €, which
    // the allowance covers anyway
    expect(i.impact.effects.map((e) => [e.year, e.pot, e.deltaEur])).toEqual([[2026, 'capital-income', '-290']]);
    expect(i.impact.level).toBe('none');
  });

  it('a sale within a year: as a crypto asset it would be a private sale', () => {
    const early = tx('2025-09-01', 'Bybit', 'trade', { out: '3 TSLAX', in: '1400 USDC' });
    const r = calculate({ transactions: [deposit, funded, buy, early], prices: prices([usdc('2025-07-01', '0.9'), usdc('2025-09-01', '0.86')]) });
    const i = r.issues.find((x) => x.code === 'security-token')!;
    // 1,400 × 0.86 = 1,204 € − 900 € = 304 €
    expect(i.impact.effects.map((e) => [e.year, e.pot, e.deltaEur])).toEqual([
      [2025, 'capital-income', '-304'],
      [2025, 'private-sales', '304'],
    ]);
  });
});

describe('the user’s answer', () => {
  it('"a crypto asset": § 23 with the holding period, tax-free after a year, no question', () => {
    const r = run({ securityTokens: { TSLAX: false } });
    const d = r.disposals.find((x) => x.asset === 'TSLAX')!;
    expect(d.matches[0]).toMatchObject({ taxable: false, taxFreeFrom: '2026-07-02' });
    expect(d.matches[0]!.regime).toBeUndefined();
    expect(d).toMatchObject({ taxFreeGainEur: '290' });
    expect(r.issues.filter((i) => i.code === 'security-token')).toEqual([]);
    expect(r.years.find((x) => x.year === 2026)!.capitalIncome.securityDisposalIds).toEqual([]);
  });

  it('"a security" for a coin the engine does not know: capital income, no question, the explanation names the answer', () => {
    const p = prices([usdc('2025-07-01', '0.9'), usdc('2026-08-03', '0.85')]);
    const transactions = [deposit, funded, tx('2025-07-01', 'Wallet', 'trade', { out: '1000 USDC', in: '3 AAPLON' }), tx('2026-08-03', 'Wallet', 'trade', { out: '3 AAPLON', in: '1400 USDC' })];
    // without an answer it is a crypto asset: tax-free after a year
    expect(calculate({ transactions, prices: p }).disposals.find((x) => x.asset === 'AAPLON')!.taxFreeGainEur).toBe('290');
    const r = calculate({ transactions, prices: p, settings: { securityTokens: { AAPLON: true } } });
    const d = r.disposals.find((x) => x.asset === 'AAPLON')!;
    expect(d).toMatchObject({ capitalGainEur: '290', taxFreeGainEur: '0' });
    expect(d.matches[0]!.holding.message.params).toMatchObject({ answered: true });
    expect(r.issues.filter((i) => i.code === 'security-token')).toEqual([]);
  });
});

describe('Anlage KAP', () => {
  it('2025: gains and losses netted in line 19, the losses in line 22', () => {
    const p = prices([usdc('2025-07-01', '0.9'), usdc('2025-08-01', '0.9'), usdc('2025-09-01', '0.86'), usdc('2025-10-01', '0.86')]);
    const r = calculate({
      transactions: [
        deposit,
        tx('2025-06-01', 'Bybit', 'trade', { out: '1700 EUR', in: '2000 USDC' }),
        tx('2025-07-01', 'Bybit', 'trade', { out: '1000 USDC', in: '3 TSLAX' }),
        tx('2025-08-01', 'Bybit', 'trade', { out: '1000 USDC', in: '2 NVDAX' }),
        tx('2025-09-01', 'Bybit', 'trade', { out: '3 TSLAX', in: '1400 USDC' }),
        tx('2025-10-01', 'Bybit', 'trade', { out: '2 NVDAX', in: '800 USDC' }),
      ],
      prices: p,
    });
    const ki = r.years.find((x) => x.year === 2025)!.capitalIncome;
    // TSLAX: 1,204 − 900 = +304; NVDAX: 688 − 900 = −212
    expect(ki.securitySales).toMatchObject({ gainsEur: '304', lossesEur: '212', netEur: '92' });
    expect(ki.formLines.map((l) => [l.line, l.valueEur, l.entryEur])).toEqual([
      ['Zeile 17', '0', '0'],
      ['Zeile 19', '92', '92'],
      ['Zeile 22', '212', '212'],
    ]);
    expect(ki.formLines[1]!.explanation.map((s) => s.message.key)).not.toContain('kap.reformDraft');
  });

  it('2024: the net in line 19 beside the derivative gains, with a warning on the unverified loss line', () => {
    const p = prices([usdc('2024-03-01', '0.92'), usdc('2024-04-01', '0.92')]);
    const r = calculate({
      transactions: [
        tx('2024-02-01', 'Bybit', 'non-taxable-in', { in: '1000 EUR' }),
        tx('2024-02-02', 'Bybit', 'trade', { out: '920 EUR', in: '1000 USDC' }),
        tx('2024-03-01', 'Bybit', 'trade', { out: '1000 USDC', in: '4 SPYX' }),
        tx('2024-04-01', 'Bybit', 'trade', { out: '4 SPYX', in: '900 USDC' }),
      ],
      prices: p,
    });
    const ki = r.years.find((x) => x.year === 2024)!.capitalIncome;
    // 900 × 0.92 = 828 − 920 = −92
    expect(ki.securitySales.netEur).toBe('-92');
    expect(ki.formLines.map((l) => [l.line, l.valueEur])).toEqual([['Zeile 17', '0'], ['Zeile 19', '-92']]);
    expect(ki.formLines[1]!.explanation.map((s) => s.message.key)).toEqual(expect.arrayContaining(['kap.securityNet', 'kap.securityLossesUnverified']));
    expect(ki.lossRemainingEur).toBe('92');
  });
});

describe('planning', () => {
  it('the sale simulator counts a security token as capital income, after a year too', () => {
    const sim = simulateSale({ transactions: [deposit, funded, buy], prices: PRICES }, { asset: 'TSLAX', amount: '1', timestamp: ts('2026-09-01'), priceEur: '400' });
    // 400 − 300 = 100 € capital income
    expect(sim).toMatchObject({ status: 'ok', taxableGainEur: '0', taxFreeGainEur: '0', capitalGainEur: '100' });
  });
});
