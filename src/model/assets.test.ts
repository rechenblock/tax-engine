import { describe, expect, it } from 'vitest';
import { isPriceable } from './assets.js';

describe('isPriceable', () => {
  it('takes tickers, also with a network or contract part', () => {
    for (const asset of ['BTC', 'USDC.e', 'ETH-f6a572', 'BTC.b', '1INCH']) expect(isPriceable(asset)).toBe(true);
  });

  it('refuses names no price source uses: spam, symbols with other characters, NFTs', () => {
    for (const asset of ['U S D T', 'USD₮0', '0x1234ab…', 'claim-at-www.example-airdrop.com', '$MAGA', 'PUNK #42', 'GENERIC-NFT-7', '']) {
      expect(isPriceable(asset)).toBe(false);
    }
  });
});
