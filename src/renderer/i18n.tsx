import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  isLanguage,
  localize,
  readSavedLanguage,
  saveLanguage,
  translate,
  type Language,
  type LocalizedText,
  type MessageKey,
  type Params
} from '@i18n/index'
import { setValidationLanguage } from '@core/index'
import { storage, usePlatform } from './platform'

interface I18n {
  lang: Language
  setLang: (lang: Language) => void
  t: (key: MessageKey, params?: Params) => string
  /** Picks the current language out of a config text ({ "en": ..., "pt-BR": ..., "zh-CN": ... }). */
  l: (text: LocalizedText | undefined) => string
}

const I18nContext = createContext<I18n | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const platform = usePlatform()
  const [lang, setLangState] = useState<Language>(() => readSavedLanguage(storage))

  // Validation messages must follow the language before the first render that validates.
  setValidationLanguage(lang)

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = translate(lang, 'app.name')
    platform.setLanguage(lang)
  }, [platform, lang])

  const setLang = useCallback((next: Language) => {
    setLangState(next)
    saveLanguage(storage, next)
  }, [])

  // Desktop: the language is picked in the native Language menu.
  useEffect(
    () =>
      platform.onLanguageChanged((next) => {
        if (isLanguage(next)) setLang(next)
      }),
    [platform, setLang]
  )

  const value = useMemo<I18n>(
    () => ({
      lang,
      setLang,
      t: (key, params) => translate(lang, key, params),
      l: (text) => localize(text, lang)
    }),
    [lang, setLang]
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>')
  return ctx
}
