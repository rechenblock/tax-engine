import { describe, expect, it } from 'vitest';
import { run } from './run.js';
import { ENGINE_VERSION } from '../version.js';

const TABLE = 'time,wallet,type,in_amount,in_asset,out_amount,out_asset,id\n2024-01-10,A,buy,1,ETH,2200,EUR,buy\n2024-03-01,A,staking,0.1,ETH,,,reward\n2025-02-03,A,sell,3400,EUR,1,ETH,sell\n';
const FILES: Record<string, string> = {
  'my.csv': TABLE,
  'bad.csv': 'time,wallet,type,in_amount,in_asset,out_amount,out_asset\n2024-01-10,A,buy,1,ETH,,\n',
  'prices.csv': 'asset,at,eur\nETH,2024-03-01,3000\n',
  'bad-prices.csv': 'asset,at,eur\nETH,1.3.2024,3000\n',
  'prices.json': '{ "ETH": { "2024-03-01": "3000" } }',
  'input.json': '{ "taxInputs": { "years": { "2024": { "servicesCostsEur": "100" } } } }',
  'broken.json': '{',
  'case/case.json': JSON.stringify({ title: 'A case', about: '', rules: [], prices: { ETH: { '2024-03-01': '3000' } }, expect: { years: { 2025: { taxFreeGainEur: '1200' } } } }),
  'case/transactions.csv': TABLE,
  'wrong/case.json': JSON.stringify({ title: 'Wrong', about: '', rules: [], expect: { years: { 2025: { taxFreeGainEur: '1' } } } }),
  'wrong/transactions.csv': TABLE,
};
const cli = (...args: string[]) =>
  run(args, {
    read(path) {
      if (FILES[path] === undefined) throw new Error(`no such file "${path}"`);
      return FILES[path];
    },
  });

describe('the command line', () => {
  it('says its version', () => {
    expect(cli('--version')).toMatchObject({ code: 0, out: `${ENGINE_VERSION}\n` });
  });

  it('helps when asked, and when nothing is said', () => {
    expect(cli('--help')).toEqual(cli());
    expect(cli().out).toContain('rechenblock.de');
  });

  it('calculates and explains a table with a price list as CSV or JSON', () => {
    const { code, out, err } = cli('my.csv', '--prices', 'prices.csv');
    expect([code, err]).toEqual([0, '']);
    expect(out).toContain('## Tax year 2025');
    expect(out).toContain('from prices.csv (2024-03-01)');
    expect(cli('my.csv', '--prices', 'prices.json').out).toContain('€300.00');
  });

  it('says how to get the prices that are missing', () => {
    expect(cli('my.csv').err).toBe('1 transaction without a price, counted as 0 €: "tax-engine prices my.csv" writes the list to fill in');
    expect(cli('prices', 'my.csv').out).toBe('asset,at,eur\nETH,2024-03-01,\n');
  });

  it('one year, short, in another language; everything as JSON', () => {
    const { out } = cli('my.csv', '--prices', 'prices.csv', '--year', '2024', '--short', '--lang', 'de');
    expect(out).toMatch(/^## Steuerjahr 2024\n/);
    expect(out).not.toContain('2025');
    const result = JSON.parse(cli('my.csv', '--prices', 'prices.csv', '--json', '--input', 'input.json').out);
    expect(result.years[0].otherIncome.netEur).toBe('200');
  });

  it('disguises a table, with a factor nobody is told', () => {
    expect(cli('disguise', 'my.csv', '--factor', '0.5').out).toBe(
      'time,wallet,type,in_amount,in_asset,out_amount,out_asset,id\n2024-01-10T05:00:00Z,Wallet A,trade,0.5,ETH,1100,EUR,row-1\n2024-03-01T05:00:00Z,Wallet A,staking,0.05,ETH,,,row-2\n2025-02-03T05:00:00Z,Wallet A,trade,1700,EUR,0.5,ETH,row-3\n',
    );
    expect(cli('disguise', 'my.csv').err).toContain('needs --factor');
    expect(cli('disguise', 'my.csv', '--factor', '0').err).toContain('needs --factor');
  });

  it('runs a case: 0 when it agrees, 1 and the difference when not', () => {
    expect(cli('case', 'case/')).toEqual({ code: 0, out: 'agrees  A case\n', err: '' });
    const wrong = cli('case', 'wrong');
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('years.2025.taxFreeGainEur: expected "1", got "1200"');
  });

  it('lists the rules and tells one with its basis; lists the types', () => {
    expect(cli('rules').out).toContain('DE.23.HOLDING_PERIOD  One-year holding period\n');
    expect(cli('rules', 'DE.LOST', '--lang', 'de').out).toMatch(/^DE\.LOST {2}.+\[disputed\]\n[\s\S]+gesetze-im-internet/);
    expect(cli('types').out).toContain('staking            in    Reward for staking');
  });

  it.each([
    [['none.csv'], 'cannot read none.csv'],
    [['my.csv', '--year', '2019'], '--year 2019: the file has 2024, 2025'],
    [['my.csv', '--lang', 'fr'], '--lang fr: one of en, de, ru, tr'],
    [['my.csv', '--nonsense'], "Unknown option '--nonsense'"],
    [['my.csv', '--input', 'broken.json'], 'broken.json is no JSON'],
    [['my.csv', '--prices', 'bad-prices.csv'], 'bad-prices.csv:2:'],
    [['rules', 'DE.NONE'], 'no rule DE.NONE'],
    [['prices'], 'no file given'],
    [['case'], 'no folder given'],
  ])('%j is a mistake said in one line', (args, message) => {
    const { code, out, err } = cli(...args);
    expect([code, out]).toEqual([2, '']);
    expect(err).toContain(message);
  });

  it('rows it cannot read stop it, with file and line', () => {
    expect(cli('bad.csv')).toEqual({ code: 1, out: '', err: 'bad.csv:2: the type "buy" does not fit the amounts: it needs both sides' });
  });
});
