import type { RuleDefinition } from '../types.js';

/**
 * Catalog of German rules the engine applies. Each explanation step cites one
 * of these ids, so the UI can show the rule text and its legal basis.
 *
 * Keep this in sync with docs/rules-de.md (same ids, same references).
 * "BMF" = BMF-Schreiben "Einzelfragen zur ertragsteuerrechtlichen Behandlung
 * bestimmter Kryptowerte" of 06.03.2025 (replaces the letter of 10.05.2022).
 */

const ESTG_23 = { label: '§ 23 EStG', url: 'https://www.gesetze-im-internet.de/estg/__23.html' };
const ESTG_22 = { label: '§ 22 Nr. 3 EStG', url: 'https://www.gesetze-im-internet.de/estg/__22.html' };
const ESTG_10D = { label: '§ 10d EStG', url: 'https://www.gesetze-im-internet.de/estg/__10d.html' };
const BMF_URL =
  'https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Einkommensteuer/2025-03-06-einzelfragen-kryptowerte-bmf-schreiben.pdf';
const bmf = (rz: string) => ({ label: `BMF 06.03.2025, Rz. ${rz}`, url: BMF_URL });
const ESTG_20 = { label: '§ 20 EStG', url: 'https://www.gesetze-im-internet.de/estg/__20.html' };
const ESTG_32D = { label: '§ 32d EStG', url: 'https://www.gesetze-im-internet.de/estg/__32d.html' };
const ESTG_1 = { label: '§ 1 Abs. 1 EStG', url: 'https://www.gesetze-im-internet.de/estg/__1.html' };
const ESTG_32B = { label: '§ 32b Abs. 1 Satz 1 Nr. 2 EStG', url: 'https://www.gesetze-im-internet.de/estg/__32b.html' };
const ESTG_17 = { label: '§ 17 Abs. 2 Satz 3 EStG', url: 'https://www.gesetze-im-internet.de/estg/__17.html' };
const ESTG_52 = 'https://www.gesetze-im-internet.de/estg/__52.html';
/** BMF-Schreiben "Einzelfragen zur Abgeltungsteuer" of 14.05.2025 (BStBl I 2025 S. 1330). */
const BMF_KAP_URL =
  'https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Abgeltungsteuer/2025-05-14-einzelfragen-zur-abgeltungsteuer.pdf';
const bmfKap = (rz: string) => ({ label: `BMF 14.05.2025 (Abgeltungsteuer), Rz. ${rz}`, url: BMF_KAP_URL });
const REFORM_DRAFT_URL =
  'https://www.bundesfinanzministerium.de/Content/DE/Gesetzestexte/Gesetze_Gesetzesvorhaben/Abteilungen/Abteilung_IV/21_Legislaturperiode/2026-09-30-Reform-Besteuerung-Kryptowerte-PV/1-Referentenentwurf.pdf';

export const DE_RULES = {
  'DE.23.DISPOSAL': {
    id: 'DE.23.DISPOSAL',
    title: 'Private sale (§ 23 EStG)',
    summary:
      'Selling crypto for euros or other fiat, swapping it for another crypto asset, or paying with it is a “privates Veräußerungsgeschäft”. A gain or loss arises only if the units were held for one year or less.',
    refs: [{ label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url }, bmf('53–54')],
  },
  'DE.23.SWAP': {
    id: 'DE.23.SWAP',
    title: 'Crypto-to-crypto swap',
    summary:
      'A swap is a sale of the coin you give up and a purchase of the coin you receive. The sale price is the market value of the coin received; the purchase price of the new coin is the market value of the coin given up. The holding period of the new coin starts on the swap date. A coin exchanged for the same coin is no swap: nothing is sold, and a difference counts as the fee.',
    refs: [bmf('54, 55, 58, 59')],
  },
  'DE.23.FIFO_PER_WALLET': {
    id: 'DE.23.FIFO_PER_WALLET',
    title: 'First in, first out — per wallet',
    summary:
      'When units cannot be identified individually, the units bought first count as sold first for the holding period (FIFO). For the cost the BMF names the average cost of the coins held and allows FIFO as a simplification; this calculation uses FIFO for both. It is applied separately for every wallet / exchange account and asset, and a method chosen for a coin in a wallet is kept until all coins of that name there are sold. Counting per wallet is the BMF’s view. The Finanzgericht of Lower Saxony agreed for bitcoin sold on a trading platform (25.09.2026): older bitcoin on the owner’s hardware wallet did not make the sale tax-free. The plaintiff appealed; the Bundesfinanzhof decides under IX R 17/26 whether all wallets count together. Until then, whoever would pay less with one queue for all wallets can keep a tax notice open with an objection that names the case — the procedure then rests by law until the decision.',
    refs: [
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2 Satz 3 EStG', url: ESTG_23.url },
      bmf('61–62'),
      { label: 'FG Niedersachsen 25.09.2026, 10 K 165/23' },
      { label: 'BFH IX R 17/26 (anhängig)' },
      { label: '§ 363 Abs. 2 Satz 2 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__363.html' },
    ],
    disputed: true,
  },
  'DE.23.HOLDING_PERIOD': {
    id: 'DE.23.HOLDING_PERIOD',
    title: 'One-year holding period',
    summary:
      'A sale is taxable only if no more than one year lies between purchase and sale. The day of purchase is not counted: bought on 15.03.2024 → taxable until 15.03.2025, tax-free from 16.03.2025. Staking or lending does not extend the period to ten years: the BMF letter says so for currency and payment tokens (Rz. 63). For utility tokens it leaves the question open; this calculation counts one year for them, too.',
    refs: [
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url },
      { label: '§ 108 AO, §§ 187 Abs. 1, 188 Abs. 2 BGB' },
      bmf('55, 63'),
    ],
  },
  'DE.23.GAIN': {
    id: 'DE.23.GAIN',
    title: 'Gain = sale price − purchase cost − selling costs',
    summary:
      'The gain is the sale price minus the acquisition cost of the units sold minus costs directly connected with the sale (Werbungskosten such as trading fees).',
    refs: [{ label: '§ 23 Abs. 3 Satz 1 EStG', url: ESTG_23.url }, bmf('57–60')],
  },
  'DE.23.YEAR': {
    id: 'DE.23.YEAR',
    title: 'The year a sale counts in',
    summary:
      'A sale counts in the year in which its proceeds are received, and with them its cost and fees. Usually they come on the day of the sale. Where a platform takes a coin and pays for it only in the next year, the gain or loss belongs to the next year, and the exemption limit of that year applies. Received means that you can dispose of it: credited to your account, or arrived in your wallet. Whether the coins were held for more than a year still depends on the day they were sold. The Bundesfinanzhof decided this for private sales of land and of company shares; the BMF letter does not mention the case. Where the payment came before the coins left, the sale counts in the year they left.',
    refs: [
      { label: '§ 11 Abs. 1 Satz 1 EStG', url: 'https://www.gesetze-im-internet.de/estg/__11.html' },
      { label: 'BFH 17.07.1991, X R 6/91', url: 'https://lexetius.com/1991,428' },
      { label: 'BFH 11.11.2009, IX R 57/08', url: 'https://lexetius.com/2009,4250' },
      { label: 'BFH 06.12.2016, IX R 18/16', url: 'https://www.iww.de/esa/quellenmaterial/id/192761' },
    ],
  },
  'DE.23.FEES': {
    id: 'DE.23.FEES',
    title: 'Trading fees',
    summary:
      'Fees paid when buying increase the acquisition cost (Anschaffungsnebenkosten); so does the network fee for claiming a reward or an airdrop. Fees paid when selling reduce the gain (Werbungskosten). Selling fees are split between the taxable and the tax-free part of a sale.',
    refs: [bmf('57, 59, 103')],
  },
  'DE.23.SWAP_FEES': {
    id: 'DE.23.SWAP_FEES',
    title: 'Fee of a swap',
    summary:
      'A swap of two coins is a sale and a purchase in one, so its fee could belong to either. The BMF letter counts transaction fees connected with the sale as costs of selling the coin given; whatever coin the fee is paid in, that is the default. It also allows for additional costs of the purchase: other programs add the fee to what the coin received cost, which can be selected in the settings.',
    refs: [bmf('57, 59, 103')],
    disputed: true,
  },
  'DE.NETWORK_FEE': {
    id: 'DE.NETWORK_FEE',
    title: 'Fees paid in crypto',
    summary:
      'Paying a fee with coins (e.g. a network fee when moving coins between your own wallets) is treated as a disposal of those coins at market value. The BMF letter does not address this explicitly; the alternative view (no disposal) can be selected in the settings.',
    refs: [bmf('54, 60 (entsprechend)')],
    disputed: true,
  },
  'DE.23.FREIGRENZE': {
    id: 'DE.23.FREIGRENZE',
    title: 'Exemption limit for private sales (Freigrenze)',
    summary:
      'If the total net gain from all private sales of the year is below 1.000 € (600 € up to 2023), it is completely tax-free. It is a limit, not an allowance: at 1.000 € or more the whole amount is taxable. It applies per person and includes non-crypto private sales (gold, foreign currency, …).',
    refs: [{ label: '§ 23 Abs. 3 Satz 5 EStG', url: ESTG_23.url }, bmf('53')],
  },
  'DE.23.LOSSES': {
    id: 'DE.23.LOSSES',
    title: 'Losses from private sales',
    summary:
      'Losses from private sales can only be offset against gains from private sales — first within the same year (crypto, gold, real estate and other private sales together). Declare losses even if you have no gains, so the tax office records them.',
    refs: [{ label: '§ 23 Abs. 3 Satz 7 EStG', url: ESTG_23.url }],
  },
  'DE.23.LOSS_CARRYOVER': {
    id: 'DE.23.LOSS_CARRYOVER',
    title: 'Loss carry-back and carry-forward',
    summary:
      'A private-sale loss that is not used within its year is first carried back to the previous year (only one year) and offset against that year’s taxable private-sale gain; the rest is carried forward without time limit. The exemption limit is tested before losses are offset: a gain below the limit is tax-free and does not use up losses, and a gain at or above the limit stays taxable after the offset even if the rest is below the limit (BFH IX R 27/04). You can waive the carry-back: for losses from 2022 on only completely, for earlier ones also in part, with the amount named in the application. The tax office determines the remaining loss of every year in a separate notice: the loss less what was carried back, plus what was left before. So a loss the notice still names was not carried back.',
    refs: [
      { label: '§ 23 Abs. 3 Satz 8 EStG', url: ESTG_23.url },
      { label: '§ 10d Abs. 1 Satz 6, Abs. 2, Abs. 4 EStG (Verluste bis 2021: Abs. 1 Satz 5, 6 a. F.; § 52 Abs. 18b EStG)', url: ESTG_10D.url },
      { label: 'BFH 11.01.2005, IX R 27/04 (Freigrenze vor dem Verlustrücktrag)' },
    ],
  },
  'DE.23.LOSS_REALISATION': {
    id: 'DE.23.LOSS_REALISATION',
    title: 'Realising losses (sale and buy-back)',
    summary:
      'Selling coins held one year or less at a loss realises a loss that is offset against private-sale gains of the same year — and can bring the year below the exemption limit, so the whole gain becomes tax-free. German law has no wash-sale rule: buying the same coins back right away does not cancel the loss. The BFH saw no abuse (§ 42 AO) in selling shares at a loss and buying the same back on the same day at a different price; for crypto there is no ruling yet. The coins bought back get a new purchase date and a new holding period.',
    refs: [
      { label: '§ 23 Abs. 3 Satz 7 EStG', url: ESTG_23.url },
      { label: '§ 42 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__42.html' },
      { label: 'BFH 25.08.2009, IX R 60/07 (Aktien, Verkauf und Rückkauf am selben Tag)' },
    ],
    disputed: true,
  },
  'DE.22.3.INCOME': {
    id: 'DE.22.3.INCOME',
    title: 'Income from staking, lending & co. (§ 22 Nr. 3 EStG)',
    summary:
      'Rewards from staking, lending, (non-commercial) mining, masternodes and bounties are “sonstige Einkünfte”, in coins or paid out in money (mining or a node run as a business is not: rule “Mining and nodes of your own”). They are valued at the market price when you receive them. A commission the platform keeps back from a reward does not count: income is what is left of it.',
    refs: [ESTG_22, { label: '§ 2 Abs. 2 Satz 1 Nr. 2 EStG', url: 'https://www.gesetze-im-internet.de/estg/__2.html' }, bmf('45, 47, 48, 48a, 65')],
  },
  'DE.MINING': {
    id: 'DE.MINING',
    title: 'Mining and nodes of your own: private or a business',
    summary:
      'Creating blocks (mining, a validator of your own) and running a masternode are a service to the network, not the management of private assets. Done repeatedly and fit to make a profit in the long run they are a business (§ 15 EStG), whatever the amount: the rewards are business income, the coins belong to the business, and selling them is taxable there without a holding period and without an exemption limit. Only where that is missing, for example because it was done once or now and then, are the rewards other income (§ 22 Nr. 3) and the coins private. The data do not show which it is: the calculation assumes the second, says so on every reward and every sale of such coins, and asks once per year. Coins delegated to somebody else’s validator, a pool or a platform’s staking are not meant; that stays private. If the file calls the rewards of your own validator staking, set their type to “Masternode or own validator reward”.',
    refs: [bmf('34–39, 45, 48, 50'), { label: '§ 15 Abs. 2 EStG', url: 'https://www.gesetze-im-internet.de/estg/__15.html' }],
  },
  'DE.22.3.ACCRUAL': {
    id: 'DE.22.3.ACCRUAL',
    title: 'When a staking reward counts as received',
    summary:
      'A reward is received when you can dispose of it. As a simplification the BMF accepts, during the year, the moment it is claimed (credited to the wallet); a reward not claimed by the end of the year counts as received on 31 December at the latest. Rewards credited without any action (most platforms) are received when credited. Where a wallet shows a reward only when it is taken out or claimed (Sui, NEAR, Tron), the part earned up to each 31 December is booked on that day at its value then — a share of the time and, where the wallet shows it, of the stake at each time (assumption: it grew in that proportion) — and the rest at the claim.',
    refs: [ESTG_22, bmf('13'), bmf('48a')],
  },
  'DE.22.3.LENDING': {
    id: 'DE.22.3.LENDING',
    title: 'Income from lending coins (§ 22 Nr. 3 EStG, disputed)',
    summary:
      'Interest for lending coins is counted like staking rewards: other income at the market value on receipt, taxed at the personal rate (the BMF’s view, followed here). The Finanzgericht Köln agreed for bitcoin lent through a platform (10.09.2025): bitcoin is not legal tender, so lending it is no claim to money and not capital income at the flat 25 % rate. The plaintiff appealed; the Bundesfinanzhof decides under VIII R 22/25. Until then a tax notice can be kept open with an objection that names the case — the procedure then rests by law until the decision.',
    refs: [
      ESTG_22,
      bmf('65'),
      { label: 'FG Köln 10.09.2025, 3 K 194/23' },
      { label: 'BFH VIII R 22/25 (anhängig)' },
      { label: '§ 363 Abs. 2 Satz 2 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__363.html' },
    ],
    disputed: true,
  },
  'DE.AWV': {
    id: 'DE.AWV',
    title: 'Reporting to the Bundesbank (§ 67 AWV) — not tax',
    summary:
      'Residents report payments, and transfers of crypto that change their owner, to or from someone abroad to the Deutsche Bundesbank when they are worth more than 50.000 € (up to the reporting month December 2024: 12.500 €). It is a statistics duty beside the tax; fines go up to 30.000 €. On a platform the counterparty counts, and where it is not known, the platform’s seat; moves between your own accounts and wallets are not reported. Whether a trade on a platform abroad must be reported is a question for the Bundesbank’s explanations: this calculation only names large trades there.',
    refs: [
      { label: '§ 67 AWV', url: 'https://www.gesetze-im-internet.de/awv_2013/__67.html' },
      { label: 'Deutsche Bundesbank, Erläuterungen zum außenwirtschaftlichen Meldewesen (30.06.2026)' },
    ],
  },
  'DE.22.3.FREIGRENZE': {
    id: 'DE.22.3.FREIGRENZE',
    title: 'Exemption limit for other income (256 €)',
    summary:
      'If your total § 22 Nr. 3 income of the year is below 256 €, it is completely tax-free. At 256 € or more the whole amount is taxable. What counts is the income after its costs (hardware, power, software), together with non-crypto income of this kind; both have to be stated. Per person. Costs above the income only reduce income of this kind of the year before or of later years.',
    refs: [{ label: '§ 22 Nr. 3 Satz 2–4 EStG', url: ESTG_22.url }, bmf('45, 47')],
  },
  'DE.22.3.ACQUISITION': {
    id: 'DE.22.3.ACQUISITION',
    title: 'Rewards count as a purchase',
    summary:
      'Coins received as income are treated as bought on the day you received them, at the value taxed as income. A new one-year holding period starts.',
    refs: [bmf('54, 65, 75')],
  },
  'DE.TRANSFER': {
    id: 'DE.TRANSFER',
    title: 'Transfers between your own wallets',
    summary:
      'Moving coins between wallets you control is not a sale, also from one blockchain to another (a bridge: ETH from Ethereum to Arbitrum stays ETH). The coins keep their original purchase date and cost. A deposit in another wallet up to two days after the withdrawal counts as the same coins if almost all of them arrived and nothing else fits. Coins that left a wallet and came back to it are neither sold nor bought either; until the user says otherwise, about the same amount back within a week counts as the same coins.',
    refs: [bmf('32, 54')],
  },
  'DE.VALUATION': {
    id: 'DE.VALUATION',
    title: 'Euro values and price sources',
    summary:
      'Values are converted to euros at the time of the transaction. If one side of a trade is in euros, that amount is used. Otherwise a market price from a documented source is used (exchange price; for fiat the ECB reference rate). The same source and method are used for purchases and sales. Where the two sides of a swap are worth very different amounts, one of the two prices is probably that of another coin; until this is answered, the price of the coin traded in larger markets counts for both sides.',
    refs: [bmf('43, 58, 59, 90, 91')],
  },
  'DE.FOREIGN_CURRENCY': {
    id: 'DE.FOREIGN_CURRENCY',
    title: 'Foreign currency (USD, …)',
    summary:
      'Foreign-currency balances are themselves assets under § 23: exchanging USD that you held for one year or less can create a small currency gain or loss. They are tracked with FIFO like crypto. In Anlage SO they go into the section for other assets (“Andere Wirtschaftsgüter”), not into the crypto lines. This applies to balances without interest, such as those at an exchange, and to payment accounts. Currency gains on an interest-bearing account are capital income (§ 20) and not calculated here.',
    refs: [{ label: 'H 23 EStH „Fremdwährungsbeträge“' }, bmfKap('131'), { label: '§ 23 Abs. 1 Satz 1 Nr. 2 Satz 3 EStG', url: ESTG_23.url }],
  },
  'DE.AIRDROP': {
    id: 'DE.AIRDROP',
    title: 'Airdrops',
    summary:
      'Airdrops you received without doing anything for them are not income. They get a cost basis of 0 € and a new holding period from the day of receipt. If you had to do something in return (posts, tasks, uploads, personal data beyond your address), the airdrop is § 22 Nr. 3 income at its value on arrival, which is also its cost. If a draw decided who received it, the link between what you did and the coins is broken: no income. The calculation asks this once per airdrop and names the answer. Whether selling coins from an airdrop you did nothing for is taxable within a year is disputed: § 23 needs a purchase, the BMF letter names one only for coins received for a service, and for coins received free of charge the purchase of the person who gave them counts (Rz. 75). The tax court of Nuremberg saw no purchase in coins from an airdrop without conditions: then neither a gain nor a loss counts. The sale counts as taxable unless you choose the other view in the settings: the cautious side towards the tax office.',
    refs: [bmf('70–75'), { label: 'FG Nürnberg 22.01.2025, 3 K 760/22 (keine Anschaffung; Revision zugelassen)', url: 'https://www.gesetze-bayern.de/Content/Document/Y-300-Z-BECKRS-B-2025-N-7241' }],
    disputed: true,
  },
  'DE.HARD_FORK': {
    id: 'DE.HARD_FORK',
    title: 'Hard forks',
    summary:
      'Coins from a hard fork are not income. They inherit the purchase dates of the original coins held at the fork, whenever they are credited. The cost of the original coins is divided between both in the ratio of their market prices at the fork; without a price for the new coin all of it stays with the original coins.',
    refs: [bmf('67–68')],
  },
  'DE.GIFT': {
    id: 'DE.GIFT',
    title: 'Gifts',
    summary:
      'Giving or receiving a gift is not a sale. The recipient takes over the giver’s purchase date and cost — entered by the recipient, also in several parts bought at different times. If they are not entered, this calculation uses 0 € and the day of receipt (conservative); for foreign money, its value on that day.',
    refs: [{ label: '§ 23 Abs. 1 Satz 3 EStG', url: ESTG_23.url }, bmf('75')],
  },
  'DE.RESIDENCE': {
    id: 'DE.RESIDENCE',
    title: 'Moving to Germany',
    summary:
      'German income tax covers you from the day you live in Germany (a home or your habitual abode). Sales and income before that day are not taxed here and are in no total. Coins bought abroad keep their purchase date and cost: the holding period runs from the purchase, and there is no new value on arrival (only § 17, for shares in companies, knows one). In the year of the move, foreign income of the months before may count for the tax rate; whether crypto gains count there is not settled — the calculation gives those figures as German law would count them. The day is a setting.',
    refs: [ESTG_1, ESTG_23, ESTG_32B, ESTG_17],
    disputed: true,
  },
  'DE.23.LIQUIDATION': {
    id: 'DE.23.LIQUIDATION',
    title: 'Forced liquidation of collateral',
    summary:
      'When pledged coins lose too much value, the platform sells or keeps them and pays the debt back with them; the owner chooses neither the day nor the price. Is that a sale (§ 23)? For land the BFH says yes: a forced auction is a private sale, because the owner could have prevented it by paying the creditor, and it does not matter why they did not. The same fits a loan or a margin account, where collateral can be added and the debt be paid until the liquidation. So by default the coins count as sold for what they brought, i.e. the debt they paid off; coins held for more than a year are tax-free, and the platform’s fee is a cost of the sale. The other view (a setting) follows the ruling on expropriation, where land is lost against the owner’s will and nothing is sold: neither a gain nor a loss counts. Both rulings are about land; a ruling on crypto assets is not known, and another senate of the BFH still has a case on forced auctions to decide (VIII R 25/24). Paying the debt with the proceeds is the repayment of a loan.',
    refs: [
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url },
      { label: 'BFH 12.11.2024, IX R 6/24 (Zwangsversteigerung eines Grundstücks: Veräußerung)' },
      { label: 'BFH 23.07.2019, IX R 28/18 (Enteignung: keine Veräußerung)' },
      { label: 'BFH VIII R 25/24 (anhängig; Zwangsversteigerung, Revision gegen FG Niedersachsen 07.12.2023, 10 K 239/20)' },
    ],
    disputed: true,
  },
  'DE.UTILITY_TOKEN': {
    id: 'DE.UTILITY_TOKEN',
    title: 'Utility tokens redeemed',
    summary:
      'A utility token gives the right to use something, or to exchange it for a certain product or service. Giving it back for exactly that is not a sale: the holder gets no more than the token already stood for. The BFH ruled so on a security that stands for gold, also within a year of buying it. The tokens leave with what they cost, and there is neither a gain nor a loss. Selling or swapping a utility token is a private sale like any other, and so is spending it as a means of payment, which some of these tokens also are. What a token does decides, not what it is called; paying with bitcoin or ether is always a sale. Neither a file nor a blockchain shows what a token was issued for, so this rests on the type you chose: keep the terms it was issued under. What becomes of the product afterwards is not calculated here.',
    refs: [
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url },
      bmf('3, 4, 79, 80'),
      { label: 'BFH 06.02.2018, IX R 33/17 (Einlösung eines Wertpapiers gegen Gold: keine Veräußerung)', url: 'https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE201810039/' },
    ],
  },
  'DE.LOST': {
    id: 'DE.LOST',
    title: 'Lost or stolen coins, insolvency, worthless tokens',
    summary:
      'Losing coins — lost keys, a hack, theft, a scam, a platform gone bankrupt — is no sale: nothing is handed over for a price. So by the prevailing view no loss arises; the tax administration answered so in 2022 for coins that can no longer be sold, and no court has ruled. Another view deducts what coins held one year or less cost (a setting). Coins held longer would have been tax-free: their loss counts under neither view. A loss counts for sure once it is realised by a sale to someone else, also for a small price (for shares the BFH accepted any price; the transfer has to be real); sending tokens to a burn address is no sale. A platform in insolvency: the same coins handed back are no sale, their holding period goes on; for a payout in money there are two readings — the coins became a money claim when the proceedings opened (a disposal then), or the payout repays a claim (no sale) — which differ only for coins bought within a year. Keep the records: the platform’s statements, the claim filed in the proceedings, what was paid out.',
    refs: [
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2, Abs. 3 EStG', url: ESTG_23.url },
      { label: 'BFH 12.06.2018, VIII R 32/16 (Veräußerung von Aktien zu jedem Preis)' },
      { label: 'BMF, Antwort auf eine Presseanfrage (test.de, 14.11.2022)', url: 'https://www.test.de/Kryptoanlagen-Kryptoboerse-FTX-friert-Kundengelder-ein-5938967-0/' },
    ],
    disputed: true,
  },
  'DE.PREDICTION': {
    id: 'DE.PREDICTION',
    title: 'Prediction markets',
    summary:
      'On a prediction market one buys shares on the outcome of an event; a share pays out one unit if the event happens and nothing if not, and it can be sold before. The tax administration has said nothing about them (the BMF letter on crypto assets does not name them), and no court has ruled. Three readings: the shares are tokens like other crypto assets, so selling them or redeeming them when the event is decided is a private sale (§ 23) — the default here, as for other tokens; a share is a forward transaction whose payout depends on an event, like a binary option (§ 20 Abs. 2 Satz 1 Nr. 3, capital income); or it is a bet (Spiel und Wette, § 762 BGB), which is no income of any kind unless done as a business. Many exports show only the result of a position: then it counts as one closing of a position bought within the year before (positions on events seldom run longer), its result the gain or loss. Shares that are themselves in the data (outcome tokens in a wallet) are tokens and go by the ordinary rules.',
    refs: [
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url },
      { label: '§ 20 Abs. 2 Satz 1 Nr. 3 EStG', url: ESTG_20.url },
      { label: '§ 762 BGB', url: 'https://www.gesetze-im-internet.de/bgb/__762.html' },
      { label: 'BFH 16.09.2015, X R 43/12 (Glücksspiel als Gewerbebetrieb)' },
    ],
    disputed: true,
  },
  'DE.PAY': {
    id: 'DE.PAY',
    title: 'Paid in crypto for work (wages, invoices)',
    summary:
      'Coins received as pay for work are acquired with that work: they count as bought at their market value on the day they arrive, which is also their cost, and a new one-year holding period starts. The pay itself is not part of this report. Pay from an employer is wages (§ 19 EStG, valued at market price when received, § 8 Abs. 2 EStG): a German employer withholds wage tax and reports them on the payslip; they are declared in Anlage N. Pay for the work of a business or a freelancer is business income (§ 15 / § 18 EStG) at the coins’ value when received, and the coins belong to the business. This calculation assumes they were taken into private assets on receipt: a withdrawal counts as a purchase at its value (§ 23 Abs. 1 Satz 2 EStG). Coins kept in the business are calculated with it, without a holding period, and do not belong here. Occasional small services (bounties, tasks) stay other income (§ 22 Nr. 3).',
    refs: [
      { label: '§ 19 EStG', url: 'https://www.gesetze-im-internet.de/estg/__19.html' },
      { label: '§ 8 Abs. 2 EStG', url: 'https://www.gesetze-im-internet.de/estg/__8.html' },
      { label: '§ 15, § 18 EStG', url: 'https://www.gesetze-im-internet.de/estg/__18.html' },
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2, Satz 2 EStG', url: ESTG_23.url },
    ],
  },
  'DE.TOKEN_MIGRATION': {
    id: 'DE.TOKEN_MIGRATION',
    title: 'Token migration',
    summary:
      'Swapping an old token version 1:1 for a new version of the same project is treated as tax-neutral: the new tokens keep the purchase dates and cost of the old ones.',
    refs: [{ label: 'keine ausdrückliche Aussage des BMF' }],
    disputed: true,
  },
  'DE.NON_TAXABLE_IN': {
    id: 'DE.NON_TAXABLE_IN',
    title: 'Cashback and other coins received that are no income',
    summary:
      'Cashback for what you bought (with a card, for example) lowers the price of the purchase; it is no pay for something you did, so it is no income. The same goes for coins you marked as not taxable. They count as bought at their market value on arrival, with a holding period of their own from that day. The BMF letter does not speak of cashback in coins; with a purchase price of 0 € a sale within a year would be taxed higher. Coins for something you did (tasks, reviews, a referral) are other income instead.',
    refs: [ESTG_22, { label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url }],
    disputed: true,
  },
  'DE.UNKNOWN_DEPOSIT': {
    id: 'DE.UNKNOWN_DEPOSIT',
    title: 'Deposits of unknown origin',
    summary:
      'A deposit that cannot be linked to one of your imported wallets is treated as a purchase at market value on the day it arrived. If the coins came from a wallet you did not import, import that wallet — otherwise purchase date and cost may be wrong.',
    refs: [bmf('89, 90')],
  },
  'DE.MISSING_HISTORY': {
    id: 'DE.MISSING_HISTORY',
    title: 'Sold more than known holdings',
    summary:
      'If a wallet sells more units than were ever recorded as bought or received, the missing units are assumed to have been acquired on the day of the sale for 0 € (crypto) — the most conservative assumption — and flagged. Import the missing history to fix this. For foreign fiat no gain is assumed. Records of the same moment have no order: one that lacks coins which another of them brings is calculated after it, so nothing is missing. A difference of rounding (at most 0.00000001 of a coin, or less than a cent) is no missing purchase: it belongs to the last coins sold, at no cost.',
    refs: [bmf('55, 89, 90, 92')],
  },
  'DE.23.MARGIN': {
    id: 'DE.23.MARGIN',
    title: 'Margin trades with real coins',
    summary:
      'Buying or selling coins on the spot market with borrowed money or borrowed coins is treated like any other trade: a private sale with the one-year period, FIFO per wallet (default). Interest and fees of the position are costs of the sales it belongs to. Disputed: the tax administration reportedly tends to see margin trading on exchanges as a contract for difference, i.e. capital income (§ 20 EStG). Where the platform only pays out or charges the result of a position, no coins are bought or sold — such results are capital income like other derivatives.',
    refs: [
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2, 3, Abs. 3 EStG', url: ESTG_23.url },
      bmf('54, 57'),
      { label: 'FG Rheinland-Pfalz 17.06.2024, 1 V 1167/24' },
      { label: 'IWW Praxisberichte 2026 (Auffassung der Finanzverwaltung zu Margin-Geschäften)', url: 'https://www.iww.de/astw/einkommensteuer/einkommensteuer-ertragsteuerliche-behandlung-bestimmter-kryptowerte-f173010' },
    ],
    disputed: true,
  },
  'DE.23.SHORT_SALE': {
    id: 'DE.23.SHORT_SALE',
    title: 'Sold before bought (short sale)',
    summary:
      'Selling borrowed coins means selling before buying. Such a sale is always a private sale, there is no holding period. Its result is the sale price minus the price of the coins bought later to replace the borrowed ones; it belongs to the year of the sale. Until they are replaced the result is open and counted as 0 €. The law names this case explicitly; applying it to borrowed crypto is this tool’s reading, the tax administration has not commented.',
    refs: [{ label: '§ 23 Abs. 1 Satz 1 Nr. 3 EStG', url: ESTG_23.url }],
    disputed: true,
  },
  'DE.LOAN': {
    id: 'DE.LOAN',
    title: 'Crypto loans: borrowing and paying back',
    summary:
      'Borrowed coins must be given back in the same kind and number. Receiving them is no income and no purchase, giving them back is no sale (default; the Federal Fiscal Court decided this for foreign-currency loans). Coins paid on top — interest — are disposed of at market value; the interest itself is not deducted automatically. Disputed: some advisers and other programs treat the receipt as a purchase at market value and the repayment as a sale; this can be selected in the settings.',
    refs: [
      { label: 'BFH 30.11.2010, VIII R 58/07 (Fremdwährungsdarlehen)', url: 'https://lexetius.com/2010,6946' },
      { label: '§ 23 Abs. 1 EStG', url: ESTG_23.url },
      { label: '§ 607 BGB (Sachdarlehen)', url: 'https://www.gesetze-im-internet.de/bgb/__607.html' },
    ],
    disputed: true,
  },
  'DE.RECEIPT_TOKEN': {
    id: 'DE.RECEIPT_TOKEN',
    title: 'Receipt and wrapped tokens, collateral',
    summary:
      'Coins deposited as collateral or lent to a protocol, for which you get a token that gives the same coins back (aETH, cUSDC, WETH), stay yours economically: no sale, no purchase; date and cost continue in the token and return with the coins. If more coins come back than were given, the surplus is income at market value. Disputed: where the token is an independent asset that can be traded, a swap is argued; this can be selected in the settings. A liquid-staking token (stETH) is not covered: exchanging ETH for it is a trade.',
    refs: [{ label: '§ 39 Abs. 2 Nr. 1 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__39.html' }, bmf('54')],
    disputed: true,
  },
  'DE.LIQUIDITY_POOL': {
    id: 'DE.LIQUIDITY_POOL',
    title: 'Liquidity pools',
    summary:
      'Putting coins into a pool for LP tokens and taking them out again is neutral: date and cost continue in the LP tokens (default, the provisional view of the tax administration in 2026). On the way out the pool has usually exchanged one coin for the other: the missing coins count as sold for the additional ones at their market value; if nothing is missing, the surplus is income (fees). A loss against simply holding the coins (“impermanent loss”) is not deductible as such. Disputed: part of the literature and other programs treat both steps as swaps; this can be selected in the settings.',
    refs: [
      { label: 'IWW Praxisberichte 2026 (vorläufige Auffassung der Finanzverwaltung zum Liquidity Mining)', url: 'https://www.iww.de/astw/einkommensteuer/einkommensteuer-steuerliche-behandlung-des-liquidity-mining-f175097' },
      { label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url },
      bmf('54, 55'),
    ],
    disputed: true,
  },
  'DE.PROTOCOL': {
    id: 'DE.PROTOCOL',
    title: 'Coins locked in a protocol',
    summary:
      'Coins locked for staking, lending, as collateral or in a pool without getting a token for them stay yours. Moving them there and back is neither a sale nor a purchase; date and cost continue, and lending or staking them does not extend the one-year period. They are kept in a separate place (“wallet · DeFi”, one for each protocol the data or you name) so that they are not sold by FIFO meanwhile and each protocol’s yield counts when that protocol pays it. If less comes back for good, the rest is lost (rule on lost coins). The BMF letter does not speak of coins locked without a token; this follows from whose they remain in economic terms.',
    refs: [{ label: '§ 39 Abs. 2 Nr. 1 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__39.html' }, bmf('26, 63')],
    disputed: true,
  },
  'DE.22.3.PROTOCOL': {
    id: 'DE.22.3.PROTOCOL',
    title: 'Yield of protocols and pools',
    summary:
      'Coins a protocol or pool gives back beyond what you put in are the yield for leaving your coins there: other income at market value on receipt, like lending interest or staking rewards. If that yield was already imported as separate rewards, nothing is left over here. The BMF letter does not speak of protocols and pools; this follows what it says about staking and lending.',
    refs: [ESTG_22, bmf('48, 65')],
    disputed: true,
  },
  'DE.23.NFT': {
    id: 'DE.23.NFT',
    title: 'NFTs',
    summary:
      'Buying, selling and swapping NFTs is treated like other crypto assets: a private sale if no more than one year lies between purchase and sale. Every NFT is unique, so each has its own purchase price and date — no FIFO. Paying for an NFT with crypto is a sale of that crypto. There is no market price: the value comes from what was given or received for it — several NFTs bought or sold for one price share it equally, an NFT paid in several coins costs what all of them were worth, and for one NFT swapped for another the value has to be entered. An NFT minted for the gas alone is received without a price, like an airdrop: the gas is its cost. The tax administration’s letter does not cover NFTs; creating and selling your own NFTs and their royalties can be a business and are not covered here.',
    refs: [{ label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url }, bmf('5 (NFT ausgenommen)')],
    disputed: true,
  },
  'DE.23.TOKEN_SALE': {
    id: 'DE.23.TOKEN_SALE',
    title: 'Token sales and vesting: bought now, delivered later',
    summary:
      'Coins bought in a token sale (ICO, IDO), on a launchpad or with a vesting plan are bought for what was paid. Paying with crypto is a swap: the coins paid are sold at their market value (BMF Rz. 54). Each delivery costs its share of the price: the price (with the fee of the payment) × its coins ÷ the coins bought. The holding period of each delivery starts when it arrives — the time the platform or the wallet shows (BMF Rz. 55); from the day the purchase was agreed only if documents of the contract prove that day (Rz. 55). Coins not delivered yet are not held, and cannot be sold.',
    refs: [{ label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url }, bmf('54, 55')],
  },
  'DE.20.DERIVATIVES': {
    id: 'DE.20.DERIVATIVES',
    title: 'Derivatives: capital income (§ 20 EStG)',
    summary:
      'Futures, perpetual futures, options and CFDs settled in cash or coins are forward transactions (Termingeschäfte). Their realised results — profits and losses of closed positions — are capital income, not private sales: no holding period, no exemption limit, flat tax of 25 %. Perpetuals and their funding payments are not addressed by the tax administration; as in most programs, funding received counts as profit and funding paid as loss of the position (perpetuals work like swaps, which the BMF lists as forward transactions).',
    refs: [
      { label: '§ 20 Abs. 2 Satz 1 Nr. 3 EStG', url: ESTG_20.url },
      bmfKap('9, 36, 46, 47'),
    ],
    disputed: true,
  },
  'DE.20.SECURITY_TOKEN': {
    id: 'DE.20.SECURITY_TOKEN',
    title: 'Shares and ETFs in token form (§ 20 EStG)',
    summary:
      'A token that stands for a share or an ETF is taxed as what it is by its terms, not as a crypto asset: a tracker certificate (xStocks, for example: certificates under Swiss law, no shareholder rights) is a claim of its holder (sonstige Kapitalforderung), a contract that follows the price (Robinhood’s stock tokens, for example) a forward transaction, a share in token form a share. EU law on crypto-assets (MiCA) leaves out what is a financial instrument. Every gain or loss on selling or swapping such a token is capital income: no holding period, no exemption limit, flat tax of 25 % with the saver’s allowance, losses only against capital income. A coin paid for it is disposed of as usual (§ 23). There is no ruling and no statement of the tax administration on tokens of this kind yet; this calculation treats the tokens it knows by name this way and asks you about each of them. Losses on a share itself would only offset gains on shares: not calculated, certificates and contracts are assumed.',
    refs: [
      { label: '§ 20 Abs. 2 Satz 1 Nr. 1, 3, 7, Abs. 4 EStG', url: ESTG_20.url },
      { label: 'Art. 2 Abs. 4 Buchst. a VO (EU) 2023/1114 (MiCA)', url: 'https://eur-lex.europa.eu/eli/reg/2023/1114/oj' },
    ],
    disputed: true,
  },
  'DE.20.COSTS': {
    id: 'DE.20.COSTS',
    title: 'Fees of derivative positions',
    summary:
      'Trading fees and other costs directly connected with a position reduce its result. They are taken into account when they are paid. Other expenses are not deductible: capital income only gets the saver’s allowance.',
    refs: [{ label: '§ 20 Abs. 4 Satz 5, Abs. 9 EStG', url: ESTG_20.url }, bmfKap('21, 47')],
  },
  'DE.20.SETTLEMENT': {
    id: 'DE.20.SETTLEMENT',
    title: 'Coins a derivative result is settled in',
    summary:
      'A profit paid out in coins (USDT, BTC, …) counts as a purchase of those coins at market value, with a new holding period. A loss or fee paid from coin collateral counts as disposing of those coins at market value — a private sale of the collateral next to the derivative loss (default; the usual reading). The tax administration has not ruled on this; the alternative (no disposal) can be selected in the settings.',
    refs: [{ label: '§ 20 Abs. 3, Abs. 4 Satz 1 EStG', url: ESTG_20.url }, { label: '§ 23 Abs. 1 Satz 1 Nr. 2 EStG', url: ESTG_23.url }, bmf('54, 55, 60')],
    disputed: true,
  },
  'DE.20.FLAT_TAX': {
    id: 'DE.20.FLAT_TAX',
    title: 'Flat tax and tax return (Anlage KAP)',
    summary:
      'Capital income is taxed at 25 % plus 5,5 % solidarity surcharge (plus church tax if you pay it). Platforms abroad withhold no German tax, so the income must be declared in Anlage KAP. If your personal tax rate is lower, the tax office applies it on request (Günstigerprüfung).',
    refs: [
      { label: '§ 32d Abs. 1, 3, 6 EStG', url: ESTG_32D.url },
      { label: '§ 3 Abs. 3 Satz 2, § 4 Satz 4 SolZG', url: 'https://www.gesetze-im-internet.de/solzg_1995/__4.html' },
    ],
  },
  'DE.20.MONEY_INTEREST': {
    id: 'DE.20.MONEY_INTEREST',
    title: 'Interest on euros and dollars',
    summary:
      'Interest an exchange pays on money (not on coins) is ordinary capital income, like interest of a bank. It belongs in Anlage KAP and is not part of this calculation; you are told about every such row. Rewards and bonuses paid out in money for staking coins or for a service are other income (§ 22 Nr. 3) like those paid in coins.',
    refs: [{ label: '§ 20 Abs. 1 Nr. 7 EStG', url: ESTG_20.url }, ESTG_22],
  },
  'DE.20.ALLOWANCE': {
    id: 'DE.20.ALLOWANCE',
    title: 'Saver’s allowance (Sparer-Pauschbetrag)',
    summary:
      'Capital income is reduced by an allowance of 1.000 € a year (801 € up to 2022; per person). It is shared by all your capital income — interest, dividends, funds, shares and derivatives — and applies only to what remains positive after all losses are offset. Banks may already have used part of it (Freistellungsauftrag).',
    refs: [{ label: '§ 20 Abs. 9 EStG', url: ESTG_20.url }, bmfKap('119b')],
  },
  'DE.20.LOSSES': {
    id: 'DE.20.LOSSES',
    title: 'Losses from capital income',
    summary:
      'Capital losses are offset against capital income of the same year (losses from share sales only against share gains), then the losses carried forward from earlier years are; what remains is carried forward without time limit. They cannot reduce other income and cannot be carried back. The former limit for losses from forward transactions (20.000 € a year, only against their gains) was repealed by the Jahressteuergesetz 2024 for all cases not yet final. The Federal Constitutional Court held on 17.11.2026 that keeping losses from shares apart violates the constitution (2 BvL 3/21); the rule goes on until a new law, at the latest until 31.12.2027.',
    refs: [
      { label: '§ 20 Abs. 6 EStG', url: ESTG_20.url },
      { label: 'BVerfG 17.11.2026, 2 BvL 3/21 (§ 20 Abs. 6 Satz 4 EStG)' },
      { label: '§ 52 Abs. 28 Satz 25, 26 EStG', url: ESTG_52 },
      bmfKap('118'),
    ],
  },
  'DE.JOINT.SALES': {
    id: 'DE.JOINT.SALES',
    title: 'Spouses assessed together: private sales and other income',
    summary:
      'Spouses and registered partners who are assessed together file one return, but the income of each is determined on their own first. Each has their own exemption limits (private sales, other income); what one does not use of theirs is no use to the other. A private-sale loss of the one reduces a taxable gain of the other — unless that gain is tax-free anyway because it is below the limit. Losses of other years first reduce the gains of the one who made them, then those of the spouse. Only what the joint year itself did not offset goes back to a year before in which both were assessed singly, there against the own gain. There is one Anlage SO for both, with a column for each.',
    refs: [
      { label: '§§ 26, 26b EStG', url: 'https://www.gesetze-im-internet.de/estg/__26b.html' },
      { label: 'BMF 05.10.2000 (BStBl I S. 1383), Rz. 41, 42' },
      { label: 'BFH 06.07.1989 (BStBl II S. 787)' },
      { label: 'R 22.8 EStR' },
      { label: '§ 62d EStDV', url: 'https://www.gesetze-im-internet.de/estdv_1955/__62d.html' },
    ],
  },
  'DE.JOINT.CAPITAL': {
    id: 'DE.JOINT.CAPITAL',
    title: 'Spouses assessed together: capital income',
    summary:
      'Spouses assessed together share one saver’s allowance of 2.000 € a year (1.602 € up to 2022): half for each, and what one does not need goes to the other. After it, a loss of the one reduces capital income of the other in the same year (since 2022). Only what is still left is carried forward, by the one who made it. Each files their own Anlage KAP.',
    refs: [{ label: '§ 20 Abs. 6 Satz 3, Abs. 9 Satz 2, 3 EStG', url: ESTG_20.url }, bmfKap('274, 275'), { label: 'BFH 23.11.2021, VIII R 22/18 (Jahre vor 2022)' }],
  },
  'DE.REFORM_2027': {
    id: 'DE.REFORM_2027',
    title: 'Planned reform from 2027 (draft, not law)',
    summary:
      'A draft bill of 30.09.2026 (not passed; no cabinet decision yet) would tax crypto acquired from 01.01.2027 (“new holdings”) as capital income: 25 % flat tax on every gain, whatever the holding period, no 1.000 € exemption limit but the saver’s allowance; losses only against capital income. Coins acquired up to 31.12.2026 keep the current rules (§ 23, tax-free after one year). Staking and lending rewards received from 2027 would be capital income, airdrops and bounties would be received at 0 € and taxed on sale. Old and new coins of a wallet leave in FIFO order (the draft leaves the order to a later ordinance). Applied only if you switch it on in the settings.',
    refs: [
      { label: 'Referentenentwurf 30.09.2026: § 20 Abs. 1 Nr. 12, Abs. 2 S. 1 Nr. 9, Abs. 4b, § 52 Abs. 28 EStG-E', url: REFORM_DRAFT_URL },
    ],
    disputed: true,
  },
  'DE.AO.153': {
    id: 'DE.AO.153',
    title: 'Correcting a filed return (§ 153 AO)',
    summary:
      'If you realise after filing — before the assessment period ends (usually four years from the end of the year in which the return was filed) — that your return was wrong or incomplete and the tax was or could be set too low, you must tell the tax office without delay and correct it. Not doing so can be treated as tax evasion (§ 370 AO). A change in your favour is possible by objection (Einspruch) within one month of the tax notice, later only in the cases the law provides (§§ 172 ff. AO). Not applied by the calculation: compare the figures you filed with the current ones.',
    refs: [
      { label: '§ 153 Abs. 1 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__153.html' },
      { label: '§ 169 Abs. 2, § 170 Abs. 2 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__169.html' },
      { label: '§ 355 Abs. 1 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__355.html' },
    ],
  },
} satisfies Record<string, RuleDefinition>;

export type DeRuleId = keyof typeof DE_RULES;
