import { describe, expect, it } from 'vitest';
import { compatibleLabels, homeWallet, protocolWallet, similarityKey, type Transaction } from './transaction.js';

const tx = (patch: Partial<Transaction> = {}, rawLabel = 'FREE_RECEIPT'): Transaction => ({
  id: 'a',
  timestamp: Date.UTC(2025, 0, 6),
  wallet: 'Trade Republic',
  label: 'deposit',
  incoming: { asset: 'ETH', amount: '0.0021' },
  source: { importer: 'trade-republic-csv', fileName: 'tr.csv', line: 2, rawLabel },
  ...patch,
});

describe('similarityKey', () => {
  it('ignores amount, date, id and fee amount', () => {
    const other = tx({ id: 'b', timestamp: Date.UTC(2025, 5, 2), incoming: { asset: 'ETH', amount: '1.5' }, fee: { asset: 'EUR', amount: '1' } });
    expect(similarityKey(other)).toBe(similarityKey(tx()));
  });

  it('separates wallets, assets, imported labels, types in the file and formats', () => {
    const base = similarityKey(tx());
    expect(similarityKey(tx({ wallet: 'Ledger' }))).not.toBe(base);
    expect(similarityKey(tx({ incoming: { asset: 'SOL', amount: '1' } }))).not.toBe(base);
    expect(similarityKey(tx({ label: 'staking' }))).not.toBe(base);
    expect(similarityKey(tx({}, 'DELIVERY'))).not.toBe(base);
    expect(similarityKey(tx({ source: { importer: 'bison-csv', fileName: 'b.csv', line: 2, rawLabel: 'FREE_RECEIPT' } }))).not.toBe(base);
    expect(similarityKey(tx({ incoming: undefined, outgoing: { asset: 'ETH', amount: '1' } }))).not.toBe(base);
  });

  it('keeps similar transactions compatible with the same labels', () => {
    expect(compatibleLabels(tx({ id: 'b', fee: { asset: 'EUR', amount: '1' } }))).toEqual(compatibleLabels(tx()));
  });
});

describe('compatibleLabels', () => {
  it('offers a liquidation wherever coins left, also when the file does not say what they brought', () => {
    const eth = { asset: 'ETH', amount: '1' };
    const usdt = { asset: 'USDT', amount: '1900' };
    expect(compatibleLabels(tx({ incoming: usdt, outgoing: eth }))).toContain('liquidation');
    expect(compatibleLabels(tx({ incoming: undefined, outgoing: eth }))).toContain('liquidation');
    expect(compatibleLabels(tx({ incoming: usdt }))).not.toContain('liquidation');
  });
});

describe('the place of coins in a protocol', () => {
  it('is named after the wallet and the protocol, an address in short', () => {
    expect(protocolWallet('MM')).toBe('MM · DeFi');
    expect(protocolWallet('MM', 'Aave')).toBe('MM · DeFi: Aave');
    expect(protocolWallet('MM', '0x3434343434343434343434343434343434343434')).toBe('MM · DeFi: 0x3434…3434');
    expect(protocolWallet('MM', undefined, 2)).toBe('MM · DeFi (2)');
  });

  it('leads back to the wallet', () => {
    for (const place of [protocolWallet('MM'), protocolWallet('MM', 'Aave'), protocolWallet('MM', 'Aave', 2), protocolWallet('MM', undefined, 2), 'MM']) expect(homeWallet(place)).toBe('MM');
    expect(homeWallet(protocolWallet('MM · DeFi', 'Aave'))).toBe('MM · DeFi');
    expect(homeWallet('MM · DeFi stuff')).toBe('MM · DeFi stuff');
    expect(homeWallet(protocolWallet('MM · DeFi stuff', 'Aave'))).toBe('MM · DeFi stuff');
  });
});
