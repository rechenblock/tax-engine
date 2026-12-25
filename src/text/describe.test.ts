import { describe, expect, it } from 'vitest';
import { runCase } from '../cases/index.js';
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

  it.each(LANGUAGES)('in %s: euros and dates in the writing of that language', (language) => {
    const text = describeResult(result, { language });
    expect(text).toContain(language === 'en' ? '2024-06-03 · 1.5 ETH' : '03.06.2024 · 1,5 ETH');
  });
});
