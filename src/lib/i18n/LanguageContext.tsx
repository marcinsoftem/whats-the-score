'use client'

import React, { createContext, useContext, useState, useEffect } from 'react';
import { translations, Language, TranslationKey } from './translations';

export type LanguagePreference = Language | 'system';

type LanguageContextType = {
  language: Language;
  userPreference: LanguagePreference;
  setLanguage: (pref: LanguagePreference) => void;
  t: TranslationKey;
};

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>('en');
  const [userPreference, setUserPreference] = useState<LanguagePreference>('system');

  useEffect(() => {
    // 1. Check URL parameters
    const urlParams = new URLSearchParams(window.location.search);
    const langParam = urlParams.get('lang') as Language;
    
    if (langParam && (langParam === 'pl' || langParam === 'en')) {
      setLanguage(langParam);
      return;
    }

    // 2. Check localStorage
    const savedPref = localStorage.getItem('wts_lang_pref') as LanguagePreference;
    if (savedPref && (savedPref === 'pl' || savedPref === 'en' || savedPref === 'system')) {
      applyPreference(savedPref);
    } else {
      // Fallback to older wts_language if migrated, else system
      const oldLang = localStorage.getItem('wts_language') as Language;
      if (oldLang && (oldLang === 'pl' || oldLang === 'en')) {
        applyPreference(oldLang);
      } else {
        applyPreference('system');
      }
    }
  }, []);

  const applyPreference = (pref: LanguagePreference) => {
    setUserPreference(pref);
    localStorage.setItem('wts_lang_pref', pref);
    
    if (pref === 'system') {
      const systemLang = window.navigator.language;
      if (systemLang && systemLang.toLowerCase().startsWith('pl')) {
        setLanguageState('pl');
      } else {
        setLanguageState('en');
      }
    } else {
      setLanguageState(pref);
    }
  };

  const setLanguage = (pref: LanguagePreference) => {
    applyPreference(pref);
  };

  const t = translations[language];

  return (
    <LanguageContext.Provider value={{ language, userPreference, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (context === undefined) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
