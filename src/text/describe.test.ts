import { describe, expect, it } from 'vitest';
import { runCase, type TaxCase } from '../cases/index.js';
import { LANGUAGES } from '../explain/languages.js';
import { describeResult } from './describe.js';

const CSV = [
  'time,wallet,type,in_amount,in_asset,out_amount,out_asset,id',
  '2023-01-10,A,buy,1,ETH,1500,EUR,buy',
  '2023-05-02,A,derivative-loss,,,100,EUR,loss',
  '2024-03-01,A,airdrop,100,XYZ,,,drop',
  '2024-03-02,A,staking,1,ETH,,,reward',
  '2024-06-03,A,sell,3400,EUR,1.5,ETH,sell',
].join('\n');
const { result } = runCase({ title: '', about: '', rules: [], prices: { ETH: { '2024-03-02': '3000' }, XYZ: { '2024-03-01': '1' } }, expect: {} }, CSV).runs[0]!;

describe('a result as Markdown', () => {
  it('names every year, every record and every open point with its rules', () => {
    const text = describeResult(result);
    expect(text).toMatch(/^## Tax year 2023\n/);
    for (const part of ['## Tax year 2024', '### Private sales', '### Other income', '### Lines of the tax return', '(`sell`)', '(`reward`)', '(`loss`)', '`DE.23.HOLDING_PERIOD`', '**airdrop-question** (info, `drop`)', 'not tax advice']) expect(text).toContain(part);
    expect(text).not.toMatch(/undefined|NaN|\[object/);
  });

  it('one year, only its totals', () => {
    const text = describeResult(result, { year: 2024, details: false });
    expect(text).toContain('## Tax year 2024');
    expect(text).not.toContain('Tax year 2023');
    expect(text).not.toContain('(`sell`)');
  });

  it('leaves out advice unless asked for it', () => {
    const count = (advice: boolean) => describeResult(result, { advice }).split('\n').length;
    expect(count(true)).toBeGreaterThan(count(false));
  });

  const HEAD = 'time,wallet,type,in_amount,in_asset,out_amount,out_asset,id\n';
  const described = (rows: string, options: Parameters<typeof describeResult>[1] = {}, more: Partial<TaxCase> = {}) =>
    describeResult(runCase({ title: '', about: '', rules: [], expect: {}, ...more }, HEAD + rows).runs[0]!.result, options);

  it('one year names the open points of earlier years its figures rest on, and no others', () => {
    // the reward of 2024 has no price, so the coins sold in 2025 cost 0 € and all 2,000 € are gain
    const rows = '2024-12-10,W,staking,1,BTC,,,reward\n2024-12-11,W,staking,1,XYZ,,,other\n2025-01-20,W,sell,2000,EUR,1,BTC,sale';
    const text = described(rows, { year: 2025 });
    expect(text).toContain('**missing-price** (error, `reward`)');
    expect(text).not.toContain('`other`');
  });

  it('a line whose amount or whose entry is not 0 is one to fill in: rounded, the two are not zero together', () => {
    const lines = (rows: string) => described(rows, { details: false }).split('\n').filter((line) => line.includes('Anlage SO'));
    // a fee of 0.001 € is entered as 1 €: without the line, the entries do not add up
    const fee = lines('2025-01-10,W,buy,1,ETH,100,EUR,b\n2025-02-10,W,sell,1100,EUR,1,ETH,s').length;
    const withFee = describeResult(runCase({ title: '', about: '', rules: [], expect: {} }, `${HEAD.trim()},fee_amount,fee_asset\n2025-01-10,W,buy,1,ETH,100,EUR,b,,\n2025-02-10,W,sell,1100,EUR,1,ETH,s,0.001,EUR`).runs[0]!.result, { details: false });
    expect(withFee.split('\n').filter((line) => line.includes('Anlage SO'))).toHaveLength(fee + 1);
    // sold for what it cost: a gain of 0 €, in the form 100 € − 101 €
    expect(lines('2025-01-10,W,buy,1,ETH,100.10,EUR,b\n2025-02-10,W,sell,100.10,EUR,1,ETH,s').join('\n')).toContain('Gewinn / Verlust – -€1.00');
    expect(lines('2025-01-10,W,buy,1,ETH,100,EUR,b\n2025-02-10,W,sell,100,EUR,1,ETH,s').join('\n')).not.toContain('Gewinn / Verlust');
  });

  it('says that a form is not out yet, once', () => {
    const text = described('2027-01-10,W,buy,1,ETH,1000,EUR,b\n2027-02-10,W,sell,3000,EUR,1,ETH,s', { details: false });
    expect(text).toContain('### Lines of the tax return');
    expect(text.split('The 2027 form is not verified yet')).toHaveLength(2);
    expect(described('2026-01-10,W,buy,1,ETH,1000,EUR,b\n2026-02-10,W,sell,3000,EUR,1,ETH,s')).not.toContain('not verified yet');
  });

  it('the allowance banks used is a line also with 0, and says that this is assumed', () => {
    const profit = '2025-03-10,W,derivative-profit,3000,EUR,,,p';
    const text = described(profit, { details: false });
    expect(text).toMatch(/Anlage KAP, Zeile 17: .* – €0\.00/);
    expect(text).toContain('Nothing is entered here, so 0 is assumed.');
    expect(described(profit, { details: false }, { taxInputs: { years: { 2025: { allowanceUsedElsewhereEur: '0' } } } })).not.toContain('0 is assumed');
  });

  it('costs of all services put in one line are named as such', () => {
    const text = described('2026-03-10,W,staking,500,EUR,,,s', { details: false }, { taxInputs: { years: { 2026: { otherServicesIncomeEur: '700', servicesCostsEur: '100' } } } });
    expect(text).toContain('You entered one amount for the costs of all services.');
  });

  it('no year is only a heading: wages in coins, and what was before the move to Germany', () => {
    const wages = described('2025-01-10,W,salary,1,ETH,,,pay', { details: false }, { prices: { ETH: { '2025-01-10': '7000' } } });
    expect(wages).toContain('### Pay in coins (declared elsewhere)');
    expect(wages).toContain('wages €7,000.00');
    const before = described('2024-01-10,W,buy,1,ETH,1000,EUR,b\n2024-02-10,W,sell,3000,EUR,1,ETH,s', { details: false }, { settings: { residentSince: '2024-06-01' } });
    expect(before).toContain('### Before the move to Germany');
    expect(before).toContain('€2,000.00');
  });

  it.each(LANGUAGES)('in %s: euros and dates in the writing of that language', (language) => {
    const text = describeResult(result, { language });
    expect(text).toContain(language === 'en' ? '2024-06-03 · 1.5 ETH' : '03.06.2024 · 1,5 ETH');
  });
});
