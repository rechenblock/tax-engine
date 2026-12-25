import { createFormatter, type Formatter, type Language } from '@rechenblock/tax-engine';
import { createContext, useContext } from 'react';
import { wordsOf, type Words } from './text';

/** Language, words and number format for every part of the page, and the rule that is open. */
export interface Page {
  language: Language;
  words: Words;
  /** Euros, amounts and dates as the engine writes them in this language. */
  format: Formatter;
  openRule: (id: string) => void;
}

export const pageFor = (language: Language, openRule: Page['openRule']): Page => ({
  language,
  words: wordsOf(language),
  format: createFormatter(language === 'en' ? 'en-GB' : 'de-DE'),
  openRule,
});

export const PageContext = createContext<Page | null>(null);

export function usePage(): Page {
  const page = useContext(PageContext);
  if (!page) throw new Error('outside of the page');
  return page;
}
