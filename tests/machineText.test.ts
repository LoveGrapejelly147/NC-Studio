import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadMachine, setValidationLanguage, simulate, type Diagnostic } from '../src/core'
import { localize } from '../src/i18n'
import { HELP } from '../src/i18n/help'
import { alarmText, machineText } from '../src/i18n/machineText'
import { explainLine } from '../src/renderer/help'
import { alarmConfig, controlConfig, machineConfig, root } from './helpers/configs'

const ids = (folder: string) => readdirSync(join(root, 'configs', folder)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5))
const chinese = /\p{Script=Han}/u

describe('Simplified Chinese machine display', () => {
  it.each(ids('alarms'))('covers all short messages in %s without changing the control data', (id) => {
    const catalog = alarmConfig(id)
    for (const [number, message] of Object.entries(catalog.alarms)) {
      const code = catalog.prefix + number.padStart(catalog.digits, '0')
      const d: Diagnostic = { code: 'unknown-g-code', line: 0, severity: 'alarm', alarm: { code, message, stops: true } }
      expect(alarmText(d, 'zh-CN'), code).toMatch(chinese)
      for (const lang of ['en', 'pt-BR', 'es'] as const) expect(alarmText(d, lang)).toBe(message)
      expect(d.alarm).toEqual({ code, message, stops: true })
    }
  })

  it('preserves a user macro comment even if it matches a control alarm', () => {
    const result = simulate({
      text: '%\nO0001;\n#3000=7 (DIVIDED BY ZERO);\nM30;\n%',
      machine: machineConfig('romi-gl250-m'),
      control: controlConfig('fanuc-0i-tf-system-b'),
      alarms: alarmConfig('fanuc-0i')
    })
    expect(result.stoppedBy?.alarm?.code).toBe('PS3007')
    if (result.stoppedBy) expect(alarmText(result.stoppedBy, 'zh-CN')).toBe('DIVIDED BY ZERO')
  })

  it('keeps unsupported messages and model names verbatim', () => {
    const d: Diagnostic = { severity: 'alarm', line: 5, code: 'unknown-g-code' }
    expect(alarmText(d, 'zh-CN')).toBeUndefined()
    d.alarm = { code: 'AB12', message: 'CUSTOM 42', stops: true }
    expect(alarmText(d, 'zh-CN')).toBe('CUSTOM 42')
    for (const name of ['Romi GL 250 M', 'Haas VF-5/40', 'Custom ABC', 'constructor']) expect(machineText(name, 'zh-CN')).toBe(name)
  })

  it('translates machine and control descriptions while preserving model numbers and parameters', () => {
    const controls = ids('controls').map(controlConfig)
    const machines = ids('machines').map(machineConfig)
    for (const { name } of [...controls, ...machines]) {
      const shown = machineText(name, 'zh-CN')
      if (/lathe|machining center|mill|G-code|Romi D line/i.test(name)) expect(shown, name).toMatch(chinese)
      expect(shown.match(/\d+/g)).toEqual(name.match(/\d+/g))
      for (const lang of ['en', 'es', 'pt-BR'] as const) expect(machineText(name, lang)).toBe(name)
    }
  })

  it('covers every help term and explains a real G-code block in Chinese', () => {
    for (const [key, entry] of Object.entries(HELP)) expect(localize(entry, 'zh-CN'), key).toMatch(chinese)
    const words = explainLine('N20 G71 P10 Q20 U0.4 W0.1 F0.25', controlConfig('fanuc-0i-tf-system-b'), (t) => localize(t, 'zh-CN'))
    expect(words.map((w) => w.word)).toEqual(['G71', 'N', 'P', 'Q', 'U', 'W', 'F'])
    expect(words[0]?.text).toContain('纵向粗车循环')
    expect(words.at(-1)?.text).toContain('mm/rev')
  })
})

describe('Simplified Chinese validation', () => {
  afterEach(() => setValidationLanguage('en'))

  it('gives a localized Zod error at the same field path after switching languages', () => {
    const data = { ...machineConfig('romi-gl250-m'), axes: [] }
    const issue = (lang: string) => {
      setValidationLanguage(lang)
      const result = loadMachine(data, '配置.json')
      if (result.ok) throw new Error('Expected an axes validation error')
      return result.issues[0]
    }
    const en = issue('en')
    const zh = issue('zh-CN')
    expect(zh).toMatchObject({ source: '配置.json', path: 'axes', kind: 'schema' })
    expect(zh?.message).toMatch(chinese)
    expect(zh?.message).not.toBe(en?.message)
    expect(issue('en')).toEqual(en)
  })

  it('reports the location of invalid JSON in Chinese without including its content', () => {
    setValidationLanguage('zh-CN')
    const r = loadMachine('{\n"bad": 1,}', '配置.json')
    if (r.ok) throw new Error('Expected invalid JSON')
    expect(r.issues[0]).toMatchObject({ source: '配置.json', kind: 'invalid-json' })
    expect(r.issues[0]?.message).toMatch(/第 2 行|字符偏移量 11/)
    expect(r.issues[0]?.message).not.toContain('bad')
  })

  it('falls back to a Chinese hint when JSON.parse only reports an invalid token', () => {
    setValidationLanguage('zh-CN')
    const r = loadMachine('{\n"bad": }')
    if (r.ok) throw new Error('Expected invalid JSON')
    expect(r.issues[0]?.message).toMatch(chinese)
    expect(r.issues[0]?.message).not.toContain('bad')
  })
})
