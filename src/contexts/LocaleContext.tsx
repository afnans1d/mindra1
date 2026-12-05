import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { LocaleCode } from '../types/user';

const LOCALE_STORAGE_KEY = 'mindra_locale_v1';

interface LocaleContextValue {
  locale: LocaleCode;
  isRtl: boolean;
  setLocale: (next: LocaleCode) => void;
  toggleLocale: () => LocaleCode;
  t: (ar: string, en: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

function readInitialLocale(): LocaleCode {
  if (typeof window === 'undefined') return 'ar';
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'ar';
}

function applyLocaleToDocument(locale: LocaleCode): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.lang = locale;
  html.dir = locale === 'ar' ? 'rtl' : 'ltr';
  document.title =
    locale === 'en' ? 'MINDRA — Your calm daily space' : 'MINDRA — مساحتك اليومية الهادئة';
}

export const LocaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<LocaleCode>(readInitialLocale);

  useEffect(() => {
    applyLocaleToDocument(locale);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage access errors
    }
  }, [locale]);

  const setLocale = useCallback((next: LocaleCode) => {
    setLocaleState(next === 'en' ? 'en' : 'ar');
  }, []);

  const toggleLocale = useCallback(() => {
    let computed: LocaleCode = 'en';
    setLocaleState((prev) => {
      computed = prev === 'ar' ? 'en' : 'ar';
      return computed;
    });
    return computed;
  }, []);

  const t = useCallback(
    (ar: string, en: string) => (locale === 'en' ? en : ar),
    [locale]
  );

  return (
    <LocaleContext.Provider
      value={{
        locale,
        isRtl: locale === 'ar',
        setLocale,
        toggleLocale,
        t,
      }}
    >
      {children}
    </LocaleContext.Provider>
  );
};

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error('useLocale must be used inside LocaleProvider');
  return ctx;
}
