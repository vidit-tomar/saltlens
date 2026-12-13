import { createContext, createElement, useContext, useState, type ReactNode } from 'react';
import en from './en.json';
import hi from './hi.json';

export type Language = 'en' | 'hi';
export type TranslationDict = typeof en;

const DICTIONARIES: Record<Language, TranslationDict> = { en, hi };

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: TranslationDict;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Language>('en');

  const toggleLang = () => {
    setLang((prev) => (prev === 'en' ? 'hi' : 'en'));
  };

  return createElement(
    I18nContext.Provider,
    { value: { lang, setLang, toggleLang, t: DICTIONARIES[lang] } },
    children,
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
