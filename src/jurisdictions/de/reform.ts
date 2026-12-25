import { isFiat, type AssetSymbol, type LocalDate } from '../../model/index.js';
import type { EngineSettings } from '../../types.js';

/**
 * Planned reform of the taxation of crypto assets held privately
 * ("Gesetz zur Reform der Besteuerung bestimmter Kryptowerte im Privatvermögen",
 * BMF Referentenentwurf of 30.09.2026). NOT LAW as of 20.12.2026: no cabinet
 * decision yet. Applied only with `EngineSettings.cryptoReform2027 = 'draft'`.
 *
 * Draft content used here (verified in the draft PDF):
 *  - § 20 Abs. 2 S. 1 Nr. 9 EStG-E: gains from selling Tauschkryptowerte are capital
 *    income, "fristenunabhängig" (no holding period, no § 23 Freigrenze).
 *  - § 52 Abs. 28 EStG-E: applies to Tauschkryptowerte "die nach dem 31. Dezember 2026
 *    angeschafft wurden oder zugegangen sind" — a calendar day; this tool uses the
 *    Europe/Berlin date like for every other tax date. Old holdings keep § 23.
 *  - § 20 Abs. 1 Nr. 12 EStG-E: income from lending and staking ("Überlassung … und
 *    Teilnahme an Vorgängen zur Transaktionsverarbeitung") received after 31.12.2026
 *    is capital income, even when the staked coins are old holdings.
 *  - § 20 Abs. 4b EStG-E: coins received for free or for services not covered by Nr. 12
 *    (airdrops, bounties) have an acquisition cost of 0 €; taxed on sale.
 *  - No ordering rule for old vs. new holdings (left to an ordinance) → FIFO as today;
 *    in chronological FIFO old lots always leave first.
 * Not modelled: e-money tokens (e.g. USDC, EURC) are not Tauschkryptowerte and would
 * stay under § 23; NFTs (each a unique asset, hardly a "Tauschkryptowert") are treated like coins.
 */

/** First Berlin calendar day of "new holdings". */
export const REFORM_2027_NEW_HOLDINGS_FROM: LocalDate = '2027-01-01';

export const REFORM_2027_DRAFT_URL =
  'https://www.bundesfinanzministerium.de/Content/DE/Gesetzestexte/Gesetze_Gesetzesvorhaben/Abteilungen/Abteilung_IV/21_Legislaturperiode/2026-09-30-Reform-Besteuerung-Kryptowerte-PV/1-Referentenentwurf.pdf';

/** Acquired (or received) on or after the cut-off day — whatever the setting. */
export function isAfterReformCutoff(date: LocalDate): boolean {
  return date >= REFORM_2027_NEW_HOLDINGS_FROM;
}

/** A lot whose gain is capital income under the reform draft (crypto only — foreign currency stays § 23). */
export function isNewHolding(lot: { acquiredDate: LocalDate; asset: AssetSymbol }, settings: EngineSettings): boolean {
  return settings.cryptoReform2027 === 'draft' && !isFiat(lot.asset) && isAfterReformCutoff(lot.acquiredDate);
}
