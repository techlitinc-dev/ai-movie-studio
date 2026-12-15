import { de } from './de';
import { en } from './en';
import { fr } from './fr';
import { useState, useEffect } from 'react';

export type Language = 'de' | 'en' | 'fr';

// Loose type definition to prevent build errors when keys are added/removed
export type TranslationKey = keyof typeof de | string;

export const translations = {
  de,
  en,
  fr,
};

// Simple event bus for language changes
const listeners: ((lang: Language) => void)[] = [];

export const setLanguage = (_lang: Language) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('aivideo_lang', 'en');
    document.documentElement.lang = 'en';
  }
  listeners.forEach((listener) => listener('en'));
};

export const getLanguage = (): Language => 'en';

export const useTranslation = () => {
  const [currentLang, setCurrentLang] = useState<Language>(getLanguage());

  useEffect(() => {
    const handler = (lang: Language) => setCurrentLang(lang);
    listeners.push(handler);
    return () => {
      const index = listeners.indexOf(handler);
      if (index > -1) listeners.splice(index, 1);
    };
  }, []);

  const t = (key: TranslationKey): string => {
    // @ts-ignore
    return translations[currentLang][key] || translations['en'][key] || key;
  };

  return { t, lang: currentLang, setLang: setLanguage };
};
