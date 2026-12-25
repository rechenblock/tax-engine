import { describe, expect, it } from 'vitest';
import { knownTokenisedSecurity } from './securities.js';

describe('securities known by name', () => {
  it('knows xStocks by the ticker and "x", in any case', () => {
    expect(knownTokenisedSecurity('TSLAX')).toEqual({ issuer: 'xStocks', kind: 'certificate', underlying: 'TSLA' });
    expect(knownTokenisedSecurity('TSLAx')).toEqual(knownTokenisedSecurity('TSLAX'));
    expect(knownTokenisedSecurity('BRK.BX')?.underlying).toBe('BRK.B');
  });

  it('takes no coin for one: the tickers coins share are left out', () => {
    for (const coin of ['MAX', 'HDX', 'WMTX', 'GMEX', 'AVAX', 'IMX', 'SNX', 'ETHX', 'TSLA', 'BTC']) expect(knownTokenisedSecurity(coin)).toBeUndefined();
  });
});
