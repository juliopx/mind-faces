import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  DEFAULT_LANGUAGE, LANGUAGE_STORAGE_KEY, MESSAGES, detectLanguage, type Language, type Messages,
} from './i18n.js';

/*
 * The page's language at run time: detected once from the browser (i18n.ts), overridden by the
 * header's switch, which remembers the choice. The page's texts come from the context below; the
 * document's `lang`, title and description follow the choice.
 */

/** The browser's preferred languages, most preferred first. */
function browserLanguages(): readonly string[] {
  if (navigator.languages && navigator.languages.length > 0) return navigator.languages;
  return navigator.language ? [navigator.language] : [];
}

function storedLanguage(): string | null {
  try { return window.localStorage.getItem(LANGUAGE_STORAGE_KEY); } catch { return null; }
}

function storeLanguage(language: Language): void {
  try { window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language); } catch { /* private mode: the choice lasts the visit */ }
}

/** The language on show and how to change it: the change is remembered for the next visit. */
export function useLanguage(): readonly [Language, (language: Language) => void] {
  const [language, setLanguage] = useState<Language>(() => detectLanguage(browserLanguages(), storedLanguage()));
  useEffect(() => {
    const root = document.documentElement;
    const { meta } = MESSAGES[language];
    root.lang = language;
    document.title = meta.title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', meta.description);
  }, [language]);
  const choose = useCallback((next: Language) => { storeLanguage(next); setLanguage(next); }, []);
  return [language, choose];
}

const MessagesContext = createContext<Messages>(MESSAGES[DEFAULT_LANGUAGE]);
export const MessagesProvider = MessagesContext.Provider;

/** The texts of the page's language. */
export const useMessages = (): Messages => useContext(MessagesContext);

const NAMES: readonly (readonly [Language, string])[] = [['es', 'Español'], ['en', 'English']];

/** The header's ES / EN switch: two buttons, the pressed one is the language on show. */
export function LanguageSwitch({ language, onChange }: { language: Language; onChange(language: Language): void }) {
  const t = useMessages();
  return (
    <div className="lang" role="group" aria-label={t.header.language}>
      {NAMES.map(([code, name]) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-label={name}
          title={name}
          aria-pressed={language === code}
          onClick={() => onChange(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
