import { describe, expect, it } from 'vitest'
import { programTemplate, simulate } from '../src/core'
import { translate, type Language } from '../src/i18n'
import { templateTexts } from '../src/renderer/documentStart'
import { alarmConfig, controlConfig, machineConfig } from './helpers/configs'

describe.each(['romi-gl300', 'romi-d600', 'siemens-840d-mill', 'siemens-840d-lathe'])('Chinese teaching programs on %s', id => {
  it.each(['plain', 'parametric'] as const)('preserves comments without altering %s motion', kind => {
    const machine = machineConfig(id)
    const control = controlConfig(machine.defaultControl)
    const alarms = control.alarms ? alarmConfig(control.alarms) : null
    function create(lang: Language) {
      const text = programTemplate(machine, control, kind, 25, templateTexts(key => translate(lang, key)))
      return { text, result: simulate({ text, machine, control, alarms }) }
    }
    const zh = create('zh-CN')
    expect(zh.text).toContain('新建程序')
    if (id.startsWith('siemens')) expect(zh.text.startsWith('; 新建程序')).toBe(true)
    if (id === 'romi-gl300') expect(zh.text).toContain('O0025 (新建程序);')
    expect(zh.result.finished).toBe(true)
    expect(zh.result.moves).toEqual(create('en').result.moves)
  })
})
