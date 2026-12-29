# Rechenblock Tax Engine

Krypto-Steuern für Deutschland, berechnet und erklärt: was verkauft wurde, aus welchem Kauf es stammt, warum es steuerpflichtig
ist oder nicht, und welche Vorschrift das sagt. Hinein geht eine Liste von Transaktionen mit Kursen, heraus kommen die Zahlen
jedes Steuerjahres für Privatanleger (§ 23, § 22 Nr. 3 und § 20 EStG, Anlage SO und KAP), jede mit ihrem Rechenweg.

Das ist die Berechnung in **[Rechenblock](https://rechenblock.de)**, dem kostenlosen Krypto-Steuerreport, der in Ihrem
Browser läuft. Die App installiert dieses Paket wie jeder andere auch und hat keine zweite Berechnung daneben. Wer
wissen will, wie Rechenblock auf eine Zahl kommt, kann es hier nachlesen, nachrechnen und widerlegen.

**[Im Browser ausprobieren](https://rechenblock.github.io/tax-engine/)** · [English](README.md) ·
[Die Regeln](docs/rules-de.md) (englisch, mit deutschen Fundstellen) · [Beispielfälle](cases/README.md)

## So sieht eine Antwort aus

> - Verkauf von 1 BTC am 10.06.2024 in „Exchange B“ gegen 64.000,00 EUR.
> - Die veräußerten Einheiten stammen aus der ältesten noch gehaltenen Anschaffung in „Exchange B“ (First in, first out).
>   `DE.23.FIFO_PER_WALLET`
> - Gewinn = 64.000,00 € Veräußerungspreis − 41.000,00 € Anschaffungskosten − 0,00 € Werbungskosten = 23.000,00 €.
>   `DE.23.GAIN`
> - Angeschafft 10.01.2024, veräußert 10.06.2024 (152 Tage): innerhalb der Haltefrist bis 10.01.2025 → steuerpflichtig.
>   `DE.23.HOLDING_PERIOD`

Jeder Schritt sagt, was er ist (Tatsache, Regel, Rechnung, Annahme, Warnung), jede Regel hat eine Nummer, die zu ihrer
Rechtsgrundlage führt. Die Erklärungen gibt es auf Deutsch, Englisch, Russisch und Türkisch.

## Ausprobieren

- **Ohne Installation:** die [Probierseite](https://rechenblock.github.io/tax-engine/). Einen Fall auswählen oder eine Tabelle
  laden; nichts davon verlässt die Seite.
- **Zum Lesen:** der [Entscheidungsbaum](https://rechenblock.github.io/tax-engine/de/decision-tree/). Was wird wann besteuert, mit einem
  Beispiel zu jeder Antwort.
- **Auf der Kommandozeile** (Node ab Version 22), mit einer [Tabelle der Transaktionen](docs/csv-format.md):

  ```sh
  npx @rechenblock/tax-engine meine.csv --prices kurse.csv --lang de
  npx @rechenblock/tax-engine rules DE.LOST --lang de
  ```

- **Im eigenen Programm:** `npm install @rechenblock/tax-engine`, dann [docs/integration.md](docs/integration.md).

## Was gerechnet wird, und was nicht

Verkäufe, Tausche und Zahlungen mit FIFO je Wallet, Haltefrist auf den Tag genau, Freigrenzen, Verlustvor- und -rücktrag;
Staking, Lending, Mining; Termingeschäfte; dazu Margin, Kredite, Liquiditätspools, NFTs, Airdrops, Hard Forks, Geschenke und
mehr. Die Grenzen stehen genauso offen da: [docs/scope.md](docs/scope.md). Wo das Recht umstritten ist, sagt es die Regel.
Voreingestellt ist die Sicht der Finanzverwaltung, die andere ist eine [Einstellung](docs/settings.md).

## Prüfen, bezweifeln, mitmachen

- **Eine Zahl stimmt nicht?** In der Probierseite „Testfall daraus machen“ oder ein
  [Issue](https://github.com/rechenblock/tax-engine/issues/new/choose) auf Deutsch oder Englisch. Bitte mit erfundenen oder
  verfremdeten Daten, nie mit den eigenen.
- **Einen Fall, den noch niemand geprüft hat?** Zwei kleine Dateien genügen: [docs/cases.md](docs/cases.md).
- **Sie lesen das Gesetz anders?** Dafür gibt es ein
  [eigenes Formular](https://github.com/rechenblock/tax-engine/issues/new?template=rule.yml), das nach der Fundstelle fragt.

## Rechenblock, die App

Dieses Paket rechnet. [Rechenblock](https://rechenblock.de) erledigt den Rest: Exporte von Börsen und Adressen von Wallets
einlesen, Kurse mit Quelle finden, nachfragen, wo etwas unklar ist, und den Bericht für das Finanzamt schreiben. Kostenlos,
ohne Konto, und Ihre Transaktionen bleiben in Ihrem Browser.

## Keine Steuerberatung

Die Engine wendet veröffentlichte Regeln auf die Daten an, die sie bekommt. Ob die Daten vollständig sind und eine Regel zu
Ihrer Lage passt, kann sie nicht wissen. Sie ist keine Steuerberatung und gibt keine Garantie; für Ihre Erklärung sind Sie
selbst verantwortlich.

Lizenz: [Apache-2.0](LICENSE). Name und Logo von Rechenblock gehören nicht dazu ([NOTICE](NOTICE)).
