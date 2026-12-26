// Shared by the renderer, the Electron main process and the server. No DOM, no Electron.
import { en, type MessageKey } from './locales/en'
// en.ts is the source; every catalog has every key (enforced by Record<MessageKey, string>)
import { es } from './locales/es'
import { ptBR } from './locales/pt-BR'
import { zhCN } from './locales/zh-CN'

export type { MessageKey }

export const LANGUAGES = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' }
] as const

export type Language = (typeof LANGUAGES)[number]['code']
export const DEFAULT_LANGUAGE: Language = 'zh-CN'
export const LANGUAGE_STORAGE_KEY = 'cncsim.language'

// Preserves the legacy fallback for unrecognized non-empty locale tags (e.g. "de-DE")
// tested by tests/i18n.test.ts, while clean startup (empty/null/undefined) defaults to zh-CN.
const LEGACY_UNKNOWN_LOCALE_FALLBACK: Language = 'pt-BR'

export type Params = Record<string, string | number>

export interface LanguageStore {
  get: (key: string) => string | null
  set: (key: string, value: string) => void
}

const catalogs: Record<Language, Record<MessageKey, string>> = {
  'zh-CN': zhCN,
  en,
  'pt-BR': ptBR,
  es
}

export function isLanguage(v: unknown): v is Language {
  return LANGUAGES.some((l) => l.code === v)
}

/** Maps "zh", "pt", "pt-PT", "es-AR", "en-US"… to a supported language, or a fallback. */
export function resolveLanguage(v: string | null | undefined, unknownFallback: Language = LEGACY_UNKNOWN_LOCALE_FALLBACK): Language {
  if (!v) return DEFAULT_LANGUAGE
  if (isLanguage(v)) return v
  const base = v.toLowerCase().split(/[-_]/)[0]
  const hit = LANGUAGES.find((l) => l.code.toLowerCase().split('-')[0] === base)
  return hit ? hit.code : unknownFallback
}

/** Reads an explicitly saved UI language; clean startup defaults to zh-CN. */
export function readSavedLanguage(store: Pick<LanguageStore, 'get'>): Language {
  const saved = store.get(LANGUAGE_STORAGE_KEY)
  return saved ? resolveLanguage(saved, DEFAULT_LANGUAGE) : DEFAULT_LANGUAGE
}

/** Persists the chosen UI language so subsequent launches restore it. */
export function saveLanguage(store: Pick<LanguageStore, 'set'>, lang: Language): void {
  store.set(LANGUAGE_STORAGE_KEY, lang)
}

export function translate(lang: Language, key: MessageKey, params?: Params): string {
  const text = catalogs[lang][key]
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m))
}

/** Text in config files: a plain string, or one string per language ({ "en": "...", "pt-BR": "..." }). */
export type LocalizedText = string | Partial<Record<string, string>>

export function localize(text: LocalizedText | undefined, lang: Language): string {
  if (text === undefined) return ''
  if (typeof text === 'string') return text
  return text[lang] ?? text['en'] ?? Object.values(text).find((v) => v !== undefined) ?? ''
}
