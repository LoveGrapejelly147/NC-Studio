import type { ToolOffset } from '../core/config/project'
import type { Diagnostic } from '../core/types'
import { translate, type Language } from './index'

// The interpreter emits these details in English. Localize only known messages,
// retaining numbers, address words, expressions and the user's own #3000 text.
const details = new Map([
  ['number expected', '此处需要数值'],
  ['division by zero', '除数不能为零'],
  ['MOD by zero', 'MOD 运算的除数不能为零'],
  ['invalid expression', '表达式无效'],
  ['unexpected text after the expression', '表达式后有多余字符'],
  ['THEN only accepts a variable assignment', 'THEN 后只能给变量赋值'],
  ['IF without GOTO or THEN', 'IF 后缺少 GOTO 或 THEN'],
  ['WHILE without DOn', 'WHILE 后缺少 DO 和循环编号']
])

function chineseDetail(detail: string): string {
  const known = details.get(detail)
  if (known) return known
  const expected = /^expected "([^"]+)"$/.exec(detail)
  if (expected) return `缺少“${expected[1]}”`
  const limit = /^more than (\d+) levels of \[ \]$/.exec(detail)
  if (limit) return `方括号 [ ] 嵌套超过 ${limit[1]} 层`
  const func = /^([A-Z]+) is not a macro function$/.exec(detail)
  if (func) return `${func[1]} 不是宏函数`
  return detail
}

const offsetLabels: Record<keyof ToolOffset, string> = {
  length: '长度 H',
  lengthWear: '长度磨损',
  radius: '半径 D',
  radiusWear: '半径磨损',
  x: 'X 几何补偿',
  xWear: 'X 磨损',
  lessonDiameterShift: '教学等效直径偏置',
  z: 'Z 几何补偿',
  zWear: 'Z 磨损',
  nose: '刀尖圆弧半径 R',
  noseWear: '刀尖圆弧半径磨损',
  tip: '刀尖方向 T'
}

function chineseOffsets(values: string): string {
  return values.split(', ').map((pair) => {
    const index = pair.indexOf(' ')
    const key = pair.slice(0, index)
    return index > 0 && Object.hasOwn(offsetLabels, key)
      ? offsetLabels[key as keyof ToolOffset] + pair.slice(index)
      : pair
  }).join('，')
}

export function diagnosticText({ code, params }: Diagnostic, lang: Language): string {
  const key = `diag.${code}` as const
  if (lang === 'zh-CN' && params) {
    if (code === 'tool-offset-set' && typeof params.values === 'string') {
      return translate(lang, key, { ...params, values: chineseOffsets(params.values) })
    }
    if (typeof params.detail === 'string') {
      return translate(lang, key, { ...params, detail: chineseDetail(params.detail) })
    }
  }
  return translate(lang, key, params)
}
