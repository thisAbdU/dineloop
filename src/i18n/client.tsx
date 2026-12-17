'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { DEFAULT_LOCALE, type Locale } from './locale';
import { createTranslator, type Translator } from './translate';

/**
 * Locale for client components.
 *
 * Only the resolved locale crosses the boundary — not a dictionary. Both
 * dictionaries are plain modules, so the bundler already has them; shipping a
 * serialised copy in the RSC payload of every page would send the same strings
 * twice. The cost is both languages in the client chunk (~40KB of text,
 * compressing to a fraction of that), which is cheaper than the duplication
 * and keeps the provider to three lines of state.
 */
const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

export function useT(): Translator {
  const locale = useLocale();
  return useMemo(() => createTranslator(locale), [locale]);
}
