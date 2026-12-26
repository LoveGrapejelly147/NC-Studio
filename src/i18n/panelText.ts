import type { Control, Machine } from '../core/config/schema'
import type { Language } from './index'

// These enum values are also configuration identifiers and must never be rewritten on disk.
export const axesZh: Record<Machine['kinematics'], string> = {
  'lathe-xz': 'X/Z 轴',
  'lathe-xzc': 'X/Z/C 轴',
  'lathe-xyzc': 'X/Y/Z/C 轴',
  'mill-xyz': 'X/Y/Z 轴',
  'mill-xyza': 'X/Y/Z/A 轴',
  'mill-5axis': '五轴'
}

export const macrosZh: Record<Control['dialect']['macro'], string> = {
  'fanuc-b': 'FANUC Macro B',
  'linuxcnc-o': 'LinuxCNC O 代码',
  siemens: 'SINUMERIK',
  none: '无'
}

export const familiesZh: Record<Control['family'], string> = {
  fanuc: 'FANUC',
  haas: 'Haas',
  siemens: 'Siemens',
  heidenhain: 'HEIDENHAIN',
  mazak: 'Mazak',
  mitsubishi: 'Mitsubishi',
  linuxcnc: 'LinuxCNC',
  grbl: 'Grbl',
  gsk:'广州数控',
  hnc:'华中数控',
  generic: '通用'
}

const keyNames = new Map([
  ['ALL', '综合位置'],
  ['PROGRM', '程序'],
  ['CHECK', '程序检查'],
  ['OFFSET', '刀具补偿'],
  ['WORK', '工件坐标系'],
  ['SYSTEM', '系统设置'],
  ['ALARM', '报警信息'],
  ['GRAPH', '图形显示'],
  ['CYCLE START / FEED HOLD', '循环启动 / 进给保持'],
  ['RESET', '复位']
])

/** Keep the physical key name available alongside the explanation. */
export function panelKeyText(key: string, lang: Language): string {
  const description = lang === 'zh-CN' ? keyNames.get(key) : undefined
  return description ? `${key}（${description}）` : key
}
