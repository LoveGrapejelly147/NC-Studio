import { afterEach, describe, expect, it } from 'vitest'
import { DIAGNOSTIC_CODES, loadExercise, loadMachine, simulate } from '../src/core'
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  LANGUAGE_STORAGE_KEY,
  localize,
  readSavedLanguage,
  resolveLanguage,
  saveLanguage,
  translate,
  type Language,
  type MessageKey
} from '../src/i18n'
import { en } from '../src/i18n/locales/en'
import { zhCN } from '../src/i18n/locales/zh-CN'
import { setValidationLanguage as applyValidationLanguage } from '../src/core/config/load'
import { createStore } from '../src/renderer/platform/storage'
import { controlConfig, load, machineConfig, read } from './helpers/configs'

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial))
  const store = createStore(() => ({
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v)
    }
  }))
  return { data, store }
}

describe('zh-CN catalog parity', () => {
  it('registers zh-CN with label 简体中文 while keeping existing languages', () => {
    expect(LANGUAGES).toContainEqual({ code: 'zh-CN', label: '简体中文' })
    expect(LANGUAGES.map((l) => l.code)).toEqual(expect.arrayContaining(['zh-CN', 'pt-BR', 'en', 'es']))
  })

  it('has the exact same keys as en with non-empty strings', () => {
    expect(Object.keys(zhCN).sort()).toEqual(Object.keys(en).sort())
    for (const key of Object.keys(en) as MessageKey[]) {
      expect(zhCN[key].trim().length, key).toBeGreaterThan(0)
    }
  })

  it('keeps every {placeholder} of en', () => {
    for (const [key, value] of Object.entries(en)) {
      expect([key, placeholders(zhCN[key as MessageKey])]).toEqual([key, placeholders(value)])
    }
  })

  it('covers every interpreter diagnostic code', () => {
    const missing = DIAGNOSTIC_CODES.filter((c) => !(`diag.${c}` in zhCN))
    expect(missing).toEqual([])
  })
})

describe('zh-CN defaults and language persistence', () => {
  it('uses zh-CN as the default language on clean startup', () => {
    expect(DEFAULT_LANGUAGE).toBe('zh-CN')
    expect(resolveLanguage(null)).toBe('zh-CN')
    expect(resolveLanguage(undefined)).toBe('zh-CN')
    expect(resolveLanguage('')).toBe('zh-CN')
    expect(resolveLanguage('zh')).toBe('zh-CN')
    expect(resolveLanguage('zh-CN')).toBe('zh-CN')
    expect(resolveLanguage('zh_CN')).toBe('zh-CN')
    expect(resolveLanguage('zh-Hans-CN')).toBe('zh-CN')

    const { store } = memoryStore()
    expect(readSavedLanguage(store)).toBe('zh-CN')
  })

  it('prefers an explicitly saved language and restores selections after switching', () => {
    const { store, data } = memoryStore()
    const sequence: Language[] = ['en', 'pt-BR', 'es', 'zh-CN']
    for (const next of sequence) {
      saveLanguage(store, next)
      expect(data.get(LANGUAGE_STORAGE_KEY)).toBe(next)
      expect(readSavedLanguage(store)).toBe(next)
    }
  })

  it('falls back to zh-CN when stored language is unrecognized', () => {
    const { store } = memoryStore({ [LANGUAGE_STORAGE_KEY]: 'fr-FR' })
    expect(readSavedLanguage(store)).toBe('zh-CN')
  })
})

describe('zh-CN parameterized diagnostics and validation', () => {
  const romi = machineConfig('romi-gl250-m')
  const fanucT = controlConfig('fanuc-0i-tf-system-b')

  afterEach(() => {
    applyValidationLanguage('en')
  })

  it('formats parameterized Chinese diagnostics without unreplaced placeholders', () => {
    const overtravel = translate('zh-CN', 'diag.overtravel', { axis: 'X', value: 500, min: -2, max: 400 })
    expect(overtravel).toContain('X')
    expect(overtravel).toContain('500')
    expect(overtravel).toContain('-2')
    expect(overtravel).toContain('400')
    expect(overtravel).not.toMatch(/\{\w+\}/)

    const lines = translate('zh-CN', 'program.lines', { count: 130 })
    expect(lines).toContain('130')
    expect(lines).not.toMatch(/\{\w+\}/)
  })

  it('translates real simulator diagnostics with parameters in zh-CN', () => {
    const text = ['%', 'O0001;', 'G999 X10;', 'GOTO 99;', 'M30;', '%'].join('\n')
    const r = simulate({ text, machine: romi, control: fanucT })
    const unknownG = r.diagnostics.find((d) => d.code === 'unknown-g-code')
    expect(unknownG).toBeDefined()
    if (unknownG) {
      const msg = translate('zh-CN', `diag.${unknownG.code}`, unknownG.params)
      expect(msg).toContain('G999')
      expect(msg).not.toMatch(/\{\w+\}/)
    }

    const missingGoto = r.diagnostics.find((d) => d.code === 'goto-target-missing')
    expect(missingGoto).toBeDefined()
    if (missingGoto) {
      const msg = translate('zh-CN', `diag.${missingGoto.code}`, missingGoto.params)
      expect(msg).toContain('99')
      expect(msg).not.toMatch(/\{\w+\}/)
    }
  })

  it('applies Chinese Zod schema validation messages', () => {
    const broken = { id: 'x', name: 'x', type: 'lathe', kinematics: 'lathe-xz', axes: [], spindles: [], toolChangePosition: {}, defaultControl: 'y' }
    applyValidationLanguage('en')
    const enResult = loadMachine(broken)
    applyValidationLanguage('zh-CN')
    const zhResult = loadMachine(broken)
    expect(enResult.ok).toBe(false)
    expect(zhResult.ok).toBe(false)
    if (!enResult.ok && !zhResult.ok) {
      const zhMessage = zhResult.issues[0]?.message ?? ''
      expect(zhMessage).not.toBe(enResult.issues[0]?.message)
      expect(zhMessage).toMatch(/[\u4e00-\u9fff]/)
    }
  })
})

describe('zh-CN localized configs and offline update policy', () => {
  it('reads zh-CN text from bundled exercises and machines with English fallback', () => {
    const ex = load(loadExercise(read('examples/learn/E01_DOIS_DIAMETROS.json')))
    expect(localize(ex.title, 'zh-CN')).toMatch(/[\u4e00-\u9fff]/)
    expect(localize(ex.statement, 'zh-CN')).toMatch(/[\u4e00-\u9fff]/)

    const machine = machineConfig('romi-gl250-m')
    expect(localize(machine.notes, 'zh-CN')).toMatch(/[\u4e00-\u9fff]/)
    expect(localize({ en: 'English fallback only' }, 'zh-CN')).toBe('English fallback only')
  })

  it('ships without the updater or any update trigger', () => {
    expect(read('package.json')).not.toContain('electron-updater')
    expect(read('src/main/main.ts')).not.toMatch(/checkForUpdates|setupUpdates|autoUpdater|menu\.checkUpdates|openExternal/)
    expect(read('electron-builder.yml')).toMatch(/^publish: null$/m)
    expect(read('electron-builder.yml')).not.toContain('com.cncsimulator.app')
  })
})
