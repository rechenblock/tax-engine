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

  it('asks once per coin and German day for what a calculation needs', () => {
    const { transactions } = readTransactions(
      ['time,wallet,type,in_amount,in_asset,out_amount,out_asset', '2024-03-01 10:00,A,staking,1,ETH,,', '2024-03-01 20:00,A,staking,1,ETH,,', '2024-03-01T23:30:00Z,A,staking,1,ETH,,', '2024-03-05,A,buy,1,BTC,40000,EUR'].join('\n'),
    );
    expect(writePriceRequests(collectPriceRequests({ transactions }))).toBe('asset,at,eur\nETH,2024-03-01,\nETH,2024-03-02,\n');
  });
});
