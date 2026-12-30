import { describe, expect, it } from 'vitest';
import { calculate } from '../../src/engine.js';
import { germanTaxEffect } from '../../src/jurisdictions/de/impact.js';
import { Decimal } from '../../src/model/index.js';
import { prices, tx } from '../helpers.js';
import type { EngineResult } from '../../src/types.js';

/**
 * Derivatives (Termingeschäfte, § 20 EStG): the settled results become capital
 * income; the coins they are settled in move through the lot book like any
 * other coins (docs/rules-de.md, "Derivatives").
 */

const usdt = (date: string, eur: string) => ({ asset: 'USDT', date, eur });
const btc = (date: string, eur: string) => ({ asset: 'BTC', date, eur });

const balance = (r: EngineResult, wallet: string, asset: string) =>
  r.openLots.filter((l) => l.wallet === wallet && l.asset === asset).reduce((a, l) => a + Number(l.remainingAmount), 0);
const ledgerBalance = (r: EngineResult, wallet: string, asset: string) =>
  Number([...r.ledger].reverse().find((e) => e.wallet === wallet && e.asset === asset)?.balance ?? 0);

describe('derivative results', () => {
  const buyUsdt = tx('2024-01-02', 'Bybit', 'trade', { out: '1000 EUR', in: '1100 USDT' });
  const profit = tx('2024-03-01', 'Bybit', 'derivative-profit', { in: '200 USDT', fee: '2 USDT' });
  const loss = tx('2024-04-01', 'Bybit', 'derivative-loss', { out: '50 USDT', fee: '1 USDT' });
  const openFee = tx('2024-04-02', 'Bybit', 'derivative-fee', { fee: '0.5 USDT' });
  const p = prices([usdt('2024-03-01', '0.95'), usdt('2024-04-01', '0.92'), usdt('2024-04-02', '0.92')]);
  const r = calculate({ transactions: [buyUsdt, profit, loss, openFee], prices: p });

  it('records each result as capital income with its fees', () => {
    expect(r.capitalIncome.map((c) => [c.kind, c.resultEur, c.feesEur, c.netEur])).toEqual([
      ['derivative-profit', '190', '1.9', '188.1'],
      ['derivative-loss', '-46', '0.92', '-46.92'],
      ['derivative-fee', '0', '0.46', '-0.46'],
    ]);
    const steps = r.capitalIncome[0]!.explanation;
    expect(steps.map((s) => s.rule).filter(Boolean)).toEqual(expect.arrayContaining(['DE.20.DERIVATIVES', 'DE.20.COSTS', 'DE.20.SETTLEMENT', 'DE.VALUATION']));
  });

  it('a payout is a purchase at market value; collateral paid for losses and fees is a disposal (default)', () => {
    const lot = r.openLots.find((l) => l.origin === 'derivative')!;
    // 200 USDT gross − 2 USDT fee arrive; cost = market value of what stays
    expect(lot).toMatchObject({ originalAmount: '198', acquiredDate: '2024-03-01', taxFreeFrom: '2025-03-02' });
    expect(lot.remainingCostEur).toBe('188.1');
    const settlements = r.disposals.filter((d) => d.kind === 'settlement');
    expect(settlements.map((d) => [d.amount, d.proceedsEur])).toEqual([
      ['51', '46.92'],
      ['0.5', '0.46'],
    ]);
    // the collateral was bought at 1000/1100 € per USDT → a small § 23 loss on the USDT itself
    expect(Number(settlements[0]!.gainEur)).toBeCloseTo(46.92 - (51 * 1000) / 1100, 8);
    expect(settlements[0]!.explanation.map((s) => s.rule)).toContain('DE.20.SETTLEMENT');
  });

  it('keeps lots and ledger in step', () => {
    expect(balance(r, 'Bybit', 'USDT')).toBeCloseTo(1100 + 198 - 51 - 0.5, 8);
    expect(ledgerBalance(r, 'Bybit', 'USDT')).toBeCloseTo(balance(r, 'Bybit', 'USDT'), 8);
  });

  it('setting "neutral": collateral leaves without a disposal', () => {
    const n = calculate({ transactions: [buyUsdt, profit, loss, openFee], prices: p, settings: { derivativeLossSettlement: 'neutral' } });
    expect(n.disposals.filter((d) => d.kind === 'settlement')).toEqual([]);
    expect(n.neutralEvents.filter((e) => e.kind === 'derivative-settlement').map((e) => e.amount)).toEqual(['51', '0.5']);
    expect(n.capitalIncome.map((c) => c.netEur)).toEqual(r.capitalIncome.map((c) => c.netEur));
    expect(balance(n, 'Bybit', 'USDT')).toBeCloseTo(balance(r, 'Bybit', 'USDT'), 8);
  });

  it('BTC-margined loss: the BTC given up is a § 23 disposal with its own gain', () => {
    const buy = tx('2024-01-10', 'Deribit', 'trade', { out: '4000 EUR', in: '0.2 BTC' });
    const lossBtc = tx('2024-06-10', 'Deribit', 'derivative-loss', { out: '0.05 BTC' });
    const res = calculate({ transactions: [buy, lossBtc], prices: prices([btc('2024-06-10', '60000')]) });
    expect(res.capitalIncome[0]!.netEur).toBe('-3000');
    const d = res.disposals[0]!;
    expect(d).toMatchObject({ kind: 'settlement', proceedsEur: '3000', costEur: '1000', gainEur: '2000', taxableGainEur: '2000' });
    expect(res.years[0]!.privateSales.netEur).toBe('2000');
    expect(res.years[0]!.capitalIncome.netEur).toBe('-3000');
  });

  it('a loss settled in EUR only touches capital income', () => {
    const deposit = tx('2024-04-01', 'CFD Broker', 'non-taxable-in', { in: '1000 EUR' });
    const res = calculate({ transactions: [deposit, tx('2024-05-01', 'CFD Broker', 'derivative-loss', { out: '300 EUR' })], prices: prices([]) });
    expect(res.disposals).toEqual([]);
    expect(res.capitalIncome[0]!.netEur).toBe('-300');
    expect(res.issues).toEqual([]);
  });

  it('a payout without a price is flagged, never silently valued', () => {
    const res = calculate({ transactions: [tx('2024-05-01', 'Bybit', 'derivative-profit', { in: '10 FOO' })], prices: prices([]) });
    expect(res.issues.map((i) => i.code)).toContain('missing-price');
    expect(res.capitalIncome[0]!.explanation.map((s) => s.message.key)).toContain('valuation.missing');
  });
});

describe('capital income per year (§ 20 EStG)', () => {
  const eurLoss = (date: string, amount: string) => tx(date, 'CFD Broker', 'derivative-loss', { out: `${amount} EUR` });
  const eurProfit = (date: string, amount: string) => tx(date, 'CFD Broker', 'derivative-profit', { in: `${amount} EUR` });

  it('a loss is carried forward and offset before the saver’s allowance (BMF Rz. 118, 119b)', () => {
    const res = calculate({ transactions: [eurLoss('2024-03-01', '1500'), eurProfit('2025-03-01', '3000')], prices: prices([]) });
    const [y24, y25] = res.years.map((y) => y.capitalIncome);
    expect(y24).toMatchObject({ netEur: '-1500', taxableEur: '0', lossRemainingEur: '1500', allowanceUsedEur: '0' });
    expect(y25).toMatchObject({ lossBroughtForwardEur: '1500', lossUsedEur: '1500', allowanceUsedEur: '1000', taxableEur: '500', lossRemainingEur: '0' });
    // 25 % = 125 €, 5.5 % of it = 6.875 €, of which 6.87 € (§ 4 Satz 3 SolzG)
    expect(y25!.estimatedTaxEur).toBe('131.87');
  });

  it('the allowance is 801 € up to 2022 and 1,000 € from 2023', () => {
    const res = calculate({ transactions: [eurProfit('2022-06-01', '900'), eurProfit('2023-06-01', '900')], prices: prices([]) });
    expect(res.years.map((y) => [y.year, y.capitalIncome.allowanceUsedEur, y.capitalIncome.taxableEur])).toEqual([
      [2022, '801', '99'],
      [2023, '900', '0'],
    ]);
  });

  it('other capital income entered by the user shares the loss offset and the allowance', () => {
    const res = calculate({
      transactions: [eurLoss('2024-03-01', '400')],
      prices: prices([]),
      taxInputs: { years: { 2024: { otherCapitalIncomeEur: '2000' } } },
    });
    expect(res.years[0]!.capitalIncome).toMatchObject({ netEur: '-400', otherNetEur: '2000', totalNetEur: '1600', allowanceUsedEur: '1000', taxableEur: '600' });
  });

  it('a loss entered there says what it is taken for: one on shares counts only against gains on shares (§ 20 Abs. 6 S. 4 EStG)', () => {
    const year = (otherCapitalIncomeEur: string) => calculate({ transactions: [eurProfit('2024-03-01', '3000')], prices: prices([]), taxInputs: { years: { 2024: { otherCapitalIncomeEur } } } }).years[0]!.capitalIncome;
    const assumed = (eur: string) => year(eur).explanation.filter((s) => s.kind === 'assumption').map((s) => s.message.key);
    expect(year('-500')).toMatchObject({ totalNetEur: '2500', taxableEur: '1500' });
    expect(assumed('-500')).toContain('capital.otherLoss');
    expect(assumed('500')).not.toContain('capital.otherLoss');
  });

  it('§ 20 results stay out of the § 23 private sales and their exemption limit', () => {
    const res = calculate({ transactions: [eurProfit('2024-03-01', '5000')], prices: prices([]) });
    expect(res.years[0]!.privateSales.totalNetEur).toBe('0');
    expect(res.years[0]!.formLines).toEqual([]);
  });

  it('Anlage KAP 2024: gains in lines 19 and 21, losses only in line 24 (per result after its fees)', () => {
    const res = calculate({
      transactions: [
        tx('2024-03-01', 'CFD Broker', 'derivative-profit', { in: '500 EUR', fee: '5 EUR' }),
        eurLoss('2024-04-01', '200'),
        tx('2024-04-02', 'CFD Broker', 'derivative-fee', { fee: '3 EUR' }),
      ],
      prices: prices([]),
    });
    expect(res.years[0]!.capitalIncome.formLines.map((l) => [l.line, l.valueEur])).toEqual([
      ['Zeile 17', '0'],
      ['Zeile 19', '495'],
      ['Zeile 21', '495'],
      ['Zeile 24', '203'],
    ]);
  });

  it('Anlage KAP 2025: net result in line 19, the losses in it in line 22', () => {
    const res = calculate({ transactions: [eurProfit('2025-03-01', '500'), eurLoss('2025-04-01', '800')], prices: prices([]) });
    const lines = res.years[0]!.capitalIncome.formLines;
    expect(lines.map((l) => [l.line, l.valueEur])).toEqual([
      ['Zeile 17', '0'],
      ['Zeile 19', '-300'],
      ['Zeile 22', '800'],
    ]);
    expect(lines[1]!.explanation.map((s) => s.message.key)).toContain('kap.favourableTest');
  });

  describe('the allowance banks used for income that is not declared (§ 20 Abs. 9, § 44a EStG; Anlage KAP, Kz 218)', () => {
    const futures = (year: number, used?: string) =>
      calculate({ transactions: [eurProfit(`${year}-03-01`, '3000')], prices: prices([]), ...(used === undefined ? {} : { taxInputs: { years: { [year]: { allowanceUsedElsewhereEur: used } } } }) }).years[0]!.capitalIncome;

    it('only the rest of the allowance is deducted, and the form has the amount', () => {
      const income = futures(2025, '600.40');
      // 3,000 − (1,000 − 600.40) = 2,600.40; 25 % + 5.5 % of it = 685.85
      expect(income).toMatchObject({ allowanceEur: '1000', allowanceUsedElsewhereEur: '600.4', allowanceUsedEur: '399.6', taxableEur: '2600.4', estimatedTaxEur: '685.85' });
      expect(income.explanation.map((s) => s.message.key)).toContain('capital.allowanceElsewhere');
      const [line] = income.formLines;
      expect([line!.line, line!.valueEur, line!.entryEur]).toEqual(['Zeile 17', '600.4', '600']);
      expect(line!.explanation.map((s) => s.message.key)).toEqual(['kap.allowanceLine', 'kap.allowanceEntered']);
    });

    it('line 14 from 2026 on; more than the whole allowance counts as all of it', () => {
      expect(futures(2026, '600').formLines[0]!.line).toBe('Zeile 14');
      expect(futures(2025, '1500')).toMatchObject({ allowanceUsedElsewhereEur: '1000', allowanceUsedEur: '0', taxableEur: '3000' });
    });

    it('nothing said: a 0 to enter, named as an assumption; a 0 entered is a fact', () => {
      const keys = (used?: string) => futures(2025, used).formLines[0]!.explanation.map((s) => [s.kind, s.message.key]);
      expect(keys()).toEqual([['fact', 'kap.allowanceLine'], ['assumption', 'kap.allowanceAssumed']]);
      expect(keys('0')).toEqual([['fact', 'kap.allowanceLine'], ['fact', 'kap.allowanceEntered']]);
      expect(futures(2025, '0').explanation.map((s) => s.message.key)).not.toContain('capital.allowanceElsewhere');
    });

    it('what an open question may change is measured against the rest of the allowance', () => {
      const year = calculate({ transactions: [eurProfit('2025-03-01', '300')], prices: prices([]), taxInputs: { years: { 2025: { allowanceUsedElsewhereEur: '1000' } } } }).years[0]!;
      const effect = germanTaxEffect(2025, year, 'capital-income', new Decimal(200));
      expect([effect.changes, effect.taxableBefore.toString(), effect.taxableAfter.toString()]).toEqual([true, '300', '500']);
    });
  });

  it('notes the repealed loss cap for 2021–2023 losses', () => {
    const res = calculate({ transactions: [eurLoss('2022-03-01', '25000')], prices: prices([]) });
    expect(res.years[0]!.capitalIncome.explanation.map((s) => s.message.key)).toContain('capital.lossCapRepealed');
    expect(res.years[0]!.capitalIncome.lossRemainingEur).toBe('25000');
  });
});
