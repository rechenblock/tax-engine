import { ENGINE_VERSION, LANGUAGES, type Language } from '@rechenblock/tax-engine';
import { usePage } from '../context';
import { LANGUAGE_NAMES } from '../text';

/** Around the calculation: what this page is, and what it belongs to. */

const REPOSITORY = 'https://github.com/rechenblock/tax-engine';

/** The cube of the logo. */
export const Cube = ({ size }: { size: number }) => (
  <svg className="cube" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
    <path className="cube-lid" d="M3.5 19.8H44.2L60.5 3.5H19.8z" />
    <path className="cube-side" d="M44.2 19.8L60.5 3.5V44.2L44.2 60.5z" />
    <path className="cube-front" d="M3.5 19.8H44.2V60.5H3.5z" />
  </svg>
);

export function Header({ onLanguage }: { onLanguage: (language: Language) => void }) {
  const { words, language } = usePage();
  return (
    <header className="top">
      <a className="brand" href={REPOSITORY}>
        <Cube size={30} />
        <span>
          Rechen<mark>block</mark> Tax Engine
        </span>
      </a>
      <nav>
        <a href={`${import.meta.env.BASE_URL}${language === 'de' ? 'de/' : ''}decision-tree/`}>{words.tree}</a>
        <a href={`${import.meta.env.BASE_URL}${language === 'de' ? 'de/' : ''}rules/`}>{words.rules}</a>
        <a href={REPOSITORY}>{words.source}</a>
        <label>
          <span className="hidden">{words.explanationsIn}</span>
          <select value={language} onChange={(e) => onLanguage(e.target.value as Language)}>
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
      </nav>
    </header>
  );
}

export function Promo() {
  const { words } = usePage();
  return (
    <div className="intro">
      <div>
        <h1>{words.title}</h1>
        <p>{words.intro}</p>
        <p className="muted">{words.stays}</p>
      </div>
      <aside className="promo">
        <h2>{words.promoTitle}</h2>
        <p>{words.promo}</p>
        <p className="muted">{words.promoFacts}</p>
        <a className="button button-main" href="https://rechenblock.de">
          {words.promoLink}
        </a>
      </aside>
    </div>
  );
}

export function Footer() {
  const { words } = usePage();
  return (
    <footer>
      <span>{words.noAdvice}</span>
      <a href={`${REPOSITORY}/releases`}>{words.version(ENGINE_VERSION)}</a>
      <a href={`${REPOSITORY}/blob/main/LICENSE`}>Apache-2.0</a>
      <a href={`${import.meta.env.BASE_URL}licences.txt`}>{words.licences}</a>
      <a href="https://rechenblock.de">rechenblock.de</a>
      <a href={`${import.meta.env.BASE_URL}imprint.html`}>{words.imprint}</a>
    </footer>
  );
}
