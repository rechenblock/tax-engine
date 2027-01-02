import type { AdvisedWay, WayId } from '../compare/types.js';
import { Decimal, isFiat, type TxLabel } from '../model/index.js';
import { DAY, movedOf, percent, priceMoment, shareOf, taxablePart, type Messages } from './messages.js';
import type { ConfirmedAssumption } from '../types.js';

/**
 * German message catalog. Typed as `Messages`, so every key of the English
 * catalog must exist here with the same parameters.
 */

/** 4 Sekunden, 12 Minuten, 1 Std. 5 Min. */
const nach = (seconds: number) =>
  seconds < 60
    ? `${seconds} Sekunde${seconds === 1 ? '' : 'n'}`
    : seconds < 3600
      ? `${Math.round(seconds / 60)} Minute${Math.round(seconds / 60) === 1 ? '' : 'n'}`
      : seconds < 2 * DAY
        ? `${Math.floor(seconds / 3600)} Std. ${Math.round((seconds % 3600) / 60)} Min.`
        : `${Math.round(seconds / DAY)} Tage`;

const days = (n: number) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;

const KATEGORIE = {
  staking: 'Staking-Belohnung',
  interest: 'Zinsen aus Lending',
  mining: 'Mining-Belohnung',
  masternode: 'Belohnung einer Masternode oder eines eigenen Validators',
  bounty: 'Bounty',
  cashback: 'Cashback',
  defi: 'Ertrag eines Protokolls oder Pools',
  other: 'Sonstige Einkünfte',
} as const;

/** Display names of transaction labels (`TxLabel`). */
export const TX_LABEL_NAMES_DE: Record<TxLabel, string> = {
  'trade': 'Handel / Tausch',
  'transfer': 'Übertragung (eigene Wallets)',
  'token-migration': 'Token-Migration',
  'margin-trade': 'Margin-Handel (echte Coins)',
  'liquidation': 'Liquidation (Zwangsverkauf)',
  'receipt-token': 'Token anstelle von Coins (WETH, aETH)',
  'liquidity-pool': 'Liquiditätspool (LP-Token)',
  'deposit': 'Einzahlung aus anderer Wallet',
  'non-taxable-in': 'Von der Bank oder privat / keine Einkünfte',
  'airdrop': 'Airdrop',
  'hard-fork': 'Hard Fork',
  'staking': 'Staking-Belohnung',
  'interest': 'Erhaltene Zinsen',
  'mining': 'Mining-Belohnung',
  'masternode': 'Belohnung einer Masternode oder eines eigenen Validators',
  'bounty': 'Bounty / Empfehlungsbonus',
  'cashback': 'Cashback',
  'income-other': 'Sonstige Einkünfte',
  salary: 'Arbeitslohn',
  'business-income': 'Betriebseinnahme',
  'gift-in': 'Schenkung (erhalten)',
  'withdrawal': 'Auszahlung an andere Wallet',
  'non-taxable-out': 'Geld an die Bank / kein Verkauf',
  'payment': 'Zahlung (ausgegeben)',
  'fee': 'Gebühr',
  'gift-out': 'Schenkung (gegeben)',
  'redeemed': 'Utility Token eingelöst',
  'lost': 'Verlust / Diebstahl',
  'loan-received': 'Darlehen erhalten',
  'loan-repaid': 'Darlehen zurückgezahlt',
  'defi-deposit': 'In Staking, Leihe oder Vertrag gegeben (ohne Token)',
  'defi-withdrawal': 'Aus Staking, Leihe oder Vertrag zurück',
  'margin-fee': 'Margin-Zinsen / -Gebühr',
  'derivative-profit': 'Derivate-Gewinn',
  'derivative-loss': 'Derivate-Verlust',
  'derivative-fee': 'Derivate-Gebühr',
  'prediction-profit': 'Gewinn am Prognosemarkt',
  'prediction-loss': 'Verlust am Prognosemarkt',
  'unsupported': 'Etwas anderes (nicht berechnet)',
};

/** Price methods of the price server (`PriceSource.method`), also used in the PDF report. */
export const PRICE_METHODS_DE: Record<string, string> = {
  'hourly-close': 'Stunden-Schlusskurs',
  'daily-close': 'Tages-Schlusskurs',
  'reference-rate': 'Referenzkurs',
  peg: '1:1-Bindung (Stablecoin ohne Börsenkurs)',
  manual: 'von Hand gesetzt',
};

const TAXABLE = { taxable: 'steuerpflichtig', loss: 'verrechenbarer Verlust', stays: 'weiterhin', immaterial: 'weniger als 1 €, ohne Wirkung auf die Erklärung' };

export const de: Messages = {
  /* Bewertung ------------------------------------------------------------- */
  'source.manualEntry': (p) => `Von Ihnen manuell erfasst (${p.wallet}), nicht aus einer importierten Datei${p.note ? `; Notiz: „${p.note}“` : ''}.`,
  'correction.label': (p) =>
    `Art von Ihnen geändert: importiert als „${TX_LABEL_NAMES_DE[p.from]}“${p.rawLabel ? ` (Datei: „${p.rawLabel}“)` : ''}, berechnet als „${TX_LABEL_NAMES_DE[p.to]}“.`,
  'order.sameMoment': () =>
    'Dieser Eintrag trägt in Ihren Daten dieselbe Zeit wie andere, eine Reihenfolge nennen sie nicht. Er wird nach dem Eintrag berechnet, mit dem die Coins kamen.',
  'correction.time': (p, f) =>
    `Zeitpunkt von Ihnen korrigiert: erfasst ${f.date(p.recordedDate)} ${p.recordedTime}, berechnet ${p.correctedDate === p.recordedDate ? 'um' : `am ${f.date(p.correctedDate)} um`} ${p.correctedTime}, ${nach(Math.abs(p.seconds))} ${p.seconds < 0 ? 'früher' : 'später'}${p.reason ? `; Begründung: „${p.reason}“` : ' (die Uhren zweier Einträge weichen voneinander ab)'}.`,
  'correction.fee': (p, f) =>
    `Gebühr von Ihnen korrigiert: ${p.recorded ? `erfasst ${f.amount(p.recorded)}` : 'keine erfasst'}, berechnet ${p.corrected ? `mit ${f.amount(p.corrected)}` : 'ohne Gebühr'}${p.reason ? `; Begründung: „${p.reason}“` : ''}.`,
  'correction.replaces': (p, f) =>
    `Ersetzt eine importierte Transaktion, die nicht berücksichtigt wird: ${f.date(p.date)} ${p.time}, „${p.wallet}“, ${movedOf(p, f, 'Gebühr')} (${p.file}, Zeile ${p.line})${p.reason ? `; Begründung: „${p.reason}“` : ''}.`,
  'correction.transferLinked': () => 'Von Ihnen als eine Übertragung zwischen eigenen Wallets verknüpft.',
  'correction.airdropService': () =>
    'Nach Ihrer Angabe haben Sie für diesen Airdrop etwas getan (Aufgaben, Beiträge, persönliche Daten über die Adresse hinaus): Er gilt als Gegenleistung für eine Leistung.',
  'neutral.airdropAnswerNothing': () => 'Nach Ihrer Angabe haben Sie für diesen Airdrop nichts getan: Er kam unaufgefordert oder für das Halten eines Coins.',
  'neutral.airdropAnswerRaffle': () =>
    'Nach Ihrer Angabe haben Sie für diesen Airdrop etwas getan, über die Zuteilung entschied aber der Zufall (Verlosung): Er gilt als ohne Leistung erhalten.',
  'issue.airdropQuestion': (p, f) => `Airdrop von ${f.amount(p.amount)} in „${p.wallet}“, Wert bei Zugang ${f.eur(p.value)}: Haben Sie dafür etwas getan?`,
  'issue.assumedNoService': () => 'Annahme: ohne eigene Leistung erhalten – keine Einkünfte; Anschaffungskosten 0 €.',
  'advice.airdropQuestion': () =>
    'Geben Sie an, was zutrifft: nichts; etwas (Aufgaben, Beiträge, persönliche Daten); oder etwas, aber eine Verlosung entschied. Eine eigene Leistung macht ihn zu Einkünften in Höhe seines Werts bei Zugang.',
  'impact.airdropService': (p, f) =>
    `Haben Sie dafür etwas getan, sind es ${f.eur(p.value)} Einkünfte im Jahr ${p.year}, und die Anschaffungskosten betragen diesen Wert statt 0 €.`,
  'issue.securityToken': (p) =>
    `${p.asset} ist ein Wertpapier in Token-Form, kein Kryptowert: ${{ certificate: 'ein Tracker-Zertifikat', derivative: 'ein Derivatevertrag', share: 'eine Aktie' }[p.kind]} von ${p.issuer} auf ${p.underlying}.`,
  'issue.securityAssumed': () =>
    'Als Wertpapier behandelt: Jeder Gewinn oder Verlust aus Verkauf oder Tausch gehört zu den Einkünften aus Kapitalvermögen (§ 20), eine Haltefrist gibt es nicht.',
  'advice.securityToken': () =>
    'Ist es doch ein Kryptowert, geben Sie das an: Seine Veräußerungen zählen dann als private Veräußerungsgeschäfte mit Haltefrist.',
  'impact.securityToken': () =>
    'Ist es ein Kryptowert, sind seine Gewinne keine Kapitalerträge: Bei höchstens ein Jahr gehaltenen Einheiten sind es private Veräußerungsgeschäfte (§ 23), bei den übrigen sind sie steuerfrei.',
  'impact.securityNotSold': () => 'Noch nicht veräußert: Die Antwort ändert bisher keine Zahl.',
  'correction.spam': (p, f) =>
    `Bewegt wurden ${f.amount(p.amount)}: ein Token, den Sie als Spam markiert haben, nicht berücksichtigt. Es zählt nur die Netzwerkgebühr in einem anderen Coin.`,
  'correction.transferRejected': (p, f) =>
    `Automatische Verknüpfung mit ${f.amount(p.amount)} in „${p.wallet}“ vom ${f.date(p.date)} von Ihnen aufgehoben: keine gemeinsame Übertragung.`,
  'valuation.eur': (p, f) => `Euro-Wert ${f.eur(p.eur)} direkt aus dem Euro-Betrag der Transaktion (${f.amount(p.amount)}).`,
  'valuation.manual': (p, f) => 
    `Euro-Wert ${f.eur(p.wholeEur ?? p.eur)} für ${f.amount(p.whole ?? p.amount)} manuell erfasst${p.reason ? `; Begründung: „${p.reason}“` : ''}${p.whole ? `; auf ${f.amount(p.amount)} entfallen ${f.eur(p.eur)}` : ''}.`,
  'valuation.market': (p, f) =>
    `${f.amount(p.amount)} × ${f.price(p.unitPrice)} = ${f.eur(p.eur)} – Kurs: ${p.pair}, ${PRICE_METHODS_DE[p.method] ?? p.method}, ${p.provider} (${priceMoment(p.at)})${p.note ? `; ${p.note}` : ''}${p.quietSince ? `; dort seit dem ${priceMoment(p.quietSince)} kein Handel` : ''}` +
    (!p.check
      ? p.chosen === 'primary'
        ? '; von Ihnen bestätigt'
        : ''
      : p.chosen === 'check'
        ? `; von Ihnen gewählt statt ${p.check.pair}, ${p.check.provider} (${f.price(p.check.unitPrice)})`
        : p.chosen === 'primary'
          ? `; von Ihnen bestätigt, obwohl ${p.check.pair}, ${p.check.provider} ${f.price(p.check.unitPrice)} zeigte (${percent(p.check.deviation, f)})`
          : `; Vergleich ${p.check.pair}, ${p.check.provider}: ${f.price(p.check.unitPrice)} (${percent(p.check.deviation, f)})`) +
    (p.standsFor ? `; 1 ${p.amount.asset} bewertet wie ${f.amount(p.standsFor)} (Rückgabeverhältnis)` : '') +
    '.',
  'valuation.manualPrice': (p, f) =>
    `${f.amount(p.amount)} × ${f.price(p.unitPrice)} = ${f.eur(p.eur)} – Kurs von Ihnen gesetzt für ${p.amount.asset} in der Stunde ab ${priceMoment(p.at)}${p.note ? `: ${p.note}` : ''}.`,
  'valuation.missing': (p, f) => `Kein Kurs für ${f.amount(p.amount)} gefunden – mit 0 € bewertet.`,

  /* Veräußerungen ---------------------------------------------------------- */
  'disposal.sale': (p, f) =>
    `Verkauf von ${f.amount(p.amount)} am ${f.date(p.date)} in „${p.wallet}“${p.received ? ` gegen ${f.amount(p.received)}` : ''}.`,
  'disposal.swap': (p, f) =>
    `Tausch von ${f.amount(p.amount)} am ${f.date(p.date)} in „${p.wallet}“${p.received ? ` gegen ${f.amount(p.received)}` : ''}.`,
  'disposal.payment': (p, f) => `Zahlung mit ${f.amount(p.amount)} am ${f.date(p.date)} aus „${p.wallet}“.`,
  'disposal.fee': (p, f) => `Gebühr von ${f.amount(p.amount)} am ${f.date(p.date)} aus „${p.wallet}“ bezahlt.`,
  'disposal.settlement': (p, f) =>
    `${f.amount(p.amount)} am ${f.date(p.date)} aus der Sicherheitsleistung (Margin) in „${p.wallet}“ zur Begleichung eines Derivate-Verlusts oder einer Gebühr hingegeben.`,
  'disposal.liquidation': (p, f) =>
    `Die Plattform hat am ${f.date(p.date)} ${f.amount(p.amount)} aus „${p.wallet}“ zur Tilgung einer Schuld verwertet (Liquidation)${p.received ? `; Erlös: ${f.amount(p.received)}` : ''}.`,
  'disposal.liquidationRule': () =>
    'Ein Zwangsverkauf zählt wie jede andere Veräußerung (§ 23 EStG): Der Eigentümer hätte ihn durch weitere Sicherheiten oder Tilgung der Schuld abwenden können. Umstritten, Rechtsprechung zu Kryptowerten gibt es nicht (Einstellung: Gegenansicht).',
  'liquidation.price': () =>
    'Der von der Plattform angesetzte Preis gilt für beide Seiten: für die verwerteten Einheiten und für das, was sie erbracht haben. Mit Marktkursen zählte eine Liquidation unter dem Markt zweimal als Verlust.',
  'liquidation.marketValue': () =>
    'Die Daten nennen nicht, womit die Plattform diese Einheiten angerechnet hat; angesetzt ist ihr Marktwert zu diesem Zeitpunkt. Der Preis der Liquidation kann davon abweichen.',
  'neutral.liquidation': () =>
    'Nicht als Veräußerung behandelt: Die Einheiten wurden gegen den Willen des Eigentümers verwertet, daher entsteht weder Gewinn noch Verlust (Einstellung: Gegenansicht). Das Finanzamt kann darin eine Veräußerung sehen, wie bei einer Zwangsversteigerung.',
  'issue.liquidation': (p, f) =>
    `Die Plattform hat am ${f.date(p.date)} ${f.amount(p.amount)} aus „${p.wallet}“ zur Tilgung einer Schuld verwertet. Als Veräußerung behandelt; steuerpflichtiges Ergebnis: ${f.eur(p.gainEur)}.`,
  'advice.liquidationValue': () =>
    'Der Liquidationsbeleg der Plattform nennt, wie viel Schuld die Einheiten getilgt haben. Geben Sie diesen Betrag als Wert dieser Transaktion ein.',
  'advice.liquidationView': () => 'Die andere Ansicht ist eine Einstellung für alle Liquidationen; der Bericht nennt sie.',
  'issue.otherView': (p) =>
    p.view === 'loan'
      ? `${p.count === 1 ? 'Eine Transaktion gehört' : `${p.count} Transaktionen gehören`} zu einem Darlehen in Coins. Das Leihen gilt nicht als Anschaffung, die Rückzahlung nicht als Veräußerung. Das ist umstritten: Eine andere Ansicht sieht darin Kauf und Verkauf zum Marktwert.`
      : `${p.count === 1 ? 'Eine Transaktion bringt' : `${p.count} Transaktionen bringen`} Coins in einen Liquiditätspool ein oder ${p.count === 1 ? 'holt' : 'holen'} sie heraus. Beides gilt als neutral; nur was der Pool getauscht hat, ist eine Veräußerung. Das ist umstritten: Eine andere Ansicht sieht in jedem der beiden Schritte einen Tausch.`,
  'advice.otherView': (p) => `Die andere Ansicht ist eine Einstellung für alle ${p.view === 'loan' ? 'Darlehen' : 'Liquiditätspools'}; der Bericht nennt sie.`,
  'impact.otherView': (p) =>
    `Dieselben Daten, noch einmal berechnet mit ${p.view === 'loan' ? 'dem Leihen als Anschaffung und der Rückzahlung als Veräußerung' : 'Ein- und Ausstieg als Tausch'}:`,
  'impact.liquidation': (p, f) => `Nach der anderen Ansicht zählte dieses Ergebnis von ${f.eur(p.gain)} ${p.year} nicht.`,
  'disposal.lost': (p, f) => `${f.amount(p.amount)} am ${f.date(p.date)} aus „${p.wallet}“ verloren: Es kam nichts dafür zurück.`,
  'disposal.position': (p, f) => `Eine Position am Prognosemarkt in „${p.wallet}“ am ${f.date(p.date)} geschlossen.`,
  'disposal.lostRule': () =>
    'Als Veräußerung zu 0 € behandelt, damit hinterlassen Einheiten, die ein Jahr oder kürzer gehalten wurden, einen Verlust (Einstellung: Gegenansicht). Die herrschende Meinung und die Finanzverwaltung sehen im Verlust von Kryptowerten keine Veräußerung und berücksichtigen nichts; das Finanzamt erkennt den Verlust möglicherweise nicht an.',
  'disposal.settlementRule': () =>
    'Die Begleichung einer Schuld mit Kryptowerten wird wie eine Bezahlung behandelt: Veräußerung dieser Einheiten zum Marktwert (§ 23 EStG; Einstellung).',
  'disposal.saleRule': () => 'Verkauf oder Bezahlung mit Kryptowerten ist ein privates Veräußerungsgeschäft (§ 23 EStG).',
  'disposal.swapRule': (p, f) =>
    `Ein Tausch gilt als Veräußerung der hingegebenen Einheiten${p.received ? ` und Anschaffung von ${f.amount(p.received)}` : ''}. Veräußerungspreis ist der Marktwert der erhaltenen Einheiten.`,
  'disposal.yearOfReceipt': (p, f) =>
    `${f.amount(p.proceeds)} sind erst am ${f.date(p.received)} zugeflossen. Eine Veräußerung zählt in dem Jahr, in dem der Erlös zufließt: Gewinn oder Verlust gehören samt Anschaffungskosten und Gebühren zu ${p.taxYear}, nicht zu ${p.soldYear}. Die Haltefrist endet weiterhin am Tag der Veräußerung.`,
  'disposal.feeRule': () => 'Die Hingabe von Einheiten als Gebühr wird als Veräußerung dieser Einheiten zum Marktwert behandelt.',
  'disposal.maybeBusiness': (p, f) =>
    `${f.amount(p.amount)} davon stammen aus Mining oder einer eigenen Node. Ist das ein Gewerbebetrieb, ist das ganze Ergebnis daraus (${f.eur(p.gain)}) dort steuerpflichtig, ohne Haltefrist und Freigrenze.`,
  'disposal.fees': (p, f) => `Werbungskosten von ${f.eur(p.fees)} mindern den Gewinn.`,
  'disposal.missingHistory': (p, f) =>
    `${f.amount(p.amount)} dieser Veräußerung wurden laut Daten in „${p.wallet}“ nie angeschafft oder empfangen. Annahme: Anschaffung am Veräußerungstag zu 0 € (steuerpflichtig).`,
  'disposal.heldLess': (p, f) =>
    `In „${p.wallet}“ waren ${f.amount(p.amount)} weniger als veräußert. Das ist weniger als einen Cent wert und kommt vor, wenn Einträge Beträge verschieden runden: Der Unterschied gehört zu den zuletzt verwendeten Coins, ohne Kosten.`,
  'disposal.noRate': (p, f) =>
    `Für ${f.amount(p.amount)} ist am Tag des Zugangs kein Kurs bekannt. Annahme: kein Währungsgewinn auf diesen Teil.`,
  'disposal.missingHistoryFiat': (p, f) =>
    `${f.amount(p.amount)} wurden in den Daten von „${p.wallet}“ nicht gefunden. Annahme: kein Währungsgewinn auf diesen Teil.`,
  'disposal.ownMoney': (p, f) =>
    `${f.amount(p.amount)} kamen nicht aus „${p.wallet}“, sondern von außerhalb der erfassten Konten. Was das Geld gekostet hat, ist nicht bekannt. Annahme: kein Währungsgewinn auf diesen Teil.`,
  'disposal.fifo': (p) =>
    `Die veräußerten Einheiten stammen aus ${p.lots === 1 ? 'der ältesten noch gehaltenen Anschaffung' : `den ${p.lots} ältesten noch gehaltenen Anschaffungen`}${p.wallet ? ` in „${p.wallet}“` : ' (alle Wallets zusammengefasst)'} (First in, first out).`,
  'disposal.poolShare': (p) =>
    `${p.asset} steht für alle Coins, die dafür in den Liquiditätspool eingebracht wurden: Jeder Teil davon nimmt denselben Teil jeder ihrer Anschaffungen mit, die älteste Einlage zuerst.`,
  'disposal.forkedCost': (p, f) =>
    `Seit der Hard Fork vom ${f.date(p.date)} haben die veräußerten ${p.asset} geringere Anschaffungskosten als beim Kauf: ${shareOf(p.share, f)} davon entfallen auf die dafür erhaltenen ${p.coin}.`,
  'disposal.result': (p, f) =>
    `Gewinn = ${f.eur(p.proceeds)} Veräußerungspreis − ${f.eur(p.cost)} Anschaffungskosten − ${f.eur(p.fees)} Werbungskosten = ${f.eur(p.gain)}. ` +
    (p.capitalLots === p.lots
      ? `Alle Einheiten gehören zum Neubestand → ${f.eur(p.capitalGain)} sind Einkünfte aus Kapitalvermögen (§ 20), kein privates Veräußerungsgeschäft.`
      : p.capitalLots > 0
        ? `${f.eur(p.capitalGain)} entfallen auf Neubestand (Kapitalerträge, § 20), ${f.eur(p.taxableGain)} auf Einheiten innerhalb der Haltefrist (§ 23), ${f.eur(p.taxFreeGain)} auf Einheiten außerhalb (nicht steuerbar).`
        : p.taxableLots === 0
          ? 'Alle Einheiten wurden länger als ein Jahr gehalten → nicht steuerbar.'
          : p.shortLots === p.lots
            ? `Alle Einheiten wurden vor dem Erwerb veräußert → ${f.eur(p.taxableGain)} steuerpflichtig nach § 23 EStG.`
          : p.taxableLots === p.lots
            ? `Alle Einheiten wurden höchstens ein Jahr gehalten → ${f.eur(p.taxableGain)} steuerpflichtig nach § 23 EStG.`
            : `${f.eur(p.taxableGain)} entfallen auf Einheiten innerhalb der Haltefrist (steuerpflichtig), ${f.eur(p.taxFreeGain)} auf Einheiten außerhalb (nicht steuerbar).`),
  'disposal.capitalPart': (p, f) =>
    `${p.lots === 1 ? 'Eine Anschaffung erfolgte' : `${p.lots} Anschaffungen erfolgten`} ab dem 01.01.2027: Nach der geplanten Reform (Entwurf, in den Einstellungen eingeschaltet) ist der Gewinn von ${f.eur(p.gain)} Kapitalertrag – unabhängig von der Haltedauer mit Abgeltungsteuer belastet und außerhalb der Freigrenze für private Veräußerungsgeschäfte.`,

  /* Haltefrist -------------------------------------------------------------- */
  'holding.within': (p, f) =>
    `Angeschafft ${f.date(p.acquired)}, veräußert ${f.date(p.disposed)} (${days(p.days)}): innerhalb der Haltefrist bis ${f.date(p.periodEnd)} → steuerpflichtig.`,
  'holding.outside': (p, f) =>
    `Angeschafft ${f.date(p.acquired)}, veräußert ${f.date(p.disposed)} (${days(p.days)}): steuerfrei seit ${f.date(p.taxFreeFrom)}.`,
  'holding.newHolding': (p, f) =>
    `Angeschafft ${f.date(p.acquired)} (${days(p.days)} gehalten) – ab ${f.date(p.from)}: Neubestand nach der geplanten Reform (Entwurf, kein geltendes Recht). Der Gewinn ist Kapitalertrag (§ 20), unabhängig von der Haltedauer.`,
  'holding.security': (p) =>
    `${p.answered ? `Nach Ihrer Angabe ist ${p.asset} ein Wertpapier in Token-Form` : `${p.asset} ist ein Wertpapier in Token-Form`} (${days(p.days)} gehalten): Der Gewinn ist ein Kapitalertrag (§ 20) – für Wertpapiere gibt es keine Haltefrist.`,
  'holding.beforeResidence': (p, f) =>
    `Veräußert am ${f.date(p.disposed)}, vor Begründung der unbeschränkten Steuerpflicht in Deutschland (${f.date(p.residentSince)}): keine inländischen Einkünfte. Vorher angeschaffte Coins behalten Anschaffungstag und -kosten.`,
  'income.beforeResidence': (p, f) =>
    `Zugeflossen am ${f.date(p.date)}, vor Begründung der unbeschränkten Steuerpflicht in Deutschland (${f.date(p.residentSince)}): keine inländischen Einkünfte, in keiner Summe.`,
  'report.beforeResidence': (p, f) =>
    `Vor dem Zuzug am ${f.date(p.since)}: private Veräußerungsgeschäfte innerhalb der Haltefrist netto ${f.eur(p.sales)}, sonstige Einkünfte ${f.eur(p.income)}, Kapitaleinkünfte ${f.eur(p.capital)} – in keiner Summe dieses Jahres.`,
  'report.beforeResidenceRate': () =>
    'Im Jahr des Zuzugs können ausländische Einkünfte der Monate davor dem Progressionsvorbehalt unterliegen (§ 32b Abs. 1 Satz 1 Nr. 2 EStG); ob Gewinne aus Kryptowerten dabei als ausländische Einkünfte gelten, ist nicht geklärt.',
  'report.beforeResidenceEarlier': () => 'In diesem Jahr bestand kein Wohnsitz in Deutschland: Diese Veräußerungen und Einkünfte werden hier nicht besteuert.',
  'holding.airdropNotTaxable': (p, f) =>
    `Airdrop vom ${f.date(p.acquired)} ohne Anschaffung – Veräußerung als nicht steuerbar behandelt (Einstellung).`,

  /* Handel & Gebühren ------------------------------------------------------- */
  'trade.feeInGivenAsset': (p, f) =>
    `Die Gebühr von ${f.amount(p.fee)} (${f.eur(p.feeEur)}) wurde im hingegebenen Coin bezahlt: Diese Einheiten gelten als mitveräußert, ihr Wert erhöht den Veräußerungspreis.`,
  'trade.feeInReceivedAsset': (p, f) => `Die Gebühr von ${f.amount(p.fee)} (${f.eur(p.feeEur)}) wurde von den erhaltenen Einheiten abgezogen.`,
  'fee.beyondArrival': (p, f) =>
    `Die Gebühr von ${f.amount(p.fee)} ist höher als der Zugang (${f.amount(p.arrived)}): Die übrigen ${f.amount(p.rest)} stammen aus vorher gehaltenen Einheiten.`,
  'trade.nothingLeft': (p, f) =>
    `Die Gebühr hat die gekauften ${f.amount(p.amount)} vollständig verbraucht: Es wurde nichts angeschafft, und die gezahlten ${f.eur(p.spent)} sind Anschaffungskosten keiner Einheiten.`,
  'fee.euroNotDeducted': (p, f) =>
    `Die Gebühr von ${f.amount(p.fee)} gehört zu keiner Veräußerung und keiner Anschaffung: Sie mindert keinen Gewinn und erhöht keine Anschaffungskosten.`,
  'trade.feeSeparate': (p, f) => `Handelsgebühr: ${f.amount(p.fee)} = ${f.eur(p.feeEur)}.`,
  'trade.feeOfSale': (p) => `Sie gehört zu den Werbungskosten der Veräußerung von ${p.asset} und mindert deren Gewinn.`,
  'trade.feeOfPurchase': (p) => `Sie gehört zu den Anschaffungskosten der erhaltenen ${p.asset} und wirkt erst bei deren Veräußerung.`,
  'fee.margin': () => 'Zinsen oder Gebühr einer Margin-Position.',
  'fee.network': () => 'Netzwerkgebühr für eine Übertragung.',
  'fee.trade': () => 'Gebühr für einen Handel, bezahlt in einem anderen Coin.',

  /* Übertragungen & steuerneutrale Vorgänge --------------------------------- */
  'transfer.moved': (p, f) =>
    `${f.amount(p.amount)} von „${p.from}“ nach „${p.to}“ übertragen` +
    (p.lots > 0 && p.oldest && p.newest
      ? ` – ${p.lots} Anschaffung${p.lots === 1 ? '' : 'en'} ${p.oldest === p.newest ? `vom ${f.date(p.oldest)}` : `vom ${f.date(p.oldest)} bis ${f.date(p.newest)}`} mit ursprünglichem Datum und Anschaffungskosten.`
      : '.'),
  'transfer.late': (p, f) =>
    `Die Coins kamen ${f.num(p.hours)} Stunden nach dem Abgang an. Annahme: Es sind dieselben, denn der Betrag passt, und keine andere Bewegung in den Daten passt dazu.`,
  'transfer.stillUnderway': (p, f) =>
    `${f.amount(p.amount)} davon waren noch unterwegs: Nach den Einträgen der Übertragung kamen sie erst ${nach(p.seconds)} später in „${p.wallet}“ an. Andere hatte die Wallet nicht, deshalb gelten sie als schon angekommen.`,
  'transfer.cameBack': (p, f) =>
    `${f.amount(p.amount)} verließen „${p.wallet}“ am ${f.date(p.left)} und kamen am ${f.date(p.back)} zurück, mit ihren Kaufdaten und Kaufpreisen. Dazwischen waren sie nicht in der Wallet: Nichts, was dort veräußert wurde, gehörte zu ihnen.`,
  'transfer.restOutside': (p, f) =>
    `Von ${f.amount(p.sent)} angekommen: ${f.amount(p.received)}. Der fehlende Teil, ${f.amount(p.rest)}, ist weit mehr als eine Netzwerkgebühr: Er liegt noch dort, wohin die Coins gingen, oder anderswo.`,
  'transfer.arrivedMore': (p, f) =>
    `Angekommen: ${f.amount(p.received)}, das ist um ${f.amount(p.more)} mehr, als abgegangen war. Dieser Teil gehört nicht zur Übertragung.`,
  'transfer.rule': () => 'Übertragungen zwischen eigenen Wallets sind keine Veräußerung; Anschaffungszeitpunkt und -kosten bleiben erhalten.',
  'transfer.ownAddresses': (p, f) =>
    `${f.amount(p.amount)} gingen von einer Adresse von „${p.wallet}“ an eine andere: Die Coins bleiben mit Kaufdatum und -preis in der Wallet, nur die Netzwerkgebühr verlässt sie.`,
  'transfer.bridge': (p, f) =>
    `${f.amount(p.amount)} gingen innerhalb von „${p.wallet}“ von ${p.from} nach ${p.to} (eine Bridge): derselbe Coin in einem anderen Netzwerk, daher bleiben die Coins mit Kaufdatum und -preis in der Wallet, nur die Gebühren verlassen sie.`,
  'transfer.network': (p) => `Die Coins gingen von ${p.from} nach ${p.to} (eine Bridge): derselbe Coin in einem anderen Netzwerk, 1:1 übertragen.`,
  'transfer.sameHash': (p) =>
    `Beide Einträge nennen dieselbe Blockchain-Transaktion (${p.hash}): Sie sind die zwei Enden einer Übertragung, gleich welche Uhrzeit sie jeweils zeigen.`,
  'transfer.splitOut': (p, f) =>
    `${f.amount(p.total)} gingen von „${p.wallet}“ ab und kamen in ${p.count} Teilen an; davon ${f.amount(p.part)} in „${p.to}“. Jede Einzahlung ist mit ihrem Teil verknüpft; eine davon trägt auch, was die Teile vom Ganzen übrig lassen (etwa die Netzwerkgebühr).`,
  'transfer.splitIn': (p, f) =>
    `${p.count} eigene Auszahlungen kamen in „${p.wallet}“ als eine Einzahlung von ${f.amount(p.total)} an; davon stammen ${f.amount(p.part)} aus „${p.from}“. Jede Auszahlung ist mit ihrem Teil verknüpft; eine davon trägt auch, was die Teile vom Ganzen übrig lassen (etwa die Netzwerkgebühr).`,
  'transfer.shortfall': (p, f) => `${f.amount(p.amount)} dieser Übertragung wurden in „${p.wallet}“ nicht gefunden – frühere Daten fehlen.`,
  'transfer.heldLess': (p, f) => `In „${p.wallet}“ waren ${f.amount(p.amount)} weniger als abgingen: eine Rundungsdifferenz zwischen zwei Einträgen.`,
  'transfer.rounding': (p, f) =>
    `${f.amount(p.sent)} gingen ab und ${f.amount(p.received)} kamen an: ${f.amount(p.excess)} mehr, weniger als die achte Nachkommastelle, weil die beiden Einträge den Betrag verschieden runden. Die zusätzlichen Einheiten gehören zu den übertragenen Coins, mit deren Anschaffungsdatum und ohne Kosten.`,
  'neutral.feeNeutral': (p, f) => `Gebühr von ${f.amount(p.amount)} aus „${p.wallet}“ ohne Veräußerung ausgebucht (Einstellung).`,
  'neutral.giftOut': (p, f) => `${f.amount(p.amount)} aus „${p.wallet}“ verschenkt. Eine Schenkung ist keine Veräußerung.`,
  'neutral.redeemed': (p, f) =>
    `${f.amount(p.amount)} aus „${p.wallet}“ gegen die Ware oder Dienstleistung eingelöst, für die der Token ausgegeben wurde. Das ist keine Veräußerung; es entsteht weder ein Gewinn noch ein Verlust.`,
  'neutral.redeemedBasis': () =>
    'Grundlage ist die für diesen Vorgang gewählte Art: Der Emittent hat genau diese Ware oder Dienstleistung für den Token zugesagt. Wird ein Token als Zahlungsmittel verwendet oder gegen einen anderen Coin getauscht, ist das eine Veräußerung.',
  'neutral.lost': (p, f) =>
    `${f.amount(p.amount)} aus „${p.wallet}“ verloren. Keine Veräußerung, daher kein abzugsfähiger Verlust (h. M.).`,
  'issue.lostCoins': (p, f) =>
    `${f.amount(p.amount)} am ${f.date(p.date)} aus „${p.wallet}“ verloren; davon wurden ${f.amount(p.inPeriod)} ein Jahr oder kürzer gehalten und kosteten ${f.eur(p.costEur)}.`,
  'issue.lostAssumed': () =>
    'Kein Verlust berücksichtigt: Der Verlust von Kryptowerten (verlorene Schlüssel, Hack, Betrug, Insolvenz einer Plattform) ist keine Veräußerung. Das ist die herrschende Meinung; die Finanzverwaltung hat 2022 so geantwortet. Nach einer anderen Ansicht sind die Anschaffungskosten von Einheiten, die ein Jahr oder kürzer gehalten wurden, ein Verlust.',
  'advice.businessPay': () =>
    'Im Betrieb behaltene Einheiten werden mit dem Betrieb berechnet, nicht hier: Lassen Sie diese Wallet in diesem Profil weg. War es Arbeitslohn oder eine private Zahlung, ändern Sie die Art.',
  'advice.lostCoins': () =>
    'Sind sie verloren, bestätigen Sie es. Wurden sie verkauft oder getauscht, ändern Sie die Art. Sicher zählt ein Verlust erst, wenn er durch eine Veräußerung an einen anderen realisiert wird, auch zu einem geringen Preis. Eine andere Ansicht zieht verlorene Coins als Verlust ab: Das ist eine Einstellung für alle, und der Bericht nennt sie.',
  'issue.prediction': (p, f) =>
    `${p.count === 1 ? 'Ein Ergebnis' : `${p.count} Ergebnisse`} von Positionen am Prognosemarkt ${p.year}: insgesamt ${f.eur(p.result)} (Marktwert des Ausgezahlten oder Verlorenen).`,
  'issue.predictionView': (p) =>
    ({
      'private-sale': 'Als private Veräußerungsgeschäfte gerechnet (§ 23): Die Anteile sind Token, wer eine Position schließt, veräußert sie. Die Finanzverwaltung hat sich zu Prognosemärkten nicht geäußert; andere sehen ein Termingeschäft (Kapitalerträge) oder eine Wette (keine Einkünfte).',
      derivative: 'Als Termingeschäfte gerechnet (Kapitalerträge, § 20): Ein Anteil zahlt aus, wenn ein Ereignis eintritt. Die Finanzverwaltung hat sich zu Prognosemärkten nicht geäußert; andere sehen private Veräußerungsgeschäfte (§ 23) oder eine Wette (keine Einkünfte).',
      bet: 'Als Wetten gerechnet: keine Einkünfte, Verluste nicht abziehbar. Die Finanzverwaltung hat sich zu Prognosemärkten nicht geäußert; andere sehen private Veräußerungsgeschäfte (§ 23) oder Termingeschäfte (Kapitalerträge).',
    })[p.view],
  'advice.prediction': (p) =>
    `Die Ansicht ist eine Einstellung für alle Prognosemärkte${p.view === 'private-sale' ? '' : ' (Standard: privates Veräußerungsgeschäft)'}; der Bericht nennt sie.`,
  'impact.prediction': (p, f) => `Nach einer anderen Ansicht zählte das Ergebnis von ${f.eur(p.result)} ${p.year} an anderer Stelle oder gar nicht.`,
  'impact.lostCoins': (p, f) => `Nach der anderen Ansicht zählte ${p.year} ein Verlust von ${f.eur(p.loss)}.`,
  'neutral.unmatchedWithdrawal': (p, f) =>
    `${f.amount(p.amount)} haben „${p.wallet}“ an ein nicht importiertes Ziel verlassen. Annahme: weiterhin im eigenen Besitz → keine Veräußerung.`,
  'neutral.nonTaxableOut': (p, f) => `Auszahlung von ${f.amount(p.amount)} aus „${p.wallet}“ – nicht steuerbar.`,
  'neutral.airdrop': (p, f) =>
    `${f.amount(p.amount)} als Airdrop in „${p.wallet}“ erhalten. Keine Einkünfte (keine Gegenleistung angenommen); Anschaffungskosten 0 €, ` +
    (p.taxFreeFrom ? `steuerfrei veräußerbar ab ${f.date(p.taxFreeFrom)}.` : 'Neubestand nach der geplanten Reform: nie steuerfrei veräußerbar.'),
  'neutral.freeReceipt': (p, f) =>
    `${f.amount(p.amount)} in „${p.wallet}“ für eine Leistung oder unentgeltlich erhalten. Nach der geplanten Reform (Entwurf) keine Einkünfte: Anschaffungskosten 0 €, der volle Wert wird bei der Veräußerung besteuert.`,
  'neutral.giftIn': (p, f) =>
    `${f.amount(p.amount)} als Schenkung in „${p.wallet}“ erhalten. Keine Einkünfte; Daten des Schenkers unbekannt, daher 0 € und Zuflusstag angesetzt.`,
  'neutral.giftOfMoney': (p, f) =>
    `${f.amount(p.amount)} als Schenkung in „${p.wallet}“ erhalten. Keine Einkünfte; Daten des Schenkers unbekannt, daher der Wert am Zuflusstag angesetzt (${f.eur(p.value)}).`,
  'neutral.giftInFromGiver': (p, f) =>
    `${f.amount(p.amount)} als Geschenk in „${p.wallet}“ erhalten. Keine Einkünfte: ${p.parts > 1 ? 'Die Anschaffungen' : 'Die Anschaffung'} des Schenkers ${p.parts > 1 ? 'werden' : 'wird'} übernommen, wie von Ihnen erfasst.`,
  'neutral.giftPart': (p, f) =>
    `${f.amount(p.amount)} vom Schenker am ${f.date(p.date)} für ${f.eur(p.cost)} angeschafft` + (p.taxFreeFrom ? ` – steuerfrei ab ${f.date(p.taxFreeFrom)}.` : '.'),
  'neutral.unmatchedDeposit': (p, f) =>
    `${f.amount(p.amount)} aus nicht importierter Quelle in „${p.wallet}“ eingegangen. Annahme: Anschaffung zum Marktwert (${f.eur(p.value)}) am Zuflusstag.`,
  'neutral.wageReceived': (p, f) => `${f.amount(p.amount)} in „${p.wallet}“ als Arbeitslohn erhalten (${f.eur(p.value)}).`,
  'neutral.businessPayReceived': (p, f) =>
    `${f.amount(p.amount)} in „${p.wallet}“ als Bezahlung einer Rechnung eines Betriebs oder einer freiberuflichen Tätigkeit erhalten (${f.eur(p.value)}).`,
  'neutral.wageElsewhere': () =>
    'Arbeitslohn in Kryptowerten ist Arbeitslohn (§ 19 EStG), bewertet mit dem Marktwert bei Zufluss: Er wird mit dem übrigen Lohn in der Anlage N erklärt (ein inländischer Arbeitgeber bescheinigt ihn in der Lohnsteuerbescheinigung), nicht in dieser Aufstellung. Die Einheiten gelten zu diesem Wert als angeschafft; ihre Haltefrist beginnt mit dem Zufluss.',
  'neutral.businessPayElsewhere': () =>
    'Die Bezahlung für Leistungen eines Betriebs oder einer freiberuflichen Tätigkeit ist Betriebseinnahme in Höhe des Werts der Einheiten bei Zufluss (§ 15 / § 18 EStG): Sie gehört in die Gewinnermittlung des Betriebs (EÜR, Anlage S oder G), nicht in diese Aufstellung.',
  'neutral.businessPayWithdrawn': () =>
    'Annahme: Die Einheiten wurden bei Zufluss aus dem Betriebsvermögen ins Privatvermögen entnommen. Die Entnahme gilt als Anschaffung zum selben Wert (§ 23 Abs. 1 Satz 2 EStG); ihre Haltefrist beginnt damit. Im Betrieb behaltene Einheiten sind kein Privatvermögen: Deren Veräußerung ist Betriebseinnahme ohne Haltefrist und wird hier nicht berechnet.',
  'neutral.nonTaxableIn': (p, f) =>
    `Einzahlung von ${f.amount(p.amount)} in „${p.wallet}“ (${f.eur(p.value)}) – nicht steuerbar; gilt zu diesem Wert als angeschafft.`,
  'neutral.hardFork': (p, f) =>
    `${f.amount(p.amount)} aus der ${p.parent}-Hard-Fork vom ${f.date(p.at)} in „${p.wallet}“ erhalten. Keine Einkünfte; die Anschaffungszeitpunkte der dort bei der Hard Fork gehaltenen ${p.parent} (${p.lots} ${p.lots === 1 ? 'Anschaffung' : 'Anschaffungen'}) und ein Teil ihrer Anschaffungskosten werden übernommen.`,
  'neutral.hardForkLater': (p, f) =>
    `Gutgeschrieben wurden die Einheiten am ${f.date(p.credited)}. Maßgeblich ist der ${p.parent}-Bestand bei der Hard Fork am ${f.date(p.at)}, nicht spätere An- und Verkäufe.`,
  'neutral.hardForkCost': (p, f) =>
    `Aufteilung der Anschaffungskosten im Verhältnis der Marktkurse bei der Hard Fork: ${f.amount(p.coins)} waren ${f.eur(p.value)} wert, ${f.amount(p.original)} ${f.eur(p.originalValue)} → ${shareOf(p.share, f)} der Anschaffungskosten von ${f.eur(p.cost)} = ${f.eur(p.moved)} entfallen auf die neuen Einheiten. Die Anschaffungskosten der ${p.original.asset} mindern sich um diesen Betrag.`,
  'neutral.hardForkNoPrice': (p, f) =>
    `Kein Kurs für ${p.coin} bei der Hard Fork: Den neuen Einheiten wird kein Wert beigemessen, die Anschaffungskosten von ${f.eur(p.cost)} verbleiben vollständig bei den ${p.parent}.`,
  'neutral.hardForkPart': (p, f) =>
    `Diese Gutschrift umfasst ${f.amount(p.amount)} von ${f.amount(p.total)} aus der Hard Fork: ${f.eur(p.cost)} der Anschaffungskosten entfallen auf sie.`,
  'neutral.hardForkUnknown': (p, f) =>
    `${f.amount(p.amount)} aus einer Hard Fork in „${p.wallet}“ erhalten; dort bei der Hard Fork keine ursprünglichen Einheiten gehalten. Annahme: Anschaffung am Zuflusstag zu 0 €.`,
  'neutral.migration': (p, f) =>
    `Token-Migration in „${p.wallet}“: ${f.amount(p.from)} → ${f.amount(p.to)}. Keine Veräußerung; Anschaffungsdaten und -kosten bleiben erhalten (${p.lots} ${p.lots === 1 ? 'Anschaffung' : 'Anschaffungen'}).`,

  /* Einkünfte ------------------------------------------------------------------- */
  'income.received': (p, f) => `${KATEGORIE[p.category]}: ${f.amount(p.amount)} am ${f.date(p.date)} in „${p.wallet}“ erhalten.`,
  'income.accruedPart': (p, f) => `Teil einer Belohnung, verdient vom ${f.date(p.from)} bis ${f.date(p.to)}: ${f.amount(p.amount)} in „${p.wallet}“.`,
  'income.accrualCut': (p, f) =>
    `${f.amount(p.total)} sind ab ${f.date(p.since)} angewachsen und wurden am ${f.date(p.claimed)} geclaimt. Noch nicht geclaimte Belohnungen sind spätestens zum Ende des Jahres zu berücksichtigen${p.parts > 1 ? `: Aufteilung in ${p.parts} Teile zu jedem 31. Dezember` : ', in dem sie verdient wurden'}.`,
  'income.accruedEvenly': () => 'Annahme: Die Belohnung ist gleichmäßig über die Zeit angewachsen; jeder Teil wird zu seinem Ende bewertet (31. Dezember bzw. Claim).',
  'income.accruedWithStake': (p, f) =>
    `Annahme: Die Belohnung ist mit der Zeit und mit der jeweils gestakten Menge angewachsen; davon entfallen ${shareOf(p.share, f)} auf die Zeit vom ${f.date(p.from)} bis ${f.date(p.to)}. Jeder Teil wird zu seinem Ende bewertet (31. Dezember bzw. Claim).`,
  'income.enteredPart': (p, f) =>
    `Der erfasste Wert von ${f.eur(p.entered)} gilt für die ganze Belohnung; auf diesen Teil von ${f.amount(p.amount)} entfallen davon ${f.eur(p.value)}, aufgeteilt nach ${p.by === 'market' ? 'dem Marktwert der Teile' : 'der Menge, weil nicht jeder Teil einen Marktwert hat'}.`,
  'income.rule': (p, f) => `Sonstige Einkünfte (§ 22 Nr. 3 EStG) mit dem Wert im Zuflusszeitpunkt: ${f.eur(p.value)}.`,
  'income.ruleCapital': (p, f) =>
    `Zufluss ab 2027: Nach der geplanten Reform (Entwurf) sind Staking- und Lending-Erträge Kapitalerträge (§ 20 Abs. 1 Nr. 12 EStG-E) mit dem Wert im Zuflusszeitpunkt: ${f.eur(p.value)}.`,
  'tokenSale.paid': (p, f) =>
    `Von Ihnen als Zahlung eines Token-Sales verknüpft: ${f.amount(p.amount)} in „${p.wallet}“ gezahlt für ${f.amount(p.bought)}, später geliefert – bisher ${p.deliveries === 1 ? 'eine Lieferung' : `${p.deliveries} Lieferungen`}${p.open ? `, ${f.amount(p.open)} stehen noch aus` : ''}.`,
  'tokenSale.totalBelow': (p, f) => `Als gekauft angegeben waren ${f.amount(p.bought)}, eingegangen sind aber ${f.amount(p.delivered)}: Das Eingegangene gilt als gekauft.`,
  'tokenSale.delivered': (p, f) =>
    `Von Ihnen als Lieferung ${p.part} von ${p.of} eines Token-Sales verknüpft, bezahlt am ${f.date(p.paidDate)} mit ${f.amount(p.paid)}: ${f.amount(p.amount)} in „${p.wallet}“ eingegangen${p.open ? ` (${f.amount(p.open)} stehen noch aus)` : ''}.`,
  'tokenSale.cost': (p, f) =>
    `Die Anschaffungskosten sind ihr Anteil am Preis: ${new Decimal(p.fee).isZero() ? f.eur(p.paid) : `(${f.eur(p.paid)} + Gebühr der Zahlung ${f.eur(p.fee)})`} × ${f.amount(p.amount)} ÷ ${f.amount(p.bought)} = ${f.eur(p.cost)}.`,
  'tokenSale.fromDelivery': (p, f) =>
    `Die Haltefrist beginnt mit dem Eingang, zu dem Zeitpunkt, den die Wallet oder die Plattform zeigt (${f.date(p.date)})${p.taxFreeFrom ? `: Ein Verkauf ist ab ${f.date(p.taxFreeFrom)} steuerfrei` : ''}.`,
  'tokenSale.fromContract': (p, f) =>
    `Nach Ihrer Angabe belegen Unterlagen den Tag des Vertragsschlusses: Die Haltefrist beginnt mit der Zahlung am ${f.date(p.date)}${p.taxFreeFrom ? `, ein Verkauf ist ab ${f.date(p.taxFreeFrom)} steuerfrei` : ''}. Bewahren Sie diese Unterlagen für das Finanzamt auf.`,
  'receipt.feeWithheld': (p, f) =>
    `Die Plattform hat ${f.amount(p.credited)} gutgeschrieben und davon ${f.amount(p.fee)} als Provision einbehalten: ${p.arrived ? `${f.amount(p.arrived)} sind zugeflossen, nur sie zählen.` : 'Zugeflossen ist nichts.'}`,
  'receipt.feeInCost': (p, f) =>
    `Die für den Erhalt gezahlte Netzwerkgebühr von ${f.amount(p.fee)} (${f.eur(p.feeEur)}) gehört zu den Anschaffungskosten der Coins und wirkt erst bei deren Veräußerung.`,
  'income.maybeBusiness': () =>
    'Als privat behandelt. Bei einem gewerblich betriebenen Mining oder einer eigenen Node wäre es eine Betriebseinnahme (Anlage G), und diese Coins würden nie steuerfrei.',
  'income.newLot': (p, f) =>
    `Die Einheiten gelten als am Zuflusstag für ${f.eur(p.value)} angeschafft; ` +
    (p.taxFreeFrom ? `steuerfrei veräußerbar ab ${f.date(p.taxFreeFrom)}.` : 'als Neubestand (geplante Reform) nie steuerfrei.'),

  /* Derivate (Kapitalerträge) ---------------------------------------------------- */
  'prediction.profit': (p, f) =>
    `Gewinn einer Position am Prognosemarkt: ${f.amount(p.amount)} in „${p.wallet}“ am ${f.date(p.date)} ausgezahlt${p.rawLabel ? ` (Datei: „${p.rawLabel}“)` : ''}.`,
  'prediction.loss': (p, f) =>
    `Verlust einer Position am Prognosemarkt: ${f.amount(p.amount)} in „${p.wallet}“ am ${f.date(p.date)} verloren${p.rawLabel ? ` (Datei: „${p.rawLabel}“)` : ''}.`,
  'prediction.paidOut': (p, f) =>
    `Die ausgezahlten ${f.amount(p.amount)} gelten als an diesem Tag für ${f.eur(p.value)} (Marktwert) angeschafft; ` +
    (p.taxFreeFrom ? `steuerfrei veräußerbar ab ${f.date(p.taxFreeFrom)}.` : 'als Neubestand (geplante Reform) nie steuerfrei.'),
  'prediction.stake': (p, f) => `Einsatz für eine Position am Prognosemarkt: ${f.amount(p.amount)} dafür hingegeben, zum Marktwert.`,
  'prediction.stakeGiven': (p, f) =>
    `Die verlorenen ${f.amount(p.amount)} haben „${p.wallet}“ als Preis der Position verlassen: Wer Coins dafür hingibt, veräußert sie zum Marktwert – siehe den eigenen Tausch.`,
  'prediction.asSale': () =>
    'Als privates Veräußerungsgeschäft gerechnet (Einstellung): Die Anteile einer Position sind Token wie andere Kryptowerte, und wer die Position schließt – die Anteile verkauft oder sie nach dem Ereignis einlöst –, veräußert sie (§ 23 EStG). Die Datei zeigt nur das Ergebnis: Es ist der Gewinn oder der Verlust. Umstritten: Die Finanzverwaltung hat sich zu Prognosemärkten nicht geäußert.',
  'prediction.asDerivative': () =>
    'Als Termingeschäft gerechnet (Einstellung): Ein Anteil zahlt aus, wenn ein Ereignis eintritt, wie eine binäre Option (§ 20 Abs. 2 Satz 1 Nr. 3 EStG); das Ergebnis sind Einkünfte aus Kapitalvermögen. Umstritten: Die Finanzverwaltung hat sich zu Prognosemärkten nicht geäußert.',
  'prediction.asBet': () =>
    'Als Wette gerechnet (Einstellung): Gewinn oder Verlust einer Wette gehört zu keiner Einkunftsart (§ 2 EStG; Spiel und Wette, § 762 BGB); das Ergebnis zählt nirgends, ein Verlust wird nicht abgezogen. Umstritten: Die Finanzverwaltung hat sich zu Prognosemärkten nicht geäußert.',
  'holding.position': () =>
    'Wann die Position eröffnet wurde, steht nicht in der Datei: Sie gilt als innerhalb des Jahres davor eröffnet (Positionen auf Ereignisse laufen selten länger), das Ergebnis ist daher steuerbar.',
  'derivative.profit': (p, f) =>
    `Derivate-Gewinn von ${f.amount(p.amount)} am ${f.date(p.date)} in „${p.wallet}“ ausgezahlt${p.rawLabel ? ` (Datei: „${p.rawLabel}“)` : ''}.`,
  'derivative.loss': (p, f) =>
    `Derivate-Verlust von ${f.amount(p.amount)} am ${f.date(p.date)} aus der Sicherheitsleistung in „${p.wallet}“ beglichen${p.rawLabel ? ` (Datei: „${p.rawLabel}“)` : ''}.`,
  'derivative.fee': (p, f) =>
    `Gebühr von ${f.amount(p.amount)} für eine Derivate-Position am ${f.date(p.date)} in „${p.wallet}“ belastet${p.rawLabel ? ` (Datei: „${p.rawLabel}“)` : ''}.`,
  'derivative.feePaid': (p, f) => `Dabei belastete Handelsgebühr: ${f.amount(p.fee)} = ${f.eur(p.feeEur)}.`,
  'derivative.rule': () =>
    'Futures, Perpetuals, Optionen, CFDs und nur im Ergebnis abgerechnete Margin-Positionen sind Termingeschäfte: Ihr realisiertes Ergebnis gehört zu den Einkünften aus Kapitalvermögen (§ 20 EStG), nicht zu den privaten Veräußerungsgeschäften.',
  'derivative.costs': (p, f) => `Aufwendungen im unmittelbaren Zusammenhang mit der Position (${f.eur(p.fees)}) mindern das Ergebnis.`,
  'derivative.result': (p, f) => `Kapitalertrag: Ergebnis ${f.eur(p.result)} − Gebühren ${f.eur(p.fees)} = ${f.eur(p.net)}.`,
  'derivative.newLot': (p, f) =>
    `Die erhaltenen ${f.amount(p.amount)} gelten als an diesem Tag für ${f.eur(p.value)} (Marktwert) angeschafft; ` +
    (p.taxFreeFrom ? `steuerfrei veräußerbar ab ${f.date(p.taxFreeFrom)}.` : 'als Neubestand (geplante Reform) nie steuerfrei.'),
  'derivative.settledDisposal': (p, f) =>
    `Die ${f.amount(p.amount)} wurden aus der Sicherheitsleistung in „${p.wallet}“ bezahlt: Die Hingabe gilt als Veräußerung zum Marktwert (Einstellung) – siehe die gesonderte Veräußerung.`,
  'derivative.settledNeutral': (p, f) =>
    `Die ${f.amount(p.amount)} haben die Sicherheitsleistung in „${p.wallet}“ verlassen, ohne als Veräußerung behandelt zu werden (Einstellung).`,
  'derivative.settlementValue': (p, f) =>
    `Marktwert der hingegebenen ${f.amount(p.amount)}: ${f.eur(p.value)} (derselbe Kurs wie für das Derivate-Ergebnis).`,
  'neutral.derivativeSettlement': (p, f) =>
    `${f.amount(p.amount)} haben die Sicherheitsleistung in „${p.wallet}“ zur Begleichung eines Derivate-Verlusts oder einer Gebühr verlassen – keine Veräußerung (Einstellung).`,

  /* Margin, Darlehen, Leerverkäufe ----------------------------------------- */
  'margin.rule': () =>
    'Ein Margin-Geschäft mit echten Coins ist ein Kauf oder Verkauf wie jeder andere (§ 23 EStG). Umstritten: Die Finanzverwaltung könnte es als Termingeschäft ansehen (§ 20 EStG).',
  'margin.fee': (p, f) => `Zinsen oder Gebühren von ${f.amount(p.amount)} (${f.eur(p.value)}) für Margin-Positionen in „${p.wallet}“ belastet.`,
  'margin.costs': (p, f) => (p.count === 1 ? `Eine Margin-Gebühr von ${f.eur(p.total)} gehört zu dieser Position.` : `${p.count} Margin-Gebühren von zusammen ${f.eur(p.total)} gehören zu dieser Position.`),
  'margin.feeOfSale': (p, f) =>
    `Die Datei nennt die zugehörige Position nicht. Angesetzt als Werbungskosten der Margin-Veräußerung von ${p.asset} am ${f.date(p.date)}.`,
  'margin.feeWaiting': () => 'Die Position ist am Ende der Daten noch offen: Die Gebühr wird mit der Veräußerung zu Werbungskosten. Bis dahin mindert sie nichts.',
  'short.sold': (p, f) =>
    `${f.amount(p.amount)} der veräußerten Einheiten waren geliehen${p.lender === 'exchange' ? ` – „${p.wallet}“ hatte sie nicht, die Börse hat sie also verliehen` : ''}: veräußert vor dem Erwerb (Leerverkauf). Ihre Anschaffungskosten sind der Preis der Einheiten, die sie später ersetzen; bis dahin ist das Ergebnis dieses Teils offen und mit 0 € angesetzt.`,
  'short.cover': (p, f) =>
    `Diese ${f.amount(p.amount)}, gekauft für ${f.eur(p.cost)}, schließen die am ${f.date(p.sold)} leer verkaufte Position${p.sales > 1 ? ` (und ${p.sales - 1} weitere)` : ''}: Ihr Preis sind die Anschaffungskosten jener Veräußerung, sie bleiben nicht im Bestand.`,
  'short.covered': (p, f) =>
    `${f.amount(p.amount)} der geliehenen Einheiten wurden durch am ${f.date(p.acquired)} in „${p.wallet}“ für ${f.eur(p.cost)} gekaufte Einheiten ersetzt: Das sind die Anschaffungskosten dieses Teils.`,
  'short.coveredByOwn': (p, f) =>
    `${f.amount(p.amount)} der geliehenen Einheiten wurden durch Einheiten ersetzt, die Ihnen schon vor der Veräußerung gehörten (angeschafft ${f.date(p.acquired)} in „${p.wallet}“ für ${f.eur(p.cost)}). Sie besaßen beim Verkauf solche Coins, daher gilt deren normale Haltefrist.`,
  'holding.short': (p, f) =>
    `Veräußert ${f.date(p.sold)}, angeschafft ${p.days === 0 ? 'am selben Tag' : `${f.date(p.acquired)} (${days(p.days)} später)`}: Veräußerung vor dem Erwerb – stets ein privates Veräußerungsgeschäft, ohne Haltefrist → steuerpflichtig.`,
  'holding.shortOpen': (p, f) => `Geliehene Einheiten, veräußert ${f.date(p.sold)}, noch nicht ersetzt: Das Ergebnis ist offen und vorläufig mit 0 € angesetzt.`,
  'holding.borrowed': (p, f) =>
    `Geliehen am ${f.date(p.received)}, nie angeschafft: Eine Veräußerung wäre ein Leerverkauf ohne Haltefrist → steuerpflichtig. Das Ergebnis hängt davon ab, was der Ersatz kostet.`,
  'loan.received': (p, f) => `${f.amount(p.amount)} als Darlehen in „${p.wallet}“ erhalten.`,
  'loan.receivedRule': () => 'Geliehenes ist zurückzugeben: Der Erhalt ist weder Einnahme noch Anschaffung.',
  'loan.repaid': (p, f) =>
    `${f.amount(p.amount)} eines Darlehens aus „${p.wallet}“ zurückgezahlt; ${new Decimal(p.owed.amount).isZero() ? 'es ist nichts mehr offen' : `noch offen: ${f.amount(p.owed)}`}.`,
  'loan.repaidRule': () => 'Die Rückgabe geliehener Werte in gleicher Art ist keine Veräußerung.',
  'loan.returnedBorrowed': (p, f) => `Davon sind ${f.amount(p.amount)} die geliehenen Einheiten selbst.`,
  'loan.replaced': (p, f) =>
    `${f.amount(p.amount)} ersetzen am ${f.date(p.sold)} veräußerte geliehene Einheiten; ihr Preis von ${f.eur(p.cost)} sind die Anschaffungskosten jener Veräußerung.`,
  'loan.exchanged': (p, f) =>
    `${f.amount(p.amount)} waren eigene Einheiten (angeschafft ${f.date(p.acquired)}), während die geliehenen noch in „${p.wallet}“ liegen: Diese gehören nun Ihnen, mit diesem Anschaffungsdatum und diesen Kosten.`,
  'loan.interest': (p, f) =>
    `${f.amount(p.amount)} wurden über die Schuld hinaus gezahlt: Zinsen. Die Zahlung mit Coins veräußert diese zum Marktwert; die Zinsen selbst werden nicht automatisch abgezogen.`,
  'loan.unknown': (p, f) =>
    `Zu dieser Rückzahlung enthalten Ihre Daten kein Darlehen. Annahme: Die ${f.amount(p.amount)} werden wie eine Zahlung behandelt – Veräußerung zum Marktwert.`,

  /* Quittungs-Token, Pools, Protokolle -------------------------------------- */
  'receipt.entered': (p, f) =>
    `${f.amount(p.given)} aus „${p.wallet}“ hinterlegt und dafür ${f.amount(p.received)} erhalten. ${p.lots === 1 ? 'Eine Anschaffung behält' : `${p.lots} Anschaffungen behalten`} Datum und Kosten im Token.`,
  'receipt.returned': (p, f) =>
    `${f.amount(p.given)} zurückgegeben und ${p.received.map((a) => f.amount(a)).join(' und ')} in „${p.wallet}“ erhalten. Die Coins haben Datum und Kosten wie vor der Hinterlegung.`,
  'receipt.returnedUnknown': (p, f) =>
    `${f.amount(p.given)} zurückgegeben und ${f.amount(p.received)} in „${p.wallet}“ erhalten. Was einst für den Token hinterlegt wurde, enthalten Ihre Daten nicht; dessen Datum und Kosten laufen in den Coins weiter.`,
  'receipt.rule': () => 'Der Token steht nur für die hinterlegten Coins, die Ihnen weiter zugerechnet werden: weder Veräußerung noch Anschaffung.',
  'receipt.poolRule': () => 'Einbringen in einen Liquiditätspool und Entnahme gelten als neutral (Einstellung); es zählt nur, was der Pool getauscht oder erwirtschaftet hat.',
  'receipt.surplus': (p, f) => `Für ${p.token} kamen ${f.amount(p.amount)} mehr zurück als hinterlegt: das Entgelt für die Überlassung.`,
  'receipt.lost': (p, f) => `Es kamen ${f.amount(p.amount)} weniger zurück als hinterlegt. Sie sind ohne Veräußerung abgegangen, ihre Kosten sind daher nicht abziehbar.`,
  'pool.exchanged': (p, f) =>
    `${p.assumed ? 'Annahme: Es handelte sich um einen Liquiditätspool. ' : ''}${p.missing.map((a) => f.amount(a)).join(' und ')} kamen weniger zurück als eingebracht, dafür ${p.surplus.map((a) => f.amount(a)).join(' und ')} mehr: Der Pool hat das eine gegen das andere getauscht. Veräußerungspreis ist der Marktwert des Mehrbetrags; Pool-Gebühren sind darin enthalten und nicht trennbar.`,
  'protocol.deposit': (p, f) =>
    `${f.amount(p.amount)} gingen aus „${p.wallet}“ in ein Protokoll und werden als „${p.place}“ mit ihren Anschaffungsdaten und -kosten weitergeführt.`,
  'protocol.withdrawal': (p, f) => `${f.amount(p.amount)} kamen mit ihren Anschaffungsdaten und -kosten aus „${p.place}“ nach „${p.wallet}“ zurück.`,
  'protocol.rule': () => 'In einem Protokoll gebundene Coins bleiben Ihnen zugerechnet: weder Veräußerung noch Anschaffung.',
  'protocol.surplus': (p, f) => `Aus „${p.place}“ kamen ${f.amount(p.amount)} mehr zurück als eingebracht: das Entgelt für die Überlassung.`,
  'protocol.named': (p) =>
    `Protokoll nach Ihrer Angabe: „${p.protocol}“.`,
  'protocol.otherPlace': (p) =>
    `${p.named ? `Die Daten nennen für diese Rückzahlung „${p.named}“, zeigen dort aber keine Einzahlung` : 'Die Daten nennen das Protokoll dieser Rückzahlung nicht'}. Annahme: Die Coins stammen aus „${p.place}“, wo noch welche lagen.`,
  'protocol.gone': (p, f) =>
    `${f.amount(p.amount)} der Einzahlung kamen aus „${p.place}“ nicht zurück.`,
  'protocol.tookPledged': (p, f) =>
    `${f.amount(p.amount)} davon waren in „${p.place}“ als Sicherheit hinterlegt. Annahme: Eine Liquidation nimmt zuerst die hinterlegten Einheiten, mit ihren eigenen Anschaffungstagen.`,
  'protocol.tookFrom': (p, f) =>
    `${f.amount(p.amount)} davon waren nicht in der Wallet, wohl aber in „${p.place}“. Annahme: Sie stammen von dort (z. B. liquidierte Sicherheit).`,

  /* NFTs -------------------------------------------------------------------- */
  'trade.linkedAcrossDays': (p, f) =>
    `${f.amount(p.out)} haben „${p.outWallet}“ am ${f.date(p.given)} verlassen, ${f.amount(p.inn)} sind am ${f.date(p.received)} in „${p.inWallet}“ eingegangen. ` +
    `Der Tausch gilt als vollzogen, als die hingegebenen Coins abgingen – ab da waren die erhaltenen geschuldet –, und beide Seiten werden an diesem Tag bewertet.`,
  'trade.noRate': (p) => `Für ${p.money} gibt es an diesem Tag keinen Kurs: Der Handel zählt mit dem Marktpreis des Coins.`,
  'trade.nft': (p) => `Für ${p.asset} gibt es keinen Marktpreis; der Wert entspricht dem der Gegenleistung.`,
  'disposal.nft': (p) => `${p.asset} ist einzigartig: Es zählen die eigenen Anschaffungskosten und das eigene Datum, keine FIFO-Reihenfolge.`,

  /* Hinweise -------------------------------------------------------------------- */
  'issue.openShortSale': (p, f) =>
    `Am ${f.date(p.date)} wurden in „${p.wallet}“ geliehene Coins verkauft: ${f.amount(p.amount)} für ${f.eur(p.proceeds)}. Bis zum Ende Ihrer Daten sind sie nicht ersetzt. Das Ergebnis ist offen (vorläufig 0 €); es gehört nach der Rückzahlung in das Jahr der Veräußerung.`,
  'issue.openMarginShort': (p, f) =>
    `Am ${f.date(p.date)} wurden ${f.amount(p.amount)} in „${p.wallet}“ auf Margin für ${f.eur(p.proceeds)} leer verkauft und bis zum Ende Ihrer Daten nicht zurückgekauft. Das Ergebnis ist offen (vorläufig 0 €).`,
  'issue.unknownLoan': (p, f) =>
    `Am ${f.date(p.date)} haben Sie in „${p.wallet}“ ${f.amount(p.amount)} für ein Darlehen zurückgezahlt, das in Ihren Daten fehlt. Bis das Darlehen erfasst ist, gilt dies als Zahlung mit Coins.`,
  'issue.incompleteDerivative': (p, f) =>
    `Derivate-Zeile „${p.rawLabel}“ in „${p.wallet}“ am ${f.date(p.date)} enthält keinen Betrag für ihr Ergebnis und wurde nicht berücksichtigt.`,
  'issue.missingHistory': (p, f) =>
    p.fee
      ? `Am ${f.date(p.date)} wurde in „${p.wallet}“ eine Gebühr von ${f.amount(p.amount)} bezahlt, für die keine Coins da waren. Vermutlich fehlen Käufe oder Eingänge, oder die Gebühr steckt in der Datei schon im abgegangenen Betrag.`
      : `Am ${f.date(p.date)} wurden in „${p.wallet}“ ${f.amount(p.amount)} mehr veräußert als je zugegangen. Vermutlich fehlen Käufe oder Eingänge.`,
  'issue.outflowShortfall': (p, f) =>
    `Am ${f.date(p.date)} haben ${f.amount(p.amount)} „${p.wallet}“ verlassen, obwohl sie laut Daten nicht vorhanden waren.`,
  'issue.arrivedLater': (p, f) =>
    `${nach(p.seconds)} später kamen ${f.amount(p.amount)} in „${p.wallet}“ an. Weichen die Zeiten der beiden Einträge voneinander ab (eine andere Zeitzone, eine andere Uhr), waren diese Coins schon vorher da und es fehlt nichts.`,
  'issue.missingPrice': (p, f) =>
    isFiat(p.amount.asset)
      ? `Kein Wechselkurs für ${f.amount(p.amount)} am ${f.date(p.date)}. Wurden dafür Coins gehandelt, zählt deren eigener Marktpreis.`
      : `Kein Kurs für ${f.amount(p.amount)} am ${f.date(p.date)}. Wert mit 0 € angesetzt.`,
  'issue.uncertainPrice': (p, f) =>
    `Zwei Börsen nennen für ${f.amount(p.amount)} am ${f.date(p.date)} unterschiedliche Kurse: ${p.pair}, ${p.provider} ${f.price(p.unitPrice)} (Wert ${f.eur(p.eur)}), ` +
    `${p.checkPair}, ${p.checkProvider} ${f.price(p.checkUnitPrice)} (Wert ${f.eur(p.checkEur)}), Abweichung ${percent(p.deviation, f)}. ` +
    (p.quietSince
      ? `${p.pair} hatte auf ${p.provider} seit dem ${priceMoment(p.quietSince)} niemand gehandelt: Dieser Kurs ist alt. Bewertet ist trotzdem mit ihm (dokumentierte Reihenfolge).`
      : `Ursache kann wenig Handel oder ein einzelner Ausreißer sein. Bewertet ist mit ${p.provider} (dokumentierte Reihenfolge).`),
  'issue.oldPrice': (p, f) =>
    `Der Kurs für ${f.amount(p.amount)} am ${f.date(p.date)} ist alt: ${p.pair} hatte auf ${p.provider} seit dem ${priceMoment(p.quietSince)} niemand gehandelt, und keine andere Börse ` +
    `hatte einen Kurs zum Vergleichen. Bewertet ist mit dem letzten, ${f.price(p.unitPrice)} (Wert ${f.eur(p.eur)}).`,
  'issue.unmatchedDeposit': (p, f) =>
    `Eingang von ${f.amount(p.amount)} in „${p.wallet}“ am ${f.date(p.date)} ohne passende Auszahlung.`,
  'issue.unmatchedWithdrawal': (p, f) =>
    `Abgang von ${f.amount(p.amount)} aus „${p.wallet}“ am ${f.date(p.date)} ohne passende Einzahlung.`,
  'issue.labelCorrectionIgnored': (p, f) =>
    `Ihre Änderung der Art auf „${TX_LABEL_NAMES_DE[p.to] ?? p.to}“ (${f.date(p.date)}) wurde nicht übernommen: ${p.needs === null ? 'Diese Art gibt es nicht' : `${{ in: 'Diese Art ist für Coins, die ankommen', out: 'Diese Art ist für Coins, die abgehen', both: 'Diese Art ist für ein Geschäft, bei dem etwas abgeht und etwas ankommt' }[p.needs]}, ${{ in: 'hier kam aber nur etwas an', out: 'hier ging aber nur etwas ab', both: 'hier ging aber etwas ab und etwas kam an', fee: 'hier wurde aber nur eine Gebühr bezahlt' }[p.has]}`}. Sie bleibt „${TX_LABEL_NAMES_DE[p.from]}“.`,
  'issue.unsupported': (p, f) =>
    `Transaktion „${p.rawLabel}“ in „${p.wallet}“ am ${f.date(p.date)} wird noch nicht unterstützt und wurde nicht berücksichtigt.`,
  'issue.typeWithoutSide': (p, f) =>
    `Die Transaktion in „${p.wallet}“ vom ${f.date(p.date)} wurde nicht berücksichtigt: Zur Art „${TX_LABEL_NAMES_DE[p.type]}“ gehört ${{ in: 'nur ein Eingang', out: 'nur ein Ausgang', both: 'ein Ausgang und ein Eingang' }[p.needs]}.`,
  'issue.unusableAmount': (p, f) =>
    `Die Zeile in „${p.wallet}“ vom ${f.date(p.date)} enthält einen Betrag, den es nicht geben kann (${p.value}): Sie wurde nicht berücksichtigt.`,
  'issue.replacementMissing': (p, f) =>
    `Die Transaktion in „${p.wallet}“ vom ${f.date(p.date)} haben Sie durch einen eigenen Eintrag ersetzt, der auch nicht zählt: Er fehlt in den Daten, ist ausgeschlossen oder selbst ersetzt.`,
  'advice.replacementMissing': () => 'Nehmen Sie die Ersetzung zurück, dann zählt die ursprüngliche Transaktion wieder; oder tragen Sie Ihre neu ein. Soll keine von beiden zählen, schließen Sie auch die ursprüngliche aus.',
  'issue.incompleteTrade': (p, f) => `Handel in „${p.wallet}“ am ${f.date(p.date)} hat nur eine Seite und wurde nicht berücksichtigt.`,
  'issue.negativeFiat': (p, f) =>
    `Der ${p.asset}-Bestand in „${p.wallet}“ wird am ${f.date(p.date)} negativ: ${f.amount({ asset: p.asset, amount: p.balance })}. Vermutlich fehlt eine Einzahlung auf dieses Konto oder ein Verkauf von Coins.`,
  'issue.giftReceived': (p, f) => `Schenkung von ${f.amount(p.amount)} in „${p.wallet}“: Anschaffungsdaten des Schenkers fehlen.`,
  'issue.moneyInterest': (p, f) =>
    `Zinsen von ${f.amount(p.amount)} in „${p.wallet}“ am ${f.date(p.date)} (${f.eur(p.value)}) wurden auf Geld gezahlt, nicht auf Coins. Sie sind Kapitalerträge (Anlage KAP) und in keiner dieser Summen enthalten.`,
  'issue.hardForkSimplified': (p, f) =>
    `Zugang von ${f.amount(p.amount)} in „${p.wallet}“ aus einer Hard Fork: Die Coins, aus denen sie entstanden, lagen an diesem Tag laut Ihren Daten nicht in dieser Wallet. Deshalb gelten sie als am Tag des Zugangs angeschafft.`,
  'issue.crossWalletTrade': (p, f) =>
    `Am ${f.date(p.date)} haben ${f.amount(p.out)} „${p.outWallet}“ verlassen und ${f.amount(p.inn)} sind gleichzeitig in „${p.inWallet}“ eingegangen – möglicherweise ein Kauf.`,
  'issue.reportableTrade': (p, f) =>
    `Am ${f.date(p.date)} ${f.amount(p.out)} → ${f.amount(p.inn)} in „${p.wallet}“, einer Plattform im Ausland: Wert ${f.eur(p.value)}, mehr als ${f.eur(p.threshold)}. ` +
    `Ein Geschäft dieser Größe mit einem Gegenüber im Ausland kann der Deutschen Bundesbank zu melden sein – eine Meldepflicht für die Statistik, kein Teil der Steuer.`,
  'issue.delistingTrade': (p, f) =>
    `Am ${f.date(p.taken)} hat die Plattform ${f.amount(p.out)} aus „${p.wallet}“ ausgebucht (Delisting), am ${f.date(p.paid)} ${f.amount(p.inn)} gutgeschrieben. ` +
    `Beides zählt für sich: die ausgebuchten Coins als zum Marktwert verkauft, die gutgeschriebenen als zu ihrem Marktwert gekauft.`,
  'issue.moneyTransfer': (p, f) =>
    `${f.amount(p.out)} haben am ${f.date(p.left)} „${p.from}“ verlassen, und ${f.amount(p.inn)} sind am ${f.date(p.arrived)} in „${p.to}“ eingegangen. ` +
    `Sie sind nicht verknüpft: Was einging, gilt als an diesem Tag zum Tageskurs angeschafft, und die Haltefrist beginnt neu.`,
  'issue.ambiguousTransfer': (p, f) =>
    `Am ${f.date(p.date)} haben ${f.amount(p.amount)} „${p.from}“ verlassen und wurden mit der Einzahlung von ${f.amount(p.linked)} in „${p.linkedWallet}“ verknüpft. ` +
    `Die Einzahlung von ${f.amount(p.other)} in „${p.otherWallet}“ passt genauso gut und bleibt unverknüpft (gilt als Kauf zum Marktwert).`,
  'issue.unusualTradePrice': (p, f) =>
    `Von Hand erfasst: ${f.amount(p.out)} (zum Marktpreis etwa ${f.eur(p.outEur)}) für ${f.amount(p.inn)} (etwa ${f.eur(p.innEur)}) in „${p.wallet}“ am ${f.date(p.date)} – ` +
    `${p.times === null ? 'eine Seite ist so gut wie nichts wert' : `eine Seite ist ${p.times}-mal so viel wert wie die andere`}. So sieht ein verrutschtes Komma oder ein Coin auf der falschen Seite aus.`,
  'issue.unusualSwapPrices': (p, f) =>
    `Tausch in „${p.wallet}“ am ${f.date(p.date)}: ${f.amount(p.out)}, zum Marktpreis ${f.eur(p.outEur)}${p.outSource === null ? '' : ` (${p.outSource})`}, gegen ${f.amount(p.inn)}, zum Marktpreis ${f.eur(p.innEur)}${p.innSource === null ? '' : ` (${p.innSource})`}. ` +
    `${p.times === null ? 'Eine Seite ist so gut wie nichts wert' : `Eine Seite ist ${p.times}-mal so viel wert wie die andere`}; wahrscheinlich ist einer der beiden Kurse falsch, etwa der eines anderen Coins mit demselben Kürzel oder der eines Marktes fast ohne Handel.`,
  'issue.unusualMoneyPrice': (p, f) =>
    `${p.bought ? 'Kauf' : 'Verkauf'} in „${p.wallet}“ am ${f.date(p.date)}: ${f.amount(p.coin)} für ${p.money.asset === 'EUR' ? f.eur(p.moneyEur) : `${f.amount(p.money)} (${f.eur(p.moneyEur)})`}, zum Marktpreis ${f.eur(p.marketEur)} (${p.source}). ` +
    `${p.times === null ? 'Einer der beiden Beträge ist so gut wie nichts' : `Einer der beiden Beträge ist ${p.times}-mal so hoch wie der andere`}. So sieht ein verrutschtes Komma aus oder der Preis eines einzelnen Coins an der Stelle der Summe. Der Marktpreis könnte auch der eines anderen Coins mit demselben Kürzel sein.`,
  'issue.fiatExchange': (p, f) => `Währungstausch ${f.amount(p.out)} → ${f.amount(p.inn)} wird nicht erfasst (Fremdwährungen nicht als Wirtschaftsgut geführt).`,
  'issue.assumedOwnWallet': () => 'Annahme: Die Coins sind weiter im eigenen Besitz, übertragen auf eine nicht erfasste eigene Wallet; keine Veräußerung.',
  'issue.assumedMarketPurchase': (p, f) => `Annahme: Anschaffung zum Marktwert am Tag des Zugangs${p.value === null ? '' : ` (${f.eur(p.value)})`}.`,
  'issue.assumedSwapPrices': (p, f) => `Annahme: Beide Kurse stimmen; ${f.amount(p.out)} wurden für ${f.eur(p.proceeds)} veräußert, ${f.amount(p.inn)} für ${f.eur(p.cost)} angeschafft.`,
  'issue.assumedReliablePrice': (p, f) =>
    `Annahme: Der Kurs von ${p.asset} stimmt, denn dieser Coin wird an vielen großen Märkten gehandelt; ${f.amount(p.out)} wurden für ${f.eur(p.value)} veräußert, ${f.amount(p.inn)} für denselben Betrag angeschafft.`,
  'issue.cameBack': (p, f) =>
    `${f.amount(p.sent)} verließen „${p.wallet}“ am ${f.date(p.left)} zu einem Ziel, das nicht in den Daten steht. ${f.amount(p.received)} kamen am ${f.date(p.back)} in derselben Wallet an, aus einer Quelle, die nicht in den Daten steht.`,
  'issue.assumedCameBack': () => 'Annahme: Dieselben Coins kamen zurück. Das ist weder Veräußerung noch Anschaffung; sie behalten ihre Kaufdaten und Kaufpreise.',
  'issue.fittingLinks': (p, f) =>
    `Das könnte zusammengehören: ${p.left.map((m) => `${f.amount(m.amount)} gingen am ${f.date(m.date)} von „${m.wallet}“ ab`).join(', ')}; ${p.arrived.map((m) => `${f.amount(m.amount)} kamen am ${f.date(m.date)} in „${m.wallet}“ an`).join(', ')}.`,
  'issue.assumedZeroCost': () => 'Annahme: Anschaffung am Veräußerungstag zu 0 €; der gesamte Erlös ist steuerpflichtig.',
  'issue.assumedNoCurrencyGain': () => 'Annahme: kein Währungsgewinn auf diesen Teil.',
  'issue.giftOriginNotApplied': () =>
    'Die dazu erfassten Anschaffungen des Schenkers werden nicht verwendet: Ihre Mengen ergeben zusammen nicht das Geschenk, oder eine liegt nach dem Zugang.',
  'issue.assumedGiftOfMoney': () => 'Annahme: am Tag des Zugangs zum Wert dieses Tages angeschafft.',
  'issue.assumedGift': () => 'Annahme: Anschaffungskosten 0 €, Anschaffung am Tag des Zugangs.',

  /* was der Nutzer tun kann: für den Bildschirm, nicht für Dokumente ---------------- */
  'advice.openMarginShort': () => 'Haben Sie sie zurückgekauft, stellen Sie die Art dieses Kaufs auf „Margin-Handel“; waren es eigene Coins, fehlt deren Kauf.',
  'advice.unknownLoan': () => 'Importieren Sie das Darlehen („Darlehen erhalten“).',
  'advice.reportableTrade': () =>
    'Prüfen Sie anhand der Erläuterungen der Bundesbank zum Außenwirtschaftsverkehr, ob die Meldepflicht Sie trifft; Meldungen gehen über ihr Meldeportal (AMS), ab 2025 bis zum 7. Arbeitstag des Folgemonats. Ist dieser Tag vorbei, fragen Sie die Bundesbank, ob und wie Sie nachträglich melden.',
  'advice.delistingTrade': (p) =>
    `Sind die ${p.inn} die Gegenleistung für die ${p.out}, verknüpfen Sie beides als einen Tausch: Die ${p.out} gelten dann als dafür verkauft.`,
  'advice.moneyTransfer': () =>
    'Ist es dasselbe Geld, verknüpfen Sie beides als Übertragung: Es behält Tag und Kosten seiner Anschaffung. Ist es anderes Geld, geben Sie das an.',
  'advice.missingPrice': () => 'Erfassen Sie den Wert von Hand.',
  'advice.uncertainPrice': () => 'Prüfen Sie, welcher Kurs stimmt, und wählen Sie ihn.',
  'advice.oldPrice': () => 'Behalten Sie diesen Kurs, oder geben Sie einen besseren ein und sagen Sie, woher er stammt.',
  'advice.unmatchedDeposit': () => 'Kam es aus Ihrer eigenen Wallet, importieren Sie diese; haben Sie es anderswo gekauft, verknüpfen Sie die Zahlung.',
  'advice.unmatchedWithdrawal': () => 'Ging es an Ihre eigene Wallet, importieren Sie diese; wurde es verkauft, ausgegeben oder verschenkt, ändern Sie die Art.',
  'advice.restOutside': () => 'Kamen auch sie in einer Ihrer Wallets an, verknüpfen Sie diese Einzahlung ebenfalls mit derselben Auszahlung.',
  'advice.arrivedMore': () => 'Stammen sie aus einer weiteren Ihrer Auszahlungen, verknüpfen Sie diese ebenfalls mit derselben Einzahlung.',
  'advice.cameBack': () => 'Sind es dieselben Coins, bestätigen Sie das. Haben Sie sie außerhalb verkauft und diese neu gekauft, lösen Sie die Verknüpfung und geben Sie die Art der Auszahlung an.',
  'advice.fittingLinks': () => 'Sind es dieselben Coins, verknüpfen Sie sie: Sie behalten ihre Kaufdaten und Kaufpreise.',
  'advice.giftReceived': () => 'Erfassen Sie Anschaffungsdatum und -kosten des Schenkers, damit die Haltefrist stimmt.',
  'advice.feeKeptBack': () =>
    'Hat die Plattform diese Gebühr von der Belohnung einbehalten, zählt nur, was angekommen ist: Lassen Sie diese Transaktion weg und tragen Sie den angekommenen Betrag ohne Gebühr von Hand ein.',
  'issue.accepted': () => 'Nach Ihrer Angabe geprüft und so belassen, wie es berechnet ist.',
  'issue.confirmed': (p) =>
    ({
      'protocol-surplus': 'Nach Ihrer Angabe ist das der Ertrag des Protokolls; es fehlt keine Einzahlung.',
      'transfer-loss': 'Nach Ihrer Angabe war der Unterschied die Gebühr dieser Übertragung.',
      'transfer-rest': 'Nach Ihrer Angabe war das, was nicht ankam, keine Gebühr; die Coins sind woanders oder verloren.',
      'came-back': 'Nach Ihrer Angabe kamen dieselben Coins zurück.',
      'business-question': 'Nach Ihrer Angabe gelegentlich betrieben, kein Gewerbebetrieb.',
      'same-coin-trade': 'Nach Ihrer Angabe wurden die Einheiten nur bewegt.',
      'unusual-trade-price': 'Nach Ihrer Angabe stimmen beide Seiten, obwohl sie sehr verschieden viel wert sind.',
      'protocol-mix': 'Nach Ihrer Angabe liegen alle diese Einzahlungen in einem Protokoll.',
      'protocol-rest': 'Nach Ihrer Angabe liegt der Rest noch im Protokoll.',
      'protocol-gone': 'Nach Ihrer Angabe kommt der Rest nicht zurück.',
      'lost-coins': 'Nach Ihrer Angabe sind diese Coins verloren; ein Verlust wird nicht abgezogen.',
      'forced-liquidation': 'Nach Ihrer Angabe zählt diese Liquidation als Veräußerung.',
      'loan-view': 'Nach Ihrer Angabe gilt das Leihen nicht als Anschaffung und die Rückzahlung nicht als Veräußerung.',
      'pool-view': 'Nach Ihrer Angabe gelten Ein- und Ausstieg aus dem Pool nicht als Tausch.',
      'prediction-market': 'Nach Ihrer Angabe zählt dieses Ergebnis nach der hier gewählten Ansicht.',
      'hard-fork-simplified': 'Nach Ihrer Angabe gelten diese Einheiten als am Zuflusstag zu 0 € angeschafft.',
      'money-interest': 'Nach Ihrer Angabe sind diese Zinsen außerhalb dieser Berechnung berücksichtigt.',
      'foreign-currency': 'Nach Ihrer Angabe ist dieser Währungstausch außerhalb dieser Berechnung berücksichtigt.',
      'reportable-trade': 'Nach Ihrer Angabe ist die Frage einer Meldung an die Bundesbank geklärt.',
      'unmatched-withdrawal': 'Nach Ihrer Angabe gingen diese Coins an eine eigene Wallet, die nicht in den Daten ist.',
      'possible-cross-wallet-trade': 'Nach Ihrer Angabe sind das zwei verschiedene Transaktionen, kein Tausch.',
      'possible-delisting-trade': 'Nach Ihrer Angabe galt die Zahlung nicht den beim Delisting eingezogenen Coins.',
      'own-money': 'Nach Ihrer Angabe war dieses Geld Ihr eigenes und kam von außerhalb der erfassten Konten.',
      // confirmed: end
    } satisfies Record<ConfirmedAssumption, string>)[p.what],
  'issue.protocolSurplus': (p, f) =>
    `Aus „${p.place}“ kamen ${f.amount(p.amount)} (${f.eur(p.value)}) mehr zurück als eingebracht. Höchstens ${f.amount(p.most)} lagen dort: Wahrscheinlich fehlt in den Daten eine Einzahlung.`,
  'issue.assumedProtocolYield': () =>
    'Annahme: Es ist das Entgelt für die Überlassung, Einkünfte in Höhe des Werts an diesem Tag.',
  'advice.protocolSurplus': () =>
    'Fehlt eine Einzahlung in das Protokoll, erfassen Sie sie oder importieren Sie die Wallet, aus der sie kam. Ist es wirklich der Ertrag, bestätigen Sie es.',
  'issue.transferLoss': (p, f) =>
    `Von ${f.amount(p.sent)}, die „${p.from}“ verließen, kamen ${f.amount(p.missing)} (${p.value === null ? '' : `${f.eur(p.value)}, `}${f.num(p.share)} %) nicht in „${p.to}“ an. So hoch ist eine Netzwerkgebühr selten.`,
  'issue.assumedNoTransferFee': () =>
    'Annahme: Beide Einträge sind eine Übertragung, und für die Coins, die nicht ankamen, gab es keine Gegenleistung: Sie sind nicht veräußert.',
  'advice.transferLoss': () =>
    'Sehen Sie in der Wallet oder bei der Börse nach. War es die Gebühr, geben Sie es an: Dann gelten diese Coins als zum Marktwert veräußert. Sind sie woanders oder verloren, bestätigen Sie das; sind es zwei verschiedene Bewegungen, lösen Sie die Verknüpfung.',
  'issue.businessQuestion': (p, f) =>
    `${p.count === 1 ? 'Eine Belohnung' : `${p.count} Belohnungen`} für Mining oder eine eigene Node im Jahr ${p.year}, Wert ${f.eur(p.value)}. Auf Wiederholung angelegt und geeignet, einen Gewinn zu erzielen, ist das ein Gewerbebetrieb (§ 15 EStG), unabhängig von der Höhe.`,
  'issue.assumedNoBusiness': () =>
    'Annahme: gelegentlich betrieben, kein Gewerbebetrieb. Die Belohnungen sind sonstige Einkünfte (§ 22 Nr. 3), die Coins Privatvermögen.',
  'advice.businessQuestion': () =>
    'Es kommt darauf an, wie lange Sie es betrieben haben, ob Sie dafür Geräte gekauft haben, ob nach Strom und Abnutzung ein Gewinn bleibt und ob ein Gewerbe angemeldet ist.',
  'advice.servicesCosts': () =>
    'Hatten Sie Kosten für diese Einkünfte (Hardware, Strom, Software) oder weitere Einnahmen dieser Art (Provisionen, gelegentliches Vermieten von Gegenständen)? Geben Sie beides an: Die Freigrenze gilt für alles zusammen nach Abzug der Kosten.',
  'issue.sameCoinTrade': (p, f) =>
    `${f.date(p.date)}, „${p.wallet}“: ${f.amount(p.out)} hingegeben und ${f.amount(p.inn)} erhalten in einem Handel, auf beiden Seiten dieselbe Kryptowährung.`,
  'sameCoin.noSale': () =>
    'Der Tausch gegen dieselbe Kryptowährung ist keine Veräußerung: Sie setzt eine Übertragung auf Dritte oder einen Tausch in andere Kryptowerte voraus. Anschaffungsdaten und -kosten bleiben.',
  'sameCoin.less': (p, f) =>
    `${f.amount(p.amount)} weniger kamen zurück: Sie zählen als Gebühr dieser Bewegung.`,
  'sameCoin.more': (p, f) =>
    `${f.amount(p.amount)} mehr kamen zurück: Ihre Herkunft ist unbekannt, sie gelten als zum Marktwert (${f.eur(p.value)}) angeschafft.`,
  'advice.sameCoinTrade': () =>
    'War es eine Bewegung, bestätigen Sie es. Tragen zwei verschiedene Coins denselben Namen oder war es ein Verkauf und ein Kauf, lassen Sie diese Zeile weg und tragen Sie von Hand ein, was geschah.',
  'advice.typeWithoutSide': () => 'Wählen Sie eine Art, die zu Ausgang und Eingang passt, oder lassen Sie die Transaktion weg und tragen Sie sie von Hand ein.',
  'advice.unusableAmount': () =>
    'Sehen Sie den Betrag an der Quelle nach. Lassen Sie diese Zeile dann weg und tragen Sie die Transaktion von Hand ein.',
  'issue.protocolMix': (p, f) =>
    `Aus „${p.place}“, wo mehrere Einzahlungen offen waren, zurück: ${f.amount(p.amount)}. Das ist eine davon und ${f.amount(p.yield)}${p.value ? ` (${f.eur(p.value)})` : ''} mehr. In welchem Protokoll jede Einzahlung liegt, geht aus den Daten nicht hervor.`,
  'issue.protocolMixPool': (p, f) =>
    `${f.amount(p.amount)} kamen aus „${p.place}“ zurück, wo mehrere Einzahlungen offen waren. ${p.kept.map((a) => f.amount(a)).join(' und ')} gelten als vom Pool einbehalten und getauscht; ein Teil davon kann aber in einem anderen Protokoll liegen.`,
  'issue.assumedOneProtocol': () =>
    'Annahme: Alles liegt in einem Protokoll. Zuerst kommen die eingebrachten Coins zurück; ein Ertrag zählt erst, wenn mehr als alle Einzahlungen zusammen zurückkam.',
  'advice.protocolMix': () =>
    'Waren es verschiedene Protokolle, wählen Sie die Einzahlung, die zurückkam. Ist es ein und dasselbe, bestätigen Sie es.',
  'issue.protocolRest': (p, f) =>
    `In „${p.place}“ lagen höchstens ${f.amount(p.most)}. Nach der letzten Rückzahlung am ${f.date(p.date)} sind dort noch ${f.amount(p.rest)} offen (angeschafft für ${f.eur(p.costEur)}).`,
  'issue.assumedStillThere': () =>
    'Annahme: Sie liegen noch dort und gehören Ihnen. Sie zählen zum Bestand.',
  'advice.protocolRest': () =>
    'Liegen sie noch im Protokoll, bestätigen Sie es. Hat das Protokoll endgültig weniger zurückgegeben (Verlust, Strafe, Hack), geben Sie an, dass der Rest nicht zurückkommt.',
  'advice.moneyInterest': () =>
    'Wurde keine deutsche Steuer einbehalten, gehören die Zinsen in die Anlage KAP: Zählen Sie sie zu den weiteren Kapitalerträgen des Jahres. Wurde sie einbehalten, wie es deutsche Banken tun, ist nichts mehr zu tun. Sind sie eine Belohnung für Coins, ist ihre Art Staking.',
  'advice.ambiguousTransfer': () => 'Prüfen Sie, welche Wallet die Coins tatsächlich erhalten hat.',
  'advice.unusualTradePrice': () =>
    'Stimmen die Zahlen (etwa ein P2P- oder OTC-Preis), bestätigen Sie sie. Ist eine davon falsch, berichtigen Sie den Eintrag.',
  'advice.unusualMoneyPrice': () => 'Vergleichen Sie die Beträge mit der Abrechnung der Plattform. Ist einer falsch, korrigieren Sie den Handel. Stimmen sie (etwa bei einem Privatverkauf), bestätigen Sie das.',
  'advice.unusualSwapPrices': () =>
    'Geben Sie an, was der Tausch wert war: in der Regel den Wert des bekannteren der beiden Coins. Stimmen beide Kurse (ein Coin mit stark schwankendem Kurs, ein großer Auftrag in einem kleinen Markt), bestätigen Sie das.',

  /* was ein Hinweis für die Steuer bedeutet ------------------------------------- */
  'impact.missingHistory': (p, f) =>
    `Die fehlenden Coins gelten als am Verkaufstag für 0 € gekauft: ${f.eur(p.gain)} des Gewinns ${p.year} beruhen auf dieser Annahme. Mit dem echten Kauf ist der Gewinn niedriger – höchstens um diesen Betrag.`,
  'impact.protocolSurplus': (p, f) =>
    `Darauf beruhen Einkünfte von ${f.eur(p.value)} im Jahr ${p.year}. Fehlt eine Einzahlung, sind es Ihre eigenen Coins: keine Einkünfte, und sie behalten Datum und Preis ihres Kaufs.`,
  'impact.transferLoss': (p, f) =>
    `Nicht als Veräußerung gezählt. Als Gebühr der Übertragung wären diese Coins veräußert: ein steuerpflichtiges Ergebnis von ${f.eur(p.gain)} im Jahr ${p.year}.`,
  'impact.businessQuestion': (p, f) =>
    `Als Gewerbebetrieb: Die ${f.eur(p.value)} aus ${p.year} wären Betriebseinnahmen (Anlage G) statt sonstiger Einkünfte${p.sold ? `, und das bisherige Ergebnis aus dem Verkauf dieser Coins (${f.eur(p.gain)}) wäre dort in voller Höhe steuerpflichtig` : ''}. Wie viel Steuer das bedeutet, hängt von den Betriebsausgaben ab.`,
  'impact.sameCoinTrade': (p, f) =>
    `Dafür wird jetzt nichts versteuert. Eine Veräußerung dieser Coins wäre mit ihrem Wert an diesem Tag (${f.eur(p.value)}) zu berechnen.`,
  'impact.protocolMix': (p, f) =>
    `Kam eine Einzahlung vollständig zurück, waren rund ${f.eur(p.value)} ihr Ertrag im Jahr ${p.year}; später ist es entsprechend weniger.`,
  'impact.protocolMixPool': () =>
    'Bei einer anderen Einzahlung hätte der Pool andere Mengen getauscht: Gewinn und Jahr dieses Tauschs wären anders.',
  'impact.noDisposal': () => 'Kein Verkauf: Die Coins gingen ohne Veräußerung ab (Übertragung, Schenkung, Verlust). Der fehlende Kauf ändert kein Ergebnis.',
  'impact.missingMoney': (p) =>
    `Für das fehlende Geld wird kein Gewinn angenommen. Wurde es im Jahr davor zu einem anderen Kurs gekauft, ist der Unterschied ein Gewinn oder Verlust ${p.year}.`,
  'impact.noGainAssumed': () => 'Für die fehlenden Einheiten wird kein Gewinn angenommen; kein Steuerbetrag hängt davon ab.',
  'impact.zeroCostSold': (p, f) =>
    `Diese Coins gelten als am Tag des Erhalts für 0 € angeschafft. Davon bisher innerhalb eines Jahres verkauft: ${f.eur(p.gain)} Gewinn beruhen auf dieser Annahme (${p.years}).`,
  'impact.zeroCostNotSold': () =>
    'Diese Coins gelten als am Tag des Erhalts für 0 € angeschafft. Bisher wurde nichts davon innerhalb eines Jahres verkauft – noch hängt kein Steuerbetrag davon ab.',
  'impact.givenMoneySpent': (p, f) =>
    `Dieses Geld gilt als am Tag des Erhalts zum Wert dieses Tages angeschafft. Davon bisher innerhalb eines Jahres ausgegeben: Ein Ergebnis von ${f.eur(p.gain)} beruht auf dieser Annahme (${p.years}).`,
  'impact.givenMoneyNotSpent': () =>
    'Dieses Geld gilt als am Tag des Erhalts zum Wert dieses Tages angeschafft. Bisher wurde nichts davon innerhalb eines Jahres ausgegeben – noch hängt kein Steuerbetrag davon ab.',
  'impact.possibleIncome': (p, f) =>
    `Als Kauf zum Marktwert gezählt (${f.eur(p.value)}) – keine Steuer. War es eine Belohnung (Staking, Zinsen, ein Bonus), sind es ${f.eur(p.value)} Einkünfte im Jahr ${p.year}. Ein Airdrop zählt nur dann zu den Einkünften, wenn Sie etwas dafür getan haben.`,
  'impact.purchasedElsewhere': (p, f) =>
    `Als Kauf zum Marktwert gezählt (${f.eur(p.value)}). Im selben Moment verließ Geld eine andere Wallet, vermutlich für diesen Kauf. Als ein Geschäft verknüpft, gelten die Coins als für den gezahlten Betrag gekauft.`,
  'impact.depositSold': (p, f) =>
    `Davon wurde ${p.year} innerhalb eines Jahres verkauft, mit ${f.eur(p.gain)} Gewinn auf Basis des Marktwerts bei Eingang. Mit echtem Kaufdatum und -preis ändert sich dieser Gewinn – wurden die Coins mehr als ein Jahr vorher gekauft, ist er steuerfrei.`,
  'impact.possibleSale': (p, f) =>
    `Als Übertragung an Ihre eigene Wallet gezählt – keine Steuer. Haben Sie die Coins verkauft oder ausgegeben (Wert ${f.eur(p.value)}), ` +
    (Math.abs(Number(p.gain)) < 0.005
      ? 'brächte das weder Gewinn noch Verlust.'
      : `ergäben die bis zu einem Jahr gehaltenen Einheiten ein steuerpflichtiges Ergebnis von ${f.eur(p.gain)} im Jahr ${p.year}.`),
  'impact.possibleSaleTaxFree': (p, f) =>
    `Als Übertragung an Ihre eigene Wallet gezählt. Selbst wenn Sie die Coins verkauft oder ausgegeben haben (Wert ${f.eur(p.value)}): Alle Einheiten wurden länger als ein Jahr gehalten – steuerfrei.`,
  'impact.possibleSaleUnheld': (p, f) =>
    `${f.amount(p.amount)} davon hielt die Wallet laut Ihren Daten nicht: Bei einem Verkauf würden diese Einheiten als für 0 € gekauft gelten, bis ihr Kauf gefunden ist.`,
  'impact.withdrawalWithoutHoldings': () =>
    'Laut Ihren Daten hielt die Wallet keine dieser Coins; der Gewinn eines möglichen Verkaufs lässt sich nicht berechnen – suchen Sie zuerst den fehlenden Kauf oder die fehlende Einzahlung.',
  'impact.crossWalletPrice': (p, f) =>
    `Die Coins gelten als zum Marktwert (${f.eur(p.market)}) gekauft statt zu den gezahlten ${f.eur(p.paid)}. Der Unterschied ändert den Gewinn, wenn sie innerhalb eines Jahres verkauft werden.`,
  'impact.delistingPrice': (p, f) =>
    `Die ausgebuchten Coins gelten als zum Marktwert (${f.eur(p.market)}) verkauft statt für die dafür gezahlten ${f.eur(p.paid)}. Der Unterschied ändert den Gewinn, wenn sie höchstens ein Jahr gehalten wurden.`,
  'impact.delistingUnpriced': (p, f) =>
    `Für ${p.coin} gibt es an diesem Tag keinen Marktpreis, deshalb gelten die ausgebuchten Coins als für 0 € verkauft. Verknüpft gelten sie als für den gezahlten Betrag verkauft: ${f.eur(p.paid)}.`,
  'impact.delistingYear': (p) => `Als ein Tausch zählt der Gewinn oder Verlust ${p.year}, im Jahr der Zahlung, und nicht mehr ${p.soldYear}.`,
  'impact.moneyLinked': (p, f) =>
    `Verknüpft behält das eingegangene Geld Tag und Kosten seiner Anschaffung: Was davon ${p.year} ausgegeben oder getauscht wurde, trägt dann ${f.eur(p.then)} statt ${f.eur(p.now)} zum steuerpflichtigen Ergebnis bei.`,
  'impact.moneyLinkedNotSold': () => 'Von dem, was einging, hat bisher nichts ein steuerpflichtiges Ergebnis verändert. Verknüpft behält das Geld Tag und Kosten seiner Anschaffung.',
  'impact.ambiguousDeposit': (p, f) =>
    p.value === null
      ? 'Die andere Einzahlung gilt als Kauf zum Marktwert; ihr Wert ist unbekannt.'
      : `Die andere Einzahlung gilt als Kauf zum Marktwert (${f.eur(p.value)}). Sind beide dieselben Coins, werden sie doppelt gezählt.`,
  'impact.unusualTradePrice': (p, f) =>
    `Gerechnet wird mit diesen Zahlen. Ist eine davon falsch, ändert sich ein Veräußerungs- oder Anschaffungspreis um bis zu ${f.eur(p.difference)}.`,
  'impact.onePriceForBoth': (p, f) =>
    `Beide Seiten zählen mit demselben Wert. Stimmt der andere Kurs oder stimmen beide, ändert sich ein Veräußerungs- oder Anschaffungspreis um bis zu ${f.eur(p.difference)}.`,
  'impact.cameBack': (p, f) =>
    `Waren es andere Coins, gelten die angekommenen als am ${f.date(p.date)} für ${f.eur(p.value)} gekauft, und was davon innerhalb eines Jahres verkauft wird, bringt einen anderen Gewinn.`,
  'impact.linked': (p, f) =>
    `Verknüpft behalten die angekommenen Coins Kaufdaten und Kaufpreise der abgegangenen: Was davon ${p.year} verkauft wurde, trägt dann ${f.eur(p.then)} statt ${f.eur(p.now)} zum steuerpflichtigen Ergebnis bei.`,
  'impact.linkedArrival': () => 'Verknüpft mit dem, was ankam, wurden sie nie verkauft; was das ändert, steht bei der Frage zur Einzahlung.',
  'impact.linkedNotSold': () => 'Von dem, was ankam, gilt bisher nichts als innerhalb eines Jahres verkauft. Verknüpft behalten die Coins ihre Kaufdaten und Kaufpreise, und die ältesten in der Wallet werden zuerst verkauft.',
  'impact.unknownValue': () => 'Der Wert ist unbekannt, deshalb lässt sich die Wirkung auf die Steuer nicht berechnen; er zählt mit 0 €, bis Sie ihn eingeben.',
  'impact.unknownRate': () =>
    'Bis Sie einen Wert eingeben, zählen die dafür gehandelten Coins mit ihrem eigenen Marktpreis. Mit dem wirklich gezahlten Kurs kann der Gewinn höher oder niedriger sein.',
  'impact.priceDoubt': (p, f) => `Mit dem Kurs der anderen Börse wäre der Wert ${f.eur(p.checkValue)} statt ${f.eur(p.value)}.`,
  'impact.oldPrice': (p, f) =>
    `Was die Coins wirklich wert waren, ist nicht bekannt: Im Ergebnis zählen sie mit ${f.eur(p.value)}, bis Sie einen anderen Kurs eingeben.`,
  'impact.oldPriceHeld': (p, f) => `Auf diesen ${f.eur(p.value)} beruht kein steuerpflichtiges Ergebnis: Ein anderer Kurs ändert bisher keine Steuer.`,
  'impact.notCalculated': (p, f) =>
    p.value === null
      ? 'Nicht berechnet; der Wert ist unbekannt.'
      : `Nicht berechnet: Der Wert von ${f.eur(p.value)} ist nirgends enthalten.`,
  'impact.labelIgnored': () => 'Es gilt die importierte Art; ob das die Steuer ändert, hängt davon ab, was die Transaktion wirklich war.',
  'impact.together': (p) => `Für sich allein ändert das keine Steuer. Zusammen mit den anderen offenen Fragen des Jahres ${p.year} kann es das: Freigrenzen gelten für die Summe eines Jahres.`,
  'impact.foreignMoney': () => 'Dieser Tausch steht in keinem Steuerbetrag. Werden Fremdwährungen erfasst (eine Einstellung), zählen alle Tauschvorgänge und Zahlungen in ihnen zusammen:',
  'impact.possibleRewardMissing': (p, f) => `Waren die fehlenden Coins eine Belohnung (Staking, Zinsen), wären ${f.eur(p.value)} sonstige Einkünfte im Jahr ${p.year}.`,
  'impact.olderFirst': (p, f) =>
    `Die ältesten Coins werden zuerst verkauft. Wären diese vor den anderen gekauft worden, hätten die Verkäufe des Jahres ${p.year} sie zuerst verbraucht und brächten ${f.eur(p.then)} steuerpflichtiges Ergebnis statt ${f.eur(p.now)}.`,
  'impact.loanLater': (p, f) =>
    `Mit dem Darlehen in den Daten wären Ihre eigenen Coins noch da gewesen, und spätere Verkäufe des Jahres ${p.year} hätten sie verbraucht: Sie brächten dann ${f.eur(p.then)} steuerpflichtiges Ergebnis statt ${f.eur(p.now)}.`,
  'impact.costOpen': (p, f) =>
    `Von dem, was innerhalb eines Jahres verkauft wurde, können ${f.eur(p.sold)} auf Coins entfallen, deren Kaufpreis nicht bekannt ist. Waren sie teurer gekauft, ist das ein Verlust, den Sie verrechnen können.`,
  'impact.asTwo': (p, f) =>
    `Dann ist jede Seite eine eigene Frage. Was ankam, wären ${f.eur(p.income)} Einkünfte im Jahr ${p.incomeYear}, wenn es eine Belohnung war.` +
    (p.gain === null ? '' : ` Was abging, ergäbe im Jahr ${p.gainYear} ein steuerpflichtiges Ergebnis von ${f.eur(p.gain)}, wenn es verkauft wurde.`),
  'impact.noTransfer': () => 'Abgang und Eingang können auch zwei Bewegungen sein, die nichts miteinander zu tun haben.',
  'impact.notTaxedAsFee': () => 'Als Gebühr der Übertragung wären diese Coins veräußert, und zwar steuerfrei: Alle wurden länger als ein Jahr gehalten.',
  'impact.protocolRest': () =>
    'Solange diese Coins noch dort liegen, ändern sie keinen Steuerbetrag. Kommen sie nicht zurück, gelten sie als verloren, und ob dieser Verlust abgezogen wird, ist eine eigene Frage.',
  'impact.missingMoneyIn': () => 'Eine fehlende Einzahlung auf dieses Konto ändert keine Steuer. Ein fehlender Verkauf von Coins schon: Sein Gewinn kann steuerpflichtig sein.',
  'impact.missingMoneySpent': (p) =>
    `${p.asset} von diesem Konto wurden ausgegeben oder getauscht, und wofür der fehlende Teil gekauft wurde, ist nicht bekannt. Bei einem anderen Wechselkurs ist die Differenz ein Gewinn oder ein Verlust.`,
  'impact.otherSalePrice': () =>
    'Das gilt zum Marktpreis des Tages. Haben Sie die Coins für einen anderen Betrag verkauft, oder sind sie verloren und der Verlust soll zählen, ist das Ergebnis ein anderes: Dann beantworten Sie diese Frage.',
  'impact.noTaxEffect': () => 'Ändert keinen Steuerbetrag.',
  'impact.openShort': (p, f) => `Gewinn oder Verlust dieser Veräußerung (Preis ${f.eur(p.proceeds)}) steht erst fest, wenn die Coins ersetzt sind; bis dahin zählen 0 €.`,
  'impact.unknownLoan': (p, f) =>
    `Ein steuerpflichtiges Ergebnis von ${f.eur(p.gain)} beruht auf dieser Annahme; die Rückzahlung eines Darlehens ist keine Veräußerung.`,
  'impact.taxPrivateSales': (p, f) =>
    `Private Veräußerungsgeschäfte ${p.year}: Ergebnis ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, TAXABLE, `Freigrenze ${f.eur(p.limit)}, vor Abzug von Verlusten anderer Jahre`)}.`,
  'impact.taxOtherIncome': (p, f) =>
    `Sonstige Einkünfte ${p.year}: ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, TAXABLE, `Freigrenze ${f.eur(p.limit)}`)}.`,
  'impact.taxCapital': (p, f) =>
    `Kapitalerträge ${p.year}: ${f.eur(p.before)} → ${f.eur(p.after)}; ${taxablePart(p, f, { ...TAXABLE, taxable: `steuerpflichtig nach dem Sparer-Pauschbetrag von ${f.eur(p.allowance)}:` }, 'vor Abzug von Verlusten anderer Jahre')}.`,

  /* die Spanne eines Jahresergebnisses ------------------------------------------ */
  'range.result': (p, f) =>
    `${{ 'private-sales': 'Private Veräußerungsgeschäfte', 'other-income': 'Sonstige Einkünfte', 'capital-income': 'Kapitalerträge' }[p.pot]} ${p.year}: berechnet ${f.eur(p.result)}; mit anderen Antworten auf die offenen Fragen zwischen ${f.eur(p.low)} und ${f.eur(p.high)}.`,
  'range.method': () =>
    'Für jedes Ende bekommt jede offene Frage die Antwort, die das Ergebnis weiter in diese Richtung verschiebt; worum es in zwei Fragen geht, zählt nur einmal. Es sind die Antworten, die sich aus den Daten in Euro angeben lassen: Fehlende Coins etwa gelten als ohne steuerpflichtigen Gewinn verkauft – haben sie mehr gekostet, als sie einbrachten, läge das Ergebnis noch tiefer. Verlustvorträge und -rückträge anderer Jahre bleiben außen vor.',

  /* Vergleich mit einer eigenen Berechnung ------------------------------------- */
  'compare.way': (p) =>
    ({
      'transfers-sold': 'Übertragungen zwischen eigenen Wallets zählen als Verkauf und neuer Kauf',
      'transfers-new-purchase': 'Coins, die in einer anderen eigenen Wallet ankommen, gelten als an diesem Tag gekauft',
      'one-queue': 'Alle Wallets bilden eine Reihe: Die ältesten Coins werden zuerst verkauft, egal wo sie liegen',
      'queue-per-wallet': 'Jede Wallet hat ihre eigene Reihe',
      'last-in-first-out': 'Die zuletzt gekauften Coins werden zuerst verkauft (LIFO)',
      'average-cost': 'Ein durchschnittlicher Kaufpreis statt der einzelnen Käufe',
      'fees-left-out': 'Gebühren fehlen',
      'fee-coins-not-sold': 'Als Gebühr gezahlte Coins zählen nicht als verkauft',
      'swap-fee-in-cost': 'Die Gebühr eines Tauschs gehört zum Kaufpreis des neuen Coins',
      'swap-fee-in-sale': 'Die Gebühr eines Tauschs mindert den Gewinn sofort',
      'swaps-not-sold': 'Der Tausch eines Coins gegen einen anderen zählt nicht als Verkauf',
      'rewards-cost-nothing': 'Belohnungen haben einen Kaufpreis von 0 €',
      'rewards-left-out': 'Belohnungen fehlen',
      'tax-free-too': 'Gewinne nach mehr als einem Jahr sind mitgezählt',
      'rewards-added': 'Belohnungen sind zum Ergebnis der Verkäufe addiert',
      'wallet-left-out': `„${p.wallet}“ fehlt`,
    } satisfies Record<WayId, string>)[p.way],
  'compare.here': (p) =>
    ({
      'transfers-sold': 'Eine Übertragung zwischen eigenen Wallets ist kein Verkauf: Die Coins behalten Datum und Preis ihres Kaufs.',
      'transfers-new-purchase': 'Eine Übertragung zwischen eigenen Wallets ist kein neuer Kauf: Die Coins behalten Datum und Preis des ersten.',
      'one-queue': 'Hier hat jede Wallet ihre eigene Reihe, wie im BMF-Schreiben: Ein Verkauf nimmt die ältesten Coins der Wallet, aus der sie abgehen. Hier ist nichts zu ändern.',
      'queue-per-wallet': 'Hier zählen alle Wallets als eine Reihe: So steht es in Ihren Einstellungen. Das BMF-Schreiben betrachtet jede Wallet für sich.',
      'last-in-first-out': 'Hier werden die zuerst gekauften Coins zuerst verkauft, wie im BMF-Schreiben.',
      'average-cost': 'Für die Anschaffungskosten lässt das BMF-Schreiben beides zu: den Durchschnittspreis einer Wallet oder First in, first out. Diese Berechnung ermittelt Kosten und Haltefrist nach First in, first out. Eine Methode gilt für einen Coin in einer Wallet, bis er dort ganz verkauft ist: Haben frühere Erklärungen den Durchschnittspreis verwendet, passen die Jahre nicht zusammen.',
      'fees-left-out': 'Hier erhöhen Gebühren eines Kaufs die Anschaffungskosten, Gebühren eines Verkaufs mindern den Gewinn.',
      'fee-coins-not-sold': 'Hier gelten als Gebühr gezahlte Coins als zum Marktwert verkauft. Das BMF-Schreiben sagt das nicht ausdrücklich; es gibt eine andere Auffassung.',
      'swap-fee-in-cost': 'Hier gehört die Gebühr eines Tauschs zu den Kosten des Verkaufs und zählt sofort. Im Kaufpreis des neuen Coins zählt sie erst, wenn dieser verkauft wird.',
      'swap-fee-in-sale': 'Hier gehört die Gebühr eines Tauschs zum Kaufpreis des neuen Coins: So steht es in Ihren Einstellungen.',
      'swaps-not-sold': 'Ein Tausch ist ein Verkauf des hingegebenen und ein Kauf des erhaltenen Coins, beides zum Marktwert. Die Haltefrist des neuen Coins beginnt an diesem Tag.',
      'rewards-cost-nothing': 'Hier ist eine Belohnung eine Einnahme mit dem Wert am Tag des Zuflusses, und dieser Wert ist ihr Kaufpreis. Mit 0 € zählte derselbe Wert doppelt: als Einnahme und als Gewinn.',
      'rewards-left-out': 'Hier sind Belohnungen Coins wie die anderen: Einnahmen, wenn sie zufließen, und verkauft, wenn sie an der Reihe sind.',
      'tax-free-too': 'Länger als ein Jahr gehaltene Coins werden steuerfrei verkauft. Ihre Gewinne werden gezeigt, gehören aber nicht zum steuerpflichtigen Ergebnis.',
      'rewards-added': 'Belohnungen sind eine andere Einkunftsart mit eigener Freigrenze. Hier stehen sie neben den Verkäufen, nicht in deren Ergebnis.',
      'wallet-left-out': `Hier ist „${p.wallet}“ enthalten. Das ist keine Frage der Regeln: Ihre Transaktionen gehören in beide Berechnungen oder in keine.`,
    } satisfies Record<WayId, string>)[p.way],
  'compare.advice': (p) =>
    ({
      'transfers-sold': 'Ging eine dieser Übertragungen an jemand anderen? Dann lösen Sie die Verknüpfung in ihren Details.',
      'transfers-new-purchase': 'Kam eine dieser Übertragungen von jemand anderem? Dann lösen Sie die Verknüpfung in ihren Details.',
      'queue-per-wallet': 'Eine Reihe je Wallet lässt sich in den Einstellungen wählen.',
      'fee-coins-not-sold': 'Die andere Auffassung lässt sich in den Einstellungen wählen.',
      'swap-fee-in-cost': 'Die andere Auffassung lässt sich in den Einstellungen wählen.',
      'swap-fee-in-sale': 'Die andere Auffassung lässt sich in den Einstellungen wählen.',
      'wallet-left-out': 'Prüfen Sie, ob ihre Transaktionen in Ihrer Tabelle stehen.',
    } satisfies Record<AdvisedWay, string>)[p.way],

  /* Bestandsabgleich ------------------------------------------------------------- */
  'balance.stated': (p, f) =>
    p.closed
      ? `Sie haben „${p.wallet}“ als geschlossen markiert: Am ${f.date(p.date)} war kein ${p.stated.asset} vorhanden. Berechnet: ${f.amount(p.calculated)}.`
      : `Am ${f.date(p.date)} hielt „${p.wallet}“ laut Ihrer Angabe ${f.amount(p.stated)}. Berechnet: ${f.amount(p.calculated)}.`,
  'balance.match': (p, f) => `Die Bestände stimmen überein (innerhalb von ±${f.amount(p.tolerance)}, der Genauigkeit der Eingabe).`,
  'balance.more': (p, f) => `Der tatsächliche Bestand ist um ${f.amount(p.difference)} höher: Vermutlich fehlen Käufe, Einzahlungen oder Belohnungen in den Daten.`,
  'balance.less': (p, f) => `Der tatsächliche Bestand ist um ${f.amount(p.difference)} niedriger: Vermutlich fehlen Verkäufe, Auszahlungen oder Gebühren in den Daten.`,
  'balance.fromFile': (p, f) => `Am ${f.date(p.date)} hielt „${p.wallet}“ ${p.blockchain ? `laut Blockchain (Abfrage „${p.file}“)` : `laut Datei „${p.file}“`} ${f.amount(p.stated)}. Berechnet: ${f.amount(p.calculated)}.`,
  'balance.fileMatch': (p, f) => `Die Bestände stimmen überein (innerhalb von ±${f.amount(p.tolerance)}): Bis dahin fehlt nichts und nichts zählt doppelt.`,
  'balance.fileMore': (p, f) => `${p.blockchain ? 'Laut Blockchain' : 'Laut Börse'} sind es ${f.amount(p.difference)} mehr: In den Daten fehlen Käufe, Einzahlungen oder Belohnungen, oder ein Verkauf oder eine Auszahlung zählt doppelt.`,
  'balance.fileLess': (p, f) => `${p.blockchain ? 'Laut Blockchain' : 'Laut Börse'} sind es ${f.amount(p.difference)} weniger: In den Daten fehlen Verkäufe, Auszahlungen oder Gebühren, oder ein Kauf oder eine Einzahlung zählt doppelt.`,
  'balance.since': (p, f) => `Die Abweichung beginnt um den ${f.date(p.date)}.`,
  'impact.balanceMore': (p, f) =>
    `Fehlende Zugänge${p.value === null ? '' : ` im Wert von etwa ${f.eur(p.value)}`}: Als Belohnungen sind es Einkünfte; als Käufe oder eigene Coins von anderswo ändern sie den Gewinn späterer Verkäufe.`,
  'impact.balanceLess': (p, f) =>
    `Fehlende Abgänge${p.value === null ? '' : ` im Wert von etwa ${f.eur(p.value)}`}: Ein Verkauf von bis zu einem Jahr gehaltenen Coins ist steuerpflichtig, und auch in Coins bezahlte Gebühren gelten als verkauft; eine Übertragung an eine eigene Wallet ändert keine Steuer.`,

  /* Freigrenzen & Bericht -------------------------------------------------------- */
  'threshold.below': (p, f) =>
    `${f.eur(p.amount)} liegt unter der Freigrenze von ${f.eur(p.limit)} → vollständig steuerfrei (sofern keine weiteren Einkünfte dieser Art).`,
  'threshold.above': (p, f) =>
    `${f.eur(p.amount)} erreicht die Freigrenze von ${f.eur(p.limit)} → der gesamte Betrag ist steuerpflichtig (Freigrenze, kein Freibetrag).`,
  'threshold.loss': (p, f) => `Ergebnis ${f.eur(p.amount)}: kein steuerpflichtiger Gewinn; die Freigrenze von ${f.eur(p.limit)} ist ohne Bedeutung.`,
  'threshold.servicesLoss': (p, f) =>
    `Die Werbungskosten übersteigen die Einnahmen um ${f.eur(p.loss)}: Nichts ist steuerpflichtig. Dieser Verlust mindert keine anderen Einkünfte, sondern nur Einkünfte aus Leistungen des Vorjahres oder späterer Jahre (§ 22 Nr. 3 Satz 3, 4 EStG); der Übertrag wird hier nicht berechnet.`,
  'threshold.none': (p, f) => `Keine Einkünfte dieser Art (${f.eur(p.amount)}); Freigrenze ${f.eur(p.limit)}.`,
  'report.income.lossOfOtherYear': (p, f) =>
    `Nicht berechnet: In einem anderen Jahr waren die Werbungskosten solcher Einkünfte höher als die Einnahmen. Dieser Verlust kann die hier steuerpflichtigen ${f.eur(p.taxable)} um bis zu ${f.eur(p.amount)} mindern (§ 22 Nr. 3 Satz 4, § 10d EStG). Erklären Sie den Verlust in seinem Jahr, damit das Finanzamt ihn feststellt und hier abzieht.`,
  'report.payReceived': (p, f) =>
    `${p.count} ${p.count === 1 ? 'Zahlung' : 'Zahlungen'} in Kryptowerten im Jahr ${p.year} erhalten: ${[p.wage !== '0' ? `Arbeitslohn ${f.eur(p.wage)}` : '', p.business !== '0' ? `Betriebseinnahmen ${f.eur(p.business)}` : ''].filter(Boolean).join(', ') || f.eur('0')}.`,
  'report.payElsewhere': () =>
    'Diese Einkünfte werden an anderer Stelle erklärt – Arbeitslohn in der Anlage N, Betriebseinnahmen in der Gewinnermittlung des Betriebs – und sind in keiner Summe dieser Aufstellung enthalten. Die Werte sind die Anschaffungskosten der Einheiten.',
  'report.sales.count': (p) =>
    `${p.disposals} ${p.disposals === 1 ? 'Veräußerung' : 'Veräußerungen'} im Jahr ${p.year}; davon ${p.taxable} mit Einheiten innerhalb der Haltefrist.`,
  'report.sales.net': (p, f) =>
    `Steuerpflichtiger Teil: Veräußerungspreise ${f.eur(p.proceeds)} − Anschaffungskosten ${f.eur(p.cost)} − Werbungskosten ${f.eur(p.fees)}. Gewinne ${f.eur(p.gains)}, Verluste ${f.eur(p.losses)} → Ergebnis ${f.eur(p.net)}.`,
  'report.sales.taxFree': (p, f) =>
    `Nicht berücksichtigt: ${f.eur(p.gain)} Ergebnis aus Einheiten außerhalb der Haltefrist (Veräußerungspreise ${f.eur(p.proceeds)}).`,
  'report.sales.neverBought': (p, f) =>
    `Ebenfalls nicht berücksichtigt: ${f.eur(p.gain)} Ergebnis aus Airdrop-Einheiten, die innerhalb eines Jahres veräußert wurden (Veräußerungspreise ${f.eur(p.proceeds)}). Sie wurden nie angeschafft; ihre Veräußerung gilt nach der gewählten Einstellung als nicht steuerbar.`,
  'report.sales.lossCarry': (p, f) =>
    `Der Verlust von ${f.eur(p.loss)} ist zu erklären: Er kann mit Gewinnen aus privaten Veräußerungsgeschäften des Vorjahres verrechnet oder vorgetragen werden.`,
  'report.sales.other': (p, f) =>
    `Von Ihnen angegebene weitere private Veräußerungsgeschäfte dieses Jahres (Gold, Fremdwährungen, Grundstücke, …): ${f.eur(p.other)}.`,
  'report.sales.total': (p, f) =>
    `Alle privaten Veräußerungsgeschäfte des Jahres werden miteinander verrechnet: Kryptowerte ${f.eur(p.crypto)} + weitere ${f.eur(p.other)} = ${f.eur(p.total)}.`,
  'losses.official': (p, f) =>
    `Verbleibender Verlustvortrag zum 31.12.${p.year} laut Feststellungsbescheid: ${f.eur(p.amount)} (anstelle des berechneten Werts von ${f.eur(p.computed)}).`,
  'losses.noticeDiffers': (p, f) =>
    `Der Feststellungsbescheid nennt zum 31.12.${p.year} einen verbleibenden Verlust von ${f.eur(p.amount)}, berechnet sind ${f.eur(p.computed)}. Ab ${p.year + 1} zählt der Bescheid. Stimmt er, fehlt in den Daten von ${p.year} oder früher etwas, oder es ist dort anders.`,
  'losses.forwardUsed': (p, f) =>
    `Verlustvortrag aus Vorjahren: ${f.eur(p.available)}. Davon werden ${f.eur(p.used)} mit dem steuerpflichtigen Gewinn dieses Jahres von ${f.eur(p.gain)} verrechnet.`,
  'losses.forwardBelowLimit': (p, f) =>
    `Der Verlustvortrag von ${f.eur(p.available)} wird nicht verbraucht: Der Gewinn dieses Jahres liegt unter der Freigrenze und ist bereits steuerfrei.`,
  'losses.forwardKept': (p, f) => `Der Verlustvortrag von ${f.eur(p.available)} bleibt bestehen: In diesem Jahr entstand kein Gewinn.`,
  'losses.carriedBackIn': (p, f) =>
    `${f.eur(p.amount)} des Verlusts aus ${p.fromYear} werden in dieses Jahr zurückgetragen und mindern den steuerpflichtigen Gewinn (das Finanzamt ändert den Bescheid dieses Jahres).`,
  'losses.carriedBackOut': (p, f) =>
    `${f.eur(p.amount)} des Verlusts dieses Jahres von ${f.eur(p.loss)} werden nach ${p.toYear} zurückgetragen und mit dem dortigen steuerpflichtigen Gewinn aus privaten Veräußerungsgeschäften verrechnet.`,
  'losses.partialWaiver': (p) =>
    `Bei Verlusten bis einschließlich 2021 ließ sich der Rücktrag auch auf einen im Antrag genannten Betrag begrenzen, etwa wenn das Einkommen ${p.toYear} ohnehin unter dem Grundfreibetrag lag. Gerechnet wird hier nur mit ganz oder gar nicht; wichtig ist das nur, solange die Bescheide dieser Jahre noch offen sind.`,
  'losses.noCarryBack': (p) =>
    `Kein Verlustrücktrag: ${p.toYear} gab es keinen steuerpflichtigen Gewinn aus privaten Veräußerungsgeschäften (ein Gewinn unter der Freigrenze ist ohnehin steuerfrei).`,
  'losses.noCarryBackNoData': (p) =>
    `Für ${p.toYear} liegen hier keine Daten vor; es wird kein Verlustrücktrag angesetzt. Gab es ${p.toYear} steuerpflichtige Gewinne aus privaten Veräußerungsgeschäften, verrechnet das Finanzamt den Verlust zuerst dort.`,
  'losses.waived': (p) =>
    `Sie verzichten auf den Verlustrücktrag nach ${p.toYear} (§ 10d Abs. 1 Satz 6 EStG): Der gesamte Verlust wird vorgetragen.`,
  'losses.namedByNotice': (p, f) =>
    `${p.name ? `${p.name}: ` : ''}Der Feststellungsbescheid weist von diesem Verlust zum 31.12.${p.year} noch ${f.eur(p.amount)} aus. Dieser Teil wurde also nicht nach ${p.toYear} zurückgetragen: Ein Verlust zählt nur einmal.`,
  'losses.backToSpouse': (p, f) =>
    `${f.eur(p.amount)} des Verlusts dieses Jahres werden nach ${p.toYear} zurückgetragen und mit dem dortigen Gewinn von ${p.spouse} verrechnet.`,
  'losses.remaining': (p, f) =>
    `Verbleibender Verlustvortrag zum 31.12.${p.year}: ${f.eur(p.remaining)}. Das Finanzamt stellt ihn gesondert fest.`,
  'losses.taxable': (p, f) =>
    `Steuerpflichtige Einkünfte aus privaten Veräußerungsgeschäften: ${f.eur(p.before)} − Verlustvortrag ${f.eur(p.used)} − Verlustrücktrag ${f.eur(p.back)}${p.spouse ? ` − Verluste des Ehegatten ${f.eur(p.spouse)}` : ''} = ${f.eur(p.taxable)}.`,
  'losses.estimate': () =>
    'Die Verlustverrechnung ist eine Schätzung aus den Jahren in dieser Auswertung und Ihren Angaben; weitere private Veräußerungsgeschäfte werden nur berücksichtigt, soweit Sie sie angegeben haben. Maßgeblich sind die Feststellungen des Finanzamts.',
  'losses.limit': () =>
    'Für Beträge über 1 Mio. € gelten Beschränkungen des § 10d EStG (Höchstbetrag des Rücktrags, Mindestbesteuerung), die hier nicht berücksichtigt sind.',
  'joint.ownLimit': (p, f) => {
    const what = p.kind === 'sales' ? 'private Veräußerungsgeschäfte' : 'sonstige Leistungen';
    if (p.outcome === 'none') return `${p.name}: keine ${p.kind === 'sales' ? 'privaten Veräußerungsgeschäfte' : 'sonstigen Leistungen'}.`;
    if (p.outcome === 'loss') return `${p.name}: ${what} ${f.eur(p.amount)}, ein Verlust.`;
    return p.outcome === 'below'
      ? `${p.name}: ${what} ${f.eur(p.amount)}, unter der eigenen Freigrenze von ${f.eur(p.limit)} → steuerfrei.`
      : `${p.name}: ${what} ${f.eur(p.amount)}, erreicht die eigene Freigrenze von ${f.eur(p.limit)} → in voller Höhe steuerpflichtig.`;
  },
  'joint.limitNotShared': (p, f) => `Jeder Ehegatte hat eine eigene Freigrenze von ${f.eur(p.limit)}; der nicht genutzte Teil geht nicht auf den anderen über.`,
  'joint.spouseLoss': (p, f) => `Vom Verlust dieses Jahres (${p.spouse}) werden ${f.eur(p.amount)} mit dem Gewinn von ${p.name} verrechnet.`,
  'joint.spouseLossNoUse': (p) => `Der Verlust (${p.spouse}) wird hier nicht verrechnet: Der Gewinn von ${p.name} bleibt unter der Freigrenze steuerfrei und verbraucht keinen Verlust.`,
  'joint.ownForward': (p, f) => `${p.name}: Eigene Verluste aus früheren Jahren werden in Höhe von ${f.eur(p.amount)} verrechnet.`,
  'joint.spouseForward': (p, f) => `Verluste aus früheren Jahren (${p.spouse}) werden in Höhe von ${f.eur(p.amount)} mit dem verbleibenden Gewinn von ${p.name} verrechnet.`,
  'joint.ownBack': (p, f) => `${p.name}: Vom eigenen Verlust des Jahres ${p.fromYear} werden ${f.eur(p.amount)} in dieses Jahr zurückgetragen.`,
  'joint.spouseBack': (p, f) => `Vom Verlust des Jahres ${p.fromYear} (${p.spouse}) werden ${f.eur(p.amount)} in dieses Jahr zurückgetragen und mit dem Gewinn von ${p.name} verrechnet.`,
  'joint.total': (p, f) => `Zusammen steuerpflichtig: ${p.nameA} ${f.eur(p.a)} + ${p.nameB} ${f.eur(p.b)} = ${f.eur(p.total)}.`,
  'joint.remaining': (p, f) => `${p.name}: Verlustvortrag zum 31.12.${p.year} ${f.eur(p.amount)}. Das Finanzamt stellt ihn für jeden Ehegatten getrennt fest.`,
  'joint.restDivided': () =>
    'Beide Ehegatten hatten Verluste, und ein Teil davon bleibt übrig. Diese Berechnung verbraucht in jedem Schritt zuerst die eigenen Verluste, dann die des anderen. Wie sich der Rest auf die beiden verteilt, entscheidet das Finanzamt: Maßgeblich sind die Beträge in seinen Verlustfeststellungsbescheiden.',
  'joint.capitalOwn': (p, f) =>
    p.other === '0' ? `${p.name}: Kapitalerträge ${f.eur(p.total)}.` : `${p.name}: Kapitalerträge ${f.eur(p.crypto)} aus den Daten und ${f.eur(p.other)} laut eigener Angabe = ${f.eur(p.total)}.`,
  'joint.allowance': (p, f) =>
    `Gemeinsamer Sparer-Pauschbetrag von ${f.eur(p.limit)}, je zur Hälfte, der nicht benötigte Teil geht auf den anderen über: abgezogen ${f.eur(p.a)} bei ${p.nameA} und ${f.eur(p.b)} bei ${p.nameB}.`,
  'joint.allowanceElsewhere': (p, f) =>
    `Banken haben einen Teil des gemeinsamen Sparer-Pauschbetrags schon für Erträge genutzt, die hier nicht erfasst sind (${p.nameA}: ${f.eur(p.a)}, ${p.nameB}: ${f.eur(p.b)}): Es bleiben ${f.eur(p.left)}.`,
  'joint.capitalLoss': (p, f) => `Vom Verlust dieses Jahres (${p.spouse}) werden ${f.eur(p.amount)} mit den nach dem Pauschbetrag verbleibenden Kapitalerträgen von ${p.name} verrechnet.`,
  'joint.capitalLossBefore': (p) => `Der Verlust (${p.spouse}) wird nicht mit den Kapitalerträgen des anderen verrechnet: Das Gesetz erlaubt es erst ab ${p.from}.`,
  'joint.capitalForwardOwn': (p, f) =>
    `Verluste aus früheren Jahren (${p.spouse}, ${f.eur(p.amount)}) mindern nach der hier getroffenen Annahme nur eigene spätere Kapitalerträge; das Gesetz nennt den Ausgleich zwischen Ehegatten nur für Verluste des Jahres.`,
  'joint.kapEach': () => 'Jeder Ehegatte gibt eine eigene Anlage KAP ab, mit den Zeilen des eigenen Berichts. Die Verrechnung zwischen beiden nimmt das Finanzamt vor.',
  'joint.kapAllowance': (p, f) =>
    `Hat ${p.spouse} keine Kapitalerträge zu erklären und gibt keine Anlage KAP ab, gehört in Zeile ${p.line} der Anlage KAP von ${p.name}, was Banken vom Pauschbetrag für beide genutzt haben: ${f.eur(p.amount)}.`,
  'joint.notCalculated': (p) =>
    p.code === 'services-loss'
      ? `Nicht berechnet (${p.name}): In einem anderen Jahr waren die Werbungskosten zu Einnahmen aus Leistungen höher als diese Einnahmen. Der Verlust kann die hier steuerpflichtigen Einkünfte dieser Art mindern (§ 22 Nr. 3 Satz 4, § 10d EStG); den Betrag nennt der eigene Bericht.`
      : `Nicht berechnet (${p.name}): Die Kapitalerträge enthalten einen Verlust aus Token, die selbst Aktien sein können. Dann dürfte er nur mit Gewinnen aus Aktien verrechnet werden (§ 20 Abs. 6 Satz 4 EStG), und der steuerpflichtige Betrag wäre höher; welche Token es sind, sagt der eigene Bericht.`,
  'joint.oneForm': (p) =>
    `Eine gemeinsame Anlage SO: Die erste Spalte (Person A) ist ${p.nameA}, die zweite (Person B) ${p.nameB}. Person A ist, wer im Hauptvordruck zuerst eingetragen ist.`,
  'joint.formSum': (p, f) => `Die Zeile hat ein Feld für beide: ${p.nameA} ${f.eur(p.a)} + ${p.nameB} ${f.eur(p.b)} = ${f.eur(p.total)}.`,
  'joint.salesYes': (p, f) =>
    `In Zeile ${p.line} „1 = Ja“ eintragen, in der Spalte jeder Person mit solchen Veräußerungen (${p.names}); in Zeile ${p.description} z. B. „Kryptowerte lt. Anlage“.${p.dates ? ` Zeile ${p.dates.line} nimmt je ein Datum: die früheste Anschaffung beider (${f.date(p.dates.first)}) und die letzte Veräußerung (${f.date(p.dates.last)}).` : ''}`,
  'joint.attribution': (p) => `Zeile ${p.line} ordnet das Ergebnis der Zeile ${p.gainLine} den Personen zu; beide Spalten zusammen ergeben es.`,
  'joint.attributionBoth': (p) =>
    `Zeile ${p.line} ordnet die Ergebnisse der Zeilen ${p.gainLine} und ${p.otherLine} den Personen zu; beide Spalten zusammen ergeben sie.`,
  'joint.noAmountsPerCoin': (p) =>
    `Die Zahlen von ${p.name} wurden übernommen, bevor sie die Beträge je Kryptowert und Handelsplattform enthielten, die dieses Formular verlangt. Bitte neu übernehmen; bis dahin stehen die Veräußerungen von Kryptowerten hier als eine Summe.`,
  'joint.waived': (p) => `${p.name} verzichtet auf den Verlustrücktrag nach ${p.toYear}: in Zeile ${p.line} in der eigenen Spalte „1 = Ja“ eintragen.`,
  'report.income.entered': (p, f) =>
    `Eigene Angaben für dieses Jahr: weitere Einnahmen aus Leistungen ${f.eur(p.other)}, Werbungskosten ${f.eur(p.costs)}.`,
  'report.income.net': (p, f) =>
    `Maßgeblich ist, was nach Abzug der Werbungskosten bleibt: Kryptowerte ${f.eur(p.crypto)} + weitere ${f.eur(p.other)} − Werbungskosten ${f.eur(p.costs)} = ${f.eur(p.net)}.`,
  'report.income.count': (p, f) => `${p.count} Zuflüsse im Jahr ${p.year}, Summe ${f.eur(p.total)}.`,

  /* Kapitalerträge (§ 20) ------------------------------------------------------- */
  'capital.derivatives': (p, f) =>
    `${p.count} ${p.count === 1 ? 'Derivate-Ergebnis' : 'Derivate-Ergebnisse'} im Jahr ${p.year}: Gewinne ${f.eur(p.gains)} − Verluste ${f.eur(p.losses)} − Gebühren ${f.eur(p.fees)} = ${f.eur(p.net)}.`,
  'capital.noWithholding': () =>
    'Annahme: Die Plattform sitzt im Ausland und hat keine deutsche Kapitalertragsteuer einbehalten; die Erträge sind daher in der Steuererklärung (Anlage KAP) anzugeben. Hat eine deutsche Bank oder ein deutscher Broker Steuer einbehalten, gilt stattdessen deren Steuerbescheinigung.',
  'capital.lossCapRepealed': (p) =>
    `Für ${p.year} waren Verluste aus Termingeschäften ursprünglich auf 20.000 € im Jahr und auf die Verrechnung mit Termingeschäftsgewinnen beschränkt. Das Jahressteuergesetz 2024 hat diese Grenze für alle offenen Fälle aufgehoben; sie wird hier nicht angewendet. Ist der Bescheid für ${p.year} bereits bestandskräftig und wurde sie angewendet, gelten die Zahlen des Finanzamts.`,
  'capital.other': (p, f) => `Von Ihnen erfasste weitere Kapitalerträge dieses Jahres (Zinsen, Dividenden, Fonds, Aktien, …): ${f.eur(p.other)}.`,
  'capital.otherLoss': () =>
    'Angenommen wird, dass dieser Verlust mit allen Kapitalerträgen verrechnet werden darf. Für einen Verlust aus Aktien gilt das nicht: Er darf nur mit Gewinnen aus Aktien verrechnet werden (§ 20 Abs. 6 Satz 4 EStG). Steckt ein solcher darin, ist der steuerpflichtige Betrag höher.',
  'capital.total': (p, f) =>
    `Alle Kapitalerträge des Jahres werden miteinander verrechnet: Krypto ${f.eur(p.crypto)} + weitere ${f.eur(p.other)} = ${f.eur(p.total)}.`,
  'capital.noOther': () =>
    'Für dieses Jahr sind keine weiteren Kapitalerträge erfasst. Zinsen, Dividenden sowie Fonds- und Aktiengewinne teilen sich den Sparer-Pauschbetrag und die Verlustverrechnung; diese Schätzung enthält nur, was hier erfasst ist.',
  'capital.allowanceElsewhere': (p, f) =>
    `Banken haben vom Sparer-Pauschbetrag von ${f.eur(p.limit)} schon ${f.eur(p.elsewhere)} für Erträge genutzt, die hier nicht erfasst sind: Davon bleiben ${f.eur(p.left)}.`,
  'capital.allowance': (p, f) =>
    `Sparer-Pauschbetrag von ${f.eur(p.limit)}: ${f.eur(p.used)} davon werden abgezogen, ${f.eur(p.rest)} bleiben. Tatsächliche Werbungskosten sind nicht abziehbar.`,
  'capital.loss': (p, f) =>
    `Verlust aus Kapitalvermögen von ${f.eur(p.loss)}: kein Ausgleich mit anderen Einkunftsarten, kein Rücktrag; er wird vorgetragen und mindert spätere Kapitalerträge. Geben Sie ihn an, damit das Finanzamt ihn feststellt.`,
  'capital.forwardUsed': (p, f) =>
    `Verlustvortrag aus Kapitalvermögen aus Vorjahren: ${f.eur(p.available)}. Davon werden ${f.eur(p.used)} mit den Kapitalerträgen dieses Jahres verrechnet (vor dem Sparer-Pauschbetrag).`,
  'capital.forwardKept': (p, f) => `Der Verlustvortrag aus Kapitalvermögen von ${f.eur(p.available)} bleibt bestehen: In diesem Jahr gibt es keine positiven Kapitalerträge.`,
  'capital.taxable': (p, f) => `Steuerpflichtige Kapitalerträge: ${f.eur(p.taxable)}.`,
  'capital.tax': (p, f) =>
    `Geschätzte Abgeltungsteuer: 25 % von ${f.eur(p.taxable)} zuzüglich 5,5 % Solidaritätszuschlag darauf = ${f.eur(p.tax)} (ohne Kirchensteuer). Ist Ihr persönlicher Steuersatz niedriger, wendet das Finanzamt ihn auf Antrag an (Günstigerprüfung).`,
  'capital.cryptoSales': (p, f) =>
    `${p.count} ${p.count === 1 ? 'Veräußerung' : 'Veräußerungen'} von Neubestand (geplante Reform, Entwurf): Gewinne ${f.eur(p.gains)} − Verluste ${f.eur(p.losses)} = ${f.eur(p.net)} (Veräußerungskosten von ${f.eur(p.fees)} bereits abgezogen).`,
  'capital.securitySales': (p, f) =>
    `${p.count} ${p.count === 1 ? 'Veräußerung' : 'Veräußerungen'} von Aktien und ETFs in Token-Form: Gewinne ${f.eur(p.gains)} − Verluste ${f.eur(p.losses)} = ${f.eur(p.net)} (Veräußerungskosten von ${f.eur(p.fees)} bereits abgezogen).`,
  'capital.shareLosses': (p, f) =>
    `Prüfen Sie, was diese Token sind (${p.assets}): Ihr Verlust von ${f.eur(p.loss)} wird hier mit allen Kapitalerträgen verrechnet. Das gilt für Zertifikate und für Kontrakte auf einen Kurs. Ist ein Token die Aktie selbst, darf ihr Verlust nur mit Gewinnen aus Aktien verrechnet werden (§ 20 Abs. 6 Satz 4 EStG) und gehört nicht in die Zeile für Verluste ohne Aktienveräußerungsverluste. Das ist nicht berechnet: Der steuerpflichtige Betrag wäre höher. Was der Token ist, steht in den Bedingungen des Emittenten.`,
  'capital.shareLossesCarried': (p, f) =>
    `Die verrechneten Verluste aus Vorjahren (${f.eur(p.used)}) enthalten einen Verlust aus Token, die Sie als Wertpapiere zählen. Sind es Aktien selbst, darf er nur mit Gewinnen aus Aktien verrechnet werden (§ 20 Abs. 6 Satz 4 EStG): nicht berechnet, der steuerpflichtige Betrag wäre höher.`,
  'capital.cryptoIncome': (p, f) => `${p.count} ${p.count === 1 ? 'Ertrag' : 'Erträge'} aus Staking oder Lending als Kapitalerträge (geplante Reform, Entwurf): ${f.eur(p.total)}.`,
  'capital.remaining': (p, f) => `Verbleibender Verlustvortrag aus Kapitalvermögen zum 31.12.${p.year}: ${f.eur(p.remaining)}.`,
  'capital.estimate': () =>
    'Die Verlustverrechnung ist aus den hier berechneten Jahren und Ihren Angaben geschätzt. Die verbindlichen Zahlen stellt das Finanzamt fest.',
  'form.provisionalKap': (p) =>
    `Die Anlage KAP ${p.year} ist noch nicht verifiziert; Zeilennummern aus dem Formular ${p.basedOn}. Bitte vor Abgabe prüfen.`,
  'kap.foreignGains': (p, f) =>
    `Summe der Derivate-Ergebnisse, die nach ihren Gebühren Gewinne sind: ${f.eur(p.gains)}. In diesem Formular werden Verluste aus Termingeschäften hier nicht abgezogen, sondern ausschließlich in Zeile ${p.lossLine} erklärt.`,
  'kap.foreignNet': (p, f) =>
    `Gewinne ${f.eur(p.gains)} − Verluste ${f.eur(p.losses)} (jedes Derivate-Ergebnis und jede Veräußerung nach ihren Gebühren) = ${f.eur(p.net)}. Ein negatives Ergebnis mit Minuszeichen eintragen.`,
  'kap.foreignIncomeWhy': () =>
    'Kapitalerträge einer ausländischen Plattform ohne deutschen Steuerabzug gehören in den Abschnitt „Kapitalerträge, die nicht dem inländischen Steuerabzug unterlegen haben“ (ausländische Kapitalerträge).',
  'kap.allowanceLine': (p) =>
    'Diese Zeile fragt, welchen Teil des Sparer-Pauschbetrags Banken bereits für nicht erklärte Kapitalerträge genutzt haben (Freistellungsaufträge), „0“, wenn keinen. Den Rest zieht das Finanzamt ab.' +
    (p.orJoint ? ' Gibt bei Zusammenveranlagung nur einer von Ihnen eine Anlage KAP ab, gehören die Beträge beider hierher.' : ''),
  'kap.allowanceOverOne': (p, f) =>
    `Das ist mehr als der Pauschbetrag einer Person, angesetzt sind deshalb ${f.eur(p.limit)}. Mehr ist nur mit einem gemeinsamen Freistellungsauftrag von Ehegatten möglich, bei Zusammenveranlagung.`,
  'kap.allowanceEach': (p) => `Auch ${p.spouse} hat Kapitalerträge zu erklären: Was dort die Banken genutzt haben, gehört in jene Anlage KAP und nicht hierher.`,
  'kap.allowanceBoth': (p, f) =>
    `Für ${p.spouse} zeigen die Daten keine Kapitalerträge, die zu erklären sind. Gibt in der gemeinsamen Erklärung nur ${p.name} eine Anlage KAP ab, gehört in diese Zeile, was Banken für beide genutzt haben: ${f.eur(p.mine)} (${p.name}) und ${f.eur(p.theirs)} (${p.spouse}), zusammen ${f.eur(p.total)}. Gibt auch ${p.spouse} eine ab, tragen beide jeweils den eigenen Betrag ein.`,
  'kap.allowanceEntered': (p, f) => `Eingetragen sind ${f.eur(p.elsewhere)}.`,
  'kap.allowanceAssumed': () =>
    'Hier ist nichts eingetragen, deshalb gilt 0 als Annahme. Liegt einer Bank ein Freistellungsauftrag vor, nennt ihre Jahressteuerbescheinigung den genutzten Betrag: Tragen Sie ihn ein, sonst ist die geschätzte Steuer zu niedrig.',
  'kap.favourableTest': (p) =>
    `Liegt Ihr persönlicher Steuersatz unter 25 %, beantragen Sie in Zeile ${p.line} die Günstigerprüfung: Das Finanzamt besteuert die Kapitalerträge dann mit dem niedrigeren persönlichen Satz.` +
    (p.allowance ? ` Dafür sind alle Kapitalerträge zu erklären, und Zeile ${p.allowance} bleibt leer.` : ''),
  'kap.derivativeGains': (p) => `Derselbe Betrag wie in Zeile ${p.line}: Er besteht aus Gewinnen aus Termingeschäften.`,
  'kap.derivativeLosses': (p, f) =>
    `Summe der Derivate-Ergebnisse, die nach ihren Gebühren Verluste sind: ${f.eur(p.losses)} – nur hier, nicht in Zeile ${p.line}. Die beim Formular genannte Grenze von 20.000 € gilt nicht mehr (durch das Jahressteuergesetz 2024 für alle offenen Fälle aufgehoben).`,
  'kap.reformDraft': () =>
    'Enthält Krypto-Gewinne und -Erträge, die nur nach der geplanten Reform (Entwurf, kein geltendes Recht) Kapitalerträge wären; Formularzeilen dafür gibt es noch nicht. Sitzt die Plattform in Deutschland, gilt stattdessen die Zeile „Inländische Kapitalerträge“.',
  'kap.containedLosses': (p, f) =>
    `In Zeile ${p.line} enthaltene Verluste: ${f.eur(p.losses)} (Derivate-Ergebnisse und Veräußerungen, die nach ihren Gebühren Verluste sind).`,
  'kap.securityNet': (p, f) => `Dazu die Veräußerungen von Aktien und ETFs in Token-Form, Gewinne und Verluste saldiert: ${f.eur(p.net)}.`,
  'kap.securityLossesUnverified': (p, f) =>
    `Der Betrag enthält ${f.eur(p.losses)} Verluste aus diesen Veräußerungen. Das Formular hat eine Zeile für die in den ausländischen Kapitalerträgen enthaltenen Verluste (2025: Zeile 22); ihre Nummer für ${p.year} ist nicht geprüft – bitte dem Formular entnehmen.`,
  'form.provisional': (p) => `Das Formular ${p.year} ist noch nicht verifiziert; Zeilennummern aus dem Formular ${p.basedOn}. Bitte vor Abgabe prüfen.`,
  'form.incomeTotal': (p, f) => `Summe der Euro-Werte von ${p.count} Zuflüssen: ${f.eur(p.total)}.`,
  'form.servicesYes': (p) => `Zusätzlich in Zeile ${p.line} „1 = Ja“ eintragen.`,
  'form.servicesCosts': (p) =>
    `Werbungskosten zu diesen Einnahmen (Hardware, Strom, Software) gehören in Zeile ${p.costs}, die verbleibenden Einkünfte in Zeile ${p.result}.`,
  'form.servicesCryptoCosts': (p) => `Werbungskosten zu diesen Einnahmen (Hardware, Strom, Software) gehören in Zeile ${p.line}.`,
  'form.servicesCostsShared': (p) =>
    `Für die Werbungskosten aller Leistungen ist ein Betrag angegeben. Er steht hier vollständig; der Teil, der auf weitere Leistungen entfällt, gehört statt in Zeile ${p.line} in Zeile ${p.otherLine}. Das Ergebnis bleibt gleich.`,
  'form.servicesEntered': () =>
    'Eigene Angabe, nicht aus den importierten Daten.',
  'form.servicesSum': () =>
    'Summe der Zeilen darüber.',
  'form.servicesResult': (p) =>
    `Zeile ${p.total} abzüglich der Werbungskosten in Zeile ${p.costs}.`,
  'form.proceeds': (p, f) => `Summe der Veräußerungspreise der steuerpflichtigen Teile von ${p.count} Veräußerungen: ${f.eur(p.value)}.`,
  'form.cost': (p, f) => `Summe der Anschaffungskosten der steuerpflichtigen Teile von ${p.count} Veräußerungen: ${f.eur(p.value)}.`,
  'form.fees': (p, f) => `Summe der Werbungskosten der steuerpflichtigen Teile von ${p.count} Veräußerungen: ${f.eur(p.value)}.`,
  'form.gain': (p, f) => `Ergebnis der steuerpflichtigen Veräußerungen dieses Abschnitts: ${f.eur(p.value)}.`,
  'form.openShort': (p, f) =>
    `In Veräußerungspreis und Anschaffungskosten enthalten: ${p.count === 1 ? 'ein noch nicht eingedeckter Leerverkauf' : `${p.count} noch nicht eingedeckte Leerverkäufe`} über ${f.eur(p.proceeds)}. Als Anschaffungskosten ist vorläufig der Veräußerungspreis angesetzt (Ergebnis 0 €). Nach der Eindeckung ist dieses Jahr neu zu berechnen und zu berichtigen.`,
  'form.salesYes': (p, f) =>
    `In Zeile ${p.line} „1 = Ja“ eintragen; in Zeile ${p.description} z. B. „Kryptowerte lt. Anlage“. Zeile ${p.dates} nimmt je ein Datum: ${p.count === 1 ? `Anschaffung ${f.date(p.firstAcquired)}, Veräußerung ${f.date(p.lastSold)}` : `bei ${p.count} Veräußerungen verlangt das Formular eine gesonderte Aufstellung; daher die früheste Anschaffung (${f.date(p.firstAcquired)}) und die letzte Veräußerung (${f.date(p.lastSold)}) eintragen, die Aufstellung nennt jedes Datum`}.`,
  'form.foreignMoney': (p, f) =>
    `Fremdwährungen sind keine Kryptowerte und haben eigene Zeilen („Andere Wirtschaftsgüter“). In Zeile ${p.description} z. B. „Fremdwährung${p.assets ? ` ${p.assets}` : ''} lt. Anlage“ eintragen. Zeile ${p.dates} nimmt je ein Datum: ${p.count === 1 ? '' : 'die früheste Anschaffung und die letzte Veräußerung, '}${f.date(p.firstAcquired)} und ${f.date(p.lastSold)}.`,
  'form.foreignMoneyDates': (p, f) =>
    `Fremdwährungen sind keine Kryptowerte und haben eigene Zeilen („Andere Wirtschaftsgüter“). In Zeile ${p.description} z. B. „Fremdwährung${p.assets ? ` ${p.assets}` : ''} lt. Anlage“ eintragen, in Zeile ${p.acquired} die ${p.count === 1 ? '' : 'früheste '}Anschaffung (${f.date(p.firstAcquired)}), in Zeile ${p.sold} die ${p.count === 1 ? '' : 'letzte '}Veräußerung (${f.date(p.lastSold)}).`,
  'form.perCoin': (p) =>
    `Das Formular nimmt je Kryptowert und Handelsplattform einen Eintrag: in Zeile ${p.coin} die Bezeichnung des Kryptowerts, in Zeile ${p.platform} die Plattform, dazu jeder Betrag, auch eine 0. Bei Veräußerungen aus einer eigenen Wallet (dezentrale Börse, Bezahlung) sagen weder Formular noch Anleitung, was in Zeile ${p.platform} gehört: den Ort der Veräußerung oder „eigene Wallet“ eintragen.`,
  'form.afterHoldingPeriod': (p, f) =>
    Number(p.value) === 0
      ? 'Von diesem Kryptowert wurde hier nichts nach mehr als einem Jahr veräußert: 0 eintragen.'
      : `Veräußerungspreise der länger als ein Jahr gehaltenen Teile: ${f.eur(p.value)}. Sie sind steuerfrei und ändern die Steuer nicht; das Formular fragt danach, um sie mit den Meldungen der Plattformen abzugleichen.`,
  'form.neverBought': (p, f) =>
    `Nicht in dieser Zeile: ${f.eur(p.value)} aus Airdrop-Einheiten, die innerhalb eines Jahres veräußert wurden. Ihre Veräußerung gilt nach der gewählten Einstellung als nicht steuerbar, das Formular fragt hier aber nur nach länger als ein Jahr gehaltenen Einheiten.`,
  'form.onlyTaxFree': (p, f) =>
    `Nicht im Formular: ${f.eur(p.value)} aus Kryptowerten, die auf ihrer Plattform nur nach mehr als einem Jahr veräußert wurden. Zeile ${p.line} verlangt das Formular nur bei Eintragungen in den Zeilen ${p.from} bis ${p.to}. Diese Veräußerungen stehen in der Einzelaufstellung.`,
  'form.noGainLine': (p, f) =>
    `Für das Ergebnis der Veräußerungen von Kryptowerten hat das Formular keine Zeile: Das Finanzamt errechnet es aus den Einträgen. Nach dieser Berechnung beträgt es ${f.eur(p.value)}, vor der Rundung auf volle Euro.`,
  'form.otherSales': (p, f) =>
    `In Zeile ${p.line} enthalten: ${p.name === undefined ? 'die eigene Angabe' : `die eigene Angabe von ${p.name}`} zu weiteren privaten Veräußerungen, ${f.eur(p.value)}.`,
  'form.otherSalesLines': (p) =>
    `Angegeben ist nur das Ergebnis dieser Veräußerungen. Art, Zeitpunkte, Veräußerungspreis, Anschaffungskosten und Werbungskosten gehören nach den eigenen Unterlagen in die Zeilen ${p.from} bis ${p.to}: Preis abzüglich Anschaffungs- und Werbungskosten muss dieses Ergebnis ergeben.${p.withMoney ? ' Die Beträge zu denen der Fremdwährungen in denselben Zeilen hinzurechnen.' : ''}`,
  'form.otherSalesLand': () =>
    'Annahme: Es handelt sich um andere Wirtschaftsgüter wie Gold oder Schmuck. Ein Haus, eine Wohnung oder ein Grundstück gehört stattdessen in den Abschnitt „Grundstücke und grundstücksgleiche Rechte“ des Formulars; das Ergebnis steht dann nicht in diesen Zeilen.',
  'form.wholeEuros': () =>
    'Das Formular nimmt volle Euro. Die einzutragenden Beträge sind, wie die Anleitung es verlangt, zu Ihren Gunsten gerundet: Einnahmen ab-, Kosten und Verluste aufgerundet; ein Gewinn oder Verlust ist die Differenz der gerundeten Beträge.',
  'form.separateList': () => 'Die Einzelaufstellung beifügen (das Formular verlangt eine gesonderte Erläuterung der Gewinnermittlung).',
  'form.allocation': (p) => `Gleicher Betrag wie Zeile ${p.gainLine}, Ihnen zugerechnet.`,
  'form.allocationBoth': (p) =>
    `Zeile ${p.gainLine} zuzüglich Zeile ${p.otherLine}, Ihnen zugerechnet.`,
  'form.lossCarryBackOption': (p) =>
    `Der Verlust wird automatisch nach ${p.toYear} zurückgetragen. Soll darauf (insgesamt) verzichtet werden, in Zeile ${p.line} „1 = Ja“ eintragen.`,
  'form.lossCarryBackWaived': (p) =>
    `Verzicht auf den Verlustrücktrag: in Zeile ${p.line} „1 = Ja“ eintragen („… von einem Verlustrücktrag … in das Jahr ${p.toYear} abzusehen“).`,

  /* Planer: Freigrenze ----------------------------------------------------------- */
  'planner.netSoFar': (p, f) =>
    `Private Veräußerungsgeschäfte ${p.year} bisher: Kryptowerte ${f.eur(p.crypto)}` +
    (Number(p.other) !== 0 ? ` + sonstige ${f.eur(p.other)} = ${f.eur(p.total)}.` : ' (Gewinne abzüglich Verluste aus Einheiten, die höchstens ein Jahr gehalten wurden).'),
  'planner.below': (p, f) =>
    `${f.eur(p.amount)} liegt unter der Freigrenze von ${f.eur(p.limit)} → das Jahr ist bisher steuerfrei. Weitere Nettogewinne müssen unter ${f.eur(p.headroom)} bleiben, damit es so bleibt.`,
  'planner.noGain': (p, f) =>
    `Bisher kein steuerpflichtiger Gewinn (${f.eur(p.amount)}). Verluste des Jahres werden zuerst verrechnet: weitere Nettogewinne unter ${f.eur(p.headroom)} lassen das Jahr steuerfrei.`,
  'planner.reached': (p, f) =>
    `${f.eur(p.amount)} erreicht die Freigrenze von ${f.eur(p.limit)} → der gesamte Betrag ist steuerpflichtig. Steuerfrei würde das Jahr erst wieder, wenn das Ergebnis um mehr als ${f.eur(p.excess)} sinkt (z. B. durch Verkauf höchstens ein Jahr gehaltener Coins mit Verlust).`,
  'planner.lossesSetOff': (p, f) =>
    `Dagegen werden Verluste anderer Jahre${p.spouse ? ' und des Ehepartners' : ''} verrechnet: Nach ${f.eur(p.used)} Verlusten sind ${f.eur(p.taxable)} zu versteuern. Verlustvortrag am Ende des Jahres: ${f.eur(p.left)}.`,
  'planner.cliff': (p, f) =>
    `Die ${f.eur(p.limit)} sind eine Freigrenze, kein Freibetrag: Erreicht der Nettogewinn sie, ist der gesamte Gewinn steuerpflichtig – nicht nur der übersteigende Teil. Ein Euro zu viel kann die Steuer auf den vollen Betrag kosten.`,
  'planner.longTermIgnored': () => 'Gewinne aus Coins, die länger als ein Jahr gehalten wurden, sind steuerfrei und zählen nicht zur Freigrenze.',
  'planner.carryForwardAfter': () =>
    'Ein Verlustvortrag aus früheren Jahren schafft keinen Spielraum unter der Freigrenze: Er wird nur mit einem Gewinn verrechnet, der nach der Freigrenzenprüfung steuerpflichtig ist.',
  'planner.otherSales': () =>
    'Andere private Veräußerungsgeschäfte des Jahres (Gold, Fremdwährung, Immobilien, …) zählen zur selben Freigrenze – für dieses Jahr sind keine erfasst.',
  'planner.crossesLimit': (p, f) =>
    `Dieser Verkauf hebt das Jahresergebnis von ${f.eur(p.before)} auf ${f.eur(p.after)} – damit ist die Freigrenze von ${f.eur(p.limit)} erreicht und die gesamten ${f.eur(p.after)} werden steuerpflichtig, nicht nur der übersteigende Teil.`,
  'planner.dropsBelowLimit': (p, f) =>
    `Dieser Verkauf senkt das Jahresergebnis von ${f.eur(p.before)} auf ${f.eur(p.after)} – unter die Freigrenze von ${f.eur(p.limit)}, das Jahr wird steuerfrei.`,
  'planner.staysBelow': (p, f) =>
    `Das Jahresergebnis bleibt unter der Freigrenze von ${f.eur(p.limit)} (${f.eur(p.after)}) → weiterhin steuerfrei; weitere Nettogewinne müssen unter ${f.eur(p.headroom)} bleiben.`,
  'planner.staysAbove': (p, f) =>
    `Das Jahresergebnis lag bereits auf oder über der Freigrenze von ${f.eur(p.limit)} (${f.eur(p.before)}); mit diesem Verkauf beträgt es ${f.eur(p.after)} und ist voll steuerpflichtig.`,

  /* Verkaufssimulation ------------------------------------------------------------ */
  'simulation.hypothetical': (p, f) =>
    `Simulation: Verkauf von ${f.amount(p.amount)} am ${f.date(p.date)} zu je ${f.price(p.unitPrice)} = ${f.eur(p.proceeds)}${p.fee === null ? '' : `, abzüglich ${f.eur(p.fee)} Gebühr`}. Es wird nichts gespeichert; Ihre Daten bleiben unverändert.`,
  'simulation.priceMarket': (p) =>
    `Kurs: ${p.pair}, ${PRICE_METHODS_DE[p.method] ?? p.method}, ${p.provider} (${priceMoment(p.at)}) – der letzte bekannte Kurs; der Kurs am Verkaufstag wird abweichen.`,
  'simulation.priceEntered': () => 'Kurs von Ihnen eingegeben.',
  'simulation.broughtBack': (p, f) =>
    `${f.amount(p.amount)} liegen in „${p.place}“. Vor dem Verkauf müssen sie nach „${p.wallet}“ zurückkommen; Anschaffungsdatum und Anschaffungskosten bleiben. „${p.wallet}“ verkauft dann seine ältesten Einheiten zuerst.`,
  'simulation.wallet': (p) => `Verkauf aus „${p.wallet}“.`,
  'simulation.walletsAuto': (p) => `Keine Wallet gewählt: Verkauf aus ${p.wallets} – größter Bestand zuerst.`,
  'simulation.pooled': () => 'Gemeinsamer Bestand aller Wallets (Einstellung): Die ältesten Einheiten aller Wallets werden zuerst verkauft, egal aus welcher Wallet.',
  'simulation.year': (p, f) =>
    `Ergebnis privater Veräußerungsgeschäfte ${p.year}: ${f.eur(p.before)} ohne diesen Verkauf, ${f.eur(p.after)} mit ihm.`,
  'simulation.lossesSetOff': (p, f) =>
    `Verrechnete Verluste mindern den Gewinn des Jahres um ${f.eur(p.used)}: Zu versteuern sind ${f.eur(p.taxable)}.`,
  'simulation.carryForward': (p, f) =>
    `Verlustvortrag am Ende von ${p.year}: ${f.eur(p.before)} ohne diesen Verkauf, ${f.eur(p.after)} mit ihm.`,
  'simulation.waitUntil': (p, f) =>
    `${f.eur(p.taxableGain)} des Gewinns stammen aus Coins, die höchstens ein Jahr gehalten wurden. Ein Verkauf ab dem ${f.date(p.date)} wäre vollständig steuerfrei (wenn sich sonst nichts ändert).`,
  'simulation.lossExpires': (p, f) =>
    `Der Verlust von ${f.eur(p.loss)} aus Coins, die höchstens ein Jahr gehalten wurden, zählt und mindert das steuerpflichtige Ergebnis des Jahres. Ab dem ${f.date(p.date)} wäre derselbe Verkauf steuerfrei – und der Verlust zählte nicht mehr.`,
  'simulation.capital': (p, f) =>
    `${f.eur(p.gain)} des Gewinns entfallen auf Neubestand (geplante Reform): Kapitalerträge, bei jeder Veräußerung steuerpflichtig. Steuerpflichtige Kapitalerträge des Jahres: ${f.eur(p.taxableBefore)} → ${f.eur(p.taxableAfter)}; geschätzte Abgeltungsteuer ${f.eur(p.taxBefore)} → ${f.eur(p.taxAfter)}.`,
  'simulation.otherYear': (p, f) =>
    `Steuerpflichtige Einkünfte aus privaten Veräußerungsgeschäften ${p.year} ändern sich von ${f.eur(p.before)} auf ${f.eur(p.after)} (Verlustrücktrag oder -vortrag).`,
  'simulation.disclaimer': () =>
    'Schätzung auf Basis Ihrer heutigen Daten: tatsächlicher Kurs, Gebühren und spätere Transaktionen ändern das Ergebnis. Die Einkommensteuer selbst wird nicht berechnet – ein steuerpflichtiger Gewinn wird mit Ihrem persönlichen Steuersatz besteuert.',
  'simulation.invalidAmount': () => 'Bitte eine Menge größer als 0 eingeben.',
  'simulation.invalidPrice': () => 'Bitte einen Kurs von 0 € oder mehr eingeben.',
  'simulation.invalidFee': () => 'Bitte eine Gebühr von 0 € oder mehr eingeben.',
  'simulation.insufficient': (p, f) =>
    `Sie möchten ${f.amount(p.requested)} verkaufen, laut Ihren Daten ${p.wallet ? `hält „${p.wallet}“` : 'halten Ihre Wallets'} aber nur ${f.amount(p.available)}.`,
  'simulation.beforeLast': (p, f) =>
    `Bitte einen Tag ab Ihrer letzten Transaktion (${f.date(p.date)}) wählen: Ein früherer Verkauf würde die Anschaffungen der späteren Verkäufe verändern.`,
  /* Verluste realisieren --------------------------------------------------------- */
  'amounts.taxFree': (p, f) =>
    `Ein Verkauf nimmt zuerst die ältesten Coins ${p.pooled ? 'aller Wallets' : 'der Wallet'}. ` +
    (Number(p.amount.amount) === 0
      ? `Am ${f.date(p.date)} sind die ersten davon noch nicht länger als ein Jahr gehalten: Ein Gewinn zählt ab dem ersten Coin.`
      : `Am ${f.date(p.date)} sind ${p.all ? 'alle' : 'die ersten'} ${f.amount(p.amount)} länger als ein Jahr gehalten: Der Gewinn darauf ist steuerfrei.`),
  'amounts.taxFreeIn': (p, f) =>
    `Ohne gewählte Wallet wird zuerst der größte Bestand verkauft. Allein aus „${p.wallet}“ ließen sich ${f.amount(p.amount)} verkaufen, bevor ein Gewinn zählt.`,
  'amounts.borrowed': (p, f) =>
    `Ein Verkauf nimmt zuerst die ältesten Coins ${p.pooled ? 'aller Wallets' : 'der Wallet'}. Auch geliehene Coins stehen in dieser Reihenfolge, hier ${f.amount(p.amount)} ${Number(p.after.amount) === 0 ? 'ganz am Anfang' : `nach den ersten ${f.amount(p.after)}`}. ` +
    'Was ihr Verkauf bringt, steht erst fest und zählt erst, wenn sie zurückgegeben sind, egal wie lange die Leihe her ist. Deshalb wird keine Menge genannt, die auf sie zugreift.',
  'amounts.belowLimit': (p, f) =>
    `Das Jahr steht bei ${f.eur(p.before)}. Damit es unter der Freigrenze von ${f.eur(p.limit)} bleibt, können höchstens ${f.amount(p.amount)} verkauft werden${p.margin === null ? '' : `, auch bei einem bis zu ${shareOf(p.margin, f)} höheren Kurs`}. Eine Gebühr senkt den Gewinn, mit ihr gilt das erst recht.`,
  'amounts.reached': (p, f) =>
    `Das Jahr hat die Freigrenze von ${f.eur(p.limit)} erreicht (${f.eur(p.amount)}): Jeder weitere Gewinn auf Coins, die höchstens ein Jahr gehalten wurden, wird versteuert.`,
  'harvest.none': (p, f) =>
    `Zu den Kursen vom ${f.date(p.date)} ist kein Coin, der höchstens ein Jahr gehalten wird, weniger wert als er gekostet hat: Es gibt keinen Verlust, der zählen würde.`,
  'harvest.available': (p, f) =>
    `Ein Verkauf zu den Kursen vom ${f.date(p.date)} könnte Verluste von bis zu ${f.eur(p.loss)} realisieren, die zählen – aus ${p.count} ${p.count === 1 ? 'Verkauf' : 'Verkäufen'} (Wallet und Coin).`,
  'harvest.behindGains': (p, f) =>
    `Zu den Kursen vom ${f.date(p.date)} gibt es Anschaffungen mit einem Verlust, der sich nicht allein realisieren lässt: ${p.assets}. Ein Verkauf nimmt zuerst die älteren Anschaffungen derselben Wallet, und deren Gewinn ist größer.`,
  'harvest.holdingPeriod': () =>
    'Nur Verluste aus Coins, die höchstens ein Jahr gehalten werden, zählen. Ein Verlust aus länger gehaltenen Coins ist ebenso steuerfrei, wie es ein Gewinn wäre – ihr Verkauf hilft nicht.',
  'harvest.fifo': (p) =>
    `Ein Verkauf kann seine Coins nicht auswählen: Er nimmt zuerst die ältesten Coins ${p.pooled ? 'aller Wallets (walletübergreifendes FIFO)' : 'der Wallet'}. Jeder Vorschlag verkauft daher alles bis zur letzten Anschaffung, deren Verlust sich noch lohnt – ältere Coins davor eingeschlossen.`,
  'harvest.sellsTaxFree': () =>
    'Einige Vorschläge verkaufen zuerst ältere, schon steuerfreie Coins. Zurückgekauft erhalten sie ein neues Anschaffungsdatum: Ein späterer Gewinn darauf wäre wieder ein Jahr lang steuerpflichtig.',
  'harvest.sellsBorrowed': () =>
    'Einige Vorschläge verkaufen zuerst geliehene Coins. Was das bringt, steht erst fest und zählt erst, wenn sie zurückgegeben sind: In diesem Jahr kann es ein Gewinn oder ein Verlust sein.',
  'harvest.target': (p, f) =>
    `Der Nettogewinn von ${f.eur(p.amount)} erreicht die Freigrenze von ${f.eur(p.limit)}, daher ist er vollständig steuerpflichtig. Ein realisierter Verlust von mehr als ${f.eur(p.target)} bringt das Jahr unter die Freigrenze – dann ist der gesamte Nettogewinn steuerfrei, nicht nur ${f.eur(p.target)} davon.`,
  'harvest.targetSales': (p, f) =>
    `Der kleinste Verkauf dafür realisiert einen Verlust von ${f.eur(p.loss)}: Das Nettoergebnis sinkt auf ${f.eur(p.after)}, unter die Freigrenze von ${f.eur(p.limit)}.`,
  'harvest.margin': (p, f) =>
    `Die Menge lässt Spielraum beim Kurs: Sie reicht auch dann, wenn die Coins beim Verkauf bis zu ${shareOf(p.margin, f)} teurer sind.`,
  'harvest.notEnough': (p, f) =>
    `Alle Verluste zusammen (${f.eur(p.loss)}) senken den Nettogewinn von ${f.eur(p.amount)} auf ${f.eur(p.after)} – die Freigrenze von ${f.eur(p.limit)} ist weiterhin erreicht${p.taxable === p.taxableAfter ? '.' : `: Zu versteuern sind ${f.eur(p.taxableAfter)} statt ${f.eur(p.taxable)}.`}`,
  'harvest.lossesCover': (p, f) =>
    `Verrechnete Verluste mindern den Gewinn bereits um ${f.eur(p.used)}: Zu versteuern sind ${f.eur(p.taxable)}. Nur bis zu diesem Betrag spart ein jetzt realisierter Verlust in diesem Jahr Steuern; darüber hinaus bleibt mehr vom Verlustvortrag für spätere Jahre.`,
  'harvest.below': (p, f) =>
    `Das Jahr ist bisher steuerfrei (${f.eur(p.amount)} liegt unter ${f.eur(p.limit)}). Ein Verlust bis ${f.eur(p.amount)} ändert in diesem Jahr nichts, außer mehr Spielraum für weitere Gewinne zu schaffen; erst ein darüber hinausgehender Verlust wird ein Verlust des Jahres.`,
  'harvest.noGain': (p, f) =>
    `Bisher kein Nettogewinn (${f.eur(p.amount)}): Jeder zählende realisierte Verlust vergrößert den Verlust des Jahres.`,
  'harvest.lossYear': (p) =>
    `Ein Verlust des Jahres wird zuerst in das Jahr ${p.year - 1} zurückgetragen (gegen dessen steuerpflichtigen Gewinn aus privaten Veräußerungsgeschäften), der Rest in spätere Jahre vorgetragen. Der Verkaufssimulator zeigt die Wirkung auf jedes Jahr.`,
  'harvest.deadline': (p) =>
    `Um für ${p.year} zu zählen, muss der Verkauf bis zum 31.12.${p.year} stattfinden und bevor die Coins ein volles Jahr gehalten wurden – jeder Vorschlag nennt seinen letzten Tag.`,
  'harvest.rebuy': () =>
    'Die Coins sofort zurückkaufen: Das deutsche Recht kennt keine Wash-Sale-Regel, und der BFH hat im Verkauf von Aktien mit Verlust und dem Rückkauf derselben am selben Tag zu einem anderen Kurs keinen Gestaltungsmissbrauch (§ 42 AO) gesehen. Für Kryptowerte gibt es noch kein Urteil. Zurückgekaufte Coins beginnen eine neue Haltefrist.',
  'harvest.unpriced': (p) => `Kein Kurs für ${p.assets} – nicht betrachtet.`,
  'harvest.capital': () => 'Neubestand nach der geplanten Reform ist nicht Teil dieses Plans: Seine Gewinne und Verluste sind Kapitalerträge.',
  'harvest.prices': (p, f) =>
    `Werte zu den letzten bekannten Kursen vom ${f.date(p.date)}; der tatsächliche Verkaufskurs, Gebühren und Spreads verändern das Ergebnis. Es wird nichts verkauft – die Vorschläge zeigen nur, was ein Verkauf bewirken würde.`,
  /* Mittelherkunft --------------------------------------------------------------- */
  'funds.target': (p, f) =>
    `Am ${f.date(p.date)} verließen ${f.amount(p.amount)} „${p.wallet}“${p.to ? ` in Richtung der eigenen Wallet „${p.to}“` : ''}${p.value === null ? '' : ` (Wert ${f.eur(p.value)})`}.`,
  'funds.planned': (p, f) =>
    `Geplant: ${f.amount(p.amount)} sollen am ${f.date(p.date)} „${p.wallet}“ verlassen${p.value === null ? '' : ` (Wert ${f.eur(p.value)})`}. Verwendet werden die Coins und Euro, die nach der letzten Transaktion noch vorhanden sind.`,
  'funds.valueAtCost': (p) => `Kein Marktkurs für ${p.asset} zu diesem Zeitpunkt: Der Abgang wird mit den Anschaffungskosten seiner Coins bewertet.`,
  'funds.noValue': (p) => `Kein Marktkurs für ${p.asset} zu diesem Zeitpunkt und keine bekannten Anschaffungskosten: Der Wert des Abgangs ist unbekannt.`,
  'funds.method': () =>
    'Coins werden mit denselben Lots wie in der Steuerberechnung verfolgt (First in, first out je Wallet, über jede Übertragung zwischen eigenen Wallets); Euro und andere Währungen je Konto in der Reihenfolge ihres Eingangs. Wird nur ein Teil dessen verfolgt, was eine Transaktion eingebracht hat, entspricht er demselben Anteil dessen, was dafür hingegeben wurde – dessen erstem Teil, Gebühren eingeschlossen.',
  'funds.pooled': () => 'Gemeinsamer Bestand über alle Wallets (Einstellung): Coins werden walletübergreifend zugeordnet, Übertragungen zwischen eigenen Wallets erscheinen daher nicht im Weg.',
  'funds.missing': (p, f) =>
    `${f.amount(p.amount)} verließen „${p.wallet}“ am ${f.date(p.date)}, ohne laut den Daten dort eingegangen zu sein: Ihre Herkunft ist unbekannt (fehlende Historie).`,
  'funds.paidOutside': (p, f) =>
    `${f.amount(p.amount)} wurden für einen Kauf in „${p.wallet}“ am ${f.date(p.date)} per Banküberweisung an den Verkäufer bezahlt: Ein Marktplatz führt kein Geld, sie kamen direkt vom Bankkonto des Käufers.`,
  'funds.ownMoney': (p, f) =>
    `${f.amount(p.amount)} wurden am ${f.date(p.date)} in „${p.wallet}“ mit Geld von außerhalb der erfassten Konten bezahlt (Bargeld oder Bankkonto), nach eigener Angabe des Inhabers.`,
  'funds.cryptoDeposit': (p, f) =>
    `${f.amount(p.amount)} gingen am ${f.date(p.date)} in „${p.wallet}“ von einer Adresse ein, die nicht in den Daten ist${p.value === null ? '' : `, angesetzt mit ${f.eur(p.value)} (Marktwert beim Eingang)`}.`,
  'funds.free': (p, f) =>
    `${f.amount(p.amount)} gingen am ${f.date(p.date)} unentgeltlich in „${p.wallet}“ ein (${{ gift: 'Schenkung', airdrop: 'Airdrop', 'hard-fork': 'Hard Fork' }[p.kind]})${p.value === null ? ': An diesem Tag gab es keinen Marktkurs, ihr Wert ist daher unbekannt' : `, angesetzt mit ${f.eur(p.value)} (Marktwert an diesem Tag)`}. In der Steuerberechnung behalten sie ihre Anschaffungskosten von 0 €.`,
  'advice.fundsMissing': () => 'Importieren Sie die fehlenden Transaktionen oder die fehlende Wallet, um die Lücke zu schließen.',
  'advice.fundsCryptoDeposit': () => 'Kamen sie aus einer eigenen Wallet, importieren Sie diese, um die vorherige Herkunft des Geldes zu zeigen.',
  'funds.truncated': () => 'Die Rückverfolgung wurde abgebrochen: Sie zerfällt in zu viele Teile. Die gezeigte Herkunft deckt nur einen Teil des Abgangs ab.',
  'funds.unpriced': () => 'Einige Beträge haben keinen bekannten Euro-Wert (kein Kurs an diesem Tag). Sie fehlen in den Summen; was unterwegs gewonnen oder verloren wurde, lässt sich daher nicht sagen.',
  'funds.result': (p, f) =>
    p.value === null || p.change === null
      ? `Herkunft insgesamt: ${f.eur(p.origins)}.`
      : `Herkunft ${f.eur(p.origins)} ${p.change.startsWith('-') ? '−' : '+'} Wertänderung unterwegs ${f.eur(p.change.replace(/^-/, ''))} (Trades, Kursänderungen, Gebühren) = Wert des Abgangs ${f.eur(p.value)}.`,
  'funds.unknownTransaction': () => 'Diese Transaktion ist nicht (mehr) in den Daten.',
  'funds.noOutflow': () => 'Zurückverfolgen lassen sich nur Transaktionen, bei denen etwas eine Wallet verlässt.',
  'funds.pooledTransfer': () =>
    'Bei einem gemeinsamen Bestand über alle Wallets (Einstellung) tragen Übertragungen zwischen eigenen Wallets keine Lots; eine Übertragung lässt sich daher nicht zurückverfolgen. Verfolgen Sie stattdessen die Auszahlung oder den Verkauf, oder stellen Sie in den Einstellungen auf Lots je Wallet um.',
  'funds.invalidAmount': () => 'Bitte einen Betrag größer als 0 eingeben.',
  'funds.beforeLast': (p, f) => `Bitte einen Tag ab Ihrer letzten Transaktion (${f.date(p.date)}) wählen.`,
};
