import type { DeRuleId } from './rules.js';

/**
 * German titles and summaries of the rule catalog (used in the tax report).
 * Typed against `DeRuleId`, so every rule must be translated. Legal
 * references are shared with rules.ts.
 */
export const DE_RULE_TEXTS_DE: Record<DeRuleId, { title: string; summary: string }> = {
  'DE.23.DISPOSAL': {
    title: 'Privates Veräußerungsgeschäft (§ 23 EStG)',
    summary:
      'Der Verkauf von Kryptowerten gegen Euro oder Fremdwährung, der Tausch in andere Kryptowerte und die Bezahlung von Waren oder Dienstleistungen sind private Veräußerungsgeschäfte. Ein Gewinn oder Verlust entsteht nur, wenn zwischen Anschaffung und Veräußerung nicht mehr als ein Jahr liegt.',
  },
  'DE.23.SWAP': {
    title: 'Tausch von Kryptowerten',
    summary:
      'Ein Tausch ist eine Veräußerung der hingegebenen und eine Anschaffung der erhaltenen Einheiten. Veräußerungspreis ist der Marktkurs der erhaltenen Einheiten; Anschaffungskosten der neuen Einheiten sind der Marktkurs der hingegebenen Einheiten. Die Haltefrist der neuen Einheiten beginnt am Tauschtag. Wird eine Kryptowährung gegen dieselbe getauscht, liegt kein Tausch vor: Es wird nichts veräußert, ein Unterschied zählt als Gebühr.',
  },
  'DE.23.FIFO_PER_WALLET': {
    title: 'First in – first out, je Wallet',
    summary:
      'Können Einheiten nicht einzeln zugeordnet werden, gelten für die Haltefrist die zuerst angeschafften als zuerst veräußert (FIFO). Für die Anschaffungskosten nennt das BMF die Durchschnittsmethode und lässt aus Vereinfachungsgründen FIFO zu; diese Berechnung wendet für beides FIFO an. Das Verfahren gilt für jede Wallet bzw. jedes Börsenkonto und jeden Kryptowert gesondert (walletbezogene Betrachtung); die für einen Kryptowert in einer Wallet gewählte Methode wird beibehalten, bis alle Einheiten dieser Handelsbezeichnung dort veräußert sind. Die walletbezogene Betrachtung ist die Auffassung des BMF. Das Niedersächsische Finanzgericht hat sie für auf einer Handelsplattform verkaufte Bitcoin bestätigt (25.09.2026): Ältere Bitcoin auf der eigenen Hardware-Wallet machten den Verkauf nicht steuerfrei. Der Kläger hat Revision eingelegt; der Bundesfinanzhof entscheidet unter IX R 17/26, ob alle Wallets gemeinsam zu betrachten sind. Wer bei gemeinsamer Betrachtung weniger Steuer zahlen würde, kann einen Steuerbescheid bis dahin mit einem Einspruch unter Hinweis auf das Verfahren offenhalten – das Einspruchsverfahren ruht dann kraft Gesetzes bis zur Entscheidung.',
  },
  'DE.23.HOLDING_PERIOD': {
    title: 'Haltefrist von einem Jahr',
    summary:
      'Eine Veräußerung ist nur steuerbar, wenn zwischen Anschaffung und Veräußerung nicht mehr als ein Jahr liegt. Der Anschaffungstag wird nicht mitgezählt: Anschaffung am 15.03.2024 → steuerpflichtig bis einschließlich 15.03.2025, steuerfrei ab 16.03.2025. Staking oder Lending verlängert die Frist nicht auf zehn Jahre: Das BMF-Schreiben sagt dies für Currency und Payment Token (Rz. 63). Für Utility Token lässt es die Frage offen; gerechnet wird auch dort mit einem Jahr.',
  },
  'DE.23.GAIN': {
    title: 'Ermittlung des Gewinns',
    summary:
      'Gewinn ist der Unterschied zwischen Veräußerungspreis einerseits und den Anschaffungskosten sowie den Werbungskosten (z. B. Handelsgebühren der Veräußerung) andererseits.',
  },
  'DE.23.YEAR': {
    title: 'Jahr, in dem eine Veräußerung zählt',
    summary:
      'Eine Veräußerung zählt in dem Kalenderjahr, in dem der Veräußerungserlös zufließt; Anschaffungs- und Werbungskosten werden im selben Jahr abgezogen. Meist fließt er am Tag der Veräußerung zu. Bucht eine Plattform Coins aus und zahlt erst im Folgejahr dafür, gehören Gewinn oder Verlust zum Folgejahr, und es gilt dessen Freigrenze. Zugeflossen ist der Erlös, sobald über ihn verfügt werden kann: mit der Gutschrift auf dem Konto oder dem Eingang in der Wallet. Ob die Haltefrist von einem Jahr abgelaufen war, richtet sich weiterhin nach dem Tag der Veräußerung. Der Bundesfinanzhof hat das für private Veräußerungsgeschäfte mit Grundstücken und mit Gesellschaftsanteilen entschieden; das BMF-Schreiben nennt den Fall nicht. Ging die Zahlung ein, bevor die Coins abgingen, zählt das Jahr des Abgangs.',
  },
  'DE.23.FEES': {
    title: 'Transaktionsgebühren',
    summary:
      'Gebühren beim Erwerb sind Anschaffungsnebenkosten, auch die Netzwerkgebühr für den Abruf einer Belohnung oder eines Airdrops; Gebühren bei der Veräußerung sind Werbungskosten. Werbungskosten werden anteilig auf steuerpflichtige und nicht steuerbare Teile einer Veräußerung aufgeteilt.',
  },
  'DE.23.SWAP_FEES': {
    title: 'Gebühr eines Tauschs',
    summary:
      'Der Tausch zweier Kryptowerte ist Veräußerung und Anschaffung zugleich; seine Gebühr kann daher zu beiden gehören. Nach dem BMF-Schreiben sind die im Zusammenhang mit der Veräußerung aufgewendeten Transaktionsgebühren Werbungskosten; so wird gerechnet, gleich in welchem Kryptowert die Gebühr bezahlt wurde. Das Schreiben kennt auch Anschaffungsnebenkosten: Andere Programme rechnen die Gebühr den Anschaffungskosten der erhaltenen Einheiten zu; das ist als Einstellung wählbar.',
  },
  'DE.NETWORK_FEE': {
    title: 'In Kryptowerten bezahlte Gebühren',
    summary:
      'Die Hingabe von Einheiten als Gebühr (z. B. Netzwerkgebühr bei Übertragung zwischen eigenen Wallets) wird als Veräußerung dieser Einheiten zum Marktwert behandelt. Das BMF-Schreiben regelt dies nicht ausdrücklich; die Gegenauffassung (keine Veräußerung) ist als Einstellung wählbar.',
  },
  'DE.23.FREIGRENZE': {
    title: 'Freigrenze für private Veräußerungsgeschäfte',
    summary:
      'Gewinne bleiben steuerfrei, wenn der Gesamtgewinn aus allen privaten Veräußerungsgeschäften im Kalenderjahr weniger als 1.000 € (bis 2023: 600 €) beträgt. Wird die Grenze erreicht, ist der gesamte Gewinn steuerpflichtig. Sie gilt je Person und umfasst auch andere Wirtschaftsgüter (z. B. Gold, Fremdwährungen).',
  },
  'DE.23.LOSSES': {
    title: 'Verluste aus privaten Veräußerungsgeschäften',
    summary:
      'Verluste aus privaten Veräußerungsgeschäften dürfen nur mit Gewinnen aus privaten Veräußerungsgeschäften verrechnet werden – zunächst im selben Jahr (Kryptowerte, Gold, Grundstücke und andere Wirtschaftsgüter zusammen). Verluste sind auch ohne Gewinne zu erklären, damit sie festgestellt werden.',
  },
  'DE.23.LOSS_CARRYOVER': {
    title: 'Verlustrücktrag und Verlustvortrag',
    summary:
      'Ein im Entstehungsjahr nicht ausgeglichener Verlust wird zunächst in das unmittelbar vorangegangene Jahr zurückgetragen und mit dem dortigen steuerpflichtigen Gewinn aus privaten Veräußerungsgeschäften verrechnet; der Rest wird zeitlich unbegrenzt vorgetragen. Die Freigrenze ist vor der Verlustverrechnung zu prüfen: Ein Gewinn unter der Freigrenze ist steuerfrei und verbraucht keine Verluste; ein Gewinn ab der Freigrenze bleibt nach der Verrechnung steuerpflichtig, auch wenn der Rest unter der Freigrenze liegt (BFH IX R 27/04). Auf den Verlustrücktrag kann verzichtet werden: bei Verlusten ab 2022 nur insgesamt, bei früheren auch teilweise, mit der Höhe im Antrag. Der verbleibende Verlustvortrag wird vom Finanzamt für jedes Jahr gesondert festgestellt: der Verlust abzüglich des Rücktrags, zuzüglich des Rests aus den Vorjahren. Ein Verlust, den der Bescheid noch ausweist, wurde also nicht zurückgetragen.',
  },
  'DE.23.LOSS_REALISATION': {
    title: 'Verluste realisieren (Verkauf und Rückkauf)',
    summary:
      'Der Verkauf von höchstens ein Jahr gehaltenen Coins mit Verlust realisiert einen Verlust, der mit Gewinnen aus privaten Veräußerungsgeschäften desselben Jahres verrechnet wird – und das Jahr unter die Freigrenze bringen kann, sodass der gesamte Gewinn steuerfrei wird. Das deutsche Recht kennt keine Wash-Sale-Regel: Ein sofortiger Rückkauf derselben Coins hebt den Verlust nicht auf. Der BFH hat im Verkauf von Aktien mit Verlust und dem Rückkauf derselben am selben Tag zu einem anderen Kurs keinen Gestaltungsmissbrauch (§ 42 AO) gesehen; für Kryptowerte gibt es noch kein Urteil. Die zurückgekauften Coins erhalten ein neues Anschaffungsdatum und eine neue Haltefrist.',
  },
  'DE.22.3.INCOME': {
    title: 'Sonstige Einkünfte aus Leistungen (§ 22 Nr. 3 EStG)',
    summary:
      'Belohnungen aus Staking, Lending, nicht gewerblichem Mining, Masternodes und Bounties sind sonstige Einkünfte, auch wenn sie in Geld ausgezahlt werden. Sie werden mit dem Marktkurs im Zeitpunkt des Zuflusses bewertet. Eine Provision, die die Plattform von der Belohnung einbehält, zählt nicht mit: Einkünfte sind, was davon bleibt.',
  },
  'DE.MINING': {
    title: 'Mining und eigene Nodes: privat oder Gewerbebetrieb',
    summary:
      'Die Blockerstellung (Mining, eigener Validator) und der Betrieb einer Masternode sind eine Dienstleistung für das Netzwerk und keine private Vermögensverwaltung. Auf Wiederholung angelegt und auf Dauer geeignet, einen Gewinn zu erzielen, sind sie ein Gewerbebetrieb (§ 15 EStG), unabhängig von der Höhe: Die Belohnungen sind Betriebseinnahmen, die Coins gehören zum Betriebsvermögen, und ihre Veräußerung ist dort ohne Haltefrist und ohne Freigrenze steuerpflichtig. Nur wenn das fehlt, etwa weil es einmal oder gelegentlich geschah, sind die Belohnungen sonstige Einkünfte (§ 22 Nr. 3) und die Coins Privatvermögen. Aus den Daten geht das nicht hervor: Die Berechnung nimmt das Zweite an, vermerkt es bei jeder Belohnung und jeder Veräußerung solcher Coins und fragt einmal je Jahr. Nicht gemeint sind Coins, die an einen fremden Validator, einen Pool oder das Staking einer Plattform delegiert wurden; das bleibt privat. Nennt die Datei die Belohnungen des eigenen Validators Staking, stellen Sie die Art auf „Belohnung einer Masternode oder eines eigenen Validators“.',
  },
  'DE.22.3.ACCRUAL': {
    title: 'Zeitpunkt des Zuflusses von Staking-Belohnungen',
    summary:
      'Eine Belohnung fließt zu, sobald über sie verfügt werden kann. Aus Vereinfachungsgründen beanstandet das BMF unterjährig nicht, wenn der Zeitpunkt des Claimings (Einbuchung in der Wallet) angesetzt wird; noch nicht geclaimte Belohnungen sind spätestens zum Ende des Kalenderjahres zu berücksichtigen. Ohne eigenes Zutun gutgeschriebene Belohnungen (die meisten Plattformen) fließen mit der Gutschrift zu. Zeigt eine Wallet eine Belohnung erst beim Abzug oder Claim (Sui, NEAR, Tron), wird der bis zu jedem 31. Dezember verdiente Teil an diesem Tag mit seinem damaligen Wert angesetzt – anteilig nach der Zeit und, soweit die Wallet sie zeigt, nach der jeweils gestakten Menge (Annahme: Anwachsen in diesem Verhältnis) – und der Rest beim Claim.',
  },
  'DE.22.3.LENDING': {
    title: 'Einkünfte aus dem Verleihen von Coins (§ 22 Nr. 3 EStG, umstritten)',
    summary:
      'Zinsen für verliehene Coins werden wie Staking-Belohnungen behandelt: sonstige Einkünfte zum Marktwert bei Zufluss, besteuert mit dem persönlichen Steuersatz (Auffassung des BMF, der hier gefolgt wird). Das Finanzgericht Köln hat das für über eine Plattform verliehene Bitcoin bestätigt (10.09.2025): Bitcoin ist kein gesetzliches Zahlungsmittel, das Verleihen begründet also keine Kapitalforderung und führt nicht zu Kapitalerträgen mit dem Abgeltungsteuersatz von 25 %. Der Kläger hat Revision eingelegt; der Bundesfinanzhof entscheidet unter VIII R 22/25. Bis dahin lässt sich ein Steuerbescheid mit einem Einspruch unter Hinweis auf das Verfahren offenhalten – das Einspruchsverfahren ruht dann kraft Gesetzes bis zur Entscheidung.',
  },
  'DE.AWV': {
    title: 'Meldung an die Bundesbank (§ 67 AWV) – keine Steuer',
    summary:
      'Inländer melden Zahlungen und Übertragungen von Kryptowerten mit Eigentümerwechsel an oder von Ausländern der Deutschen Bundesbank, wenn sie mehr als 50.000 € wert sind (bis zum Meldemonat Dezember 2024: 12.500 €). Das ist eine Meldepflicht für die Statistik neben der Steuer; Bußgelder bis 30.000 €. Auf einer Plattform zählt das Gegenüber, ist es nicht bekannt, der Sitz der Plattform; Übertragungen zwischen eigenen Konten und Wallets werden nicht gemeldet. Ob ein Geschäft auf einer Plattform im Ausland zu melden ist, beantworten die Erläuterungen der Bundesbank: Diese Berechnung nennt dort nur große Geschäfte.',
  },
  'DE.22.3.FREIGRENZE': {
    title: 'Freigrenze für sonstige Einkünfte (256 €)',
    summary:
      'Betragen die Einkünfte nach § 22 Nr. 3 EStG im Kalenderjahr insgesamt weniger als 256 €, sind sie steuerfrei; ab 256 € ist der gesamte Betrag steuerpflichtig. Maßgeblich sind die Einnahmen nach Abzug der Werbungskosten (Hardware, Strom, Software), zusammen mit Einkünften dieser Art außerhalb von Kryptowerten. Die Grenze gilt je Person. Werbungskosten über den Einnahmen mindern nur Einkünfte dieser Art des Vorjahres oder späterer Jahre.',
  },
  'DE.22.3.ACQUISITION': {
    title: 'Zugeflossene Einheiten gelten als angeschafft',
    summary:
      'Als Einkünfte zugeflossene Einheiten gelten am Zuflusstag mit dem als Einnahme angesetzten Wert als angeschafft. Mit dem Zufluss beginnt eine neue Haltefrist von einem Jahr.',
  },
  'DE.TRANSFER': {
    title: 'Übertragungen zwischen eigenen Wallets',
    summary:
      'Die Übertragung zwischen eigenen Wallets ist keine Veräußerung, auch von einer Blockchain auf eine andere (Bridge: ETH von Ethereum nach Arbitrum bleibt ETH). Anschaffungszeitpunkt und Anschaffungskosten der übertragenen Einheiten bleiben erhalten. Eine Einzahlung in einer anderen Wallet bis zu zwei Tage nach der Auszahlung gilt als dieselben Coins, wenn fast alle ankamen und nichts anderes dazu passt. Auch Coins, die eine Wallet verlassen und in sie zurückkommen, sind weder veräußert noch angeschafft; solange nichts anderes angegeben ist, gilt etwa dieselbe Menge, die binnen einer Woche zurückkommt, als dieselben Coins.',
  },
  'DE.VALUATION': {
    title: 'Bewertung in Euro und Kursquellen',
    summary:
      'Werte werden im Zeitpunkt der Transaktion in Euro umgerechnet. Enthält ein Handel eine Euro-Seite, wird dieser Betrag verwendet; bei Fremdwährungen der EZB-Referenzkurs; sonst der Marktkurs einer dokumentierten Börse. Für Anschaffungen und Veräußerungen werden dieselbe Quelle und Methode verwendet. Liegen die Marktwerte der beiden Seiten eines Tauschs sehr weit auseinander, ist einer der Kurse wahrscheinlich der eines anderen Coins; bis das geklärt ist, zählt für beide Seiten der Kurs des Coins mit den größeren Märkten.',
  },
  'DE.FOREIGN_CURRENCY': {
    title: 'Fremdwährungen',
    summary:
      'Fremdwährungsguthaben (z. B. USD) sind selbst Wirtschaftsgüter i. S. d. § 23 EStG; ihr Umtausch innerhalb eines Jahres kann zu Währungsgewinnen oder -verlusten führen. Sie werden wie Kryptowerte nach FIFO geführt. In der Anlage SO gehören sie in den Abschnitt „Andere Wirtschaftsgüter“, nicht in die Zeilen für Kryptowerte. Das gilt für unverzinsliche Guthaben, etwa bei einer Börse, und für Zahlungsverkehrskonten. Währungsgewinne eines verzinslichen Fremdwährungskontos sind Einkünfte aus Kapitalvermögen (§ 20 EStG) und werden hier nicht berechnet.',
  },
  'DE.AIRDROP': {
    title: 'Airdrops',
    summary:
      'Ohne Gegenleistung erhaltene Airdrops sind keine Einkünfte. Sie werden mit Anschaffungskosten von 0 € und einer neuen Haltefrist ab Zufluss geführt. Wurde eine Leistung erbracht (z. B. Beiträge in sozialen Medien, Aufgaben, hochgeladene Inhalte, persönliche Daten über die Adresse hinaus), liegen Einkünfte nach § 22 Nr. 3 EStG in Höhe des Werts bei Zugang vor, der zugleich die Anschaffungskosten bildet. Entschied der Zufall über die Zuteilung (Verlosung), ist der Zusammenhang von Leistung und Gegenleistung unterbrochen: keine Einkünfte. Die Berechnung fragt dies je Airdrop einmal ab und nennt die Antwort. Ob die Veräußerung ohne Gegenleistung erhaltener Airdrops innerhalb eines Jahres steuerbar ist, ist umstritten: § 23 EStG setzt eine Anschaffung voraus, das BMF-Schreiben nennt sie nur für Zuteilungen aufgrund einer Leistung, und bei unentgeltlichem Erwerb ist die Anschaffung des Rechtsvorgängers maßgebend (Rz. 75). Das FG Nürnberg sah in Einheiten aus einem voraussetzungslosen Airdrop keine Anschaffung; dann zählen weder Gewinn noch Verlust. Gerechnet wird standardmäßig mit der steuerbaren Veräußerung, der gegenüber dem Finanzamt vorsichtigen Seite; die andere Ansicht ist eine Einstellung.',
  },
  'DE.HARD_FORK': {
    title: 'Hard Forks',
    summary:
      'Durch eine Hard Fork erhaltene Einheiten sind keine Einkünfte. Sie übernehmen die Anschaffungszeitpunkte der bei der Hard Fork gehaltenen ursprünglichen Einheiten, auch wenn sie erst später gutgeschrieben werden. Die Anschaffungskosten werden im Verhältnis der Marktkurse im Zeitpunkt der Hard Fork auf beide aufgeteilt; ohne Kurs der neuen Einheiten verbleiben sie vollständig bei den ursprünglichen.',
  },
  'DE.GIFT': {
    title: 'Schenkungen',
    summary:
      'Schenken und Beschenktwerden ist keine Veräußerung bzw. Anschaffung. Der Beschenkte übernimmt Anschaffungszeitpunkt und -kosten des Schenkers – vom Beschenkten angegeben, auch in mehreren zu verschiedenen Zeiten angeschafften Teilen. Ohne Angabe werden konservativ 0 € und der Zuflusstag angesetzt, bei Fremdwährung der Wert an diesem Tag.',
  },
  'DE.RESIDENCE': {
    title: 'Zuzug nach Deutschland',
    summary:
      'Die unbeschränkte Steuerpflicht beginnt mit dem Wohnsitz oder gewöhnlichen Aufenthalt in Deutschland. Veräußerungen und Einkünfte davor werden hier nicht besteuert und stehen in keiner Summe. Im Ausland angeschaffte Coins behalten Anschaffungstag und -kosten: Die Haltefrist läuft ab der Anschaffung, ein neuer Wert beim Zuzug wird nicht angesetzt (eine Verstrickung mit dem gemeinen Wert kennt nur § 17 für Anteile). Im Jahr des Zuzugs können ausländische Einkünfte der Monate davor dem Progressionsvorbehalt unterliegen; ob Gewinne aus Kryptowerten dazu zählen, ist nicht geklärt – die Berechnung nennt diese Beträge so, wie das deutsche Recht sie ermitteln würde. Der Tag wird in den Einstellungen erfasst.',
  },
  'DE.23.LIQUIDATION': {
    title: 'Zwangsweise Liquidation von Sicherheiten',
    summary:
      'Verlieren verpfändete Einheiten zu stark an Wert, verkauft oder behält die Plattform sie und tilgt damit die Schuld; weder Tag noch Preis bestimmt der Eigentümer. Ist das eine Veräußerung (§ 23)? Für Grundstücke bejaht der BFH das: Eine Zwangsversteigerung ist ein privates Veräußerungsgeschäft, weil der Eigentümer sie durch Zahlung an den Gläubiger abwenden konnte; warum er es nicht tat, spielt keine Rolle. Das passt auch auf ein Darlehen oder ein Margin-Konto, bei dem sich bis zur Liquidation Sicherheiten nachschießen und Schulden tilgen lassen. Standardmäßig gelten die Einheiten daher als zu dem veräußert, was sie erbracht haben, also der getilgten Schuld; länger als ein Jahr gehaltene Einheiten sind steuerfrei, die Gebühr der Plattform zählt zu den Werbungskosten. Die andere Ansicht (Einstellung) folgt dem Urteil zur Enteignung, bei der ein Grundstück gegen den Willen des Eigentümers verloren geht und nichts veräußert wird: Weder Gewinn noch Verlust zählen. Beide Urteile betreffen Grundstücke; Rechtsprechung zu Kryptowerten ist nicht bekannt, und bei einem anderen Senat des BFH ist zur Zwangsversteigerung noch ein Verfahren anhängig (VIII R 25/24). Die Tilgung der Schuld aus dem Erlös ist die Rückzahlung eines Darlehens.',
  },
  'DE.UTILITY_TOKEN': {
    title: 'Einlösung von Utility Token',
    summary:
      'Ein Utility Token vermittelt ein Nutzungsrecht oder den Anspruch, ihn gegen eine bestimmte Ware oder Dienstleistung einzutauschen. Wird er genau dafür zurückgegeben, ist das keine Veräußerung: Der Inhaber erhält nicht mehr, als der Token bereits verkörperte. So hat der BFH für ein Wertpapier auf Gold entschieden, auch innerhalb eines Jahres nach der Anschaffung. Die Token gehen mit ihren Anschaffungskosten ab; es entsteht weder ein Gewinn noch ein Verlust. Verkauf oder Tausch eines Utility Token ist ein privates Veräußerungsgeschäft wie jedes andere, ebenso seine Verwendung als Zahlungsmittel, die manche dieser Token auch zulassen. Es entscheidet die Funktion, nicht die Bezeichnung; eine Zahlung mit Bitcoin oder Ether ist immer eine Veräußerung. Wofür ein Token ausgegeben wurde, zeigt weder eine Datei noch eine Blockchain; Grundlage ist daher die gewählte Art: Die Ausgabebedingungen sollten aufbewahrt werden. Was danach mit der Ware geschieht, wird hier nicht berechnet.',
  },
  'DE.LOST': {
    title: 'Verlorene oder gestohlene Einheiten, Insolvenz, wertlose Token',
    summary:
      'Der Verlust von Einheiten – verlorene Schlüssel, Hack, Diebstahl, Betrug, Insolvenz einer Plattform – ist keine Veräußerung: Nichts wird gegen Entgelt übertragen. Nach herrschender Meinung entsteht daher kein Verlust; die Finanzverwaltung hat 2022 für nicht mehr veräußerbare Einheiten so geantwortet, eine Rechtsprechung gibt es nicht. Nach anderer Ansicht sind die Anschaffungskosten von Einheiten, die ein Jahr oder kürzer gehalten wurden, ein Verlust (Einstellung). Länger gehaltene Einheiten wären steuerfrei gewesen: Ihr Verlust zählt nach keiner Ansicht. Sicher zählt ein Verlust, sobald er durch eine Veräußerung an einen anderen realisiert ist, auch zu einem geringen Preis (für Aktien hat der BFH jeden Preis anerkannt; die Übertragung muss tatsächlich stattfinden); das Senden an eine Burn-Adresse ist keine Veräußerung. Insolvenz einer Plattform: Werden dieselben Einheiten herausgegeben, ist das keine Veräußerung, die Haltefrist läuft weiter; für eine Quote in Geld gibt es zwei Lesarten – die Einheiten wurden mit Eröffnung des Verfahrens zu einem Geldanspruch (dann eine Veräußerung), oder die Quote tilgt eine Forderung (keine Veräußerung) –, die sich nur bei Anschaffungen innerhalb eines Jahres unterscheiden. Aufzeichnungen aufbewahren: Auszüge der Plattform, die angemeldete Forderung, die gezahlte Quote.',
  },
  'DE.PREDICTION': {
    title: 'Prognosemärkte',
    summary:
      'Auf einem Prognosemarkt kauft man Anteile auf den Ausgang eines Ereignisses; ein Anteil zahlt eine Einheit aus, wenn das Ereignis eintritt, sonst nichts, und kann vorher verkauft werden. Die Finanzverwaltung hat sich dazu nicht geäußert (das BMF-Schreiben zu Kryptowerten nennt sie nicht), Rechtsprechung gibt es nicht. Drei Lesarten: Die Anteile sind Token wie andere Kryptowerte, ihr Verkauf oder ihre Einlösung nach dem Ereignis ist ein privates Veräußerungsgeschäft (§ 23) – hier der Standard, wie bei anderen Token; ein Anteil ist ein Termingeschäft, dessen Auszahlung von einem Ereignis abhängt, wie eine binäre Option (§ 20 Abs. 2 Satz 1 Nr. 3, Kapitalerträge); oder es ist eine Wette (Spiel und Wette, § 762 BGB), die zu keiner Einkunftsart gehört, außer sie wird gewerblich betrieben. Viele Exporte zeigen nur das Ergebnis einer Position: Sie gilt dann als eine Schließung einer innerhalb des Jahres davor gekauften Position (Positionen auf Ereignisse laufen selten länger), ihr Ergebnis ist der Gewinn oder Verlust. Anteile, die selbst in den Daten stehen (Ergebnis-Token in einer Wallet), sind Token und folgen den allgemeinen Regeln.',
  },
  'DE.PAY': {
    title: 'Bezahlung in Kryptowerten für Arbeit (Lohn, Rechnungen)',
    summary:
      'Als Bezahlung für Arbeit erhaltene Einheiten werden mit dieser Arbeit erworben: Sie gelten am Tag des Zuflusses zum Marktwert als angeschafft, der zugleich ihre Anschaffungskosten ist; eine neue Haltefrist von einem Jahr beginnt. Die Bezahlung selbst ist nicht Teil dieser Aufstellung. Lohn eines Arbeitgebers ist Arbeitslohn (§ 19 EStG, bewertet mit dem Marktwert bei Zufluss, § 8 Abs. 2 EStG): Ein inländischer Arbeitgeber behält Lohnsteuer ein und bescheinigt ihn; erklärt wird er in der Anlage N. Die Bezahlung für Leistungen eines Betriebs oder einer freiberuflichen Tätigkeit ist Betriebseinnahme (§ 15 / § 18 EStG) in Höhe des Werts bei Zufluss, und die Einheiten gehören zum Betriebsvermögen. Diese Berechnung nimmt an, dass sie bei Zufluss ins Privatvermögen entnommen wurden: Eine Entnahme gilt als Anschaffung zu ihrem Wert (§ 23 Abs. 1 Satz 2 EStG). Im Betrieb behaltene Einheiten werden mit dem Betrieb berechnet, ohne Haltefrist, und gehören nicht hierher. Gelegentliche kleine Leistungen (Bounties, Aufgaben) bleiben sonstige Einkünfte (§ 22 Nr. 3).',
  },
  'DE.TOKEN_MIGRATION': {
    title: 'Token-Migration',
    summary:
      'Der 1:1-Umtausch einer alten in eine neue Token-Version desselben Projekts wird steuerneutral behandelt, sofern die neuen Einheiten rechts-, funktions- und wertgleich sind.',
  },
  'DE.NON_TAXABLE_IN': {
    title: 'Cashback und andere nicht steuerbare Zugänge',
    summary:
      'Cashback für einen Einkauf (z. B. mit einer Karte) mindert dessen Preis; es ist kein Entgelt für eine Leistung und damit keine Einkünfte. Dasselbe gilt für Coins, die Sie als nicht steuerbar eingeordnet haben. Sie gelten als zum Marktwert bei Zugang angeschafft, mit eigener Haltefrist ab diesem Tag. Das BMF-Schreiben äußert sich nicht zu Cashback in Kryptowerten; mit Anschaffungskosten von 0 € wäre ein Verkauf innerhalb eines Jahres höher zu versteuern. Coins für eine Leistung (Aufgaben, Bewertungen, eine Empfehlung) sind dagegen sonstige Einkünfte.',
  },
  'DE.UNKNOWN_DEPOSIT': {
    title: 'Einzahlungen unbekannter Herkunft',
    summary:
      'Einzahlungen, die keiner importierten eigenen Wallet zugeordnet werden können, werden als Anschaffung zum Marktwert am Zuflusstag behandelt.',
  },
  'DE.MISSING_HISTORY': {
    title: 'Veräußerungen über den Bestand',
    summary:
      'Wurden mehr Einheiten veräußert als angeschafft, werden die fehlenden Einheiten am Veräußerungstag mit Anschaffungskosten von 0 € eingebucht (Kryptowerte) bzw. ohne Währungsgewinn (Fremdwährungen) und gesondert ausgewiesen. Einträge mit derselben Zeit haben keine Reihenfolge: Fehlen einem Eintrag Coins, die ein anderer davon bringt, wird er nach diesem berechnet, und es fehlt nichts. Eine Rundungsdifferenz (höchstens 0,00000001 eines Coins oder weniger als ein Cent) ist kein fehlender Kauf: Sie gehört zu den zuletzt veräußerten Coins, ohne Kosten.',
  },
  'DE.23.MARGIN': {
    title: 'Margin-Handel mit echten Coins',
    summary:
      'Der Kauf oder Verkauf von Coins am Spotmarkt mit geliehenem Geld oder geliehenen Coins wird wie jeder andere Handel behandelt: privates Veräußerungsgeschäft mit Jahresfrist, FIFO je Wallet (Standard). Zinsen und Gebühren der Position sind Werbungskosten der zugehörigen Veräußerungen. Umstritten: Die Finanzverwaltung soll dazu neigen, Margin-Handel an Börsen als Differenzgeschäft und damit als Kapitalertrag (§ 20 EStG) einzuordnen. Zahlt oder belastet die Plattform nur das Ergebnis einer Position, werden keine Coins angeschafft oder veräußert – solche Ergebnisse sind wie andere Derivate Kapitalerträge.',
  },
  'DE.23.SHORT_SALE': {
    title: 'Veräußerung vor Erwerb (Leerverkauf)',
    summary:
      'Wer geliehene Coins verkauft, veräußert vor dem Erwerb. Das ist stets ein privates Veräußerungsgeschäft, eine Haltefrist gibt es nicht. Gewinn oder Verlust ist der Veräußerungspreis abzüglich des Preises der später zum Ersatz gekauften Coins; er gehört in das Jahr der Veräußerung. Bis zum Ersatz ist das Ergebnis offen und mit 0 € angesetzt. Das Gesetz nennt diesen Fall ausdrücklich; die Anwendung auf geliehene Kryptowerte ist die Auslegung dieses Programms, die Finanzverwaltung hat dazu nicht Stellung genommen.',
  },
  'DE.LOAN': {
    title: 'Krypto-Darlehen: Aufnahme und Rückzahlung',
    summary:
      'Geliehene Coins sind in gleicher Art und Menge zurückzugeben. Der Erhalt ist weder Einnahme noch Anschaffung, die Rückgabe keine Veräußerung (Standard; so der Bundesfinanzhof für Fremdwährungsdarlehen). Zusätzlich gezahlte Coins – Zinsen – werden zum Marktwert veräußert; die Zinsen selbst werden nicht automatisch abgezogen. Umstritten: Einzelne Berater und andere Programme behandeln den Erhalt als Anschaffung zum Marktwert und die Rückzahlung als Veräußerung; das ist in den Einstellungen wählbar.',
  },
  'DE.RECEIPT_TOKEN': {
    title: 'Quittungs- und Wrapped-Token, Sicherheiten',
    summary:
      'Als Sicherheit hinterlegte oder einem Protokoll überlassene Coins, für die Sie einen Token erhalten, der dieselben Coins zurückgibt (aETH, cUSDC, WETH), bleiben Ihnen wirtschaftlich zugerechnet: keine Veräußerung, keine Anschaffung; Anschaffungsdatum und -kosten laufen im Token weiter und kehren mit den Coins zurück. Kommen mehr Coins zurück als hingegeben, ist der Überschuss eine Einnahme zum Marktwert. Umstritten: Ist der Token ein selbständig handelbares Wirtschaftsgut, wird auch ein Tausch vertreten; das ist in den Einstellungen wählbar. Nicht erfasst sind Liquid-Staking-Token (stETH): Der Wechsel von ETH dorthin ist ein Tausch.',
  },
  'DE.LIQUIDITY_POOL': {
    title: 'Liquiditätspools',
    summary:
      'Das Einbringen von Coins in einen Pool gegen LP-Token und die Entnahme sind neutral: Anschaffungsdatum und -kosten laufen in den LP-Token weiter (Standard, vorläufige Auffassung der Finanzverwaltung 2026). Bei der Entnahme hat der Pool meist einen Coin gegen den anderen getauscht: Die fehlenden Coins gelten als gegen die zusätzlichen zu deren Marktwert veräußert; fehlt nichts, ist der Überschuss eine Einnahme (Gebühren). Ein Nachteil gegenüber dem bloßen Halten („Impermanent Loss“) ist als solcher nicht abziehbar. Umstritten: Ein Teil der Literatur und andere Programme behandeln beide Schritte als Tausch; das ist in den Einstellungen wählbar.',
  },
  'DE.PROTOCOL': {
    title: 'In einem Protokoll gebundene Coins',
    summary:
      'Coins, die ohne Gegen-Token für Staking, Lending, als Sicherheit oder in einem Pool gebunden sind, bleiben Ihnen zugerechnet. Der Weg dorthin und zurück ist weder Veräußerung noch Anschaffung; Anschaffungsdatum und -kosten laufen weiter, und die Überlassung verlängert die Jahresfrist nicht. Sie werden an einem eigenen Ort geführt („Wallet · DeFi“, je einer für jedes Protokoll, das die Daten oder Sie nennen), damit sie in der Zwischenzeit nicht nach FIFO als verkauft gelten und der Ertrag jedes Protokolls dann zählt, wenn dieses ihn auszahlt. Kommt endgültig weniger zurück, ist der Rest verloren (Regel zu verlorenen Coins). Das BMF-Schreiben äußert sich nicht zu Coins, die ohne Gegen-Token gebunden sind; dies folgt aus der wirtschaftlichen Zurechnung.',
  },
  'DE.22.3.PROTOCOL': {
    title: 'Erträge aus Protokollen und Pools',
    summary:
      'Coins, die ein Protokoll oder Pool über das Eingebrachte hinaus zurückgibt, sind das Entgelt für die Überlassung: sonstige Einkünfte zum Marktwert bei Zufluss, wie Lending-Zinsen oder Staking-Erträge. Wurden diese Erträge bereits als eigene Rewards importiert, bleibt hier nichts übrig. Das BMF-Schreiben äußert sich nicht zu Protokollen und Pools; dies folgt seinen Aussagen zu Staking und Lending.',
  },
  'DE.23.NFT': {
    title: 'NFTs',
    summary:
      'Kauf, Verkauf und Tausch von NFTs werden wie bei anderen Kryptowerten behandelt: privates Veräußerungsgeschäft, wenn zwischen Anschaffung und Veräußerung nicht mehr als ein Jahr liegt. Jeder NFT ist einzigartig und hat daher eigene Anschaffungskosten und ein eigenes Datum – kein FIFO. Wer einen NFT mit Kryptowerten bezahlt, veräußert diese. Einen Marktpreis gibt es nicht: Der Wert ergibt sich aus der Gegenleistung – mehrere NFTs, die zu einem Preis gekauft oder verkauft werden, teilen ihn zu gleichen Teilen, ein mit mehreren Kryptowerten bezahlter NFT kostet deren Gesamtwert, und beim Tausch eines NFT gegen einen anderen ist der Wert einzugeben. Ein nur gegen Gas geminteter NFT wird ohne Preis erworben, wie ein Airdrop: Das Gas sind seine Anschaffungskosten. Das BMF-Schreiben nimmt NFTs aus; das Erstellen und Verkaufen eigener NFTs und Lizenzgebühren (Royalties) können gewerblich sein und sind hier nicht erfasst.',
  },
  'DE.23.TOKEN_SALE': {
    title: 'Token-Sales und Vesting: jetzt gekauft, später geliefert',
    summary:
      'Coins aus einem Token-Sale (ICO, IDO), von einem Launchpad oder mit Vesting sind für das angeschafft, was gezahlt wurde. Wer mit Kryptowerten zahlt, tauscht: Die gezahlten Coins sind zu ihrem Marktwert veräußert (BMF Rz. 54). Jede Lieferung kostet ihren Anteil am Preis: Preis (mit der Gebühr der Zahlung) × ihre Coins ÷ gekaufte Coins. Die Haltefrist jeder Lieferung beginnt mit ihrem Eingang, zu dem Zeitpunkt, den die Plattform oder die Wallet zeigt (BMF Rz. 55); mit dem Tag des Vertragsschlusses nur, wenn Unterlagen diesen Tag nachweisen (Rz. 55). Noch nicht gelieferte Coins werden nicht gehalten und können nicht verkauft werden.',
  },
  'DE.20.DERIVATIVES': {
    title: 'Derivate: Einkünfte aus Kapitalvermögen (§ 20 EStG)',
    summary:
      'Futures, Perpetual Futures, Optionen und CFDs mit Barausgleich oder Ausgleich in Kryptowerten sind Termingeschäfte. Ihre realisierten Ergebnisse – Gewinne und Verluste geschlossener Positionen – sind Einkünfte aus Kapitalvermögen, keine privaten Veräußerungsgeschäfte: keine Haltefrist, keine Freigrenze, Abgeltungsteuer 25 %. Perpetuals und ihre Funding-Zahlungen sind von der Finanzverwaltung nicht geregelt; wie in den gängigen Programmen zählt erhaltenes Funding als Gewinn und gezahltes als Verlust der Position (Perpetuals wirken wie Swaps, die das BMF zu den Termingeschäften zählt).',
  },
  'DE.20.SECURITY_TOKEN': {
    title: 'Aktien und ETFs als Token (§ 20 EStG)',
    summary:
      'Ein Token, der für eine Aktie oder einen ETF steht, wird nach seinen Bedingungen besteuert, nicht als Kryptowert: Ein Tracker-Zertifikat (etwa xStocks: Zertifikate nach Schweizer Recht, ohne Aktionärsrechte) ist eine sonstige Kapitalforderung, ein Vertrag, der dem Kurs folgt (etwa die Aktien-Token von Robinhood), ein Termingeschäft, eine Aktie in Token-Form eine Aktie. Das EU-Recht für Kryptowerte (MiCA) nimmt Finanzinstrumente aus. Jeder Gewinn oder Verlust aus Verkauf oder Tausch eines solchen Tokens gehört zu den Einkünften aus Kapitalvermögen: keine Haltefrist, keine Freigrenze, Abgeltungsteuer 25 % mit Sparer-Pauschbetrag, Verluste nur mit Kapitalerträgen. Ein dafür hingegebener Kryptowert wird wie gewohnt veräußert (§ 23). Rechtsprechung oder eine Äußerung der Finanzverwaltung zu solchen Token gibt es noch nicht; diese Berechnung behandelt die ihr namentlich bekannten Token so und fragt Sie zu jedem. Verluste aus einer Aktie selbst wären nur mit Aktiengewinnen verrechenbar: nicht berechnet, es werden Zertifikate und Verträge angenommen.',
  },
  'DE.20.COSTS': {
    title: 'Gebühren von Derivate-Positionen',
    summary:
      'Handelsgebühren und andere Aufwendungen im unmittelbaren sachlichen Zusammenhang mit einer Position mindern ihr Ergebnis; sie werden im Zeitpunkt ihrer Zahlung berücksichtigt. Weitere Werbungskosten sind nicht abziehbar, es gilt nur der Sparer-Pauschbetrag.',
  },
  'DE.20.SETTLEMENT': {
    title: 'Coins, in denen ein Derivate-Ergebnis abgerechnet wird',
    summary:
      'Ein in Coins (USDT, BTC, …) ausgezahlter Gewinn gilt als Anschaffung dieser Coins zum Marktwert; die Haltefrist beginnt neu. Ein aus einer Sicherheitsleistung in Coins bezahlter Verlust oder eine Gebühr gilt als Veräußerung dieser Coins zum Marktwert – ein privates Veräußerungsgeschäft der Sicherheit neben dem Derivate-Verlust (Standard; die übliche Lesart). Die Finanzverwaltung hat dazu nicht Stellung genommen; die Gegenansicht (keine Veräußerung) ist in den Einstellungen wählbar.',
  },
  'DE.20.FLAT_TAX': {
    title: 'Abgeltungsteuer und Steuererklärung (Anlage KAP)',
    summary:
      'Kapitalerträge werden mit 25 % zuzüglich 5,5 % Solidaritätszuschlag (und ggf. Kirchensteuer) besteuert. Ausländische Plattformen behalten keine deutsche Steuer ein, daher sind die Erträge in der Anlage KAP zu erklären. Ist der persönliche Steuersatz niedriger, wird er auf Antrag angewendet (Günstigerprüfung).',
  },
  'DE.20.MONEY_INTEREST': {
    title: 'Zinsen auf Euro und Dollar',
    summary:
      'Zinsen, die eine Börse auf Geld (nicht auf Coins) zahlt, sind gewöhnliche Kapitalerträge wie Bankzinsen. Sie gehören in die Anlage KAP und sind nicht Teil dieser Berechnung; auf jede solche Zeile wird hingewiesen. In Geld ausgezahlte Belohnungen und Prämien für das Staking von Coins oder für eine Leistung sind sonstige Einkünfte (§ 22 Nr. 3 EStG) wie solche in Coins.',
  },
  'DE.20.ALLOWANCE': {
    title: 'Sparer-Pauschbetrag',
    summary:
      'Kapitalerträge werden um einen Pauschbetrag von 1.000 € im Jahr gemindert (bis 2022: 801 €; je Person). Er gilt für alle Kapitalerträge zusammen – Zinsen, Dividenden, Fonds, Aktien und Derivate – und nur, soweit nach Verrechnung aller Verluste positive Einkünfte verbleiben. Banken haben ihn ggf. schon teilweise berücksichtigt (Freistellungsauftrag).',
  },
  'DE.20.LOSSES': {
    title: 'Verluste aus Kapitalvermögen',
    summary:
      'Verluste aus Kapitalvermögen werden mit Kapitalerträgen desselben Jahres verrechnet (Verluste aus Aktienveräußerungen nur mit Aktiengewinnen), danach die Verlustvorträge früherer Jahre; der Rest wird zeitlich unbegrenzt vorgetragen. Ein Ausgleich mit anderen Einkunftsarten und ein Rücktrag sind ausgeschlossen. Die frühere Beschränkung für Verluste aus Termingeschäften (20.000 € im Jahr, nur mit Termingeschäftsgewinnen) wurde durch das Jahressteuergesetz 2024 für alle offenen Fälle aufgehoben. Die gesonderte Verrechnung von Aktienverlusten hat das Bundesverfassungsgericht am 17.11.2026 für unvereinbar mit dem Grundgesetz erklärt (2 BvL 3/21); sie gilt bis zu einer Neuregelung weiter, längstens bis zum 31.12.2027.',
  },
  'DE.JOINT.SALES': {
    title: 'Zusammenveranlagung: private Veräußerungsgeschäfte und sonstige Einkünfte',
    summary:
      'Zusammen veranlagte Ehegatten und Lebenspartner geben eine gemeinsame Erklärung ab; die Einkünfte werden aber zunächst für jeden getrennt ermittelt. Jeder hat eigene Freigrenzen (private Veräußerungsgeschäfte, sonstige Leistungen); der nicht genutzte Teil geht nicht auf den anderen über. Ein Verlust des einen aus privaten Veräußerungsgeschäften mindert einen steuerpflichtigen Gewinn des anderen – nicht aber einen Gewinn, der unter der Freigrenze ohnehin steuerfrei bleibt. Verluste anderer Jahre mindern zuerst die Gewinne dessen, der sie erzielt hat, danach die des Ehegatten. In ein Vorjahr mit Einzelveranlagung geht nur zurück, was im Jahr der Zusammenveranlagung nicht ausgeglichen wurde, und nur gegen den eigenen Gewinn. Es gibt eine gemeinsame Anlage SO mit einer Spalte für jeden.',
  },
  'DE.JOINT.CAPITAL': {
    title: 'Zusammenveranlagung: Kapitalerträge',
    summary:
      'Zusammen veranlagte Ehegatten und Lebenspartner haben einen gemeinsamen Sparer-Pauschbetrag von 2.000 € im Jahr (bis 2022: 1.602 €): je zur Hälfte, der nicht benötigte Teil geht auf den anderen über. Danach mindert ein Verlust des einen die Kapitalerträge des anderen im selben Jahr (seit 2022). Erst der Rest wird vorgetragen, bei dem, der den Verlust erzielt hat. Jeder gibt eine eigene Anlage KAP ab.',
  },
  'DE.REFORM_2027': {
    title: 'Geplante Reform ab 2027 (Entwurf, kein geltendes Recht)',
    summary:
      'Nach dem Referentenentwurf vom 30.09.2026 (nicht verabschiedet, noch kein Kabinettsbeschluss) wären Gewinne aus ab dem 01.01.2027 angeschafften Kryptowerten („Neubestand“) Einkünfte aus Kapitalvermögen: 25 % Abgeltungsteuer auf jeden Gewinn unabhängig von der Haltedauer, keine Freigrenze von 1.000 €, aber Sparer-Pauschbetrag; Verluste nur mit Kapitalerträgen verrechenbar. Bis 31.12.2026 angeschaffte Kryptowerte („Altbestand“) bleiben bei § 23 (nach einem Jahr steuerfrei). Staking- und Lending-Erträge ab 2027 wären Kapitalerträge, Airdrops und Bounties würden mit 0 € angeschafft und erst bei Veräußerung besteuert. Alt- und Neubestand einer Wallet gehen nach FIFO ab (der Entwurf überlässt die Reihenfolge einer späteren Verordnung). Nur angewendet, wenn Sie es in den Einstellungen einschalten.',
  },
  'DE.AO.153': {
    title: 'Berichtigung einer abgegebenen Erklärung (§ 153 AO)',
    summary:
      'Erkennen Sie nach der Abgabe – vor Ablauf der Festsetzungsfrist (in der Regel vier Jahre ab Ende des Jahres der Abgabe) –, dass Ihre Erklärung unrichtig oder unvollständig war und es dadurch zu einer Verkürzung von Steuern kommen kann oder gekommen ist, müssen Sie das dem Finanzamt unverzüglich anzeigen und die Angaben richtigstellen. Wer das unterlässt, riskiert den Vorwurf der Steuerhinterziehung (§ 370 AO). Eine Änderung zu Ihren Gunsten ist per Einspruch innerhalb eines Monats nach Bekanntgabe des Bescheids möglich, danach nur in den gesetzlich geregelten Fällen (§§ 172 ff. AO). Nicht Teil der Berechnung: Vergleichen Sie die eingereichten Zahlen mit den aktuellen.',
  },
};
