import { DEFAULT_SETTINGS, type EngineSettings } from '@rechenblock/tax-engine';

/** The settings that are a view of the law, with their values, the default first: docs/settings.md. */

type Choice = string | boolean;
type LawSetting = Exclude<keyof EngineSettings, 'jurisdiction' | 'transferMatchWindowMs' | 'transferMinReceivedRatio' | 'residentSince' | 'securityTokens'>;

export const LAW_SETTINGS: { [K in LawSetting]: { rule: string; en: string; de: string; values: Record<string, [en: string, de: string]> } } = {
  costBasisScope: {
    rule: 'DE.23.FIFO_PER_WALLET',
    en: 'Queues of purchases',
    de: 'Reihenfolge der Käufe',
    values: { 'per-wallet': ['one per wallet', 'je Wallet'], universal: ['one for all wallets', 'über alle Wallets'] },
  },
  cryptoFeeTreatment: {
    rule: 'DE.NETWORK_FEE',
    en: 'Fees paid in coins',
    de: 'In Coins bezahlte Gebühren',
    values: { disposal: ['a sale of those coins', 'Verkauf dieser Coins'], neutral: ['no sale', 'kein Verkauf'] },
  },
  swapFees: {
    rule: 'DE.23.SWAP_FEES',
    en: 'Fee of a swap',
    de: 'Gebühr eines Tauschs',
    values: { 'selling-cost': ['cost of the coin given', 'Kosten des Verkaufs'], 'acquisition-cost': ['cost of the coin received', 'Kosten des Kaufs'] },
  },
  trackForeignFiat: {
    rule: 'DE.FOREIGN_CURRENCY',
    en: 'Dollars and other currencies',
    de: 'Dollar und andere Währungen',
    values: { true: ['assets with gains of their own', 'mit eigenen Gewinnen'], false: ['like euros', 'wie Euro'] },
  },
  airdropSaleTaxable: {
    rule: 'DE.AIRDROP',
    en: 'Airdropped coins sold within a year',
    de: 'Airdrops, binnen eines Jahres verkauft',
    values: { true: ['taxable', 'steuerpflichtig'], false: ['not taxable', 'nicht steuerbar'] },
  },
  derivativeLossSettlement: {
    rule: 'DE.20.SETTLEMENT',
    en: 'Coins given up for a derivative loss',
    de: 'Für einen Derivateverlust abgegebene Coins',
    values: { disposal: ['a sale of those coins', 'Verkauf dieser Coins'], neutral: ['no sale', 'kein Verkauf'] },
  },
  cryptoLoans: {
    rule: 'DE.LOAN',
    en: 'Borrowed coins',
    de: 'Geliehene Coins',
    values: { loan: ['a loan', 'ein Darlehen'], 'market-value': ['a purchase and a sale', 'Kauf und Verkauf'] },
  },
  receiptTokens: {
    rule: 'DE.RECEIPT_TOKEN',
    en: 'Receipt and wrapped tokens',
    de: 'Quittungs- und Wrapped-Token',
    values: { neutral: ['stand for the coins', 'stehen für die Coins'], swap: ['a swap', 'ein Tausch'] },
  },
  liquidityPools: {
    rule: 'DE.LIQUIDITY_POOL',
    en: 'Liquidity pools',
    de: 'Liquiditätspools',
    values: { neutral: ['no swap', 'kein Tausch'], swap: ['a swap', 'ein Tausch'] },
  },
  lostCoins: {
    rule: 'DE.LOST',
    en: 'Lost or stolen coins',
    de: 'Verlorene oder gestohlene Coins',
    values: { neutral: ['no loss for the tax', 'steuerlich kein Verlust'], loss: ['a loss', 'ein Verlust'] },
  },
  forcedLiquidation: {
    rule: 'DE.23.LIQUIDATION',
    en: 'Collateral sold by the platform',
    de: 'Von der Plattform verkaufte Sicherheiten',
    values: { disposal: ['a sale', 'ein Verkauf'], neutral: ['no sale', 'kein Verkauf'] },
  },
  predictionMarkets: {
    rule: 'DE.PREDICTION',
    en: 'Prediction markets',
    de: 'Prognosemärkte',
    values: { 'private-sale': ['private sales', 'private Veräußerungen'], derivative: ['capital income', 'Kapitalerträge'], bet: ['bets, not taxed', 'Wetten, nicht steuerbar'] },
  },
  cryptoReform2027: {
    rule: 'DE.REFORM_2027',
    en: 'Planned reform from 2027',
    de: 'Geplante Reform ab 2027',
    values: { off: ['the law as it is', 'geltendes Recht'], draft: ['the draft, not enacted', 'der Entwurf, kein Gesetz'] },
  },
};

export const LAW_SETTING_NAMES = Object.keys(LAW_SETTINGS) as LawSetting[];

export const chosen = (settings: Partial<EngineSettings>, name: LawSetting): string => String(settings[name] ?? DEFAULT_SETTINGS[name]);

/** The settings with one changed; a default is left out, so that a case names only what is special. */
export function withSetting(settings: Partial<EngineSettings>, name: LawSetting, value: string): Partial<EngineSettings> {
  const { [name]: _, ...others } = settings;
  const typed: Choice = typeof DEFAULT_SETTINGS[name] === 'boolean' ? value === 'true' : value;
  return typed === DEFAULT_SETTINGS[name] ? others : { ...others, [name]: typed };
}
