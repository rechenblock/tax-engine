import type { AdvisedWay, WayId } from '../compare/types.js';
import { Decimal, isFiat, type AssetAmount, type LocalDate, type TxLabel } from '../model/index.js';
import type { ConfirmedAssumption, IncomeCategory, TaxPot } from '../types.js';

/**
 * English message catalog for explanation steps.
 *
 * Each entry is a function of typed params, so the engine cannot produce a
 * step with missing or misspelled params. Values stay raw (decimal strings,
 * ISO dates, asset amounts) until rendered here with a locale formatter.
 *
 * To add a language: create another object of type `typeof en` — the compiler
 * then enforces that every key is translated.
 */

export interface Formatter {
  /** "1234.5" → "1,234.50 €" */
  eur(value: string): string;
  /** { asset: "BTC", amount: "0.5" } → "0.5 BTC" */
  amount(value: AssetAmount): string;
  /** Unit price with enough precision for cheap coins: "0.1758 €" */
  price(value: string): string;
  /** "2024-03-15" → "15.03.2024" */
  date(value: LocalDate): string;
  num(value: number | string): string;
}

const CATEGORY: Record<IncomeCategory, string> = {
  staking: 'Staking reward',
  interest: 'Lending interest',
  mining: 'Mining reward',
  masternode: 'Masternode or own validator reward',
  bounty: 'Bounty',
  cashback: 'Cashback',
  defi: 'Yield of a protocol or pool',
  other: 'Other income',
};

/** Display names of transaction labels (`TxLabel`). */
export const TX_LABEL_NAMES_EN: Record<TxLabel, string> = {
  'trade': 'Trade',
  'transfer': 'Transfer (own wallets)',
  'token-migration': 'Token migration',
  'margin-trade': 'Margin trade (real coins)',
  'liquidation': 'Liquidation (forced sale)',
  'receipt-token': 'Token in place of coins (WETH, aETH)',
  'liquidity-pool': 'Liquidity pool (LP tokens)',
  'deposit': 'Deposit from another wallet',
  'non-taxable-in': 'From the bank or private / no income',
  'airdrop': 'Airdrop',
  'hard-fork': 'Hard fork',
  'staking': 'Staking reward',
  'interest': 'Interest received',
  'mining': 'Mining reward',
  'masternode': 'Masternode or own validator reward',
  'bounty': 'Bounty / referral bonus',
  'cashback': 'Cashback',
  'income-other': 'Other income',
  salary: 'Wages (salary)',
  'business-income': 'Business income',
  'gift-in': 'Gift received',
  'withdrawal': 'Withdrawal to another wallet',
  'non-taxable-out': 'Money to the bank / no sale',
  'payment': 'Payment (spent)',
  'fee': 'Fee',
  'gift-out': 'Gift given',
  'redeemed': 'Utility token redeemed',
  'lost': 'Lost / stolen',
  'loan-received': 'Loan received',
  'loan-repaid': 'Loan repaid',
  'defi-deposit': 'Staked, lent or locked (no token in return)',
  'defi-withdrawal': 'Back from staking, lending or a contract',
  'margin-fee': 'Margin interest / fee',
  'derivative-profit': 'Derivative profit',
  'derivative-loss': 'Derivative loss',
  'derivative-fee': 'Derivative fee',
  'prediction-profit': 'Prediction market profit',
  'prediction-loss': 'Prediction market loss',
  'unsupported': 'Something else (not calculated)',
};

/** Price methods of the price server (`PriceSource.method`). */
/** Words of the last part of a tax line: what is taxable, or how high the loss is; `stays` before a figure that does not change. */
export interface TaxableWords {
  taxable: string;
  loss: string;
  stays: string;
  immaterial: string;
}

/** "taxable 0,00 € → 1.200,00 € (exemption limit …)". Below zero nothing is taxable: then it is the loss that changes, without a sign. */
export function taxablePart(p: { taxableBefore: string; taxableAfter: string; changes: boolean }, f: Formatter, words: TaxableWords, note: string): string {
  const [before, after] = [new Decimal(p.taxableBefore), new Decimal(p.taxableAfter)];
  const loss = before.lessThanOrEqualTo(0) && after.lessThanOrEqualTo(0) && !(before.isZero() && after.isZero());
  const shown = (v: Decimal) => f.eur((loss ? v.abs() : Decimal.max(v, 0)).toString());
  const same = before.equals(after);
  const change = `${loss ? words.loss : words.taxable} ${same ? `${words.stays} ${shown(before)}` : `${shown(before)} → ${shown(after)}`}`;
  return `${change} (${[...(same || p.changes ? [] : [words.immaterial]), note].join('; ')})`;
}

/** A price's deviation from a second exchange's: "0.0123" → "+1,23 %". */
export function percent(deviation: string, f: Formatter): string {
  const v = new Decimal(deviation).times(100).toDecimalPlaces(2);
  return `${v.greaterThan(0) ? '+' : v.lessThan(0) ? '−' : ''}${f.num(v.abs().toString())} %`;
}

/** A share of a whole: "0.10526" → "10.53 %". */
export function shareOf(share: string, f: Formatter): string {
  return `${f.num(new Decimal(share).times(100).toDecimalPlaces(2).toString())} %`;
}

/** The moment of a price as German and Russian texts write it: "2024-02-10T12:00:00Z" → "10.02.2024, 12:00 UTC". */
export function priceMoment(at: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?Z)?$/.exec(at);
  if (!m) return at;
  const day = `${m[3]}.${m[2]}.${m[1]}`;
  return m[4] === undefined ? day : `${day}, ${m[4]}:${m[5]} UTC`;
}

/** The second exchange's price of a market valuation (`valuation.market`). */
export interface CheckParam {
  provider: string;
  pair: string;
  unitPrice: string;
  deviation: string;
}

/** Params of `issue.uncertainPrice`: the price used (`quietSince`: an old one, nobody has traded there since) and the second exchange's. */
export interface UncertainPriceParams {
  amount: AssetAmount;
  date: LocalDate;
  provider: string;
  pair: string;
  unitPrice: string;
  eur: string;
  quietSince: string | null;
  checkProvider: string;
  checkPair: string;
  checkUnitPrice: string;
  checkEur: string;
  deviation: string;
}

/** Seconds of a day: from two days on, how far apart two moments are is said in days. */
export const DAY = 86_400;

/** What a transaction moved: "−1 BTC, +30,000 EUR, fee 5 EUR". */
export const movedOf = (p: { outgoing: AssetAmount | null; incoming: AssetAmount | null; fee: AssetAmount | null }, f: Formatter, fee: string): string =>
  [p.outgoing && `−${f.amount(p.outgoing)}`, p.incoming && `+${f.amount(p.incoming)}`, p.fee && `${fee} ${f.amount(p.fee)}`].filter(Boolean).join(', ');

/** 4 seconds, 12 minutes, 1 h 5 min, 3 days */
const after = (seconds: number) =>
  seconds < 60
    ? `${seconds} second${seconds === 1 ? '' : 's'}`
    : seconds < 3600
      ? `${Math.round(seconds / 60)} minute${Math.round(seconds / 60) === 1 ? '' : 's'}`
      : seconds < 2 * DAY
        ? `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`
        : `${Math.round(seconds / DAY)} days`;

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

const PRICE_METHODS: Record<string, string> = {
  'hourly-close': 'hourly close',
  'daily-close': 'daily close',
  'reference-rate': 'reference rate',
  peg: '1:1 peg (stablecoin without exchange price)',
  manual: 'set by hand',
};

const TAXABLE = { taxable: 'taxable', loss: 'loss to offset', stays: 'stays', immaterial: 'less than 1 €, no effect on the return' } satisfies TaxableWords;

export const en = {
  /* valuation ------------------------------------------------------------- */
  'source.manualEntry': (p: { wallet: string; note: string }) =>
    `Entered by you manually (${p.wallet}), not from an imported file${p.note ? `; note: “${p.note}”` : ''}.`,
  'correction.label': (p: { from: TxLabel; to: TxLabel; rawLabel: string }) =>
    `Type changed by you: imported as “${TX_LABEL_NAMES_EN[p.from]}”${p.rawLabel ? ` (file: “${p.rawLabel}”)` : ''}, calculated as “${TX_LABEL_NAMES_EN[p.to]}”.`,
  'order.sameMoment': () =>
    'Your data give this record the same time as others and do not say which came first. It is calculated after the one that brought the coins.',
  'correction.time': (p: { recordedDate: LocalDate; recordedTime: string; correctedDate: LocalDate; correctedTime: string; seconds: number; reason: string }, f: Formatter) =>
    `Time corrected by you: recorded ${f.date(p.recordedDate)} ${p.recordedTime}, calculated at ${p.correctedDate === p.recordedDate ? '' : `${f.date(p.correctedDate)} `}${p.correctedTime}, ${after(Math.abs(p.seconds))} ${p.seconds < 0 ? 'earlier' : 'later'}${p.reason ? `; reason: “${p.reason}”` : ' (the clocks of two records differ)'}.`,
  'correction.fee': (p: { recorded: AssetAmount | null; corrected: AssetAmount | null; reason: string }, f: Formatter) =>
    `Fee corrected by you: ${p.recorded ? `${f.amount(p.recorded)} recorded` : 'none recorded'}, calculated ${p.corrected ? `with ${f.amount(p.corrected)}` : 'without a fee'}${p.reason ? `; reason: “${p.reason}”` : ''}.`,
  'correction.replaces': (
    p: { date: LocalDate; time: string; wallet: string; file: string; line: number; outgoing: AssetAmount | null; incoming: AssetAmount | null; fee: AssetAmount | null; reason: string },
    f: Formatter,
  ) =>
    `It replaces an imported transaction, which is left out: ${f.date(p.date)} ${p.time}, “${p.wallet}”, ${movedOf(p, f, 'fee')} (${p.file}, line ${p.line})${p.reason ? `; reason: “${p.reason}”` : ''}.`,
  'correction.transferLinked': () => 'Linked by you as one transfer between your own wallets.',
  'correction.airdropService': () =>
    'You answered that you did something for this airdrop (tasks, posts, personal data beyond the address): it counts as received for a service.',
  'neutral.airdropAnswerNothing': () => 'You answered that you did nothing for this airdrop: it arrived unasked or for holding a coin.',
  'neutral.airdropAnswerRaffle': () =>
    'You answered that you did something for this airdrop, but chance decided who received it (a draw): it counts as received without a service.',
  'issue.airdropQuestion': (p: { amount: AssetAmount; wallet: string; value: string }, f: Formatter) =>
    `Airdrop of ${f.amount(p.amount)} in “${p.wallet}”, worth ${f.eur(p.value)} on arrival: did you do anything for it?`,
  'issue.assumedNoService': () => 'Assumed: received without a service of yours — not income; cost 0 €.',
  'advice.airdropQuestion': () =>
    'Say which it was: nothing; something (tasks, posts, personal data); or something, but a draw decided. Something done makes it income at its value on arrival.',
  'impact.airdropService': (p: { value: string; year: number }, f: Formatter) =>
    `If you did something for it, it is income of ${f.eur(p.value)} in ${p.year}, and its cost is that value instead of 0 €.`,
  'issue.securityToken': (p: { asset: string; issuer: string; kind: 'certificate' | 'derivative' | 'share'; underlying: string }) =>
    `${p.asset} is a security in token form, not a crypto asset: ${{ certificate: 'a tracker certificate', derivative: 'a derivative contract', share: 'a share' }[p.kind]} of ${p.issuer} on ${p.underlying}.`,
  'issue.securityAssumed': () => 'Counted as a security: every gain or loss on selling or swapping it is capital income (§ 20), there is no holding period.',
  'advice.securityToken': () => 'If it is a crypto asset after all, say so: its sales then count as private sales with the holding period.',
  'impact.securityToken': () =>
    'If it is a crypto asset, its gains are no capital income: on units held one year or less they are private sales (§ 23), on the others tax-free.',
  'impact.securityNotSold': () => 'Not sold yet: the answer changes no figure so far.',
  'correction.spam': (p: { amount: AssetAmount }, f: Formatter) =>
    `${f.amount(p.amount)} moved here: a coin you called spam, left out of the calculation. Only the network fee paid in another coin counts.`,
  'correction.transferRejected': (p: { amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `You rejected the automatic link with ${f.amount(p.amount)} in “${p.wallet}” on ${f.date(p.date)}: they are not treated as one transfer.`,
  'valuation.eur': (p: { amount: AssetAmount; eur: string }, f: Formatter) =>
    `Euro value ${f.eur(p.eur)} taken directly from the euro amount of the transaction (${f.amount(p.amount)}).`,
  /** `whole`, `wholeEur`: what the value was entered for, where `amount` is only a part of it. */
  'valuation.manual': (p: { amount: AssetAmount; eur: string; reason: string; whole?: AssetAmount; wholeEur?: string }, f: Formatter) =>
    `Euro value ${f.eur(p.wholeEur ?? p.eur)} for ${f.amount(p.whole ?? p.amount)} was entered manually${p.reason ? `; reason: “${p.reason}”` : ''}${p.whole ? `; the share of ${f.amount(p.amount)} is ${f.eur(p.eur)}` : ''}.`,
  'valuation.market': (
    p: {
      amount: AssetAmount;
      eur: string;
      unitPrice: string;
      provider: string;
      pair: string;
      method: string;
      at: string;
      note: string;
      /** Nobody has traded there since. */
      quietSince?: string;
      check: CheckParam | null;
      chosen: 'primary' | 'check' | null;
      /** A receipt or wrapped token valued by the coins one unit gives back. */
      standsFor: AssetAmount | null;
    },
    f: Formatter,
  ) =>
    `${f.amount(p.amount)} × ${f.price(p.unitPrice)} = ${f.eur(p.eur)} — price: ${p.pair} ${PRICE_METHODS[p.method] ?? p.method} from ${p.provider} (${p.at})${p.note ? `; ${p.note}` : ''}${p.quietSince ? `; nobody had traded there since ${priceMoment(p.quietSince)}` : ''}` +
    (!p.check
      ? p.chosen === 'primary'
        ? '; confirmed by you'
        : ''
      : p.chosen === 'check'
        ? `; chosen by you instead of ${p.check.pair} from ${p.check.provider} (${f.price(p.check.unitPrice)})`
        : p.chosen === 'primary'
          ? `; confirmed by you although ${p.check.pair} from ${p.check.provider} showed ${f.price(p.check.unitPrice)} (${percent(p.check.deviation, f)})`
          : `; checked against ${p.check.pair} from ${p.check.provider}: ${f.price(p.check.unitPrice)} (${percent(p.check.deviation, f)})`) +
    (p.standsFor ? `; 1 ${p.amount.asset} is valued as the ${f.amount(p.standsFor)} it gives back` : '') +
    '.',
  'valuation.manualPrice': (p: { amount: AssetAmount; eur: string; unitPrice: string; at: string; note: string }, f: Formatter) =>
    `${f.amount(p.amount)} × ${f.price(p.unitPrice)} = ${f.eur(p.eur)} — price set by you for ${p.amount.asset} in the hour from ${priceMoment(p.at)}${p.note ? `: ${p.note}` : ''}.`,
  'valuation.missing': (p: { amount: AssetAmount }, f: Formatter) =>
    `No price found for ${f.amount(p.amount)} — valued at 0 €.`,

  /* disposals ------------------------------------------------------------- */
  'disposal.sale': (p: { amount: AssetAmount; wallet: string; date: LocalDate; received: AssetAmount | null }, f: Formatter) =>
    `Sold ${f.amount(p.amount)} on ${f.date(p.date)} in “${p.wallet}”${p.received ? ` for ${f.amount(p.received)}` : ''}.`,
  'disposal.swap': (p: { amount: AssetAmount; wallet: string; date: LocalDate; received: AssetAmount | null }, f: Formatter) =>
    `Swapped ${f.amount(p.amount)} on ${f.date(p.date)} in “${p.wallet}”${p.received ? ` for ${f.amount(p.received)}` : ''}.`,
  'disposal.payment': (p: { amount: AssetAmount; wallet: string; date: LocalDate; received: AssetAmount | null }, f: Formatter) =>
    `Paid with ${f.amount(p.amount)} on ${f.date(p.date)} from “${p.wallet}”.`,
  'disposal.fee': (p: { amount: AssetAmount; wallet: string; date: LocalDate; received: AssetAmount | null }, f: Formatter) =>
    `Paid a fee of ${f.amount(p.amount)} on ${f.date(p.date)} from “${p.wallet}”.`,
  'disposal.settlement': (p: { amount: AssetAmount; wallet: string; date: LocalDate; received: AssetAmount | null }, f: Formatter) =>
    `Gave up ${f.amount(p.amount)} from the collateral in “${p.wallet}” on ${f.date(p.date)} to settle a derivative loss or fee.`,
  'disposal.liquidation': (p: { amount: AssetAmount; wallet: string; date: LocalDate; received: AssetAmount | null }, f: Formatter) =>
    `The platform took ${f.amount(p.amount)} from “${p.wallet}” on ${f.date(p.date)} to pay a debt (liquidation)${p.received ? `; they brought ${f.amount(p.received)}` : ''}.`,
  'disposal.liquidationRule': () =>
    'A forced sale counts like any other sale (§ 23 EStG): the owner could have prevented it by adding collateral or paying the debt. Disputed, there is no ruling on crypto assets (setting: the other view).',
  'liquidation.price': () =>
    'The price the platform set counts for both sides, for the coins taken and for what they brought. With market prices, a liquidation below the market would count as a loss twice.',
  'liquidation.marketValue': () =>
    'The data do not say what the platform counted for these coins; their market value at that time is used. The price of the liquidation may differ.',
  'neutral.liquidation': () =>
    'Counted as no sale: the coins were taken against the owner’s will, so there is neither a gain nor a loss (setting: the other view). The tax office may see a sale, as in a forced auction.',
  'issue.liquidation': (p: { amount: AssetAmount; wallet: string; date: LocalDate; gainEur: string }, f: Formatter) =>
    `The platform took ${f.amount(p.amount)} from “${p.wallet}” on ${f.date(p.date)} to pay a debt. Counted as a sale; its taxable result: ${f.eur(p.gainEur)}.`,
  'advice.liquidationValue': () =>
    'The platform’s liquidation record says how much debt the coins paid off. Enter that amount as the value of this transaction.',
  'advice.liquidationView': () => 'The other view is a setting for all liquidations; the report names it.',
  'issue.otherView': (p: { view: 'loan' | 'pool'; count: number }) =>
    p.view === 'loan'
      ? `${p.count === 1 ? 'One transaction is' : `${p.count} transactions are`} part of a loan in coins. Borrowing counts as no purchase, paying back as no sale. That is disputed: another view sees a purchase and a sale at market value.`
      : `${p.count === 1 ? 'One transaction puts' : `${p.count} transactions put`} coins into a liquidity pool or ${p.count === 1 ? 'takes' : 'take'} them out. Both count as neutral; only what the pool exchanged is a sale. That is disputed: another view sees a swap in each of the two steps.`,
  'advice.otherView': (p: { view: 'loan' | 'pool' }) =>
    `The other view is a setting for all ${p.view === 'loan' ? 'loans' : 'liquidity pools'}; the report names it.`,
  'impact.otherView': (p: { view: 'loan' | 'pool' }) =>
    `The same data, calculated once more with ${p.view === 'loan' ? 'borrowing as a purchase and paying back as a sale' : 'joining and leaving a pool as swaps'}:`,
  'impact.liquidation': (p: { gain: string; year: number }, f: Formatter) =>
    `Under the other view this result of ${f.eur(p.gain)} would not count in ${p.year}.`,
  'disposal.lost': (p: { amount: AssetAmount; wallet: string; date: LocalDate; received: AssetAmount | null }, f: Formatter) =>
    `Lost ${f.amount(p.amount)} from “${p.wallet}” on ${f.date(p.date)}: nothing came back for them.`,
  'disposal.position': (p: { amount: AssetAmount; wallet: string; date: LocalDate; received: AssetAmount | null }, f: Formatter) =>
    `A position of a prediction market in “${p.wallet}” closed on ${f.date(p.date)}.`,
  'disposal.lostRule': () =>
    'Counted as a disposal for 0 €, so coins held one year or less leave a loss (setting: the other view). The prevailing view and the tax administration see no sale in losing coins and deduct nothing; the tax office may not accept the loss.',
  'disposal.settlementRule': () =>
    'Settling a debt with coins is treated like paying with them: a disposal of those coins at market value (§ 23 EStG; setting).',
  'disposal.saleRule': () => 'Selling or paying with crypto is a private sale (§ 23 EStG).',
  'disposal.swapRule': (p: { received: AssetAmount | null }, f: Formatter) =>
    `A swap counts as selling the coins given up${p.received ? ` and buying ${f.amount(p.received)}` : ''}. The sale price is the market value of what was received.`,
  'disposal.yearOfReceipt': (p: { proceeds: AssetAmount; received: LocalDate; taxYear: number; soldYear: number }, f: Formatter) =>
    `${f.amount(p.proceeds)} came only on ${f.date(p.received)}. A sale counts in the year its proceeds are received: the gain or loss, with its cost and fees, belongs to ${p.taxYear}, not to ${p.soldYear}. The holding period still ends on the day of the sale.`,
  'disposal.feeRule': () => 'Paying a fee with coins is treated as disposing of those coins at their market value.',
  'disposal.maybeBusiness': (p: { amount: AssetAmount; gain: string }, f: Formatter) =>
    `${f.amount(p.amount)} of them were earned by mining or a node of your own. If that is a business, the whole result on them (${f.eur(p.gain)}) is taxable there, with neither a holding period nor an exemption limit.`,
  'disposal.fees': (p: { fees: string }, f: Formatter) => `Selling costs (Werbungskosten) of ${f.eur(p.fees)} reduce the gain.`,
  'disposal.missingHistory': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} of this sale were never bought or received in “${p.wallet}” according to your data. Assumption: acquired on the day of the sale for 0 € (taxable). Import the missing history to correct this.`,
  'disposal.heldLess': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `“${p.wallet}” held ${f.amount(p.amount)} less than was sold. That is worth less than a cent, as happens when records round amounts differently: it belongs to the last coins used, at no cost.`,
  'disposal.noRate': (p: { amount: AssetAmount }, f: Formatter) =>
    `No rate is known for ${f.amount(p.amount)} on the day they came. Assumption: no currency gain on this part.`,
  'disposal.missingHistoryFiat': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} were not found in your data for “${p.wallet}”. Assumption: no currency gain on this part.`,
  'disposal.ownMoney': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} did not come from “${p.wallet}” but from outside the accounts in the data. What the money had cost is not known. Assumption: no currency gain on this part.`,
  'disposal.fifo': (p: { lots: number; wallet: string | null }) =>
    `The units sold are taken from the ${p.lots === 1 ? 'oldest purchase' : `${p.lots} oldest purchases`} still held${p.wallet ? ` in “${p.wallet}”` : ' (all wallets pooled)'} (first in, first out).`,
  'disposal.poolShare': (p: { asset: string }) =>
    `${p.asset} stands for every coin that went into the liquidity pool for it: any part of it takes the same part of each of their purchases, the oldest deposit first.`,
  'disposal.forkedCost': (p: { asset: string; coin: string; date: LocalDate; share: string }, f: Formatter) =>
    `Since the hard fork of ${f.date(p.date)} ${p.asset} in this sale cost less than when bought: ${shareOf(p.share, f)} of the cost went to the ${p.coin} received for them.`,
  'disposal.result': (
    p: { proceeds: string; cost: string; fees: string; gain: string; taxableGain: string; taxFreeGain: string; taxableLots: number; lots: number; shortLots: number; capitalGain: string; capitalLots: number },
    f: Formatter,
  ) =>
    `Gain = ${f.eur(p.proceeds)} sale price − ${f.eur(p.cost)} purchase cost − ${f.eur(p.fees)} fees = ${f.eur(p.gain)}. ` +
    (p.capitalLots === p.lots
      ? `All units are new holdings → ${f.eur(p.capitalGain)} is capital income (§ 20), not a private sale.`
      : p.capitalLots > 0
        ? `${f.eur(p.capitalGain)} comes from new holdings (capital income, § 20), ${f.eur(p.taxableGain)} from units held one year or less (§ 23), ${f.eur(p.taxFreeGain)} from units held longer (tax-free).`
        : p.taxableLots === 0
          ? 'All units were held longer than one year → tax-free.'
          : p.shortLots === p.lots
            ? `All units were sold before they were bought → ${f.eur(p.taxableGain)} counts for § 23.`
          : p.taxableLots === p.lots
            ? `All units were held one year or less → ${f.eur(p.taxableGain)} counts for § 23.`
            : `${f.eur(p.taxableGain)} comes from units held one year or less (taxable), ${f.eur(p.taxFreeGain)} from units held longer (tax-free).`),
  'disposal.capitalPart': (p: { gain: string; lots: number }, f: Formatter) =>
    `${p.lots === 1 ? 'One lot was' : `${p.lots} lots were`} acquired on or after 01.01.2027: under the planned reform (draft, switched on in the settings) their gain of ${f.eur(p.gain)} is capital income — taxed at the flat rate whatever the holding period, outside the private-sales exemption limit.`,

  /* holding period -------------------------------------------------------- */
  'holding.within': (p: { acquired: LocalDate; disposed: LocalDate; periodEnd: LocalDate; days: number }, f: Formatter) =>
    `Bought ${f.date(p.acquired)}, sold ${f.date(p.disposed)} (${days(p.days)}): within the one-year holding period, which ended ${f.date(p.periodEnd)} → taxable.`,
  'holding.outside': (p: { acquired: LocalDate; disposed: LocalDate; taxFreeFrom: LocalDate; days: number }, f: Formatter) =>
    `Bought ${f.date(p.acquired)}, sold ${f.date(p.disposed)} (${days(p.days)}): tax-free since ${f.date(p.taxFreeFrom)}.`,
  'holding.newHolding': (p: { acquired: LocalDate; from: LocalDate; days: number }, f: Formatter) =>
    `Acquired ${f.date(p.acquired)} (${days(p.days)} held) — on or after ${f.date(p.from)}: a new holding under the planned reform (draft, not law). Its gain is capital income (§ 20), whatever the holding period.`,
  'holding.security': (p: { asset: string; days: number; answered: boolean }) =>
    `${p.answered ? `You said ${p.asset} is a security in token form` : `${p.asset} is a security in token form`} (${days(p.days)} held): its gain is capital income (§ 20) — securities have no holding period.`,
  'holding.beforeResidence': (p: { disposed: LocalDate; residentSince: LocalDate }, f: Formatter) =>
    `Sold on ${f.date(p.disposed)}, before you became resident in Germany (${f.date(p.residentSince)}): not German income. The coins bought before keep their date and cost.`,
  'income.beforeResidence': (p: { date: LocalDate; residentSince: LocalDate }, f: Formatter) =>
    `Received on ${f.date(p.date)}, before you became resident in Germany (${f.date(p.residentSince)}): not German income, in no total.`,
  'report.beforeResidence': (p: { since: LocalDate; sales: string; income: string; capital: string }, f: Formatter) =>
    `Before you became resident in Germany on ${f.date(p.since)}: sales within the holding period ${f.eur(p.sales)} net, other income ${f.eur(p.income)}, capital income ${f.eur(p.capital)} — in none of this year’s totals.`,
  'report.beforeResidenceRate': () =>
    'In the year of the move, foreign income of the months before may count for the tax rate (Progressionsvorbehalt, § 32b Abs. 1 Satz 1 Nr. 2 EStG); whether crypto gains count as foreign income there is not settled.',
  'report.beforeResidenceEarlier': () => 'You did not live in Germany in this year: these sales and this income are not taxed here.',
  'holding.airdropNotTaxable': (p: { acquired: LocalDate }, f: Formatter) =>
    `Airdrop received ${f.date(p.acquired)} without a purchase — selling it is treated as not taxable (setting).`,

  /* trades & fees --------------------------------------------------------- */
  'trade.feeInGivenAsset': (p: { fee: AssetAmount; feeEur: string }, f: Formatter) =>
    `The fee of ${f.amount(p.fee)} (${f.eur(p.feeEur)}) was paid in the same coin that was given up: these units are sold with the others, and their value is added to the sale price.`,
  'trade.feeInReceivedAsset': (p: { fee: AssetAmount; feeEur: string }, f: Formatter) =>
    `The fee of ${f.amount(p.fee)} (${f.eur(p.feeEur)}) was deducted from the coins received.`,
  'fee.beyondArrival': (p: { fee: AssetAmount; arrived: AssetAmount; rest: AssetAmount }, f: Formatter) =>
    `The fee of ${f.amount(p.fee)} is higher than what arrived (${f.amount(p.arrived)}): the other ${f.amount(p.rest)} came out of coins held before.`,
  'trade.nothingLeft': (p: { amount: AssetAmount; spent: string }, f: Formatter) =>
    `The fee took all of the ${f.amount(p.amount)} bought: nothing was acquired, and the ${f.eur(p.spent)} paid are the cost of no coins.`,
  'fee.euroNotDeducted': (p: { fee: AssetAmount }, f: Formatter) =>
    `The fee of ${f.amount(p.fee)} for this belongs to no sale and no purchase: it lowers no gain and joins no cost.`,
  'trade.feeSeparate': (p: { fee: AssetAmount; feeEur: string }, f: Formatter) =>
    `Trading fee: ${f.amount(p.fee)} = ${f.eur(p.feeEur)}.`,
  'trade.feeOfSale': (p: { asset: string }) => `It is a cost of selling ${p.asset} and lowers the gain of this sale.`,
  'trade.feeOfPurchase': (p: { asset: string }) => `It is part of what the ${p.asset} cost, so it counts when they are sold, not here.`,
  'fee.margin': () => 'Interest or fee of a margin position.',
  'fee.network': () => 'Network fee for moving coins.',
  'fee.trade': () => 'Fee for a trade, paid in a separate coin.',

  /* transfers & neutral events -------------------------------------------- */
  'transfer.moved': (
    p: { amount: AssetAmount; from: string; to: string; lots: number; oldest: LocalDate | null; newest: LocalDate | null },
    f: Formatter,
  ) =>
    `Moved ${f.amount(p.amount)} from “${p.from}” to “${p.to}”` +
    (p.lots > 0 && p.oldest && p.newest
      ? ` — ${p.lots} purchase lot${p.lots === 1 ? '' : 's'} bought ${p.oldest === p.newest ? `on ${f.date(p.oldest)}` : `between ${f.date(p.oldest)} and ${f.date(p.newest)}`} moved with their original dates and cost.`
      : '.'),
  'transfer.late': (p: { hours: number }, f: Formatter) =>
    `The coins arrived ${f.num(p.hours)} hours after they had left. Assumed to be the same: the amount fits, and no other movement in the data does.`,
  'transfer.stillUnderway': (p: { amount: AssetAmount; wallet: string; seconds: number }, f: Formatter) =>
    `${f.amount(p.amount)} of them were still on their way: by the records of the transfer they arrived in “${p.wallet}” ${after(p.seconds)} later. The wallet had no others, so they count as arrived.`,
  'transfer.cameBack': (p: { amount: AssetAmount; wallet: string; left: LocalDate; back: LocalDate }, f: Formatter) =>
    `${f.amount(p.amount)} left “${p.wallet}” on ${f.date(p.left)} and came back on ${f.date(p.back)}, with their purchase dates and prices. In between they were not in the wallet: nothing sold there was one of them.`,
  'transfer.restOutside': (p: { sent: AssetAmount; received: AssetAmount; rest: AssetAmount }, f: Formatter) =>
    `Of ${f.amount(p.sent)}, ${f.amount(p.received)} arrived. The missing part, ${f.amount(p.rest)}, is far more than a network fee: it is still where the coins were sent, or somewhere else.`,
  'transfer.arrivedMore': (p: { received: AssetAmount; more: AssetAmount }, f: Formatter) =>
    `${f.amount(p.received)} arrived, ${f.amount(p.more)} more than had left: that part does not belong to the transfer.`,
  'transfer.rule': () => 'Moving coins between your own wallets is not a sale; purchase dates and cost are kept.',
  'transfer.ownAddresses': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} went from one address of “${p.wallet}” to another: the coins stay in the wallet with their purchase dates and prices; only the network fee leaves it.`,
  'transfer.bridge': (p: { amount: AssetAmount; wallet: string; from: string; to: string }, f: Formatter) =>
    `${f.amount(p.amount)} went from ${p.from} to ${p.to} inside “${p.wallet}” (a bridge): the same coin on another network, so the coins stay in the wallet with their purchase dates and prices; only the fees leave it.`,
  'transfer.network': (p: { from: string; to: string }) => `The coins went from ${p.from} to ${p.to} (a bridge): the same coin on another network, moved 1:1.`,
  'transfer.sameHash': (p: { hash: string }) =>
    `Both records name the same blockchain transaction (${p.hash}): they are the two ends of one transfer, whatever time each of them shows.`,
  'transfer.splitOut': (p: { total: AssetAmount; wallet: string; count: number; part: AssetAmount; to: string }, f: Formatter) =>
    `${f.amount(p.total)} left “${p.wallet}” and arrived in ${p.count} parts; ${f.amount(p.part)} of it came to “${p.to}”. Each deposit is linked with its part; one of them also carries what the parts leave of the whole (the network fee, for example).`,
  'transfer.splitIn': (p: { total: AssetAmount; wallet: string; count: number; part: AssetAmount; from: string }, f: Formatter) =>
    `${p.count} own withdrawals arrived in “${p.wallet}” as one deposit of ${f.amount(p.total)}; ${f.amount(p.part)} of it came from “${p.from}”. Each withdrawal is linked with its part; one of them also carries what the parts leave of the whole (the network fee, for example).`,
  'transfer.shortfall': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} of this transfer were not found in “${p.wallet}” — some earlier history is missing.`,
  'transfer.heldLess': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `“${p.wallet}” held ${f.amount(p.amount)} less than left it: a difference of rounding between two records.`,
  'transfer.rounding': (p: { sent: AssetAmount; received: AssetAmount; excess: AssetAmount }, f: Formatter) =>
    `${f.amount(p.sent)} left and ${f.amount(p.received)} arrived: ${f.amount(p.excess)} more, less than the eighth decimal place, because the two records round the amount differently. The extra units join the coins that moved, with their purchase date, at no cost.`,
  'neutral.feeNeutral': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Fee of ${f.amount(p.amount)} left “${p.wallet}” without being treated as a sale (setting).`,
  'neutral.giftOut': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Gave away ${f.amount(p.amount)} from “${p.wallet}”. A gift is not a sale.`,
  'neutral.redeemed': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Redeemed ${f.amount(p.amount)} from “${p.wallet}” for the product or service the token was issued for. That is not a sale, so there is neither a gain nor a loss.`,
  'neutral.redeemedBasis': () =>
    'This rests on the type chosen for this transaction: the issuer promised exactly this product or service for the token. Spending a token as a means of payment or exchanging it for another coin is a sale.',
  'neutral.lost': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Lost ${f.amount(p.amount)} from “${p.wallet}”. Not a sale, so no deductible loss (prevailing view).`,
  'issue.lostCoins': (p: { amount: AssetAmount; wallet: string; date: LocalDate; inPeriod: AssetAmount; costEur: string }, f: Formatter) =>
    `${f.amount(p.amount)} lost from “${p.wallet}” on ${f.date(p.date)}; ${f.amount(p.inPeriod)} of them were held one year or less and cost ${f.eur(p.costEur)}.`,
  'issue.lostAssumed': () =>
    'No loss deducted: losing coins (lost keys, a hack, a scam, a platform gone bankrupt) is no sale. This is the prevailing view; the tax administration answered so in 2022. Another view deducts the cost of coins held one year or less as a loss.',
  'advice.businessPay': () =>
    'Coins kept in the business are calculated with the business, not here: leave that wallet out of this profile. If the coins were wages or a private payment, change the type.',
  'advice.lostCoins': () =>
    'If they are lost, confirm it. If they were sold or swapped, change the type. A loss counts for sure only when it is realised by a sale to someone else, also for a small price. Another view deducts lost coins as a loss: it is a setting for all of them, and the report names it.',
  'issue.prediction': (p: { count: number; year: number; result: string }, f: Formatter) =>
    `${p.count === 1 ? 'One result' : `${p.count} results`} of prediction-market positions in ${p.year}: ${f.eur(p.result)} in all (market value of what was paid out or lost).`,
  'issue.predictionView': (p: { view: 'private-sale' | 'derivative' | 'bet' }) =>
    ({
      'private-sale': 'Counted as private sales (§ 23): the shares are tokens and closing a position sells them. The tax administration has said nothing about prediction markets; others see a forward transaction (capital income) or a bet (no income).',
      derivative: 'Counted as forward transactions (capital income, § 20): a share pays out if an event happens. The tax administration has said nothing about prediction markets; others see private sales (§ 23) or a bet (no income).',
      bet: 'Counted as bets: no income of any kind, losses not deducted. The tax administration has said nothing about prediction markets; others see private sales (§ 23) or forward transactions (capital income).',
    })[p.view],
  'advice.prediction': (p: { view: 'private-sale' | 'derivative' | 'bet' }) =>
    `The view is a setting for all prediction markets${p.view === 'private-sale' ? '' : ' (the private sale is the default)'}; the report names it.`,
  'impact.prediction': (p: { result: string; year: number }, f: Formatter) =>
    `Under another view the result of ${f.eur(p.result)} would count elsewhere in ${p.year}, or nowhere.`,
  'impact.lostCoins': (p: { loss: string; year: number }, f: Formatter) =>
    `Under the other view a loss of ${f.eur(p.loss)} would count in ${p.year}.`,
  'neutral.unmatchedWithdrawal': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} left “${p.wallet}” to a destination that is not imported. Assumed to still be yours → not a sale.`,
  'neutral.nonTaxableOut': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Withdrawal of ${f.amount(p.amount)} from “${p.wallet}” — not taxable.`,
  'neutral.airdrop': (p: { amount: AssetAmount; wallet: string; taxFreeFrom: LocalDate | null }, f: Formatter) =>
    `Received ${f.amount(p.amount)} as an airdrop in “${p.wallet}”. Not income (no service in return assumed); cost basis 0 €, ` +
    (p.taxFreeFrom ? `tax-free to sell from ${f.date(p.taxFreeFrom)}.` : 'a new holding under the planned reform: never tax-free to sell.'),
  'neutral.freeReceipt': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Received ${f.amount(p.amount)} in “${p.wallet}” for a service or for free. Under the planned reform (draft) this is not income: the coins count as acquired for 0 € and the whole value is taxed when they are sold.`,
  'neutral.giftIn': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Received ${f.amount(p.amount)} as a gift in “${p.wallet}”. Not income; the giver’s purchase date and cost would apply — unknown here, so 0 € and the day of receipt are used.`,
  'neutral.giftOfMoney': (p: { amount: AssetAmount; wallet: string; value: string }, f: Formatter) =>
    `Received ${f.amount(p.amount)} as a gift in “${p.wallet}”. Not income; the giver’s purchase date and cost would apply — unknown here, so the value on the day of receipt is used (${f.eur(p.value)}).`,
  'neutral.giftInFromGiver': (p: { amount: AssetAmount; wallet: string; parts: number }, f: Formatter) =>
    `Received ${f.amount(p.amount)} as a gift in “${p.wallet}”. Not income: the giver’s purchase${p.parts > 1 ? 's' : ''} carr${p.parts > 1 ? 'y' : 'ies'} over, as entered by you.`,
  'neutral.giftPart': (p: { amount: AssetAmount; date: LocalDate; cost: string; taxFreeFrom: LocalDate | null }, f: Formatter) =>
    `${f.amount(p.amount)} bought by the giver on ${f.date(p.date)} for ${f.eur(p.cost)}` + (p.taxFreeFrom ? ` — tax-free from ${f.date(p.taxFreeFrom)}.` : '.'),
  'neutral.unmatchedDeposit': (p: { amount: AssetAmount; wallet: string; value: string }, f: Formatter) =>
    `${f.amount(p.amount)} arrived in “${p.wallet}” from a source that is not imported. Assumed bought at market value (${f.eur(p.value)}) on that day.`,
  'neutral.wageReceived': (p: { amount: AssetAmount; wallet: string; value: string }, f: Formatter) =>
    `${f.amount(p.amount)} received in “${p.wallet}” as wages (${f.eur(p.value)}).`,
  'neutral.businessPayReceived': (p: { amount: AssetAmount; wallet: string; value: string }, f: Formatter) =>
    `${f.amount(p.amount)} received in “${p.wallet}” as pay for an invoice of a business or of freelance work (${f.eur(p.value)}).`,
  'neutral.wageElsewhere': () =>
    'Wages paid in coins are wages (§ 19 EStG), at the coins’ market value when received: they are declared with your other wages in Anlage N (a German employer reports them on the payslip), not in this report. The coins count as bought at that value; their holding period starts on receipt.',
  'neutral.businessPayElsewhere': () =>
    'Pay for the work of a business or a freelancer is business income at the coins’ value when received (§ 15 / § 18 EStG): it belongs in the business’s accounts (EÜR, Anlage S or G), not in this report.',
  'neutral.businessPayWithdrawn': () =>
    'Assumed: the coins were taken out of the business into private assets on receipt. Such a withdrawal counts as a purchase at the same value (§ 23 Abs. 1 Satz 2 EStG); their holding period starts then. Coins kept in the business are no private assets: selling them is business income without a holding period, which this calculation does not cover.',
  'neutral.nonTaxableIn': (p: { amount: AssetAmount; wallet: string; value: string }, f: Formatter) =>
    `Deposit of ${f.amount(p.amount)} into “${p.wallet}” (${f.eur(p.value)}) — not taxable; counts as acquired at this value.`,
  'neutral.hardFork': (p: { amount: AssetAmount; wallet: string; parent: string; lots: number; at: LocalDate }, f: Formatter) =>
    `Received ${f.amount(p.amount)} from the ${p.parent} hard fork of ${f.date(p.at)} in “${p.wallet}”. Not income. The new coins inherit the purchase dates of the ${p.parent} held there at the fork (${p.lots} ${p.lots === 1 ? 'lot' : 'lots'}), and a share of their cost.`,
  'neutral.hardForkLater': (p: { parent: string; at: LocalDate; credited: LocalDate }, f: Formatter) =>
    `The coins were credited on ${f.date(p.credited)}. What counts is the ${p.parent} held at the fork on ${f.date(p.at)}, not what was bought or sold after it.`,
  'neutral.hardForkCost': (
    p: { coins: AssetAmount; value: string; original: AssetAmount; originalValue: string; cost: string; moved: string; share: string },
    f: Formatter,
  ) =>
    `Cost divided in the ratio of the market prices at the fork: ${f.amount(p.coins)} were worth ${f.eur(p.value)}, ${f.amount(p.original)} ${f.eur(p.originalValue)} → ${shareOf(p.share, f)} of the cost of ${f.eur(p.cost)} = ${f.eur(p.moved)} go to the new coins. The ${p.original.asset} cost that much less from then on.`,
  'neutral.hardForkNoPrice': (p: { coin: string; parent: string; cost: string }, f: Formatter) =>
    `No price for ${p.coin} at the fork: the new coins count as without a value then, and the whole cost of ${f.eur(p.cost)} stays with the ${p.parent}.`,
  'neutral.hardForkPart': (p: { amount: AssetAmount; total: AssetAmount; cost: string }, f: Formatter) =>
    `This credit is ${f.amount(p.amount)} of ${f.amount(p.total)} received from the fork: ${f.eur(p.cost)} of the cost belong to it.`,
  'neutral.hardForkUnknown': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Received ${f.amount(p.amount)} from a hard fork in “${p.wallet}”, but no original coins were in it at the fork. Assumption: acquired on the day of receipt for 0 €.`,
  'neutral.migration': (p: { from: AssetAmount; to: AssetAmount; wallet: string; lots: number }, f: Formatter) =>
    `Token migration in “${p.wallet}”: ${f.amount(p.from)} → ${f.amount(p.to)}. Not a sale; the purchase dates and cost are kept (${p.lots} ${p.lots === 1 ? 'lot' : 'lots'}).`,

  /* income ---------------------------------------------------------------- */
  'income.received': (p: { category: IncomeCategory; amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `${CATEGORY[p.category]}: received ${f.amount(p.amount)} on ${f.date(p.date)} in “${p.wallet}”.`,
  'income.accruedPart': (p: { amount: AssetAmount; wallet: string; from: LocalDate; to: LocalDate }, f: Formatter) =>
    `Part of a reward earned from ${f.date(p.from)} to ${f.date(p.to)}: ${f.amount(p.amount)} in “${p.wallet}”.`,
  'income.accrualCut': (p: { total: AssetAmount; since: LocalDate; claimed: LocalDate; parts: number }, f: Formatter) =>
    `${f.amount(p.total)} grew from ${f.date(p.since)} and were claimed on ${f.date(p.claimed)}. A reward not claimed yet counts as received at the latest at the end of the year${p.parts > 1 ? `: split into ${p.parts} parts at each 31 December` : ' in which it was earned'}.`,
  'income.accruedEvenly': () => 'Assumed: the reward grew evenly over the time; each part is valued at its end (31 December, or the claim).',
  'income.accruedWithStake': (p: { share: string; from: LocalDate; to: LocalDate }, f: Formatter) =>
    `Assumed: the reward grew with the time and with what was staked at each time; ${shareOf(p.share, f)} of that falls between ${f.date(p.from)} and ${f.date(p.to)}. Each part is valued at its end (31 December, or the claim).`,
  'income.enteredPart': (p: { entered: string; amount: AssetAmount; value: string; by: 'market' | 'coins' }, f: Formatter) =>
    `The ${f.eur(p.entered)} entered are for the whole reward; this part of ${f.amount(p.amount)} takes ${f.eur(p.value)} of them, divided by ${p.by === 'market' ? 'the market value of the parts' : 'the number of coins, because not every part has a market value'}.`,
  'income.rule': (p: { value: string }, f: Formatter) =>
    `Counts as other income (§ 22 Nr. 3 EStG) with its value at receipt: ${f.eur(p.value)}.`,
  'income.ruleCapital': (p: { value: string }, f: Formatter) =>
    `Received from 2027: under the planned reform (draft) staking and lending rewards are capital income (§ 20 Abs. 1 Nr. 12 EStG-E) with their value at receipt: ${f.eur(p.value)}.`,
  'tokenSale.paid': (p: { amount: AssetAmount; wallet: string; bought: AssetAmount; deliveries: number; open: AssetAmount | null }, f: Formatter) =>
    `Linked by you as the payment of a token sale: ${f.amount(p.amount)} paid in “${p.wallet}” for ${f.amount(p.bought)}, delivered later — ${p.deliveries === 1 ? 'one delivery' : `${p.deliveries} deliveries`} so far${p.open ? `, ${f.amount(p.open)} still to come` : ''}.`,
  'tokenSale.totalBelow': (p: { bought: AssetAmount; delivered: AssetAmount }, f: Formatter) =>
    `${f.amount(p.bought)} were entered as bought, but ${f.amount(p.delivered)} arrived: what arrived counts as bought.`,
  'tokenSale.delivered': (p: { amount: AssetAmount; wallet: string; part: number; of: number; paid: AssetAmount; paidDate: LocalDate; open: AssetAmount | null }, f: Formatter) =>
    `Linked by you as delivery ${p.part} of ${p.of} of a token sale paid on ${f.date(p.paidDate)} with ${f.amount(p.paid)}: ${f.amount(p.amount)} arrived in “${p.wallet}”${p.open ? ` (${f.amount(p.open)} still to come)` : ''}.`,
  'tokenSale.cost': (p: { paid: string; fee: string; amount: AssetAmount; bought: AssetAmount; cost: string }, f: Formatter) =>
    `Its cost is its share of the price: ${new Decimal(p.fee).isZero() ? f.eur(p.paid) : `(${f.eur(p.paid)} + the payment’s fee ${f.eur(p.fee)})`} × ${f.amount(p.amount)} ÷ ${f.amount(p.bought)} = ${f.eur(p.cost)}.`,
  'tokenSale.fromDelivery': (p: { date: LocalDate; taxFreeFrom: LocalDate | null }, f: Formatter) =>
    `The holding period starts when the coins arrived, the time the wallet or the platform shows (${f.date(p.date)})${p.taxFreeFrom ? `: selling them is tax-free from ${f.date(p.taxFreeFrom)}` : ''}.`,
  'tokenSale.fromContract': (p: { date: LocalDate; taxFreeFrom: LocalDate | null }, f: Formatter) =>
    `You said documents show the day the purchase was agreed: the holding period starts with the payment on ${f.date(p.date)}${p.taxFreeFrom ? `, selling them is tax-free from ${f.date(p.taxFreeFrom)}` : ''}. Keep those documents for the tax office.`,
  'receipt.feeWithheld': (p: { credited: AssetAmount; fee: AssetAmount; arrived: AssetAmount | null }, f: Formatter) =>
    `The platform credited ${f.amount(p.credited)} and kept ${f.amount(p.fee)} of it back as its commission: ${p.arrived ? `${f.amount(p.arrived)} arrived, and only that counts.` : 'nothing arrived.'}`,
  'receipt.feeInCost': (p: { fee: AssetAmount; feeEur: string }, f: Formatter) =>
    `The network fee of ${f.amount(p.fee)} (${f.eur(p.feeEur)}) paid to receive the coins is part of what they cost, so it counts when they are sold.`,
  'income.maybeBusiness': () =>
    'Counted as private. Mining or a node of your own run as a business would make it business income (Anlage G), and these coins would never become tax-free.',
  'income.newLot': (p: { taxFreeFrom: LocalDate | null; value: string }, f: Formatter) =>
    `The coins count as bought for ${f.eur(p.value)} on the day of receipt; ` +
    (p.taxFreeFrom ? `selling them is tax-free from ${f.date(p.taxFreeFrom)}.` : 'as a new holding (planned reform) they never become tax-free.'),

  /* derivatives (capital income) ---------------------------------------------- */
  'prediction.profit': (p: { amount: AssetAmount; wallet: string; date: LocalDate; rawLabel: string }, f: Formatter) =>
    `Profit of a prediction-market position: ${f.amount(p.amount)} paid out in “${p.wallet}” on ${f.date(p.date)}${p.rawLabel ? ` (file: “${p.rawLabel}”)` : ''}.`,
  'prediction.loss': (p: { amount: AssetAmount; wallet: string; date: LocalDate; rawLabel: string }, f: Formatter) =>
    `Loss of a prediction-market position: ${f.amount(p.amount)} lost in “${p.wallet}” on ${f.date(p.date)}${p.rawLabel ? ` (file: “${p.rawLabel}”)` : ''}.`,
  'prediction.paidOut': (p: { amount: AssetAmount; value: string; taxFreeFrom: LocalDate | null }, f: Formatter) =>
    `The ${f.amount(p.amount)} paid out count as bought for ${f.eur(p.value)} (market value) on this day; ` +
    (p.taxFreeFrom ? `selling them is tax-free from ${f.date(p.taxFreeFrom)}.` : 'as a new holding (planned reform) they never become tax-free.'),
  'prediction.stake': (p: { amount: AssetAmount }, f: Formatter) =>
    `The stake of a prediction-market position: ${f.amount(p.amount)} given for it, at market value.`,
  'prediction.stakeGiven': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `The ${f.amount(p.amount)} lost left “${p.wallet}” as the price of the position: giving coins for it disposes of them at market value — see the separate swap.`,
  'prediction.asSale': () =>
    'Counted as a private sale (setting): the shares of a position are tokens like other crypto assets, and closing the position — selling the shares, or redeeming them when the event is decided — sells them (§ 23 EStG). The export shows only the result: it is the gain or the loss. Disputed: the tax administration has said nothing about prediction markets.',
  'prediction.asDerivative': () =>
    'Counted as a forward transaction (setting): a share pays out if an event happens, like a binary option (§ 20 Abs. 2 Satz 1 Nr. 3 EStG), so the result is capital income. Disputed: the tax administration has said nothing about prediction markets.',
  'prediction.asBet': () =>
    'Counted as a bet (setting): winning or losing a bet is no income of any kind in German income tax (§ 2 EStG; Spiel und Wette, § 762 BGB), so the result counts nowhere and a loss is not deducted. Disputed: the tax administration has said nothing about prediction markets.',
  'holding.position': () =>
    'When the position was opened is not in the export: it counts as opened within the year before (positions on events seldom run longer), so the result is taxable.',
  'derivative.profit': (p: { amount: AssetAmount; wallet: string; date: LocalDate; rawLabel: string }, f: Formatter) =>
    `Derivative profit of ${f.amount(p.amount)} paid out in “${p.wallet}” on ${f.date(p.date)}${p.rawLabel ? ` (file: “${p.rawLabel}”)` : ''}.`,
  'derivative.loss': (p: { amount: AssetAmount; wallet: string; date: LocalDate; rawLabel: string }, f: Formatter) =>
    `Derivative loss of ${f.amount(p.amount)} taken from the collateral in “${p.wallet}” on ${f.date(p.date)}${p.rawLabel ? ` (file: “${p.rawLabel}”)` : ''}.`,
  'derivative.fee': (p: { amount: AssetAmount; wallet: string; date: LocalDate; rawLabel: string }, f: Formatter) =>
    `Fee of ${f.amount(p.amount)} for a derivative position charged in “${p.wallet}” on ${f.date(p.date)}${p.rawLabel ? ` (file: “${p.rawLabel}”)` : ''}.`,
  'derivative.feePaid': (p: { fee: AssetAmount; feeEur: string }, f: Formatter) =>
    `Trading fee charged with it: ${f.amount(p.fee)} = ${f.eur(p.feeEur)}.`,
  'derivative.rule': () =>
    'Futures, perpetuals, options, CFDs and margin positions settled in cash are forward transactions (Termingeschäfte): their realised result is capital income (§ 20 EStG), not a private sale.',
  'derivative.costs': (p: { fees: string }, f: Formatter) =>
    `Fees directly connected with the position (${f.eur(p.fees)}) reduce the result.`,
  'derivative.result': (p: { result: string; fees: string; net: string }, f: Formatter) =>
    `Capital income: result ${f.eur(p.result)} − fees ${f.eur(p.fees)} = ${f.eur(p.net)}.`,
  'derivative.newLot': (p: { amount: AssetAmount; value: string; taxFreeFrom: LocalDate | null }, f: Formatter) =>
    `The ${f.amount(p.amount)} received count as bought for ${f.eur(p.value)} (market value) on this day; ` +
    (p.taxFreeFrom ? `selling them is tax-free from ${f.date(p.taxFreeFrom)}.` : 'as a new holding (planned reform) they never become tax-free.'),
  'derivative.settledDisposal': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `The ${f.amount(p.amount)} were paid from the collateral in “${p.wallet}”: giving up coins counts as disposing of them at market value (setting) — see the separate disposal.`,
  'derivative.settledNeutral': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `The ${f.amount(p.amount)} left the collateral in “${p.wallet}” without being treated as a sale (setting).`,
  'derivative.settlementValue': (p: { amount: AssetAmount; value: string }, f: Formatter) =>
    `Market value of the ${f.amount(p.amount)} given up: ${f.eur(p.value)} (same price as the derivative result).`,
  'neutral.derivativeSettlement': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} left the collateral in “${p.wallet}” to settle a derivative loss or fee — not treated as a sale (setting).`,

  /* margin, loans, short sales -------------------------------------------- */
  'margin.rule': () =>
    'A margin trade with real coins is a purchase or sale like any other (§ 23 EStG). Disputed: the tax administration may see it as a derivative (§ 20 EStG).',
  'margin.fee': (p: { amount: AssetAmount; wallet: string; value: string }, f: Formatter) =>
    `Interest or fee of ${f.amount(p.amount)} (${f.eur(p.value)}) for margin positions charged in “${p.wallet}”.`,
  'margin.costs': (p: { count: number; total: string }, f: Formatter) =>
    p.count === 1 ? `A margin fee of ${f.eur(p.total)} belongs to this position.` : `${p.count} margin fees of ${f.eur(p.total)} in total belong to this position.`,
  'margin.feeOfSale': (p: { asset: string; date: LocalDate }, f: Formatter) =>
    `The file does not say which position it belongs to. It is counted as a cost of the ${p.asset} margin sale of ${f.date(p.date)}.`,
  'margin.feeWaiting': () => 'The position is still open at the end of the data: the fee becomes a cost when it is sold. Until then it reduces nothing.',
  'short.sold': (p: { amount: AssetAmount; wallet: string; lender: 'exchange' | 'loan' }, f: Formatter) =>
    `${f.amount(p.amount)} of the units sold were borrowed${p.lender === 'exchange' ? ` — “${p.wallet}” did not hold them, so the exchange lent them` : ''}: sold before they were bought (short sale). What they cost is the price of the units that replace them later; until then the result of this part is open and counts as 0 €.`,
  'short.cover': (p: { amount: AssetAmount; cost: string; sold: LocalDate; sales: number }, f: Formatter) =>
    `These ${f.amount(p.amount)}, bought for ${f.eur(p.cost)}, close the short position sold on ${f.date(p.sold)}${p.sales > 1 ? ` (and ${p.sales - 1} more)` : ''}: their price is the purchase cost of that sale, they do not stay as a holding.`,
  'short.covered': (p: { amount: AssetAmount; acquired: LocalDate; wallet: string; cost: string }, f: Formatter) =>
    `${f.amount(p.amount)} of the borrowed units were replaced by units bought on ${f.date(p.acquired)} in “${p.wallet}” for ${f.eur(p.cost)}: that is the purchase cost of this part.`,
  'short.coveredByOwn': (p: { amount: AssetAmount; acquired: LocalDate; wallet: string; cost: string }, f: Formatter) =>
    `${f.amount(p.amount)} of the borrowed units were replaced by units you already owned before the sale (bought ${f.date(p.acquired)} in “${p.wallet}” for ${f.eur(p.cost)}). You owned such coins when you sold, so the normal holding period of those units applies.`,
  'holding.short': (p: { sold: LocalDate; acquired: LocalDate; days: number }, f: Formatter) =>
    `Sold ${f.date(p.sold)}, bought ${p.days === 0 ? 'on the same day' : `${f.date(p.acquired)} (${days(p.days)} later)`}: sold before it was bought — always a private sale, there is no holding period → taxable.`,
  'holding.shortOpen': (p: { sold: LocalDate }, f: Formatter) =>
    `Borrowed units sold ${f.date(p.sold)} and not replaced yet: the result is open and counts as 0 € for now.`,
  'holding.borrowed': (p: { received: LocalDate }, f: Formatter) =>
    `Borrowed on ${f.date(p.received)}, never bought: selling them is a short sale without a holding period → taxable. Its result depends on what replacing them costs.`,
  'loan.received': (p: { amount: AssetAmount; wallet: string }, f: Formatter) => `Borrowed ${f.amount(p.amount)}, received in “${p.wallet}”.`,
  'loan.receivedRule': () => 'Borrowed assets have to be given back: receiving them is neither income nor a purchase.',
  'loan.repaid': (p: { amount: AssetAmount; wallet: string; owed: AssetAmount }, f: Formatter) =>
    `Paid back ${f.amount(p.amount)} of a loan from “${p.wallet}”; ${new Decimal(p.owed.amount).isZero() ? 'nothing is owed any more' : `still owed: ${f.amount(p.owed)}`}.`,
  'loan.repaidRule': () => 'Giving borrowed assets back in kind is not a sale.',
  'loan.returnedBorrowed': (p: { amount: AssetAmount }, f: Formatter) => `${f.amount(p.amount)} of them are the borrowed units themselves.`,
  'loan.replaced': (p: { amount: AssetAmount; sold: LocalDate; cost: string }, f: Formatter) =>
    `${f.amount(p.amount)} replace borrowed units sold on ${f.date(p.sold)}; their price of ${f.eur(p.cost)} is the purchase cost of that sale.`,
  'loan.exchanged': (p: { amount: AssetAmount; wallet: string; acquired: LocalDate }, f: Formatter) =>
    `${f.amount(p.amount)} were your own units (bought ${f.date(p.acquired)}), while the borrowed ones are still in “${p.wallet}”: those are yours now, with this purchase date and cost.`,
  'loan.interest': (p: { amount: AssetAmount }, f: Formatter) =>
    `${f.amount(p.amount)} were paid beyond the debt: interest. Paying it with coins disposes of them at market value; the interest itself is not deducted automatically.`,
  'loan.unknown': (p: { amount: AssetAmount }, f: Formatter) =>
    `No loan of this asset is in your data. Assumption: the ${f.amount(p.amount)} are treated like a payment — disposed of at market value.`,

  /* receipt tokens, pools, protocols --------------------------------------- */
  'receipt.entered': (p: { given: AssetAmount; received: AssetAmount; wallet: string; lots: number }, f: Formatter) =>
    `Deposited ${f.amount(p.given)} from “${p.wallet}” and received ${f.amount(p.received)} for them. ${p.lots === 1 ? 'One purchase lot keeps its date' : `${p.lots} purchase lots keep their dates`} and cost in the token.`,
  'receipt.returned': (p: { given: AssetAmount; received: AssetAmount[]; wallet: string; lots: number }, f: Formatter) =>
    `Gave ${f.amount(p.given)} back and received ${p.received.map((a) => f.amount(a)).join(' and ')} in “${p.wallet}”. The coins have the dates and cost they had before the deposit.`,
  'receipt.returnedUnknown': (p: { given: AssetAmount; received: AssetAmount; wallet: string; lots: number }, f: Formatter) =>
    `Gave ${f.amount(p.given)} back and received ${f.amount(p.received)} in “${p.wallet}”. What was once deposited for the token is not in your data; its date and cost continue in the coins.`,
  'receipt.rule': () => 'The token only stands for the deposited coins, which stay yours: neither a sale nor a purchase.',
  'receipt.poolRule': () => 'Putting coins into a liquidity pool and taking them out is treated as neutral (setting); only what the pool exchanged or earned counts.',
  'receipt.surplus': (p: { amount: AssetAmount; token: string }, f: Formatter) =>
    `${f.amount(p.amount)} more came back for ${p.token} than had been deposited: the yield for leaving the coins there.`,
  'receipt.lost': (p: { amount: AssetAmount }, f: Formatter) =>
    `${f.amount(p.amount)} less came back than had been deposited. They are gone without a sale, so their cost is not deductible.`,
  'pool.exchanged': (p: { missing: AssetAmount[]; surplus: AssetAmount[]; assumed: boolean }, f: Formatter) =>
    `${p.assumed ? 'Assumption: this was a liquidity pool. ' : ''}${p.missing.map((a) => f.amount(a)).join(' and ')} less came back than went in, and ${p.surplus.map((a) => f.amount(a)).join(' and ')} more: the pool exchanged one for the other. The sale price is the market value of what came back on top; pool fees are contained in it and cannot be separated.`,
  'protocol.deposit': (p: { amount: AssetAmount; wallet: string; place: string }, f: Formatter) =>
    `${f.amount(p.amount)} went from “${p.wallet}” into a protocol and are kept as “${p.place}” with their purchase dates and cost.`,
  'protocol.withdrawal': (p: { amount: AssetAmount; wallet: string; place: string }, f: Formatter) =>
    `${f.amount(p.amount)} came back from “${p.place}” to “${p.wallet}” with their purchase dates and cost.`,
  'protocol.rule': () => 'Coins locked in a protocol stay yours: neither a sale nor a purchase.',
  'protocol.surplus': (p: { amount: AssetAmount; place: string }, f: Formatter) =>
    `${f.amount(p.amount)} more came back from “${p.place}” than had been put in: the yield for leaving the coins there.`,
  'protocol.named': (p: { protocol: string }) =>
    `You named the protocol: “${p.protocol}”.`,
  'protocol.otherPlace': (p: { named: string | null; place: string }) =>
    `${p.named ? `The data name “${p.named}” for this return, but show no deposit there` : 'The data do not name the protocol of this return'}. Assumption: the coins come from “${p.place}”, which still held some.`,
  'protocol.gone': (p: { amount: AssetAmount; place: string }, f: Formatter) =>
    `${f.amount(p.amount)} of the deposit did not come back from “${p.place}”.`,
  'protocol.tookPledged': (p: { amount: AssetAmount; place: string }, f: Formatter) =>
    `${f.amount(p.amount)} of them were pledged in “${p.place}”. Assumption: a liquidation takes the pledged coins first, with their own purchase dates.`,
  'protocol.tookFrom': (p: { amount: AssetAmount; place: string }, f: Formatter) =>
    `The wallet did not hold ${f.amount(p.amount)} of them, but “${p.place}” did. Assumption: they came from there (e.g. liquidated collateral).`,

  /* NFTs ------------------------------------------------------------------- */
  'trade.linkedAcrossDays': (
    p: { out: AssetAmount; outWallet: string; inn: AssetAmount; inWallet: string; given: LocalDate; received: LocalDate },
    f: Formatter,
  ) =>
    `${f.amount(p.out)} left “${p.outWallet}” on ${f.date(p.given)}, ${f.amount(p.inn)} arrived in “${p.inWallet}” on ${f.date(p.received)}. ` +
    `The exchange counts as made when the coins given left — from then on the coins received were owed — and both are valued on that day.`,
  'trade.noRate': (p: { money: string }) => `There is no rate of ${p.money} for this day: the trade counts at the market price of the coin.`,
  'trade.nft': (p: { asset: string }) => `There is no market price for ${p.asset}; its value is that of what was given or received for it.`,
  'disposal.nft': (p: { asset: string }) => `${p.asset} is unique: its own purchase price and date count, not a first-in-first-out order.`,

  /* issues ---------------------------------------------------------------- */
  'issue.openShortSale': (p: { amount: AssetAmount; wallet: string; date: LocalDate; proceeds: string }, f: Formatter) =>
    `On ${f.date(p.date)} borrowed coins were sold in “${p.wallet}”: ${f.amount(p.amount)} for ${f.eur(p.proceeds)}. Up to the end of your data they were not replaced. The result of the sale is open (0 € for now); it belongs to the year of the sale once the loan is paid back.`,
  'issue.openMarginShort': (p: { amount: AssetAmount; wallet: string; date: LocalDate; proceeds: string }, f: Formatter) =>
    `On ${f.date(p.date)} ${f.amount(p.amount)} were sold short on margin in “${p.wallet}” for ${f.eur(p.proceeds)} and not bought back until the end of your data. The result is open (0 € for now).`,
  'issue.unknownLoan': (p: { amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `On ${f.date(p.date)} you paid back ${f.amount(p.amount)} in “${p.wallet}” for a loan that is not in your data. Until the loan is there, this counts as a payment with coins.`,
  'issue.incompleteDerivative': (p: { rawLabel: string; wallet: string; date: LocalDate }, f: Formatter) =>
    `Derivative row “${p.rawLabel}” in “${p.wallet}” on ${f.date(p.date)} has no amount for its result and was left out.`,
  /** `fee`: the coins were missing for a fee, nothing was sold. */
  'issue.missingHistory': (p: { amount: AssetAmount; wallet: string; date: LocalDate; fee?: true }, f: Formatter) =>
    p.fee
      ? `On ${f.date(p.date)} “${p.wallet}” paid a fee of ${f.amount(p.amount)} that it did not hold. Purchases or incoming transfers are probably missing, or the file already counts the fee in the amount that left.`
      : `On ${f.date(p.date)} “${p.wallet}” sold ${f.amount(p.amount)} more than it ever received. Purchases or incoming transfers are probably missing.`,
  'issue.outflowShortfall': (p: { amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `On ${f.date(p.date)} ${f.amount(p.amount)} left “${p.wallet}” although the wallet did not hold them according to your data.`,
  'issue.arrivedLater': (p: { amount: AssetAmount; wallet: string; seconds: number }, f: Formatter) =>
    `${f.amount(p.amount)} arrived in “${p.wallet}” ${after(p.seconds)} later. If the times of the two records differ (another time zone, another clock), these coins were there before and nothing is missing.`,
  'issue.missingPrice': (p: { amount: AssetAmount; date: LocalDate }, f: Formatter) =>
    isFiat(p.amount.asset)
      ? `No exchange rate for ${f.amount(p.amount)} on ${f.date(p.date)}. Coins traded for this money count at their own market price.`
      : `No price for ${f.amount(p.amount)} on ${f.date(p.date)}. The value was set to 0 €.`,
  'issue.uncertainPrice': (p: UncertainPriceParams, f: Formatter) =>
    `Two exchanges disagree about the price of ${f.amount(p.amount)} on ${f.date(p.date)}: ${p.pair} from ${p.provider} ${f.price(p.unitPrice)} (value ${f.eur(p.eur)}), ` +
    `${p.checkPair} from ${p.checkProvider} ${f.price(p.checkUnitPrice)} (value ${f.eur(p.checkEur)}), a difference of ${percent(p.deviation, f)}. ` +
    (p.quietSince
      ? `Nobody had traded ${p.pair} on ${p.provider} since ${priceMoment(p.quietSince)}: that is an old price. The value uses it all the same (the documented order).`
      : `Little trading or a single outlier can cause this. The value uses ${p.provider} (the documented order).`),
  'issue.oldPrice': (p: { amount: AssetAmount; date: LocalDate; provider: string; pair: string; unitPrice: string; eur: string; quietSince: string }, f: Formatter) =>
    `The price of ${f.amount(p.amount)} on ${f.date(p.date)} is an old one: nobody had traded ${p.pair} on ${p.provider} since ${priceMoment(p.quietSince)}, and no other exchange ` +
    `had a price to compare it with. The value uses the last one, ${f.price(p.unitPrice)} (value ${f.eur(p.eur)}).`,
  'issue.unmatchedDeposit': (p: { amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `${f.amount(p.amount)} arrived in “${p.wallet}” on ${f.date(p.date)} without a matching withdrawal.`,
  'issue.unmatchedWithdrawal': (p: { amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `${f.amount(p.amount)} left “${p.wallet}” on ${f.date(p.date)} without a matching deposit.`,
  /** `needs`: the sides the chosen type has, none if there is no such type; `has`: those of the transaction. */
  'issue.labelCorrectionIgnored': (p: { from: TxLabel; to: TxLabel; date: LocalDate; needs: 'in' | 'out' | 'both' | null; has: 'in' | 'out' | 'both' | 'fee' }, f: Formatter) =>
    `Your type change to “${TX_LABEL_NAMES_EN[p.to] ?? p.to}” (${f.date(p.date)}) was not applied: ${p.needs === null ? 'there is no such type' : `${{ in: 'that type is for coins that arrive', out: 'that type is for coins that leave', both: 'that type is for a trade, where something leaves and something arrives' }[p.needs]}, ${{ in: 'and here coins only arrived', out: 'and here coins only left', both: 'and here something left and something arrived', fee: 'and here only a fee was paid' }[p.has]}`}. It stays “${TX_LABEL_NAMES_EN[p.from]}”.`,
  'issue.unsupported': (p: { rawLabel: string; wallet: string; date: LocalDate }, f: Formatter) =>
    `“${p.rawLabel}” transaction in “${p.wallet}” on ${f.date(p.date)} is not supported yet and was left out of the calculation.`,
  'issue.typeWithoutSide': (p: { type: TxLabel; needs: 'in' | 'out' | 'both'; wallet: string; date: LocalDate }, f: Formatter) =>
    `The transaction in “${p.wallet}” on ${f.date(p.date)} was left out: its type “${TX_LABEL_NAMES_EN[p.type]}” needs ${{ in: 'something received and nothing given', out: 'something given and nothing received', both: 'something given and something received' }[p.needs]}.`,
  'issue.unusableAmount': (p: { value: string; wallet: string; date: LocalDate }, f: Formatter) =>
    `The row in “${p.wallet}” on ${f.date(p.date)} has an amount no transaction can have (${p.value}): it was left out.`,
  'issue.replacementMissing': (p: { wallet: string; date: LocalDate }, f: Formatter) =>
    `You replaced the transaction in “${p.wallet}” on ${f.date(p.date)} with an entry of your own that does not count either: it is not in the data, excluded, or replaced itself.`,
  'advice.replacementMissing': () => 'Undo the replacement, then the original transaction counts again; or enter yours anew. If neither should count, exclude the original, too.',
  'issue.incompleteTrade': (p: { wallet: string; date: LocalDate }, f: Formatter) =>
    `Trade in “${p.wallet}” on ${f.date(p.date)} has only one side and was left out.`,
  'issue.negativeFiat': (p: { asset: string; wallet: string; date: LocalDate; balance: string }, f: Formatter) =>
    `The ${p.asset} balance of “${p.wallet}” falls below zero on ${f.date(p.date)}: ${f.amount({ asset: p.asset, amount: p.balance })}. A payment into the account or a sale of coins is probably missing.`,
  'issue.giftReceived': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `Gift of ${f.amount(p.amount)} in “${p.wallet}”: the giver’s purchase date and cost are missing.`,
  'issue.moneyInterest': (p: { amount: AssetAmount; value: string; wallet: string; date: LocalDate }, f: Formatter) =>
    `${f.amount(p.amount)} interest in “${p.wallet}” on ${f.date(p.date)} (${f.eur(p.value)}) was paid on money, not on coins. It is capital income (Anlage KAP) and in none of these totals.`,
  'issue.hardForkSimplified': (p: { amount: AssetAmount; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} came to “${p.wallet}” from a hard fork, but on that day the wallet held none of the coins they were split from, according to your data. So they count as acquired on the day they arrived.`,
  'issue.crossWalletTrade': (
    p: { out: AssetAmount; outWallet: string; inn: AssetAmount; inWallet: string; date: LocalDate },
    f: Formatter,
  ) =>
    `On ${f.date(p.date)} ${f.amount(p.out)} left “${p.outWallet}” and ${f.amount(p.inn)} arrived in “${p.inWallet}” at the same time. Was this one purchase? Link them as a trade to use the real price.`,
  'issue.reportableTrade': (
    p: { out: AssetAmount; inn: AssetAmount; wallet: string; date: LocalDate; value: string; threshold: string },
    f: Formatter,
  ) =>
    `On ${f.date(p.date)} ${f.amount(p.out)} → ${f.amount(p.inn)} in “${p.wallet}”, a platform abroad: worth ${f.eur(p.value)}, more than ${f.eur(p.threshold)}. ` +
    `A trade of this size with a counterparty abroad may have to be reported to the Deutsche Bundesbank — a statistics duty, not part of the tax.`,
  'issue.delistingTrade': (p: { out: AssetAmount; inn: AssetAmount; wallet: string; taken: LocalDate; paid: LocalDate }, f: Formatter) =>
    `On ${f.date(p.taken)} the platform took ${f.amount(p.out)} out of “${p.wallet}” (delisted), on ${f.date(p.paid)} it credited ${f.amount(p.inn)}. ` +
    `Each counts on its own: the coins taken as sold at their market value, the coins credited as bought at theirs.`,
  'issue.moneyTransfer': (p: { out: AssetAmount; from: string; left: LocalDate; inn: AssetAmount; to: string; arrived: LocalDate }, f: Formatter) =>
    `${f.amount(p.out)} left “${p.from}” on ${f.date(p.left)}, and ${f.amount(p.inn)} arrived in “${p.to}” on ${f.date(p.arrived)}. ` +
    `They are not linked: what arrived counts as acquired that day at that day’s rate, and its holding period begins anew.`,
  'issue.ambiguousTransfer': (
    p: { amount: AssetAmount; from: string; date: LocalDate; linked: AssetAmount; linkedWallet: string; other: AssetAmount; otherWallet: string },
    f: Formatter,
  ) =>
    `On ${f.date(p.date)} ${f.amount(p.amount)} left “${p.from}” and were linked to the deposit of ${f.amount(p.linked)} in “${p.linkedWallet}”. ` +
    `But ${f.amount(p.other)} arriving in “${p.otherWallet}” fits just as well and stays unmatched (counted as a purchase at market value).`,
  'issue.unusualTradePrice': (
    p: { out: AssetAmount; outEur: string; inn: AssetAmount; innEur: string; wallet: string; date: LocalDate; times: number | null },
    f: Formatter,
  ) =>
    `Entered by hand: ${f.amount(p.out)} (about ${f.eur(p.outEur)} at the market) for ${f.amount(p.inn)} (about ${f.eur(p.innEur)}) in “${p.wallet}” on ${f.date(p.date)} — ` +
    `${p.times === null ? 'one side is worth next to nothing' : `one side is worth ${p.times} times the other`}. A misplaced decimal point or a coin on the wrong side looks like this.`,
  'issue.unusualSwapPrices': (
    p: { out: AssetAmount; outEur: string; outSource: string | null; inn: AssetAmount; innEur: string; innSource: string | null; wallet: string; date: LocalDate; times: number | null },
    f: Formatter,
  ) =>
    `Swapped in “${p.wallet}” on ${f.date(p.date)}: ${f.amount(p.out)}, at the market ${f.eur(p.outEur)}${p.outSource === null ? '' : ` (${p.outSource})`}, for ${f.amount(p.inn)}, at the market ${f.eur(p.innEur)}${p.innSource === null ? '' : ` (${p.innSource})`}. ` +
    `${p.times === null ? 'One side is worth next to nothing' : `One side is worth ${p.times} times the other`}, so one of the two prices is probably wrong: that of another coin with the same ticker, for example, or of a market with hardly any trading.`,
  'issue.unusualMoneyPrice': (
    p: { bought: boolean; coin: AssetAmount; money: AssetAmount; moneyEur: string; marketEur: string; source: string; wallet: string; date: LocalDate; times: number | null },
    f: Formatter,
  ) =>
    `${p.bought ? 'Bought' : 'Sold'} in “${p.wallet}” on ${f.date(p.date)}: ${f.amount(p.coin)} for ${p.money.asset === 'EUR' ? f.eur(p.moneyEur) : `${f.amount(p.money)} (${f.eur(p.moneyEur)})`}, at the market ${f.eur(p.marketEur)} (${p.source}). ` +
    `${p.times === null ? 'One of the two amounts is next to nothing' : `One of the two amounts is ${p.times} times the other`}. A misplaced decimal point, or the price of one coin in the place of the total, looks like this. The market price could also be that of another coin with the same ticker.`,
  'issue.fiatExchange': (p: { out: AssetAmount; inn: AssetAmount }, f: Formatter) =>
    `Currency exchange ${f.amount(p.out)} → ${f.amount(p.inn)} is not tracked (foreign-currency tracking is off).`,
  /** What the calculation took for granted while data is missing; part of every document. */
  'issue.assumedOwnWallet': () => 'Assumed: the coins are still yours, moved to a wallet not in the data; no sale.',
  'issue.assumedMarketPurchase': (p: { value: string | null }, f: Formatter) =>
    `Assumed: bought at the market value on the day they arrived${p.value === null ? '' : ` (${f.eur(p.value)})`}.`,
  'issue.assumedSwapPrices': (p: { out: AssetAmount; proceeds: string; inn: AssetAmount; cost: string }, f: Formatter) =>
    `Assumed: both prices are right; ${f.amount(p.out)} were sold for ${f.eur(p.proceeds)}, ${f.amount(p.inn)} cost ${f.eur(p.cost)}.`,
  'issue.assumedReliablePrice': (p: { asset: string; out: AssetAmount; inn: AssetAmount; value: string }, f: Formatter) =>
    `Assumed: the price of ${p.asset} is right, a coin traded in many large markets; ${f.amount(p.out)} were sold for ${f.eur(p.value)}, and ${f.amount(p.inn)} cost the same.`,
  'issue.cameBack': (p: { sent: AssetAmount; received: AssetAmount; wallet: string; left: LocalDate; back: LocalDate }, f: Formatter) =>
    `${f.amount(p.sent)} left “${p.wallet}” on ${f.date(p.left)} for a destination that is not in the data. ${f.amount(p.received)} arrived in the same wallet on ${f.date(p.back)} from a source that is not in the data.`,
  'issue.assumedCameBack': () => 'Assumed: the same coins came back. That is neither a sale nor a purchase; they keep their purchase dates and prices.',
  'issue.fittingLinks': (p: { left: { amount: AssetAmount; wallet: string; date: LocalDate }[]; arrived: { amount: AssetAmount; wallet: string; date: LocalDate }[] }, f: Formatter) =>
    `These may belong together: ${p.left.map((m) => `${f.amount(m.amount)} left “${m.wallet}” on ${f.date(m.date)}`).join(', ')}; ${p.arrived.map((m) => `${f.amount(m.amount)} arrived in “${m.wallet}” on ${f.date(m.date)}`).join(', ')}.`,
  'issue.assumedZeroCost': () => 'Assumed: acquired on the day of the sale for 0 €; the whole proceeds are taxable.',
  'issue.assumedNoCurrencyGain': () => 'Assumed: no currency gain on this part.',
  'issue.assumedGift': () => 'Assumed: cost 0 € and the day of arrival as the day of purchase.',
  'issue.assumedGiftOfMoney': () => 'Assumed: bought on the day of arrival for its value on that day.',
  'issue.giftOriginNotApplied': () => 'The giver’s purchases entered for it are not used: their amounts do not add up to the gift, or one is dated after it arrived.',

  /* What the user can do about a notice: for the screen, left out of documents ----------- */
  'advice.openMarginShort': () => 'If you bought them back, set the type of that purchase to “Margin trade”; if they were your own coins, their purchase is missing.',
  'advice.unknownLoan': () => 'Import the loan (“Loan received”).',
  'advice.reportableTrade': () =>
    'Check in the Bundesbank’s explanations on foreign-trade reporting whether it applies to you; reports go through its reporting portal (AMS), from 2025 by the 7th working day of the following month. If that day has passed, ask the Bundesbank whether and how to report afterwards.',
  'advice.delistingTrade': (p: { out: string; inn: string }) =>
    `If the ${p.inn} is what was paid for the ${p.out}, link the two as one trade: the ${p.out} then count as sold for it.`,
  'advice.moneyTransfer': () =>
    'If it is the same money, link the two as a transfer: it keeps the day and the cost it was acquired with. If it is other money, say so.',
  'advice.missingPrice': () => 'Enter the value manually.',
  'advice.uncertainPrice': () => 'Check which price is right and choose it.',
  'advice.oldPrice': () => 'Keep this price, or enter a better one and say where it comes from.',
  'advice.unmatchedDeposit': () => 'If it came from your own wallet, import that wallet; if you bought it elsewhere, link the payment.',
  'advice.unmatchedWithdrawal': () => 'If it went to your own wallet, import it; if you sold, spent or gave it away, change its type.',
  'advice.restOutside': () => 'If they reached a wallet of yours too, link that deposit to the same withdrawal as well.',
  'advice.arrivedMore': () => 'If they came from another withdrawal of yours, link it to the same deposit as well.',
  'advice.cameBack': () => 'If they are the same coins, confirm it. If you sold them outside and these are new ones, undo the link and set the type of the withdrawal.',
  'advice.fittingLinks': () => 'If they are the same coins, link them: they keep their purchase dates and prices.',
  'advice.giftReceived': () => 'Enter the giver’s purchase date and cost to get the correct holding period.',
  'advice.feeKeptBack': () =>
    'If the platform kept this fee back from the reward, only what arrived counts: leave this transaction out and enter the amount that arrived by hand, without a fee.',
  'issue.accepted': () => 'You looked at this and left it as calculated.',
  'issue.confirmed': (p: { what: ConfirmedAssumption }) =>
    ({
      'protocol-surplus': 'You confirmed: this is the yield of the protocol, no deposit is missing.',
      'transfer-loss': 'You confirmed: the difference was the fee of this transfer.',
      'transfer-rest': 'You confirmed: what did not arrive was no fee; the coins are somewhere else or lost.',
      'came-back': 'You confirmed: the same coins came back.',
      'business-question': 'You stated: done now and then, no business.',
      'same-coin-trade': 'You confirmed: the coins were only moved.',
      'unusual-trade-price': 'You confirmed: the two sides are right, although they are worth very different amounts.',
      'protocol-mix': 'You confirmed: all these deposits are in one protocol.',
      'protocol-rest': 'You confirmed: the rest is still in the protocol.',
      'protocol-gone': 'You stated: the rest will not come back.',
      'lost-coins': 'You confirmed: these coins are lost, and no loss is deducted.',
      'forced-liquidation': 'You confirmed: this liquidation counts as a sale.',
      'loan-view': 'You confirmed: borrowing counts as no purchase and paying back as no sale.',
      'pool-view': 'You confirmed: joining and leaving the pool count as no swap.',
      'prediction-market': 'You confirmed: this result counts in the view chosen here.',
      'hard-fork-simplified': 'You confirmed: these coins count as acquired for 0 € on the day of receipt.',
      'money-interest': 'You stated: this interest is looked after outside this calculation.',
      'foreign-currency': 'You stated: this currency exchange is looked after outside this calculation.',
      'reportable-trade': 'You stated: the question of a report to the Bundesbank is settled.',
      'unmatched-withdrawal': 'You stated: these coins went to a wallet of your own that is not in the data.',
      'possible-cross-wallet-trade': 'You stated: these are two different transactions, no trade.',
      'possible-delisting-trade': 'You stated: the payment was not for the coins taken on delisting.',
      'own-money': 'You stated: this money was your own, from outside the accounts in the data.',
      // confirmed: end
    } satisfies Record<ConfirmedAssumption, string>)[p.what],
  'issue.protocolSurplus': (p: { amount: AssetAmount; most: AssetAmount; place: string; value: string }, f: Formatter) =>
    `${f.amount(p.amount)} (${f.eur(p.value)}) came back from “${p.place}” on top of what had been put in. At most ${f.amount(p.most)} had been there: a deposit is probably missing in the data.`,
  'issue.assumedProtocolYield': () =>
    'Assumed: it is the yield for leaving the coins there, income at its value on the day.',
  'advice.protocolSurplus': () =>
    'If a deposit into the protocol is missing, add it or import the wallet it came from. If it really is the yield, confirm it.',
  'issue.transferLoss': (p: { missing: AssetAmount; sent: AssetAmount; from: string; to: string; value: string | null; share: string }, f: Formatter) =>
    `Of ${f.amount(p.sent)} sent from “${p.from}”, ${f.amount(p.missing)} (${p.value === null ? '' : `${f.eur(p.value)}, `}${f.num(p.share)} %) did not arrive in “${p.to}”. A network fee is rarely that high.`,
  'issue.assumedNoTransferFee': () =>
    'Assumed: both rows are one transfer, and the coins that did not arrive went to nobody in return for something: they are not sold.',
  'advice.transferLoss': () =>
    'Look the transaction up in the wallet or the exchange. If it was the fee, say so: then these coins count as sold at their market value. If they are somewhere else or lost, confirm that; if the two rows are different movements, undo the link.',
  'issue.businessQuestion': (p: { count: number; year: number; value: string }, f: Formatter) =>
    `${p.count === 1 ? 'One reward' : `${p.count} rewards`} for mining or a node of your own in ${p.year}, worth ${f.eur(p.value)}. Done repeatedly and fit to make a profit, this is a business (§ 15 EStG), whatever the amount.`,
  'issue.assumedNoBusiness': () =>
    'Assumed: done now and then, no business. The rewards are other income (§ 22 Nr. 3), the coins private.',
  'advice.businessQuestion': () =>
    'What counts: for how long you did it, whether you bought equipment for it, whether a profit is left after power and wear, whether a business is registered.',
  'advice.servicesCosts': () =>
    'Did you have costs for this income (hardware, power, software), or other income of this kind (commissions, letting things now and then)? State both: the exemption limit is tested on all of it after costs.',
  'issue.sameCoinTrade': (p: { out: AssetAmount; inn: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `${f.date(p.date)}, “${p.wallet}”: ${f.amount(p.out)} given and ${f.amount(p.inn)} received in one trade, the same coin on both sides.`,
  'sameCoin.noSale': () =>
    'A coin exchanged for the same coin is no sale: a sale needs somebody else who gets the coins, or another coin in return. Purchase dates and costs stay.',
  'sameCoin.less': (p: { amount: AssetAmount }, f: Formatter) =>
    `${f.amount(p.amount)} less came back: counted as the fee of this move.`,
  'sameCoin.more': (p: { amount: AssetAmount; value: string }, f: Formatter) =>
    `${f.amount(p.amount)} more came back: where they come from is not known, so they count as bought at their market value (${f.eur(p.value)}).`,
  'advice.sameCoinTrade': () =>
    'If it was a move, confirm it. If two different coins share the name, or it was a sale and a purchase, leave this row out and enter by hand what happened.',
  'advice.typeWithoutSide': () => 'Choose a type that fits what was given and received, or leave the transaction out and enter it by hand.',
  'advice.unusableAmount': () =>
    'Look the amount up at the source. Then leave this row out and enter the transaction by hand.',
  'issue.protocolMix': (p: { amount: AssetAmount; place: string; yield: AssetAmount; value: string | null }, f: Formatter) =>
    `${f.amount(p.amount)} came back from “${p.place}”, where several deposits were open. That is one of them and ${f.amount(p.yield)}${p.value ? ` (${f.eur(p.value)})` : ''} more. The data do not say which protocol each deposit is in.`,
  'issue.protocolMixPool': (p: { amount: AssetAmount; place: string; kept: AssetAmount[] }, f: Formatter) =>
    `${f.amount(p.amount)} came back from “${p.place}”, where several deposits were open. ${p.kept.map((a) => f.amount(a)).join(' and ')} count as kept and exchanged by the pool, but part of them may lie in another protocol.`,
  'issue.assumedOneProtocol': () =>
    'Assumption: all of it is one protocol. The coins put in come back first; a yield counts only when more came back than all the deposits together.',
  'advice.protocolMix': () =>
    'If these were different protocols, choose the deposit that came back. If it is one and the same, confirm it.',
  'issue.protocolRest': (p: { rest: AssetAmount; most: AssetAmount; place: string; date: LocalDate; costEur: string }, f: Formatter) =>
    `At most ${f.amount(p.most)} had been in “${p.place}”. After the last return on ${f.date(p.date)}, ${f.amount(p.rest)} is still open there (bought for ${f.eur(p.costEur)}).`,
  'issue.assumedStillThere': () =>
    'Assumption: they are still there and yours. They count among your holdings.',
  'advice.protocolRest': () =>
    'If they are still in the protocol, confirm it. If the protocol gave back less for good (a loss, a penalty, a hack), say that the rest will not come back.',
  'advice.moneyInterest': () =>
    'If no German tax was withheld, the interest has to be declared in Anlage KAP: count it as other capital income of the year. If tax was withheld, as a German bank does, nothing is left to do. If it is a reward for coins, its type is staking.',
  'advice.ambiguousTransfer': () => 'Check which wallet really received the coins.',
  'advice.unusualTradePrice': () =>
    'If the numbers are right (a P2P or OTC price, for example), confirm them. If one of them is wrong, correct the entry.',
  'advice.unusualMoneyPrice': () => 'Compare the amounts with the statement of the platform. If one is wrong, correct the trade. If they are right (a private sale, for example), confirm them.',
  'advice.unusualSwapPrices': () =>
    'State what the swap was worth: as a rule the value of the better-known coin of the two. If both prices are right (a coin with a wild price, a large order in a small market), confirm that.',

  /* what an issue means for the tax ------------------------------------------ */
  'impact.missingHistory': (p: { gain: string; year: number }, f: Formatter) =>
    `The missing coins count as bought for 0 € on the day of sale: ${f.eur(p.gain)} of the gain in ${p.year} rests on this assumption. With the real purchase the gain is lower — by up to that amount.`,
  'impact.protocolSurplus': (p: { value: string; year: number }, f: Formatter) =>
    `Income of ${f.eur(p.value)} in ${p.year} rests on this. If a deposit is missing, these are your own coins: no income, and they keep the date and price of their purchase.`,
  'impact.transferLoss': (p: { gain: string; year: number }, f: Formatter) =>
    `Counted as no sale. As the fee of the transfer, these coins would count as sold: a taxable result of ${f.eur(p.gain)} in ${p.year}.`,
  'impact.businessQuestion': (p: { value: string; year: number; gain: string; sold: boolean }, f: Formatter) =>
    `As a business: the ${f.eur(p.value)} of ${p.year} would be business income (Anlage G) instead of other income${p.sold ? `, and the result of selling these coins so far (${f.eur(p.gain)}) would be taxable there in full` : ''}. How much tax that means depends on the costs of the business.`,
  'impact.sameCoinTrade': (p: { value: string }, f: Formatter) =>
    `Nothing is taxed for it now. A sale of these coins would have to be calculated at their value that day (${f.eur(p.value)}).`,
  'impact.protocolMix': (p: { value: string; year: number }, f: Formatter) =>
    `If one deposit came back in full, about ${f.eur(p.value)} were its yield in ${p.year}, and so much less is yield later.`,
  'impact.protocolMixPool': () =>
    'With another deposit the pool would have exchanged other amounts: the gain of this exchange, and its year, would differ.',
  'impact.noDisposal': () => 'No sale: the coins left without a disposal (transfer, gift, loss). As long as they count as bought before, the missing purchase changes no result.',
  'impact.missingMoney': (p: { year: number }) =>
    `No gain is assumed for the missing money. If it was bought within the year before at another exchange rate, the difference is a gain or a loss in ${p.year}.`,
  'impact.noGainAssumed': () => 'No gain is assumed for the missing units, so no tax amount depends on them.',
  'impact.zeroCostSold': (p: { gain: string; years: string }, f: Formatter) =>
    `These coins count as acquired for 0 € on the day of receipt. Of them, units sold within a year so far: ${f.eur(p.gain)} gain rests on that assumption (${p.years}).`,
  'impact.zeroCostNotSold': () =>
    'These coins count as acquired for 0 € on the day of receipt. None of them was sold within a year so far — no tax amount depends on it yet.',
  'impact.givenMoneySpent': (p: { gain: string; years: string }, f: Formatter) =>
    `This money counts as acquired on the day of receipt for its value on that day. Of it, amounts spent within a year so far: a result of ${f.eur(p.gain)} rests on that assumption (${p.years}).`,
  'impact.givenMoneyNotSpent': () =>
    'This money counts as acquired on the day of receipt for its value on that day. None of it was spent within a year so far — no tax amount depends on it yet.',
  'impact.possibleIncome': (p: { value: string; year: number }, f: Formatter) =>
    `Counted as a purchase at market value (${f.eur(p.value)}) — no tax. If it was a reward (staking, interest, a bonus), it is income of ${f.eur(p.value)} in ${p.year}. An airdrop is income only if you did something for it.`,
  'impact.purchasedElsewhere': (p: { value: string }, f: Formatter) =>
    `Counted as a purchase at market value (${f.eur(p.value)}). Money left another wallet at the same moment, probably for this purchase. Linked as one trade, the coins count as bought for what was paid.`,
  'impact.depositSold': (p: { gain: string; year: number }, f: Formatter) =>
    `Units of it were sold within a year in ${p.year} with a gain of ${f.eur(p.gain)}, computed from the market value on arrival. With the real purchase date and price that gain changes — if the coins were bought more than a year earlier, it is tax-free.`,
  'impact.possibleSale': (p: { value: string; gain: string; year: number }, f: Formatter) =>
    `Counted as a move to your own wallet — no tax. If you sold or spent the coins (value ${f.eur(p.value)}), ` +
    (Math.abs(Number(p.gain)) < 0.005
      ? 'that would bring neither a gain nor a loss.'
      : `the units held one year or less would give a taxable result of ${f.eur(p.gain)} in ${p.year}.`),
  'impact.possibleSaleTaxFree': (p: { value: string }, f: Formatter) =>
    `Counted as a move to your own wallet. Even if you sold or spent the coins (value ${f.eur(p.value)}): every unit was held longer than one year — tax-free.`,
  'impact.possibleSaleUnheld': (p: { amount: AssetAmount }, f: Formatter) =>
    `The wallet did not hold ${f.amount(p.amount)} of it according to your data: in a sale these units would count as bought for 0 €, until their purchase is found.`,
  'impact.withdrawalWithoutHoldings': () =>
    'The wallet held none of these coins according to your data, so the gain of a possible sale cannot be computed — first find the missing purchase or deposit.',
  'impact.crossWalletPrice': (p: { paid: string; market: string }, f: Formatter) =>
    `The coins count as bought at market value (${f.eur(p.market)}) instead of the ${f.eur(p.paid)} paid. The difference changes the gain when they are sold within a year.`,
  'impact.delistingPrice': (p: { paid: string; market: string }, f: Formatter) =>
    `The coins taken count as sold at their market value (${f.eur(p.market)}) instead of the ${f.eur(p.paid)} paid for them. The difference changes the gain if they were held for a year or less.`,
  /** The coin taken has no price: its sale counts with 0 € until it is linked. */
  'impact.delistingUnpriced': (p: { coin: string; paid: string }, f: Formatter) =>
    `There is no market price for ${p.coin} on that day, so the coins taken count as sold for 0 €. Linked, they count as sold for what was paid for them: ${f.eur(p.paid)}.`,
  'impact.delistingYear': (p: { year: number; soldYear: number }) =>
    `As one trade, the gain or loss counts in ${p.year}, the year the payment came, and no longer in ${p.soldYear}.`,
  'impact.moneyLinked': (p: { year: number; now: string; then: string }, f: Formatter) =>
    `Linked, the money that arrived keeps the day and the cost it was acquired with: what was spent or exchanged of it in ${p.year} adds ${f.eur(p.then)} to the taxable result instead of ${f.eur(p.now)}.`,
  'impact.moneyLinkedNotSold': () => 'Nothing of what arrived has changed a taxable result so far. Linked, the money keeps the day and the cost it was acquired with.',
  'impact.ambiguousDeposit': (p: { value: string | null }, f: Formatter) =>
    p.value === null
      ? 'The other deposit counts as a purchase at market value; its value is not known.'
      : `The other deposit counts as a purchase at market value (${f.eur(p.value)}). If both are the same coins, they are counted twice.`,
  'impact.unusualTradePrice': (p: { difference: string }, f: Formatter) =>
    `The calculation uses these numbers. If one of them is wrong, a sale price or a purchase price changes by up to ${f.eur(p.difference)}.`,
  'impact.onePriceForBoth': (p: { difference: string }, f: Formatter) =>
    `Both sides count with the same value. If the other price is right, or both are, a sale price or a purchase price changes by up to ${f.eur(p.difference)}.`,
  'impact.cameBack': (p: { value: string; date: LocalDate }, f: Formatter) =>
    `If they were other coins, those that arrived count as bought on ${f.date(p.date)} for ${f.eur(p.value)}, and what is sold of them within a year has another gain.`,
  'impact.linked': (p: { year: number; now: string; then: string }, f: Formatter) =>
    `Linked, the coins that arrived keep the purchase dates and prices of those that left: what was sold of them in ${p.year} adds ${f.eur(p.then)} to the taxable result instead of ${f.eur(p.now)}.`,
  'impact.linkedArrival': () => 'Linked with what arrived, they were never sold; the question about the arrival says what that changes.',
  'impact.linkedNotSold': () => 'None of what arrived counts as sold within a year so far. Linked, the coins keep their purchase dates and prices, and the oldest in the wallet are sold first.',
  'impact.unknownValue': () => 'The value is not known, so its effect on the tax cannot be computed; it counts as 0 € until you enter it.',
  /** Money for which no rate is published. */
  'impact.unknownRate': () =>
    'Until you enter a value, coins traded for this money count at their own market price. At the rate really paid, the gain can be higher or lower.',
  'impact.priceDoubt': (p: { value: string; checkValue: string }, f: Formatter) =>
    `At the other exchange’s price the value would be ${f.eur(p.checkValue)} instead of ${f.eur(p.value)}.`,
  'impact.oldPrice': (p: { value: string }, f: Formatter) =>
    `What the coins were really worth is not known: the result counts them with ${f.eur(p.value)} until you enter another price.`,
  'impact.oldPriceHeld': (p: { value: string }, f: Formatter) => `No taxable result rests on these ${f.eur(p.value)}: another price changes no tax so far.`,
  'impact.notCalculated': (p: { value: string | null }, f: Formatter) =>
    p.value === null
      ? 'Left out of the calculation; its value is not known.'
      : `Left out of the calculation: its value of ${f.eur(p.value)} is not included anywhere.`,
  'impact.labelIgnored': () => 'The imported type is used; whether that changes the tax depends on what the transaction really was.',
  'impact.together': (p: { year: number }) => `Alone this changes no tax. Together with the other open questions of ${p.year} it may: limits apply to the sum of a year.`,
  'impact.foreignMoney': () => 'This exchange is in no tax amount. If foreign currencies are counted (a setting), all exchanges and payments in them count together:',
  'impact.possibleRewardMissing': (p: { value: string; year: number }, f: Formatter) =>
    `If the missing coins were a reward (staking, interest), ${f.eur(p.value)} would be other income in ${p.year}.`,
  'impact.olderFirst': (p: { year: number; now: string; then: string }, f: Formatter) =>
    `The oldest coins are sold first. If these had been bought before the others, the sales of ${p.year} would have taken them first and add ${f.eur(p.then)} to the taxable result instead of ${f.eur(p.now)}.`,
  'impact.loanLater': (p: { year: number; now: string; then: string }, f: Formatter) =>
    `With the loan in the data, your own coins would still have been there, and the later sales of ${p.year} would have taken them: they add ${f.eur(p.then)} to the taxable result then instead of ${f.eur(p.now)}.`,
  'impact.costOpen': (p: { sold: string }, f: Formatter) =>
    `Of what was sold within a year, ${f.eur(p.sold)} may be coins whose purchase price is not known. If they were bought for more, that is a loss you can offset.`,
  'impact.asTwo': (p: { income: string; incomeYear: number; gain: string | null; gainYear: number }, f: Formatter) =>
    `Each end is then a question of its own. What arrived would be income of ${f.eur(p.income)} in ${p.incomeYear} if it was a reward.` +
    (p.gain === null ? '' : ` What left would give a taxable result of ${f.eur(p.gain)} in ${p.gainYear} if it was sold.`),
  'impact.noTransfer': () => 'What left and what arrived may also be two movements that have nothing to do with each other.',
  'impact.notTaxedAsFee': () => 'As the fee of the transfer these coins would be sold, and tax-free: all of them were held longer than one year.',
  'impact.protocolRest': () =>
    'As long as these coins are still there, they change no tax amount. If they will not come back, they count as lost, and whether that loss is deducted is a question of its own.',
  'impact.missingMoneyIn': () => 'A missing payment into this account changes no tax. A missing sale of coins would: its gain may be taxable.',
  'impact.missingMoneySpent': (p: { asset: string }) =>
    `${p.asset} from this account was spent or exchanged, and what the missing part had been bought for is not known. At another exchange rate the difference is a gain or a loss.`,
  'impact.otherSalePrice': () =>
    'That is at the market price of the day. If you sold the coins for another amount, or lost them and want the loss to count, the result is another one: then answer this question.',
  'impact.noTaxEffect': () => 'Does not change any tax amount.',
  'impact.openShort': (p: { proceeds: string }, f: Formatter) =>
    `The gain or loss of this sale (sale price ${f.eur(p.proceeds)}) is not known until the coins are replaced; it counts as 0 €.`,
  'impact.unknownLoan': (p: { gain: string }, f: Formatter) =>
    `A taxable result of ${f.eur(p.gain)} comes from this assumption; paying back a loan is no sale.`,
  'impact.taxPrivateSales': (p: { year: number; before: string; after: string; limit: string; taxableBefore: string; taxableAfter: string; changes: boolean }, f: Formatter) =>
    `Private sales ${p.year}: net result ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, TAXABLE, `exemption limit ${f.eur(p.limit)}, before losses of other years are deducted`)}.`,
  'impact.taxOtherIncome': (p: { year: number; before: string; after: string; limit: string; taxableBefore: string; taxableAfter: string; changes: boolean }, f: Formatter) =>
    `Other income ${p.year}: ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, TAXABLE, `exemption limit ${f.eur(p.limit)}`)}.`,
  'impact.taxCapital': (p: { year: number; before: string; after: string; allowance: string; taxableBefore: string; taxableAfter: string; changes: boolean }, f: Formatter) =>
    `Capital income ${p.year}: ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, { ...TAXABLE, taxable: `taxable after the allowance of ${f.eur(p.allowance)}:` }, 'before losses of other years are deducted')}.`,

  /* the range of a year's result --------------------------------------------- */
  'range.result': (p: { pot: TaxPot; year: number; result: string; low: string; high: string }, f: Formatter) =>
    `${{ 'private-sales': 'Private sales', 'other-income': 'Other income', 'capital-income': 'Capital income' }[p.pot]} ${p.year}: ${f.eur(p.result)} as calculated; with other answers to the open questions between ${f.eur(p.low)} and ${f.eur(p.high)}.`,
  'range.method': () =>
    'For each end every open question gets the answer that moves the result further that way; what two questions are about counts once. The answers are those the data allows to put in euros: missing coins, for example, as sold without a taxable gain — had they cost more than they were sold for, the result would be lower still. Losses carried from or to other years are left out.',

  /* another calculation compared with this one -------------------------------- */
  'compare.way': (p: { way: WayId; wallet: string | null }) =>
    ({
      'transfers-sold': 'Moves between your own wallets count as a sale and a new purchase',
      'transfers-new-purchase': 'Coins that arrive in another wallet of yours count as bought that day',
      'one-queue': 'All wallets are one queue: the oldest coins are sold first, wherever they are',
      'queue-per-wallet': 'Every wallet has a queue of its own',
      'last-in-first-out': 'The coins bought last are sold first (LIFO)',
      'average-cost': 'An average purchase price instead of the single purchases',
      'fees-left-out': 'Fees are left out',
      'fee-coins-not-sold': 'Coins paid as a fee do not count as sold',
      'swap-fee-in-cost': 'The fee of a swap is part of the price of the new coin',
      'swap-fee-in-sale': 'The fee of a swap lowers the gain at once',
      'swaps-not-sold': 'Swapping one coin for another does not count as a sale',
      'rewards-cost-nothing': 'Rewards have a purchase price of 0 €',
      'rewards-left-out': 'Rewards are missing',
      'tax-free-too': 'Gains after more than a year are counted too',
      'rewards-added': 'Rewards are added to the result of the sales',
      'wallet-left-out': `“${p.wallet}” is missing`,
    } satisfies Record<WayId, string>)[p.way],
  'compare.here': (p: { way: WayId; wallet: string | null }) =>
    ({
      'transfers-sold': 'Moving coins between your own wallets is no sale: they keep the date and the price of their purchase.',
      'transfers-new-purchase': 'Moving coins between your own wallets is no new purchase: they keep the date and the price of the first one.',
      'one-queue': 'Here every wallet has a queue of its own, as in the BMF letter: a sale takes the oldest coins of the wallet they leave. Nothing needs to be changed here.',
      'queue-per-wallet': 'Here all wallets count as one queue: that is what your settings say. The BMF letter looks at every wallet by itself.',
      'last-in-first-out': 'Here the coins bought first are sold first, as in the BMF letter.',
      'average-cost': 'For the cost the BMF letter allows both: the average price of a wallet or first in, first out. This calculation uses first in, first out for cost and holding period. A method stays with a coin in a wallet until all of it is sold: if earlier returns used the average price, the years do not fit together.',
      'fees-left-out': 'Here the fees of a purchase raise its cost and the fees of a sale lower the gain.',
      'fee-coins-not-sold': 'Here coins paid as a fee count as sold at their market value. The BMF letter does not say so explicitly; there is another view.',
      'swap-fee-in-cost': 'Here the fee of a swap is a cost of the sale and counts at once. In the price of the new coin it counts only when that is sold.',
      'swap-fee-in-sale': 'Here the fee of a swap is part of the price of the new coin: that is what your settings say.',
      'swaps-not-sold': 'A swap is a sale of the coin given and a purchase of the coin received, both at market value. The holding period of the new coin starts that day.',
      'rewards-cost-nothing': 'Here a reward is income at its value on the day it arrives, and that value is its purchase price. At 0 € the same value would be counted twice: as income and as a gain.',
      'rewards-left-out': 'Here rewards are coins like the others: income when they arrive, and sold when it is their turn.',
      'tax-free-too': 'Coins held for more than a year are sold tax-free. Their gains are shown, but they are not in the taxable result.',
      'rewards-added': 'Rewards are income of another kind with an exemption limit of their own. Here they stand beside the sales, not in their result.',
      'wallet-left-out': `Here “${p.wallet}” is included. This is no question of rules: its transactions belong in both calculations or in neither.`,
    } satisfies Record<WayId, string>)[p.way],
  'compare.advice': (p: { way: AdvisedWay }) =>
    ({
      'transfers-sold': 'Did one of these moves go to somebody else? Then undo the link in its details.',
      'transfers-new-purchase': 'Did one of these moves come from somebody else? Then undo the link in its details.',
      'queue-per-wallet': 'Queues per wallet are an option in the settings.',
      'fee-coins-not-sold': 'The other view is an option in the settings.',
      'swap-fee-in-cost': 'The other view is an option in the settings.',
      'swap-fee-in-sale': 'The other view is an option in the settings.',
      'wallet-left-out': 'Look whether its transactions are in your table.',
    } satisfies Record<AdvisedWay, string>)[p.way],

  /* balance check --------------------------------------------------------------- */
  'balance.stated': (
    p: { wallet: string; date: LocalDate; stated: AssetAmount; calculated: AssetAmount; difference: AssetAmount; closed: boolean },
    f: Formatter,
  ) =>
    p.closed
      ? `You marked “${p.wallet}” as closed: on ${f.date(p.date)} it held no ${p.stated.asset}. Calculated: ${f.amount(p.calculated)}.`
      : `On ${f.date(p.date)} “${p.wallet}” held ${f.amount(p.stated)} according to you. Calculated: ${f.amount(p.calculated)}.`,
  'balance.match': (p: { tolerance: AssetAmount }, f: Formatter) => `The balances match (within ±${f.amount(p.tolerance)}, the precision of the entry).`,
  'balance.more': (p: { difference: AssetAmount }, f: Formatter) =>
    `The real balance is ${f.amount(p.difference)} higher: purchases, deposits or rewards are probably missing from the data.`,
  'balance.less': (p: { difference: AssetAmount }, f: Formatter) =>
    `The real balance is ${f.amount(p.difference)} lower: sales, withdrawals or fees are probably missing from the data.`,
  'balance.fromFile': (p: { wallet: string; date: LocalDate; stated: AssetAmount; calculated: AssetAmount; difference: AssetAmount; file: string; blockchain: boolean }, f: Formatter) =>
    `On ${f.date(p.date)} “${p.wallet}” held ${f.amount(p.stated)} according to ${p.blockchain ? `the blockchain (reading “${p.file}”)` : `the file “${p.file}”`}. Calculated: ${f.amount(p.calculated)}.`,
  'balance.fileMatch': (p: { tolerance: AssetAmount }, f: Formatter) => `The balances match (within ±${f.amount(p.tolerance)}): up to then nothing is missing and nothing counts twice.`,
  'balance.fileMore': (p: { difference: AssetAmount; blockchain: boolean }, f: Formatter) =>
    `According to ${p.blockchain ? 'the blockchain' : 'the exchange'} it is ${f.amount(p.difference)} more: purchases, deposits or rewards are missing from the data, or a sale or withdrawal counts twice.`,
  'balance.fileLess': (p: { difference: AssetAmount; blockchain: boolean }, f: Formatter) =>
    `According to ${p.blockchain ? 'the blockchain' : 'the exchange'} it is ${f.amount(p.difference)} less: sales, withdrawals or fees are missing from the data, or a purchase or deposit counts twice.`,
  'balance.since': (p: { date: LocalDate }, f: Formatter) => `The difference begins around ${f.date(p.date)}.`,
  'impact.balanceMore': (p: { value: string | null }, f: Formatter) =>
    `Missing incoming coins${p.value === null ? '' : ` worth about ${f.eur(p.value)}`}: as rewards they are income; as purchases or own coins from elsewhere they change the gain of later sales.`,
  'impact.balanceLess': (p: { value: string | null }, f: Formatter) =>
    `Missing outgoing coins${p.value === null ? '' : ` worth about ${f.eur(p.value)}`}: a sale of coins held one year or less is taxable, and coins paid as a fee count as sold too; a move to an own wallet changes no tax.`,

  /* thresholds & report ----------------------------------------------------- */
  'threshold.below': (p: { amount: string; limit: string }, f: Formatter) =>
    `${f.eur(p.amount)} is below the exemption limit of ${f.eur(p.limit)} → completely tax-free (if you have no other income of this kind).`,
  'threshold.above': (p: { amount: string; limit: string }, f: Formatter) =>
    `${f.eur(p.amount)} reaches the exemption limit of ${f.eur(p.limit)} → the full amount is taxable (it is a limit, not an allowance).`,
  'threshold.loss': (p: { amount: string; limit: string }, f: Formatter) =>
    `Net result ${f.eur(p.amount)}: no taxable gain. The limit of ${f.eur(p.limit)} does not matter.`,
  'threshold.servicesLoss': (p: { loss: string }, f: Formatter) =>
    `The costs are ${f.eur(p.loss)} higher than the income: nothing is taxable. This loss reduces no other income, only income of this kind of the year before or of later years (§ 22 Nr. 3 Satz 3, 4 EStG); it is not carried over here.`,
  'threshold.none': (p: { amount: string; limit: string }, f: Formatter) =>
    `No income of this kind (${f.eur(p.amount)}); limit ${f.eur(p.limit)}.`,
  'report.income.lossOfOtherYear': (p: { amount: string; taxable: string }, f: Formatter) =>
    `Not calculated: in another year the costs of such income were higher than the income. That loss can reduce the ${f.eur(p.taxable)} taxable here by up to ${f.eur(p.amount)} (§ 22 Nr. 3 Satz 4, § 10d EStG). Declare the loss in its year, so that the tax office records it and deducts it here.`,
  'report.payReceived': (p: { year: number; count: number; wage: string; business: string }, f: Formatter) =>
    `${p.count} ${p.count === 1 ? 'payment' : 'payments'} in coins received in ${p.year}: ${[p.wage !== '0' ? `wages ${f.eur(p.wage)}` : '', p.business !== '0' ? `business income ${f.eur(p.business)}` : ''].filter(Boolean).join(', ') || f.eur('0')}.`,
  'report.payElsewhere': () =>
    'This income is declared elsewhere — wages in Anlage N, business income in the business’s accounts — and is in no total of this report. The values are what the coins cost.',
  'report.sales.count': (p: { year: number; disposals: number; taxable: number }) =>
    `${p.disposals} ${p.disposals === 1 ? 'disposal' : 'disposals'} in ${p.year}, ${p.taxable} of them with units held one year or less.`,
  'report.sales.net': (p: { proceeds: string; cost: string; fees: string; gains: string; losses: string; net: string }, f: Formatter) =>
    `Taxable part: sale prices ${f.eur(p.proceeds)} − purchase costs ${f.eur(p.cost)} − fees ${f.eur(p.fees)}. Gains ${f.eur(p.gains)}, losses ${f.eur(p.losses)} → net ${f.eur(p.net)}.`,
  'report.sales.taxFree': (p: { gain: string; proceeds: string }, f: Formatter) =>
    `Not counted: ${f.eur(p.gain)} gain on units held longer than one year (sale prices ${f.eur(p.proceeds)}).`,
  'report.sales.neverBought': (p: { gain: string; proceeds: string }, f: Formatter) =>
    `Not counted either: ${f.eur(p.gain)} gain on coins from airdrops sold within a year (sale prices ${f.eur(p.proceeds)}). They were never bought, so by your setting their sale is not taxable.`,
  'report.sales.lossCarry': (p: { loss: string }, f: Formatter) =>
    `Declare the loss of ${f.eur(p.loss)}: it can be offset against private-sale gains of the previous year or carried forward.`,
  'report.sales.other': (p: { other: string }, f: Formatter) =>
    `Other private sales you entered for this year (gold, foreign currency, real estate, …): ${f.eur(p.other)}.`,
  'report.sales.total': (p: { crypto: string; other: string; total: string }, f: Formatter) =>
    `All private sales of the year are offset against each other: crypto ${f.eur(p.crypto)} + other ${f.eur(p.other)} = ${f.eur(p.total)}.`,

  /* loss carry-over ---------------------------------------------------------- */
  'losses.official': (p: { year: number; amount: string; computed: string }, f: Formatter) =>
    `Remaining loss carry-forward at 31.12.${p.year} from your tax office notice: ${f.eur(p.amount)} (used instead of the computed ${f.eur(p.computed)}).`,
  'losses.noticeDiffers': (p: { year: number; amount: string; computed: string }, f: Formatter) =>
    `Your tax office notice names ${f.eur(p.amount)} as the loss left at 31.12.${p.year}, the calculation ${f.eur(p.computed)}. From ${p.year + 1} on the notice counts. If it is right, something is missing or different in the data of ${p.year} or earlier.`,
  'losses.forwardUsed': (p: { available: string; used: string; gain: string }, f: Formatter) =>
    `Loss carried forward from earlier years: ${f.eur(p.available)}. ${f.eur(p.used)} of it is offset against this year’s taxable gain of ${f.eur(p.gain)}.`,
  'losses.forwardBelowLimit': (p: { available: string }, f: Formatter) =>
    `The loss carry-forward of ${f.eur(p.available)} is not used: this year’s gain is below the exemption limit and therefore already tax-free.`,
  'losses.forwardKept': (p: { available: string }, f: Formatter) =>
    `The loss carry-forward of ${f.eur(p.available)} stays available: there is no gain this year.`,
  'losses.carriedBackIn': (p: { amount: string; fromYear: number }, f: Formatter) =>
    `${f.eur(p.amount)} of the ${p.fromYear} loss is carried back into this year and reduces the taxable gain (the tax office amends this year’s assessment).`,
  'losses.carriedBackOut': (p: { amount: string; loss: string; toYear: number }, f: Formatter) =>
    `${f.eur(p.amount)} of this year’s loss of ${f.eur(p.loss)} is carried back to ${p.toYear} and offset against the taxable private-sale gain there.`,
  'losses.partialWaiver': (p: { toYear: number }) =>
    `For losses of 2021 and earlier the carry-back could also be limited to an amount named in the application, for example where the income of ${p.toYear} was below the basic allowance anyway. This calculation knows only all or nothing; it matters only while the assessments of these years are still open.`,
  'losses.noCarryBack': (p: { toYear: number }) =>
    `Nothing to carry back: no taxable private-sale gain in ${p.toYear} (a gain below the exemption limit is tax-free anyway).`,
  'losses.noCarryBackNoData': (p: { toYear: number }) =>
    `There are no data for ${p.toYear} here, so nothing is carried back. If you had taxable private-sale gains in ${p.toYear}, the tax office offsets the loss there first.`,
  'losses.waived': (p: { toYear: number }) =>
    `You waived the loss carry-back to ${p.toYear} (§ 10d Abs. 1 Satz 6 EStG): the whole loss is carried forward.`,
  'losses.namedByNotice': (p: { name?: string; amount: string; year: number; toYear: number }, f: Formatter) =>
    `${p.name ? `${p.name}: ` : ''}The tax office’s notice still names ${f.eur(p.amount)} of this loss as left at 31.12.${p.year}. So this part was not carried back to ${p.toYear}: a loss counts only once.`,
  'losses.backToSpouse': (p: { amount: string; spouse: string; toYear: number }, f: Formatter) =>
    `${f.eur(p.amount)} of this year’s loss is carried back to ${p.toYear} and offset against ${p.spouse}’s gain there.`,
  'losses.remaining': (p: { year: number; remaining: string }, f: Formatter) =>
    `Remaining loss carry-forward at 31.12.${p.year}: ${f.eur(p.remaining)}. The tax office records it in a separate notice.`,
  'losses.taxable': (p: { before: string; used: string; back: string; spouse?: string; taxable: string }, f: Formatter) =>
    `Taxable private-sale income: ${f.eur(p.before)} − loss carry-forward ${f.eur(p.used)} − loss carried back ${f.eur(p.back)}${p.spouse ? ` − losses of the spouse ${f.eur(p.spouse)}` : ''} = ${f.eur(p.taxable)}.`,
  'losses.estimate': () =>
    'Loss offsets are estimated from the years calculated here and your entries; other private sales are assumed only where you entered them. The tax office determines the official figures — if its notice states a different remaining loss, enter it.',
  'losses.limit': () =>
    'Amounts above 1 million € are subject to limits of § 10d EStG (carry-back cap, minimum taxation) that this tool does not apply.',
  'joint.ownLimit': (p: { name: string; kind: 'sales' | 'income'; amount: string; limit: string; outcome: 'none' | 'loss' | 'below' | 'above' }, f: Formatter) => {
    const what = p.kind === 'sales' ? 'private sales' : 'other income';
    if (p.outcome === 'none') return `${p.name}: no ${what}.`;
    if (p.outcome === 'loss') return `${p.name}: ${what} ${f.eur(p.amount)}, a loss.`;
    return p.outcome === 'below'
      ? `${p.name}: ${what} ${f.eur(p.amount)}, below their own exemption limit of ${f.eur(p.limit)} → tax-free.`
      : `${p.name}: ${what} ${f.eur(p.amount)}, reaches their own exemption limit of ${f.eur(p.limit)} → taxable in full.`;
  },
  'joint.limitNotShared': (p: { limit: string }, f: Formatter) =>
    `Each spouse has a limit of ${f.eur(p.limit)} of their own; what one leaves unused does not pass to the other.`,
  'joint.spouseLoss': (p: { name: string; spouse: string; amount: string }, f: Formatter) =>
    `${f.eur(p.amount)} of ${p.spouse}’s loss of this year is offset against ${p.name}’s gain.`,
  'joint.spouseLossNoUse': (p: { name: string; spouse: string }) =>
    `${p.spouse}’s loss is not offset here: ${p.name}’s gain is tax-free below the limit, so no loss is used up for it.`,
  'joint.ownForward': (p: { name: string; amount: string }, f: Formatter) => `${p.name}: ${f.eur(p.amount)} of their own losses from earlier years are offset.`,
  'joint.spouseForward': (p: { name: string; spouse: string; amount: string }, f: Formatter) =>
    `${f.eur(p.amount)} of ${p.spouse}’s losses from earlier years are offset against what is left of ${p.name}’s gain.`,
  'joint.ownBack': (p: { name: string; amount: string; fromYear: number }, f: Formatter) =>
    `${p.name}: ${f.eur(p.amount)} of their own loss of ${p.fromYear} are carried back into this year.`,
  'joint.spouseBack': (p: { name: string; spouse: string; amount: string; fromYear: number }, f: Formatter) =>
    `${f.eur(p.amount)} of ${p.spouse}’s loss of ${p.fromYear} are carried back into this year and offset against ${p.name}’s gain.`,
  'joint.total': (p: { nameA: string; a: string; nameB: string; b: string; total: string }, f: Formatter) =>
    `Taxable together: ${p.nameA} ${f.eur(p.a)} + ${p.nameB} ${f.eur(p.b)} = ${f.eur(p.total)}.`,
  'joint.remaining': (p: { name: string; year: number; amount: string }, f: Formatter) =>
    `${p.name}: loss carry-forward at 31.12.${p.year} ${f.eur(p.amount)}. The tax office records it for each spouse separately.`,
  'joint.restDivided': () =>
    'Both spouses had losses, and a part of them is left. At each step this calculation uses each spouse’s own losses before the other’s. How the rest is divided between the two is for the tax office to decide: the amounts in its notices (Verlustfeststellungsbescheid) count.',
  'joint.capitalOwn': (p: { name: string; crypto: string; other: string; total: string }, f: Formatter) =>
    p.other === '0' ? `${p.name}: capital income ${f.eur(p.total)}.` : `${p.name}: capital income ${f.eur(p.crypto)} from the data and ${f.eur(p.other)} entered by hand = ${f.eur(p.total)}.`,
  'joint.allowance': (p: { limit: string; nameA: string; a: string; nameB: string; b: string }, f: Formatter) =>
    `Joint saver’s allowance of ${f.eur(p.limit)}, half for each, the unused part passes to the other: deducted ${f.eur(p.a)} for ${p.nameA} and ${f.eur(p.b)} for ${p.nameB}.`,
  'joint.allowanceElsewhere': (p: { nameA: string; a: string; nameB: string; b: string; left: string }, f: Formatter) =>
    `Banks already used part of the joint saver’s allowance for income that is not entered here (${p.nameA}: ${f.eur(p.a)}, ${p.nameB}: ${f.eur(p.b)}): ${f.eur(p.left)} of it are left.`,
  'joint.capitalLoss': (p: { name: string; spouse: string; amount: string }, f: Formatter) =>
    `${f.eur(p.amount)} of ${p.spouse}’s loss of this year are offset against what is left of ${p.name}’s capital income after the allowance.`,
  'joint.capitalLossBefore': (p: { spouse: string; from: number }) =>
    `${p.spouse}’s loss is not offset against the other’s capital income: the law allows it only from ${p.from} on.`,
  'joint.capitalForwardOwn': (p: { spouse: string; amount: string }, f: Formatter) =>
    `${p.spouse}’s losses from earlier years (${f.eur(p.amount)}) are assumed to reduce only ${p.spouse}’s own later capital income; the law names the offset between spouses only for losses of the year.`,
  'joint.kapEach': () => 'Each spouse files an Anlage KAP of their own, with the lines of their own report. The tax office offsets between the two.',
  'joint.kapAllowance': (p: { name: string; spouse: string; line: string; amount: string }, f: Formatter) =>
    `If ${p.spouse} has no capital income to declare and files no Anlage KAP, line ${p.line} in that of ${p.name} takes what banks used of the allowance for both: ${f.eur(p.amount)}.`,
  'joint.notCalculated': (p: { name: string; code: 'services-loss' | 'share-losses' }) =>
    p.code === 'services-loss'
      ? `Not calculated: in another year ${p.name}’s costs of income from services were higher than that income. The loss can reduce ${p.name}’s taxable income of this kind here (§ 22 Nr. 3 Satz 4, § 10d EStG); ${p.name}’s own report names the amount.`
      : `Not calculated: ${p.name}’s capital income contains a loss on tokens that may be shares themselves. It could then only be offset against gains on shares (§ 20 Abs. 6 Satz 4 EStG), and the taxable amount would be higher; ${p.name}’s own report names the tokens.`,
  'joint.oneForm': (p: { nameA: string; nameB: string }) =>
    `One Anlage SO for both: the first column (person A) is ${p.nameA}, the second (person B) ${p.nameB}. In the return person A is the one entered first on the main form.`,
  'joint.formSum': (p: { nameA: string; a: string; nameB: string; b: string; total: string }, f: Formatter) =>
    `The line has one field for both: ${p.nameA} ${f.eur(p.a)} + ${p.nameB} ${f.eur(p.b)} = ${f.eur(p.total)}.`,
  'joint.salesYes': (p: { line: string; names: string; description: string; dates?: { line: string; first: LocalDate; last: LocalDate } }, f: Formatter) =>
    `Answer “Ja” (1) in line ${p.line}, in the column of everyone with such sales (${p.names}); in line ${p.description} write e.g. “Kryptowerte laut Anlage”.${p.dates ? ` Line ${p.dates.line} takes one date each: the earliest acquisition of both (${f.date(p.dates.first)}) and the last sale (${f.date(p.dates.last)}).` : ''}`,
  'joint.attribution': (p: { line: string; gainLine: string }) => `Line ${p.line} says whose the result of line ${p.gainLine} is; the two columns add up to it.`,
  'joint.attributionBoth': (p: { line: string; gainLine: string; otherLine: string }) =>
    `Line ${p.line} says whose the results of lines ${p.gainLine} and ${p.otherLine} are; the two columns add up to them.`,
  'joint.noAmountsPerCoin': (p: { name: string }) =>
    `The figures of ${p.name} were taken over before they held the amounts per coin and platform that this form asks for. Take them over again; until then their crypto sales stand here as one sum.`,
  'joint.waived': (p: { name: string; person: 'a' | 'b'; line: string; toYear: number }) => `${p.name} waives the loss carry-back to ${p.toYear}: enter 1 in line ${p.line}, in their column.`,
  'report.income.entered': (p: { other: string; costs: string }, f: Formatter) =>
    `Entered by you for this year: other income of this kind ${f.eur(p.other)}, costs ${f.eur(p.costs)}.`,
  'report.income.net': (p: { crypto: string; other: string; costs: string; net: string }, f: Formatter) =>
    `What is left after costs counts: crypto ${f.eur(p.crypto)} + other ${f.eur(p.other)} − costs ${f.eur(p.costs)} = ${f.eur(p.net)}.`,
  'report.income.count': (p: { year: number; count: number; total: string }, f: Formatter) =>
    `${p.count} income transactions in ${p.year}, total ${f.eur(p.total)}.`,

  /* capital income (§ 20) ------------------------------------------------------- */
  'capital.derivatives': (p: { year: number; count: number; gains: string; losses: string; fees: string; net: string }, f: Formatter) =>
    `${p.count} derivative ${p.count === 1 ? 'result' : 'results'} in ${p.year}: profits ${f.eur(p.gains)} − losses ${f.eur(p.losses)} − fees ${f.eur(p.fees)} = ${f.eur(p.net)}.`,
  'capital.noWithholding': () =>
    'Assumption: the platform is abroad and withheld no German tax, so the income has to be declared in the tax return (Anlage KAP). If a German bank or broker withheld tax, use its tax certificate instead.',
  'capital.lossCapRepealed': (p: { year: number }) =>
    `For ${p.year} the law originally limited losses from forward transactions to 20.000 € a year and let them be offset only against gains of the same kind. The Jahressteuergesetz 2024 repealed this limit for all cases not yet final, so it is not applied here. If your ${p.year} assessment is already final and applied it, the tax office’s figures count.`,
  'capital.other': (p: { other: string }, f: Formatter) =>
    `Other capital income you entered for this year (bank interest, dividends, funds, shares, …): ${f.eur(p.other)}.`,
  'capital.otherLoss': () =>
    'It is assumed that this loss counts against all capital income. A loss on shares does not: it may only be offset against gains on shares (§ 20 Abs. 6 Satz 4 EStG). If part of it is one, the taxable amount is higher.',
  'capital.total': (p: { crypto: string; other: string; total: string }, f: Formatter) =>
    `All capital income of the year is offset against each other: crypto ${f.eur(p.crypto)} + other ${f.eur(p.other)} = ${f.eur(p.total)}.`,
  'capital.noOther': () =>
    'No other capital income is entered for this year. Interest, dividends and fund or share gains share the saver’s allowance and the loss offset; this estimate holds only what is entered here.',
  'capital.allowanceElsewhere': (p: { limit: string; elsewhere: string; left: string }, f: Formatter) =>
    `Banks already used ${f.eur(p.elsewhere)} of the saver’s allowance of ${f.eur(p.limit)} for income that is not entered here: ${f.eur(p.left)} of it are left.`,
  'capital.allowance': (p: { limit: string; used: string; rest: string }, f: Formatter) =>
    `Saver’s allowance (Sparer-Pauschbetrag) of ${f.eur(p.limit)}: ${f.eur(p.used)} of it is deducted, ${f.eur(p.rest)} remain. Actual expenses are not deductible.`,
  'capital.loss': (p: { loss: string }, f: Formatter) =>
    `Capital loss of ${f.eur(p.loss)}: it cannot be offset against other kinds of income or carried back, only carried forward to reduce later capital income. Declare it so the tax office records it.`,
  'capital.forwardUsed': (p: { available: string; used: string }, f: Formatter) =>
    `Capital loss carried forward from earlier years: ${f.eur(p.available)}. ${f.eur(p.used)} of it is offset against this year’s income (before the saver’s allowance).`,
  'capital.forwardKept': (p: { available: string }, f: Formatter) =>
    `The capital loss carry-forward of ${f.eur(p.available)} stays available: there is no positive capital income this year.`,
  'capital.taxable': (p: { taxable: string }, f: Formatter) => `Taxable capital income: ${f.eur(p.taxable)}.`,
  'capital.tax': (p: { taxable: string; tax: string }, f: Formatter) =>
    `Estimated flat tax: 25 % of ${f.eur(p.taxable)} plus 5,5 % solidarity surcharge on it = ${f.eur(p.tax)} (without church tax). If your personal tax rate is lower, the tax office applies it on request (Günstigerprüfung).`,
  'capital.cryptoSales': (p: { count: number; gains: string; losses: string; fees: string; net: string }, f: Formatter) =>
    `${p.count} ${p.count === 1 ? 'disposal' : 'disposals'} of new holdings (planned reform, draft): gains ${f.eur(p.gains)} − losses ${f.eur(p.losses)} = ${f.eur(p.net)} (selling costs of ${f.eur(p.fees)} already deducted).`,
  'capital.securitySales': (p: { count: number; gains: string; losses: string; fees: string; net: string }, f: Formatter) =>
    `${p.count} ${p.count === 1 ? 'sale' : 'sales'} of shares and ETFs in token form: gains ${f.eur(p.gains)} − losses ${f.eur(p.losses)} = ${f.eur(p.net)} (selling costs of ${f.eur(p.fees)} already deducted).`,
  'capital.shareLosses': (p: { loss: string; assets: string }, f: Formatter) =>
    `Check what these tokens are (${p.assets}): their loss of ${f.eur(p.loss)} is offset here against all capital income. That holds for certificates and for contracts on a price. If a token is the share itself, its loss may only be offset against gains on shares (§ 20 Abs. 6 Satz 4 EStG) and does not belong in the line for losses other than those on shares. That is not calculated: the taxable amount would be higher. The issuer’s terms say what the token is.`,
  'capital.shareLossesCarried': (p: { used: string }, f: Formatter) =>
    `The ${f.eur(p.used)} of losses carried forward contain a loss on tokens you call securities. If they are shares themselves, it may only be offset against gains on shares (§ 20 Abs. 6 Satz 4 EStG): not calculated, the taxable amount would be higher.`,
  'capital.cryptoIncome': (p: { count: number; total: string }, f: Formatter) =>
    `${p.count} staking or lending ${p.count === 1 ? 'reward' : 'rewards'} as capital income (planned reform, draft): ${f.eur(p.total)}.`,
  'capital.remaining': (p: { year: number; remaining: string }, f: Formatter) =>
    `Remaining capital loss carry-forward at 31.12.${p.year}: ${f.eur(p.remaining)}.`,
  'capital.estimate': () =>
    'Loss offsets are estimated from the years calculated here and your entries. The tax office determines the official figures.',
  'form.provisionalKap': (p: { year: number; basedOn: number }) =>
    `The ${p.year} Anlage KAP is not verified yet; line numbers are taken from the ${p.basedOn} form. Check them before filing.`,
  'kap.foreignGains': (p: { gains: string; lossLine: string }, f: Formatter) =>
    `Sum of the derivative results that are profits after their fees: ${f.eur(p.gains)}. On this form, losses from forward transactions are not netted here but declared only in line ${p.lossLine}.`,
  'kap.foreignNet': (p: { gains: string; losses: string; net: string }, f: Formatter) =>
    `Profits ${f.eur(p.gains)} − losses ${f.eur(p.losses)} (each derivative result and each sale after its fees) = ${f.eur(p.net)}. Enter a negative result with a minus sign.`,
  'kap.foreignIncomeWhy': () =>
    'Capital income from a platform abroad without German tax withheld goes into the section “Kapitalerträge, die nicht dem inländischen Steuerabzug unterlegen haben” as foreign income.',
  'kap.allowanceLine': (p: { orJoint?: boolean }) =>
    'This line asks how much of your saver’s allowance banks already used for income you do not declare (exemption orders, Freistellungsaufträge), “0” if none. The tax office then deducts the rest of the allowance.' +
    (p.orJoint ? ' In a joint return where only one of you files an Anlage KAP, it takes the amounts of both.' : ''),
  'kap.allowanceOverOne': (p: { limit: string }, f: Formatter) =>
    `That is more than the allowance of one person, so ${f.eur(p.limit)} are taken. More is possible only with a joint exemption order of spouses, in a joint return.`,
  'kap.allowanceEach': (p: { spouse: string }) => `${p.spouse} has capital income to declare, too: what the banks of ${p.spouse} used belongs in that Anlage KAP and not here.`,
  'kap.allowanceBoth': (p: { name: string; mine: string; spouse: string; theirs: string; total: string }, f: Formatter) =>
    `The data show no capital income to declare for ${p.spouse}. If only ${p.name} files an Anlage KAP in the joint return, this line takes what banks used for both: ${f.eur(p.mine)} for ${p.name} and ${f.eur(p.theirs)} for ${p.spouse}, together ${f.eur(p.total)}. If ${p.spouse} files one as well, each enters their own amount.`,
  'kap.allowanceEntered': (p: { elsewhere: string }, f: Formatter) => `You entered ${f.eur(p.elsewhere)}.`,
  'kap.allowanceAssumed': () =>
    'Nothing is entered here, so 0 is assumed. If a bank has an exemption order from you, its yearly tax statement (Jahressteuerbescheinigung) names the amount it used: enter it, else too little tax is estimated.',
  'kap.favourableTest': (p: { line: string; allowance?: string }) =>
    `If your personal income tax rate is below 25 %, apply for the Günstigerprüfung in line ${p.line}: the tax office then taxes the capital income at your personal rate if that is lower.` +
    (p.allowance ? ` All your capital income has to be declared for it, and line ${p.allowance} stays empty.` : ''),
  'kap.derivativeGains': (p: { line: string }) =>
    `Same amount as in line ${p.line}: it consists of profits from forward transactions (Termingeschäfte).`,
  'kap.derivativeLosses': (p: { losses: string; line: string }, f: Formatter) =>
    `Sum of the derivative results that are losses after their fees: ${f.eur(p.losses)} — declared only here, not in line ${p.line}. The 20.000 € limit printed for this line no longer applies (repealed by the Jahressteuergesetz 2024 for all open cases).`,
  'kap.reformDraft': () =>
    'Includes crypto gains and rewards that are capital income only under the planned reform (draft, not law): no form lines exist for them yet. If the platform is in Germany, the domestic line (“Inländische Kapitalerträge”) applies instead.',
  'kap.containedLosses': (p: { losses: string; line: string }, f: Formatter) =>
    `The losses contained in line ${p.line}: ${f.eur(p.losses)} (derivative results and sales that are losses after their fees).`,
  'kap.securityNet': (p: { net: string }, f: Formatter) =>
    `Plus the sales of shares and ETFs in token form, gains and losses netted: ${f.eur(p.net)}.`,
  'kap.securityLossesUnverified': (p: { losses: string; year: number }, f: Formatter) =>
    `This amount contains ${f.eur(p.losses)} of losses from those sales. The form has a line for the losses contained in the foreign income (2025: line 22); its number for ${p.year} has not been verified — take it from the form.`,
  'form.provisional': (p: { year: number; basedOn: number }) =>
    `The ${p.year} form is not verified yet; line numbers are taken from the ${p.basedOn} form. Check them before filing.`,
  'form.incomeTotal': (p: { total: string; count: number }, f: Formatter) =>
    `Sum of the euro values of ${p.count} income transactions: ${f.eur(p.total)}.`,
  'form.servicesYes': (p: { line: string }) => `Also answer “Ja” (1) in line ${p.line}.`,
  'form.servicesCosts': (p: { costs: string; result: string }) =>
    `Costs of this income (hardware, power, software) go into line ${p.costs}, what is left of it into line ${p.result}.`,
  'form.servicesCryptoCosts': (p: { line: string }) => `Costs of this income (hardware, power, software) go into line ${p.line}.`,
  'form.servicesCostsShared': (p: { line: string; otherLine: string }) =>
    `You entered one amount for the costs of all services. All of it stands here; what belongs to your other services goes into line ${p.otherLine} instead of line ${p.line}. The result is the same.`,
  'form.servicesEntered': () =>
    'Entered by you, not from the imported data.',
  'form.servicesSum': () =>
    'Sum of the lines above it.',
  'form.servicesResult': (p: { total: string; costs: string }) =>
    `Line ${p.total} less the costs in line ${p.costs}.`,
  'form.proceeds': (p: { value: string; count: number }, f: Formatter) =>
    `Sum of sale prices of the taxable parts of ${p.count} disposals: ${f.eur(p.value)}.`,
  'form.cost': (p: { value: string; count: number }, f: Formatter) =>
    `Sum of purchase costs of the taxable parts of ${p.count} disposals: ${f.eur(p.value)}.`,
  'form.fees': (p: { value: string; count: number }, f: Formatter) =>
    `Sum of selling fees of the taxable parts of ${p.count} disposals: ${f.eur(p.value)}.`,
  'form.gain': (p: { value: string }, f: Formatter) => `Net gain/loss of the taxable disposals in this section: ${f.eur(p.value)}.`,
  'form.openShort': (p: { count: number; proceeds: string }, f: Formatter) =>
    `Sale prices and costs include ${p.count === 1 ? 'a short sale' : `${p.count} short sales`} for ${f.eur(p.proceeds)} not bought back yet: for now the sale price stands for the purchase cost, so the result is 0 €. Once the coins are replaced, this year has to be calculated again and corrected.`,
  'form.salesYes': (p: { line: string; description: string; dates: string; firstAcquired: LocalDate; lastSold: LocalDate; count: number }, f: Formatter) =>
    `Answer “Ja” (1) in line ${p.line}; in line ${p.description} write e.g. “Kryptowerte laut Anlage”. Line ${p.dates} takes one date each: ${p.count === 1 ? `acquired ${f.date(p.firstAcquired)}, sold ${f.date(p.lastSold)}` : `for ${p.count} disposals the form asks for a separate list, so enter the earliest acquisition (${f.date(p.firstAcquired)}) and the last sale (${f.date(p.lastSold)}); the list gives every date`}.`,
  'form.foreignMoney': (p: { description: string; dates: string; assets: string; firstAcquired: LocalDate; lastSold: LocalDate; count: number }, f: Formatter) =>
    `Foreign money is no crypto asset: it has lines of its own (“Andere Wirtschaftsgüter”). In line ${p.description} write e.g. “Fremdwährung${p.assets ? ` ${p.assets}` : ''} laut Anlage”. Line ${p.dates} takes one date each: ${p.count === 1 ? '' : 'the earliest acquisition and the last sale, '}${f.date(p.firstAcquired)} and ${f.date(p.lastSold)}.`,
  'form.foreignMoneyDates': (p: { description: string; acquired: string; sold: string; assets: string; firstAcquired: LocalDate; lastSold: LocalDate; count: number }, f: Formatter) =>
    `Foreign money is no crypto asset: it has lines of its own (“Andere Wirtschaftsgüter”). In line ${p.description} write e.g. “Fremdwährung${p.assets ? ` ${p.assets}` : ''} laut Anlage”; in line ${p.acquired} the ${p.count === 1 ? '' : 'earliest '}acquisition (${f.date(p.firstAcquired)}), in line ${p.sold} the ${p.count === 1 ? '' : 'last '}sale (${f.date(p.lastSold)}).`,
  'form.perCoin': (p: { coin: string; platform: string }) =>
    `The form takes one entry per coin and platform: the name of the coin in line ${p.coin}, the platform in line ${p.platform}, and every amount, a 0 too. For sales from a wallet of your own (a decentralised exchange, a payment) neither the form nor its instructions say what belongs in line ${p.platform}: enter where you sold, or “eigene Wallet”.`,
  'form.afterHoldingPeriod': (p: { value: string }, f: Formatter) =>
    Number(p.value) === 0
      ? 'Nothing of this coin was sold here after more than one year: enter 0.'
      : `Sale prices of what you had held for more than one year: ${f.eur(p.value)}. They are tax-free and do not change the tax; the form asks for them so that the tax office can compare them with what the platforms report.`,
  'form.neverBought': (p: { value: string }, f: Formatter) =>
    `Not in this line: ${f.eur(p.value)} from coins of airdrops sold within a year. By your setting their sale is not taxable, but the form asks here only for what was held for more than a year.`,
  'form.onlyTaxFree': (p: { value: string; line: string; from: string; to: string }, f: Formatter) =>
    `Not in the form: ${f.eur(p.value)} from coins sold on their platform only after more than one year. The form asks for line ${p.line} only together with entries in lines ${p.from} to ${p.to}. These sales are in the list you attach.`,
  'form.noGainLine': (p: { value: string }, f: Formatter) =>
    `The form has no line for the result of the crypto sales: the tax office calculates it from the entries. By this calculation it is ${f.eur(p.value)}, before rounding to whole euros.`,
  'form.otherSales': (p: { line: string; name?: string; person?: 'a' | 'b'; value: string }, f: Formatter) =>
    `Line ${p.line} contains ${p.name === undefined ? 'your' : `${p.name}’s`} own entry of other private sales, ${f.eur(p.value)}.`,
  'form.otherSalesLines': (p: { from: string; to: string; withMoney: boolean }) =>
    `Only the result of these sales was entered. What was sold, the dates, the sale price, the cost and the expenses go into lines ${p.from} to ${p.to}, from your own papers: price less cost and expenses has to give this result.${p.withMoney ? ' Add the amounts to those of the foreign money in the same lines.' : ''}`,
  'form.otherSalesLand': () =>
    'Assumed: these were other assets such as gold or jewellery (“Andere Wirtschaftsgüter”). A house, a flat or land belongs in the section “Grundstücke und grundstücksgleiche Rechte” of the form instead, and its result then does not go into these lines.',
  'form.wholeEuros': () =>
    'The form takes whole euros. The amounts to enter are rounded in your favour, as the Anleitung asks: income down, costs and losses up; a gain or loss is the difference of the rounded amounts.',
  'form.separateList': () => 'Attach the itemised list of disposals (the form asks for a separate explanation of how the gain was calculated).',
  'form.allocation': (p: { gainLine: string }) => `Same amount as line ${p.gainLine}, assigned to you.`,
  'form.allocationBoth': (p: { gainLine: string; otherLine: string }) =>
    `Line ${p.gainLine} plus line ${p.otherLine}, assigned to you.`,
  'form.lossCarryBackOption': (p: { line: string; toYear: number }) =>
    `The loss is carried back to ${p.toYear} automatically. To waive the carry-back instead (only completely), enter 1 in line ${p.line}.`,
  'form.lossCarryBackWaived': (p: { line: string; toYear: number }) =>
    `You waived the loss carry-back: enter 1 in line ${p.line} (“… von einem Verlustrücktrag … in das Jahr ${p.toYear} abzusehen”).`,

  /* planner: exemption limit ------------------------------------------------- */
  'planner.netSoFar': (p: { year: number; crypto: string; other: string; total: string }, f: Formatter) =>
    `Private sales in ${p.year} so far: crypto ${f.eur(p.crypto)}` +
    (Number(p.other) !== 0 ? ` + other ${f.eur(p.other)} = ${f.eur(p.total)}.` : ' (gains minus losses on units held one year or less).'),
  'planner.below': (p: { amount: string; limit: string; headroom: string }, f: Formatter) =>
    `${f.eur(p.amount)} is below the exemption limit of ${f.eur(p.limit)} → the year is tax-free so far. Further net gains must stay below ${f.eur(p.headroom)} to keep it that way.`,
  'planner.noGain': (p: { amount: string; limit: string; headroom: string }, f: Formatter) =>
    `No taxable gain so far (${f.eur(p.amount)}). Losses of the year are offset first: further net gains below ${f.eur(p.headroom)} keep the year tax-free.`,
  'planner.reached': (p: { amount: string; limit: string; excess: string }, f: Formatter) =>
    `${f.eur(p.amount)} reaches the exemption limit of ${f.eur(p.limit)} → the whole amount is taxable. The year would only become tax-free again if the net result dropped by more than ${f.eur(p.excess)} (e.g. by selling coins held one year or less at a loss).`,
  'planner.lossesSetOff': (p: { used: string; taxable: string; left: string; spouse: boolean }, f: Formatter) =>
    `Losses of other years${p.spouse ? ' and of the spouse' : ''} are set off against it: after ${f.eur(p.used)} of losses ${f.eur(p.taxable)} are taxed. Loss carry-forward left at the end of the year: ${f.eur(p.left)}.`,
  'planner.cliff': (p: { limit: string }, f: Formatter) =>
    `The ${f.eur(p.limit)} is a limit, not an allowance: once the net gain reaches it, the whole gain is taxed — not just the part above it. One euro too much can cost the tax on the full amount.`,
  'planner.longTermIgnored': () => 'Gains on coins held longer than one year are tax-free and do not count towards the limit.',
  'planner.carryForwardAfter': () =>
    'A loss carried forward from earlier years does not create room under the limit: it is only offset against a gain that is taxable after the limit test.',
  'planner.otherSales': () =>
    'Other private sales of the year (gold, foreign currency, real estate, …) count towards the same limit — none are entered for this year.',
  'planner.crossesLimit': (p: { limit: string; before: string; after: string }, f: Formatter) =>
    `This sale lifts the year’s net result from ${f.eur(p.before)} to ${f.eur(p.after)} — it reaches the limit of ${f.eur(p.limit)}, so the whole ${f.eur(p.after)} becomes taxable, not just the part above the limit.`,
  'planner.dropsBelowLimit': (p: { limit: string; before: string; after: string }, f: Formatter) =>
    `This sale lowers the year’s net result from ${f.eur(p.before)} to ${f.eur(p.after)} — below the limit of ${f.eur(p.limit)}, so the year becomes tax-free.`,
  'planner.staysBelow': (p: { limit: string; before: string; after: string; headroom: string }, f: Formatter) =>
    `The year’s net result stays below the limit of ${f.eur(p.limit)} (${f.eur(p.after)}) → still tax-free; further net gains must stay below ${f.eur(p.headroom)}.`,
  'planner.staysAbove': (p: { limit: string; before: string; after: string }, f: Formatter) =>
    `The year’s net result was already at or above the limit of ${f.eur(p.limit)} (${f.eur(p.before)}); with this sale it is ${f.eur(p.after)} and fully taxable.`,

  /* sale simulator ------------------------------------------------------------- */
  'simulation.hypothetical': (p: { amount: AssetAmount; date: LocalDate; unitPrice: string; proceeds: string; fee: string | null }, f: Formatter) =>
    `What-if: selling ${f.amount(p.amount)} on ${f.date(p.date)} at ${f.price(p.unitPrice)} each = ${f.eur(p.proceeds)}${p.fee === null ? '' : `, less a fee of ${f.eur(p.fee)}`}. Nothing is saved; your data stays unchanged.`,
  'simulation.priceMarket': (p: { provider: string; pair: string; method: string; at: string }) =>
    `Price: ${p.pair} ${PRICE_METHODS[p.method] ?? p.method} from ${p.provider} (${p.at}) — the latest known price; the price on the day of the sale will differ.`,
  'simulation.priceEntered': () => 'Price entered by you.',
  'simulation.broughtBack': (p: { amount: AssetAmount; place: string; wallet: string }, f: Formatter) =>
    `${f.amount(p.amount)} are in “${p.place}”. They have to come back to “${p.wallet}” before they can be sold; their purchase dates and costs stay. “${p.wallet}” then sells its oldest units first.`,
  'simulation.wallet': (p: { wallet: string }) => `Sold from “${p.wallet}”.`,
  'simulation.walletsAuto': (p: { wallets: string }) => `No wallet chosen: sold from ${p.wallets} — the largest holding first.`,
  'simulation.pooled': () => 'Pooled cost basis (setting): the oldest units of all wallets are sold first, whichever wallet you sell from.',
  'simulation.year': (p: { year: number; before: string; after: string }, f: Formatter) =>
    `Net result of private sales ${p.year}: ${f.eur(p.before)} without this sale, ${f.eur(p.after)} with it.`,
  'simulation.lossesSetOff': (p: { used: string; taxable: string }, f: Formatter) =>
    `Losses set off take ${f.eur(p.used)} off the year’s gain: ${f.eur(p.taxable)} are taxed.`,
  'simulation.carryForward': (p: { year: number; before: string; after: string }, f: Formatter) =>
    `Loss carry-forward left at the end of ${p.year}: ${f.eur(p.before)} without this sale, ${f.eur(p.after)} with it.`,
  'simulation.waitUntil': (p: { date: LocalDate; taxableGain: string }, f: Formatter) =>
    `${f.eur(p.taxableGain)} of the gain comes from coins held one year or less. Selling on or after ${f.date(p.date)} would make the whole sale tax-free (if nothing else changes).`,
  'simulation.lossExpires': (p: { date: LocalDate; loss: string }, f: Formatter) =>
    `The loss of ${f.eur(p.loss)} on coins held one year or less counts and reduces the year’s taxable result. From ${f.date(p.date)} on the same sale would be tax-free — and the loss would no longer count.`,
  'simulation.capital': (p: { gain: string; taxableBefore: string; taxableAfter: string; taxBefore: string; taxAfter: string }, f: Formatter) =>
    `${f.eur(p.gain)} of the gain comes from new holdings (planned reform): capital income, taxed whenever you sell. Taxable capital income of the year: ${f.eur(p.taxableBefore)} → ${f.eur(p.taxableAfter)}; flat-tax estimate ${f.eur(p.taxBefore)} → ${f.eur(p.taxAfter)}.`,
  'simulation.otherYear': (p: { year: number; before: string; after: string }, f: Formatter) =>
    `Taxable private-sale income ${p.year} changes from ${f.eur(p.before)} to ${f.eur(p.after)} (loss carried back or forward).`,
  'simulation.disclaimer': () =>
    'Estimate from your data as of today: the real price, fees and later transactions change the result. Income tax itself is not computed — a taxable gain is taxed at your personal rate.',
  'simulation.invalidAmount': () => 'Enter an amount greater than 0.',
  'simulation.invalidPrice': () => 'Enter a price of 0 € or more.',
  'simulation.invalidFee': () => 'Enter a fee of 0 € or more.',
  'simulation.insufficient': (p: { requested: AssetAmount; available: AssetAmount; wallet: string | null }, f: Formatter) =>
    `You want to sell ${f.amount(p.requested)}, but ${p.wallet ? `“${p.wallet}” holds` : 'your wallets hold'} only ${f.amount(p.available)} according to your data.`,
  'simulation.beforeLast': (p: { date: LocalDate }, f: Formatter) =>
    `Choose a day on or after your last transaction (${f.date(p.date)}): an earlier sale would change the lots of the sales that followed.`,

  /* how much can be sold without tax ------------------------------------------- */
  'amounts.taxFree': (p: { amount: AssetAmount; all: boolean; date: LocalDate; pooled: boolean }, f: Formatter) =>
    `A sale takes the oldest coins ${p.pooled ? 'of all wallets' : 'of the wallet'} first. ` +
    (Number(p.amount.amount) === 0
      ? `On ${f.date(p.date)} the first of them have not been held for more than a year yet: a gain counts from the first coin on.`
      : `On ${f.date(p.date)} ${p.all ? 'all' : 'the first'} ${f.amount(p.amount)} have been held for more than a year: their gain is tax-free.`),
  'amounts.taxFreeIn': (p: { wallet: string; amount: AssetAmount }, f: Formatter) =>
    `Without a chosen wallet the largest holding is sold first. From “${p.wallet}” alone ${f.amount(p.amount)} could be sold before a gain counts.`,
  'amounts.borrowed': (p: { amount: AssetAmount; after: AssetAmount; pooled: boolean }, f: Formatter) =>
    `A sale takes the oldest coins ${p.pooled ? 'of all wallets' : 'of the wallet'} first. Borrowed coins stand in this order as well, here ${f.amount(p.amount)} ${Number(p.after.amount) === 0 ? 'at its very beginning' : `after the first ${f.amount(p.after)}`}. ` +
    'What their sale brings is known, and counts, only once they are given back, however long ago they were borrowed. So no amount is named that takes them.',
  'amounts.belowLimit': (p: { amount: AssetAmount; before: string; limit: string; margin: string | null }, f: Formatter) =>
    `The year stands at ${f.eur(p.before)}. The most that can be sold with it staying below the exemption limit of ${f.eur(p.limit)} is ${f.amount(p.amount)}${p.margin === null ? '' : `, also if the price is up to ${shareOf(p.margin, f)} higher by then`}. A fee lowers the gain, so with one it holds all the more.`,
  'amounts.reached': (p: { amount: string; limit: string }, f: Formatter) =>
    `The year has reached the exemption limit of ${f.eur(p.limit)} (${f.eur(p.amount)}): every further gain on coins held one year or less is taxed.`,

  /* loss harvesting ------------------------------------------------------------ */
  'harvest.none': (p: { date: LocalDate }, f: Formatter) =>
    `At the prices of ${f.date(p.date)} no coin held one year or less is worth less than it cost: there is no loss to realise that would count.`,
  'harvest.available': (p: { loss: string; count: number; date: LocalDate }, f: Formatter) =>
    `Selling at the prices of ${f.date(p.date)} could realise losses of up to ${f.eur(p.loss)} that count, from ${p.count} ${p.count === 1 ? 'sale' : 'sales'} (wallet and coin).`,
  'harvest.behindGains': (p: { date: LocalDate; assets: string }, f: Formatter) =>
    `At the prices of ${f.date(p.date)} there are purchases with a loss that cannot be realised alone: ${p.assets}. A sale takes the older purchases of the same wallet first, and their gain is larger.`,
  'harvest.holdingPeriod': () =>
    'Only losses on coins held one year or less count. A loss on coins held longer is as tax-free as a gain would be — selling them does not help.',
  'harvest.fifo': (p: { pooled: boolean }) =>
    `A sale cannot pick its coins: it takes the oldest coins ${p.pooled ? 'of all wallets (pooled cost basis)' : 'of the wallet'} first. Each suggestion therefore sells everything up to the last purchase whose loss still pays off — older coins in front included.`,
  'harvest.sellsTaxFree': () =>
    'Some suggestions sell older, already tax-free coins first. Bought back, they get a new purchase date: a later gain on them would be taxable again for a year.',
  'harvest.sellsBorrowed': () =>
    'Some suggestions sell borrowed coins first. What that brings is known, and counts, only once they are given back: in that year it can be a gain or a loss.',
  'harvest.target': (p: { amount: string; limit: string; target: string }, f: Formatter) =>
    `The net gain of ${f.eur(p.amount)} reaches the limit of ${f.eur(p.limit)}, so all of it is taxable. A realised loss of more than ${f.eur(p.target)} brings the year below the limit — then the whole net gain is tax-free, not just ${f.eur(p.target)} of it.`,
  'harvest.targetSales': (p: { loss: string; after: string; limit: string }, f: Formatter) =>
    `The smallest sale for this realises a loss of ${f.eur(p.loss)}: the net result drops to ${f.eur(p.after)}, below the limit of ${f.eur(p.limit)}.`,
  'harvest.margin': (p: { margin: string }, f: Formatter) =>
    `The amount leaves room for the price: it suffices even if the coins are up to ${shareOf(p.margin, f)} dearer when they are sold.`,
  'harvest.notEnough': (p: { amount: string; limit: string; loss: string; after: string; taxable: string; taxableAfter: string }, f: Formatter) =>
    `All losses together (${f.eur(p.loss)}) reduce the net gain from ${f.eur(p.amount)} to ${f.eur(p.after)} — still at or above the limit of ${f.eur(p.limit)}${p.taxable === p.taxableAfter ? '.' : `: what is taxed drops from ${f.eur(p.taxable)} to ${f.eur(p.taxableAfter)}.`}`,
  'harvest.lossesCover': (p: { used: string; taxable: string }, f: Formatter) =>
    `Losses set off already take ${f.eur(p.used)} off the gain: ${f.eur(p.taxable)} are taxed. A loss realised now saves tax this year on no more than that; beyond it more of the loss carry-forward is left for later years.`,
  'harvest.below': (p: { amount: string; limit: string }, f: Formatter) =>
    `The year is tax-free so far (${f.eur(p.amount)} is below ${f.eur(p.limit)}). A loss of up to ${f.eur(p.amount)} changes nothing this year except leaving more room for further gains; only a loss beyond that becomes a loss of the year.`,
  'harvest.noGain': (p: { amount: string }, f: Formatter) =>
    `No net gain so far (${f.eur(p.amount)}): every realised loss that counts enlarges the loss of the year.`,
  'harvest.lossYear': (p: { year: number }) =>
    `A loss of the year is first carried back to ${p.year - 1} (against its taxable private-sale gain), the rest forward to later years. The sale simulator shows the effect on every year.`,
  'harvest.deadline': (p: { year: number }) =>
    `To count for ${p.year}, the sale must happen by 31.12.${p.year} and before the coins have been held a full year — each suggestion shows its last day.`,
  'harvest.rebuy': () =>
    'Buying the coins back right away: German law has no wash-sale rule, and the BFH did not see an abuse (§ 42 AO) in selling shares at a loss and buying the same back the same day at a different price. For crypto there is no ruling yet. Coins bought back start a new holding period.',
  'harvest.unpriced': (p: { assets: string }) => `No price for ${p.assets} — not looked at.`,
  'harvest.capital': () => 'New holdings under the planned reform are not part of this plan: their gains and losses are capital income.',
  'harvest.prices': (p: { date: LocalDate }, f: Formatter) =>
    `Values at the latest known prices of ${f.date(p.date)}; the real sale price, fees and spreads change the result. Nothing is sold — the suggestions only show what a sale would do.`,

  /* source of funds ------------------------------------------------------------ */
  'funds.target': (p: { amount: AssetAmount; wallet: string; date: LocalDate; to: string | null; value: string | null }, f: Formatter) =>
    `On ${f.date(p.date)} ${f.amount(p.amount)} left “${p.wallet}”${p.to ? ` for the own wallet “${p.to}”` : ''}${p.value === null ? '' : ` (worth ${f.eur(p.value)})`}.`,
  'funds.planned': (p: { amount: AssetAmount; wallet: string; date: LocalDate; value: string | null }, f: Formatter) =>
    `Planned: ${f.amount(p.amount)} to leave “${p.wallet}” on ${f.date(p.date)}${p.value === null ? '' : ` (worth ${f.eur(p.value)})`}. The coins and euros it would take are those still held after the last transaction.`,
  'funds.valueAtCost': (p: { asset: string }) => `No market price for ${p.asset} at that time: the outflow is valued at the purchase cost of its coins.`,
  'funds.noValue': (p: { asset: string }) => `No market price for ${p.asset} at that time and no known cost: the value of the outflow is unknown.`,
  'funds.method': () =>
    'Coins are followed with the same lots as in the tax calculation (first in, first out per wallet, through every move between own wallets); euros and other currencies through each account in the order they arrived. When only part of what a transaction brought in is followed, it is matched with the same share of what was paid for it — the first part of it, fees included.',
  'funds.pooled': () => 'Pooled cost basis (setting): coins are matched across all wallets, so moves between own wallets do not appear on the way.',
  'funds.missing': (p: { amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `${f.amount(p.amount)} left “${p.wallet}” on ${f.date(p.date)} without having arrived there in the data: their origin is unknown (missing history).`,
  'funds.paidOutside': (p: { amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `${f.amount(p.amount)} were paid for a purchase in “${p.wallet}” on ${f.date(p.date)} by bank transfer to the seller: a marketplace holds no money, so they came straight from the buyer’s bank account.`,
  'funds.ownMoney': (p: { amount: AssetAmount; wallet: string; date: LocalDate }, f: Formatter) =>
    `${f.amount(p.amount)} were paid in “${p.wallet}” on ${f.date(p.date)} with money from outside the accounts in the data (cash or a bank account), by the owner’s own statement.`,
  'funds.cryptoDeposit': (p: { amount: AssetAmount; wallet: string; date: LocalDate; value: string | null }, f: Formatter) =>
    `${f.amount(p.amount)} arrived in “${p.wallet}” on ${f.date(p.date)} from an address that is not in the data${p.value === null ? '' : `, counted at ${f.eur(p.value)} (market value on arrival)`}.`,
  'funds.free': (p: { kind: 'gift' | 'airdrop' | 'hard-fork'; amount: AssetAmount; wallet: string; date: LocalDate; value: string | null }, f: Formatter) =>
    `${f.amount(p.amount)} came into “${p.wallet}” on ${f.date(p.date)} free of charge (${{ gift: 'a gift', airdrop: 'an airdrop', 'hard-fork': 'a hard fork' }[p.kind]})${p.value === null ? ': there was no market price that day, so their value is unknown' : `, counted at ${f.eur(p.value)} (market value that day)`}. The tax calculation keeps their cost of 0 €.`,
  'advice.fundsMissing': () => 'Import the missing transactions or wallet to close the gap.',
  'advice.fundsCryptoDeposit': () => 'If it came from an own wallet, import that wallet to show where the money came from before.',
  'funds.truncated': () => 'The trace was cut off: it splits into too many parts. The origins shown cover only part of the outflow.',
  'funds.unpriced': () => 'Some amounts have no known euro value (no price that day). They are missing from the totals, so it cannot be said what was gained or lost on the way.',
  'funds.result': (p: { origins: string; change: string | null; value: string | null }, f: Formatter) =>
    p.value === null || p.change === null
      ? `Origins in total: ${f.eur(p.origins)}.`
      : `Origins ${f.eur(p.origins)} ${p.change.startsWith('-') ? '−' : '+'} change on the way ${f.eur(p.change.replace(/^-/, ''))} (trades, price changes, fees) = value of the outflow ${f.eur(p.value)}.`,
  'funds.unknownTransaction': () => 'This transaction is not in the data (any more).',
  'funds.noOutflow': () => 'Only transactions where something leaves a wallet can be traced back.',
  'funds.pooledTransfer': () => 'With a pooled cost basis (setting) moves between own wallets carry no lots, so a transfer cannot be traced. Trace the payout or sale instead, or switch to per-wallet lots in the settings.',
  'funds.invalidAmount': () => 'Enter an amount greater than 0.',
  'funds.beforeLast': (p: { date: LocalDate }, f: Formatter) => `Choose a day on or after your last transaction (${f.date(p.date)}).`,
} as const;

export type Messages = typeof en;
export type MessageKey = keyof Messages;
export type MessageParams = {
  [K in MessageKey]: Parameters<Messages[K]> extends [] ? Record<string, never> : Parameters<Messages[K]>[0];
};
