import { describe, expect, it } from 'vitest';
import { calculate } from '../engine.js';
import { createFormatter, LANGUAGES, renderExplanation } from '../explain/render.js';
import { prices, ts, tx } from '../../test/helpers.js';
import type { FileBalance, StatedBalance } from '../types.js';

const buy = tx('2024-01-10', 'Kraken', 'trade', { out: '16000 EUR', in: '0.4123 BTC' });
const later = tx('2024-06-01', 'Kraken', 'trade', { out: '4000 EUR', in: '0.1 BTC' });
const p = prices([
  { asset: 'BTC', date: '2024-12-01', eur: '90000' },
  { asset: 'BTC', date: '2024-03-01', eur: '60000' },
]);
const run = (statedBalances: StatedBalance[]) => calculate({ transactions: [buy, later], prices: p, overrides: { statedBalances } });

describe('balance check', () => {
  it('matches within the precision of the entry', () => {
    const r = run([{ wallet: 'Kraken', asset: 'BTC', at: ts('2024-12-01'), amount: '0.512', source: 'entered' }]);
    expect(r.balanceChecks[0]).toMatchObject({ calculated: '0.5123', status: 'match', tolerance: '0.0005' });
    expect(r.issues.filter((i) => i.code === 'balance-mismatch')).toHaveLength(0);
  });

  it('a closed account with coins left means outgoing transactions are missing', () => {
    const r = run([{ wallet: 'Kraken', asset: 'BTC', at: ts('2024-12-01'), amount: '0', source: 'account-closed' }]);
    expect(r.balanceChecks[0]).toMatchObject({ status: 'less', difference: '-0.5123', differenceEur: '46107' });
    const issue = r.issues.find((i) => i.code === 'balance-mismatch')!;
    expect(issue).toMatchObject({ wallet: 'Kraken', asset: 'BTC', amount: '0.5123', timestamp: ts('2024-12-01') });
    expect(issue.impact).toMatchObject({ level: 'may-change', amountEur: '46107' });
  });

  it.each(['0', '0.0', '0.00'])('"%s" typed in means that nothing is left, as with a closed account', (amount) => {
    const less = tx('2024-02-01', 'Kraken', 'withdrawal', { out: '0.1123 BTC' });
    const r = calculate({ transactions: [buy, less], prices: p, overrides: { statedBalances: [{ wallet: 'Kraken', asset: 'BTC', at: ts('2024-03-01'), amount, source: 'entered' }] } });
    expect(r.balanceChecks[0]).toMatchObject({ calculated: '0.3', status: 'less', difference: '-0.3', tolerance: '0.00000001' });
    expect(r.issues.filter((i) => i.code === 'balance-mismatch')).toHaveLength(1);
    const empty = calculate({ transactions: [buy, tx('2024-02-01', 'Kraken', 'withdrawal', { out: '0.4123 BTC' })], prices: p, overrides: { statedBalances: [{ wallet: 'Kraken', asset: 'BTC', at: ts('2024-03-01'), amount, source: 'entered' }] } });
    expect(empty.balanceChecks[0]).toMatchObject({ calculated: '0', status: 'match' });
  });

  it('a higher real balance means incoming transactions are missing', () => {
    const r = run([{ wallet: 'Kraken', asset: 'BTC', at: ts('2024-12-01'), amount: '0.6', source: 'entered' }]);
    expect(r.balanceChecks[0]).toMatchObject({ status: 'more', difference: '0.0877' });
  });

  it('compares with the balance at that moment, not today', () => {
    const r = run([{ wallet: 'Kraken', asset: 'BTC', at: ts('2024-03-01'), amount: '0.4123', source: 'entered' }]);
    expect(r.balanceChecks[0]).toMatchObject({ calculated: '0.4123', status: 'match' });
  });

  it('explains itself in every language', () => {
    const r = run([
      { wallet: 'Kraken', asset: 'BTC', at: ts('2024-12-01'), amount: '0', source: 'account-closed' },
      { wallet: 'Kraken', asset: 'BTC', at: ts('2024-03-01'), amount: '0.4123', source: 'entered' },
    ]);
    const fmt = createFormatter('de-DE');
    for (const lang of LANGUAGES) {
      for (const c of r.balanceChecks) expect(renderExplanation(c.explanation, fmt, lang).join(' ')).not.toMatch(/undefined|NaN/);
      for (const i of r.issues) expect(renderExplanation(i.impact.explanation, fmt, lang).join(' ')).not.toMatch(/undefined|NaN/);
    }
  });
});

describe('balances a file states', () => {
  const file = (date: string, amount: string, more: Partial<FileBalance> = {}): FileBalance => ({ wallet: 'Kraken', asset: 'BTC', at: ts(date), amount, source: 'export', file: 'ledgers.csv', tolerance: '0.00000001', ...more });
  const run = (fileBalances: FileBalance[], statedBalances: StatedBalance[] = []) => calculate({ transactions: [buy, later], prices: p, fileBalances, overrides: { statedBalances } });
  const mismatches = (r: ReturnType<typeof run>) => r.issues.filter((i) => i.code === 'balance-mismatch');

  it('are compared to the satoshi, or as exactly as the file is', () => {
    expect(run([file('2024-12-01', '0.5123')]).balanceChecks[0]).toMatchObject({ source: 'export', file: 'ledgers.csv', status: 'match' });
    expect(run([file('2024-12-01', '0.512')]).balanceChecks[0]).toMatchObject({ status: 'less', difference: '-0.0003' });
    expect(run([file('2024-12-01', '0.512', { tolerance: '0.001' })]).balanceChecks[0]).toMatchObject({ status: 'match', tolerance: '0.001' });
  });

  it('give one issue per coin, however many of them differ, with the day it begins', () => {
    const since = ts('2024-02-01');
    const r = run([file('2024-03-01', '0.5', { since }), file('2024-12-01', '0.6', { since })]);
    expect(r.balanceChecks.map((c) => c.status)).toEqual(['more', 'more']);
    expect(mismatches(r)).toHaveLength(1);
    expect(mismatches(r)[0]).toMatchObject({ timestamp: ts('2024-12-01'), since, amount: '0.0877', wallet: 'Kraken', asset: 'BTC' });
    expect(mismatches(r)[0]!.impact).toMatchObject({ level: 'may-change', amountEur: '7893' });
  });

  it('raise no second issue where the user states a balance for the same moment', () => {
    const stated: StatedBalance = { wallet: 'Kraken', asset: 'BTC', at: ts('2024-12-01'), amount: '0.6', source: 'entered' };
    expect(mismatches(run([file('2024-12-01', '0.6')], [stated]))).toHaveLength(1);
    expect(mismatches(run([file('2024-12-01', '0.6')], [{ ...stated, amount: '0.5123' }]))).toHaveLength(1);
  });

  it('change nothing about the tax', () => {
    const without = run([]);
    const r = run([file('2024-12-01', '0.6')]);
    expect(r.disposals).toEqual(without.disposals);
    expect(r.openLots).toEqual(without.openLots);
  });

  it('explain themselves in every language', () => {
    const r = run([file('2024-03-01', '0.4123'), file('2024-12-01', '0.6', { since: ts('2024-05-01') }), file('2024-11-01', '0.4')]);
    const fmt = createFormatter('de-DE');
    for (const lang of LANGUAGES) {
      const texts = r.balanceChecks.map((c) => renderExplanation(c.explanation, fmt, lang).join(' '));
      for (const text of [...texts, ...r.issues.map((i) => renderExplanation(i.impact.explanation, fmt, lang).join(' '))]) expect(text).not.toMatch(/undefined|NaN/);
      for (const text of texts) expect(text).toContain('ledgers.csv');
      expect(texts[2]).toContain('01.05.2024');
    }
  });
});
