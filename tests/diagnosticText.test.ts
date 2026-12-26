import { describe, expect, it } from 'vitest'
import { simulate, type Diagnostic } from '../src/core'
import { diagnosticText } from '../src/i18n/diagnosticText'
import { alarmConfig, controlConfig, machineConfig } from './helpers/configs'

describe('Diagnostic parameters', () => {
  it.each([
    ['#2=10/0', '除数不能为零', 'division by zero'],
    ['IF [1 EQ 1] #1=2', 'IF 后缺少 GOTO 或 THEN', 'IF without GOTO or THEN'],
    ['#1=FOO[1]', 'FOO 不是宏函数', 'FOO is not a macro function'],
    ['#1=[[[[[[1]]]]]]', '方括号 [ ] 嵌套超过 5 层', 'more than 5 levels of [ ]'],
    ['#1=SQRT[-4]', 'SQRT[-4]', 'SQRT[-4]']
  ])('localizes the actual alarm raised by %s without modifying the simulation result', (block, zh, en) => {
    const result = simulate({
      text: `%\nO0001;\n${block};\nM30;\n%`,
      machine: machineConfig('romi-gl250-m'),
      control: controlConfig('fanuc-0i-tf-system-b'),
      alarms: alarmConfig('fanuc-0i')
    })
    const d = result.stoppedBy
    if (!d) throw new Error('Expected a program alarm')
    expect(d.line).toBe(2)
    expect(diagnosticText(d, 'zh-CN')).toContain(zh)
    expect(diagnosticText(d, 'en')).toContain(en)
    expect(d.params?.detail).toBe(en)
  })

  it('localizes G10 length, radius and wear values without changing their signs', () => {
    const result = simulate({
      text: '%\nO0001\nG21 G17 G90 G40 G49\nG10 L10 P2 R124\nG10 L11 P2 R-0.05\nG10 L12 P2 R6\nG10 L13 P2 R0.1\nM30\n%',
      machine: machineConfig('romi-d600'),
      control: controlConfig('fanuc-0i-mf-romi-d')
    })
    const d = result.diagnostics.filter((item) => item.code === 'tool-offset-set').at(-1)
    if (!d) throw new Error('G10 did not set any offsets')
    expect(diagnosticText(d, 'zh-CN')).toContain('长度 H 124，长度磨损 -0.05，半径 D 6，半径磨损 0.1')
    expect(diagnosticText(d, 'en')).toContain('length 124, lengthWear -0.05, radius 6, radiusWear 0.1')
  })

  it('keeps unknown fields, messages and program comments unchanged', () => {
    const d: Diagnostic = { severity: 'info', line: 3, code: 'tool-offset-set', params: { n: 1, values: 'xWear -0.001, z 42, tip 3, extra 9' } }
    expect(diagnosticText(d, 'zh-CN')).toContain('X 磨损 -0.001，Z 几何补偿 42，刀尖方向 T 3，extra 9')
    expect(diagnosticText({ ...d, code: 'syntax-error', params: { detail: 'ABC XYZ' } }, 'zh-CN')).toContain('ABC XYZ')
    expect(diagnosticText({ ...d, code: 'macro-alarm', params: { num: 2, comment: 'division by zero' } }, 'zh-CN')).toContain('#3000=2 division by zero')
  })
})
