import type { Transaction } from '../model/index.js';

/**
 * Transactions read from a blockchain name it in `source.importer`: "base-address", "bitcoin-xpub". Two of them on
 * different blockchains may be the two ends of a bridge. The engine needs no more of a blockchain than its name.
 */
const NAMES: Readonly<Record<string, string>> = {
  bitcoin: 'Bitcoin',
  litecoin: 'Litecoin',
  dogecoin: 'Dogecoin',
  bitcoincash: 'Bitcoin Cash',
  zcash: 'Zcash',
  kaspa: 'Kaspa',
  ethereum: 'Ethereum',
  arbitrum: 'Arbitrum One',
  base: 'Base',
  optimism: 'OP Mainnet',
  polygon: 'Polygon PoS',
  bnbchain: 'BNB Smart Chain',
  avalanche: 'Avalanche C-Chain',
  zksync: 'zkSync Era',
  linea: 'Linea',
  sonic: 'Sonic',
  celo: 'Celo',
  unichain: 'Unichain',
  worldchain: 'World Chain',
  ink: 'Ink',
  soneium: 'Soneium',
  lisk: 'Lisk',
  robinhoodchain: 'Robinhood Chain',
  hyperliquid: 'Hyperliquid',
  solana: 'Solana',
  xrp: 'XRP Ledger',
  cardano: 'Cardano',
  sui: 'Sui',
  tron: 'Tron',
  ton: 'TON',
  tezos: 'Tezos',
  near: 'NEAR',
  aptos: 'Aptos',
  hedera: 'Hedera',
  algorand: 'Algorand',
};

/** The blockchain a transaction was read from; undefined for a file, an exchange or an entry by hand. */
export const chainOf = (tx: Pick<Transaction, 'source'>): string | undefined => /^([a-z0-9]+)-(?:address|xpub)$/.exec(tx.source.importer)?.[1];

/** What the blockchain is called; one the list does not know keeps its id. */
export const chainName = (id: string): string => NAMES[id] ?? id;
