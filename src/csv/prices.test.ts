import { describe, expect, it } from 'vitest';
import { collectPriceRequests } from '../price-requests.js';
import { readPrices, readTransactions, writePriceRequests } from './index.js';

describe('the price list', () => {
  it('reads a day and a moment; a row without a price is still to be filled in', () => {
    expect(readPrices('asset,at,eur\nbtc,2024-03-01,57000\nBTC,2024-03-01T12:00:00Z,57100.5\nETH,2024-03-01,\n')).toEqual({
      prices: { BTC: { '2024-03-01': '57000', '2024-03-01T12:00:00Z': '57100.5' } },
      problems: [],
    });
  });

  it('names what it cannot read', () => {
    const { problems } = readPrices('asset,at,eur\nBTC,01.03.2024,1\nBTC,2024-03-01,"1,5"\n,2024-03-01,1\n');
    expect(problems.map((p) => [p.line, p.message.slice(0, 20)])).toEqual([[2, '"01.03.2024" is neit'], [3, '"1,5" is no price in'], [4, 'no coin']]);
    expect(readPrices('coin,price\n').problems[0]!.message).toBe('the header lacks asset, at, eur');
  });

  it('refuses a day that is in no calendar, and two prices for one time', () => {
    const { prices, problems } = readPrices(
      ['asset,at,eur', 'ETH,2025-02-29,5', 'ETH,2025-02-30T10:00:00Z,6', 'ETH,2024-02-29,7', 'ETH,2024-02-29,8', 'eth,2024-02-29,7.0', 'ETH,2024-03-01T10:00:00Z,9', 'ETH,2024-03-01T10:00:00.000Z,10'].join('\n'),
    );
    expect(problems).toEqual([
      { line: 2, message: '"2025-02-29" is neither a day (2024-01-15) nor a moment (2024-01-15T09:30:00Z)' },
      { line: 3, message: '"2025-02-30T10:00:00Z" is neither a day (2024-01-15) nor a moment (2024-01-15T09:30:00Z)' },
      { line: 5, message: 'ETH has another price at 2024-02-29 already: 7' },
      { line: 8, message: 'ETH has another price at 2024-03-01T10:00:00.000Z already: 9' },
    ]);
    expect(prices).toEqual({ ETH: { '2024-02-29': '7', '2024-03-01T10:00:00Z': '9' } });
  });

  it('refuses the damage a table can have, too', () => {
    expect(readPrices('asset,at,eur\nETH,2024-03-01,"5\nBTC,2024-03-01,6\n').problems).toEqual([{ line: 2, message: 'a quote (") is opened here and never closed: nothing after it can be read' }]);
    expect(readPrices('asset,at,eur,eur\nETH,2024-03-01,5,6\n').problems).toEqual([{ line: 1, message: 'the column "eur" is there twice' }]);
    expect(readPrices('asset,at,eur\nETH,2024-03-01,5,6\n').problems).toEqual([{ line: 2, message: '"6" stands beyond the last column of the header' }]);
  });

  it('asks once per coin and German day for what a calculation needs', () => {
    const { transactions } = readTransactions(
      ['time,wallet,type,in_amount,in_asset,out_amount,out_asset', '2024-03-01 10:00,A,staking,1,ETH,,', '2024-03-01 20:00,A,staking,1,ETH,,', '2024-03-01T23:30:00Z,A,staking,1,ETH,,', '2024-03-05,A,buy,1,BTC,40000,EUR'].join('\n'),
    );
    expect(writePriceRequests(collectPriceRequests({ transactions }))).toBe('asset,at,eur\nETH,2024-03-01,\nETH,2024-03-02,\n');
  });
});
