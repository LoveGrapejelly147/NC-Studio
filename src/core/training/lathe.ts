import { stockSize, type Stock, type ToolOffset, type ToolOffsets, type WorkOffsets } from '../config/project'
import type { Machine, ToolLibrary } from '../config/schema'
import { createProfile, cutProfile, stockOrigin, type TurnProfile } from '../removal'
import { chuckGeometry, findChuckCollisions, findTailstockCollisions } from '../tooling'
import type { Move, Vec3 } from '../types'

export const TEACHING_LATHE = 'nc-training-lathe'
export type LatheSetup = { stock: Stock | null; tools: ToolLibrary | null; toolOffsets: ToolOffsets; workOffsets: WorkOffsets }
export type LatheMode = 'diameter' | 'radius'
export const roundMm = (n: number) => Math.round(n * 1e5) / 1e5
export const radial = (x: number, mode: LatheMode) => x / (mode === 'diameter' ? 2 : 1)
export const shownX = (r: number, mode: LatheMode) => r * (mode === 'diameter' ? 2 : 1)
export const latheHome = (machine: Machine, offsets: WorkOffsets): Vec3 => [
  -(offsets['G54']?.X ?? -(machine.toolChangePosition.X ?? 0)) / 2, 0,
  -(offsets['G54']?.Z ?? -(machine.toolChangePosition.Z ?? 0))
]

/** Only the declared teaching model has a 5 mm minimum axial engagement. */
export function stockProblem(machine: Machine, diameter: number, stick: number, grip: number) {
  const max = machine.chuck?.jawLength ?? 25
  const { min, max: xMax } = machine.axes.find(a => a.name === 'X') ?? { min: -142, max: 0 }
  if (![diameter, stick, grip].every(Number.isFinite)) return '棒料参数必须为有效数字。'
  if (diameter <= 0 || diameter > xMax - min) return '棒料直径超出 X 轴教学行程。'
  if (grip < 5 || grip > max) return '卡爪夹持长度应在 5 到 ' + String(max) + ' mm 内。'
  const z = machine.axes.find(a => a.name === 'Z')
  const axial = z ? z.max - z.min - (machine.toolChangePosition.Z ?? 0) : 200
  if (stick <= 0 || stick + grip > axial) return '伸出无效。伸出与夹持之和应在轴向工作区 ' + String(axial) + ' mm 内。'
  return ''
}

export function toolProblem(setup: LatheSetup, slot: number, offset?: ToolOffset) {
  const tool = setup.tools?.tools.find(t => t.number === slot)
  const label = '刀位 T' + String(slot).padStart(2, '0')
  if (!tool) return label + ' 缺刀，请核对刀塔与刀具库。'
  if (tool.type === 'turning-insert' || tool.type === 'boring-bar' || tool.type === 'grooving' || tool.type === 'threading') {
    const table = offset ?? setup.toolOffsets[String(tool.offset ?? slot)]
    const tip = table?.tip ?? tool.tipDirection ?? 3
    if (!Number.isInteger(tip) || tip < 1 || tip > 9 || (tool.tipDirection !== undefined && tip !== tool.tipDirection)) {
      return label + ' 刀尖朝向与刀具定义不一致。'
    }
    const nose = (table?.nose ?? tool.cornerRadius ?? tool.diameter / 2) + (table?.noseWear ?? 0)
    if (!(nose > 0) || nose > tool.diameter / 2 + 1e-6) return label + ' 刀尖半径应大于零且不超过刀具定义的半径。'
  }
  return ''
}

/** Conservative teaching proxy, based on the 12 mm insert seat in TurningTool. */
export function changeProblem(stock: Stock, zero: Vec3, machine: Machine, tip: Vec3) {
  const c = chuckGeometry(stock, zero, machine.chuck)
  const r = Math.hypot(tip[0], tip[1]) - 12
  const z = tip[2] - 12
  if (z < c.face && r < c.bodyRadius) return '换刀扫掠区与卡盘体干涉。'
  if (z < c.face + c.grip && r < c.jawOuter) return '换刀扫掠区与卡爪干涉。'
  if (z < stockOrigin(stock, zero)[2] && r < c.barRadius) return '换刀空间不足，刀塔扫掠区与棒料干涉。'
  return ''
}

/** G54 X is a diameter. Manual coordinates in the drawing frame use radial X. */
export function travelProblem(machine: Machine, offsets: WorkOffsets, tip: Vec3, table?: ToolOffset) {
  const home = latheHome(machine, offsets)
  for (const axis of machine.axes) {
    if (axis.name !== 'X' && axis.name !== 'Z') continue
    const n = axis.name === 'X' ? (tip[0] - home[0]) * 2 + (table?.x ?? 0) : tip[2] - home[2] + (table?.z ?? 0)
    if (!Number.isFinite(n) || n < axis.min - 1e-6 || n > axis.max + 1e-6) return axis.name + ' 轴超程，机床坐标范围 ' + String(axis.min) + ' 至 ' + String(axis.max) + ' mm。'
  }
  return ''
}

/** Reject a segment entering the chuck envelope, even if both endpoints clear it. */
export function manualProblem(machine: Machine, setup: LatheSetup, zero: Vec3, from: Vec3, to: Vec3, slot: number, rapid = true) {
  const stock = setup.stock
  if (!stock || stock.shape !== 'cylinder') return '请先装夹圆棒。'
  const tool = setup.tools?.tools.find(t => t.number === slot)
  const issue = toolProblem(setup, slot) || travelProblem(machine, setup.workOffsets, to, setup.toolOffsets[String(tool?.offset ?? slot)])
  if (issue) return issue
  const c = chuckGeometry(stock, zero, machine.chuck)
  const r = tool?.cornerRadius ?? (tool?.diameter ?? 0) / 2
  const front = stockOrigin(stock, zero)[2]
  const count = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / 0.25))
  for (let i = 1; i <= count; i++) {
    const x = Math.abs(from[0] + (to[0] - from[0]) * i / count)
    const z = from[2] + (to[2] - from[2]) * i / count
    if (z < c.face && x < c.bodyRadius + r) return '手动路径与卡盘体干涉。'
    if (z < c.face + c.grip && x < c.jawOuter + r) return '手动路径进入卡爪包络。'
    if (rapid && x < c.barRadius && z < front - 1e-6 && (x < Math.abs(from[0]) || z < from[2])) return '快速移动将进入棒料，已阻止该动作。'
  }
  return ''
}

export function checkLathe(machine: Machine, setup: LatheSetup, moves: readonly Move[], zero: Vec3, lines: readonly string[]) {
  const stock = setup.stock
  if (stock?.shape !== 'cylinder') return '请使用圆棒毛坯。'
  const dims = stockSize(stock)
  const grip = stock.grip ?? chuckGeometry(stock, zero, machine.chuck).grip
  const invalid = stockProblem(machine, dims.diameter, dims.length - grip, grip)
  if (invalid) return invalid
  let last = 0
  let previous = latheHome(machine, setup.workOffsets)
  const limit = machine.turret?.positions ?? 8
  for (const m of moves) {
    const slot = m.state.tool
    const label = 'L' + String((m.line + 1)) + ' · '
    if (slot !== last && slot > 0) {
      let t = m.line
      // Tie the diagnosis to the T command, not to the subsequent motion.
      for (; t >= 0; t--) {
        const source = (lines[t] ?? '').replace(/\([^)]*\)/g, '')
        const word = /T(\d+)/i.exec(source)?.[1]
        if (word && (Number(word) >= 100 ? Math.floor(Number(word) / 100) : Number(word)) === slot) break
      }
      const fault = slot > limit ? '刀塔没有 T' + String(slot) + ' 刀位。' :
        toolProblem(setup, slot, setup.toolOffsets[String(m.state.offset)]) || changeProblem(stock, zero, machine, previous)
      if (fault) return 'L' + String(((t < 0 ? m.line : t) + 1)) + ' · ' + fault
    }
    if (m.kind === 'feed' && !slot) return label + '进给前尚未选择刀具。'
    if (m.thread && !(m.state.feed > 0)) return label + '螺纹导程 F 应大于零。'
    last = slot
    for (const p of m.points) {
      // The first point is the existing machine reference, before the first
      // tool offset comes into effect. All programmed targets still get checked.
      if (m === moves[0] && p === m.points[0] && m.kind === 'rapid' &&
          Math.abs(p[0]-previous[0]) < 1e-6 && Math.abs(p[2]-previous[2]) < 1e-6) continue
      const problem = travelProblem(machine, setup.workOffsets, p, setup.toolOffsets[String(m.state.offset)])
      if (problem) return label + problem
    }
    previous = m.points.at(-1) ?? previous
  }
  const chuck = findChuckCollisions(moves, stock, zero, machine.chuck)[0]
  const tail = findTailstockCollisions(moves, stock, zero, machine.tailstock)[0]
  const hit = [chuck, tail].filter(v => v !== undefined).sort((a,b) => a.moveIndex - b.moveIndex)[0]
  return hit ? 'L' + String((hit.line + 1)) + ' · T' + String(hit.tool) + ' 与' + (hit.part === 'tailstock' ? '尾座' : '卡爪或卡盘') + '干涉，Z ' + String(roundMm(hit.z)) : ''
}

export function parseMdi(source: string, from: Vec3, mode: LatheMode): { to: Vec3; rapid: boolean; feed?: number } | null {
  const text = source.trim().toUpperCase().replace(/;$/, '').replaceAll(/\s/g, '')
  const token = /([GXZUVF])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g
  const words = new Map<string, number>()
  let next = 0
  for (const match of text.matchAll(token)) {
    const key = match[1] ?? ''
    if (match.index !== next || words.has(key) || !Number.isFinite(Number(match[2]))) return null
    words.set(key, Number(match[2]))
    next += match[0].length
  }
  const code = words.get('G') ?? 0
  if (next !== text.length || (code !== 0 && code !== 1) || (code === 1 && !(Number(words.get('F')) > 0))) return null
  if (!['X','Z','U','V'].some(k => words.has(k)) || (words.has('X') && words.has('U')) || (words.has('Z') && words.has('V'))) return null
  const x = words.get('X') ?? (shownX(from[0], mode) + (words.get('U') ?? 0))
  const z = words.get('Z') ?? (from[2] + (words.get('V') ?? 0))
  return { to: [radial(x, mode), 0, z], rapid: code === 0, feed: words.get('F') }
}

export function setByTrial(old: ToolOffset, axis: 'x' | 'z', indicated: number, measured: number, mode: LatheMode): ToolOffset {
  const scale = axis === 'x' && mode === 'radius' ? 2 : 1
  return { ...old, [axis]: roundMm((old[axis] ?? 0) + scale * (indicated - measured)) }
}

/** The independent virtual trial blank is not the job's already-machined profile. */
export function trialCut(stock: Stock, zero: Vec3, axis: 'x' | 'z', chip: number, table: ToolOffset) {
  const origin = stockOrigin(stock, zero)
  const r = stockSize(stock).diameter / 2
  const depth = axis === 'x' ? chip - (table.xWear ?? 0) / 2 : chip - (table.zWear ?? 0)
  if (!(chip > 0 && chip < r && depth > 0 && depth < r)) throw Error('试切深度或磨损量无效。')
  const tip: Vec3 = axis === 'x' ? [r - depth, 0, origin[2] - 3] : [0, 0, origin[2] - depth]
  const indicated = axis === 'x' ? 2 * (r - chip) : -chip
  return { tip, indicated: roundMm(indicated), reading: roundMm(axis === 'x' ? 2 * tip[0] : tip[2] - origin[2]) }
}

export function latheProfile(stock: Stock, zero: Vec3, moves: readonly Move[], index: number) {
  const p = createProfile(stock, zero)
  for (let i = 0; i <= Math.min(index, moves.length - 1); i++) {
    const m = moves[i]
    if (m) cutProfile(p, m)
  }
  return p
}

export function sampleDiameter(p: TurnProfile, distance: number) {
  const at = Math.round(distance / p.cell)
  const r = p.radii[at]
  return distance < 0 || r === undefined ? null : { distance: roundMm(at * p.cell), value: roundMm(2 * r) }
}

/** Nearest resolved shoulder to a picked Z. Return the last sample on the smaller diameter. */
export function shoulder(p: TurnProfile, distance: number) {
  let best = Infinity
  let at: number | null = null
  for (let i=1; i<p.radii.length; i++) {
    const prev = p.radii[i-1] ?? 0, r = p.radii[i] ?? 0
    if (Math.abs(prev-r) < 0.2 || prev <= 0 || r <= 0) continue
    const x = (prev < r ? i-1 : i) * p.cell
    const d = Math.abs(x-distance)
    if (d < best && d <= Math.max(3, p.cell * 2)) { at = roundMm(x); best = d }
  }
  return at
}

/** Width of a flat-bottomed recess. Ends must both rise above the picked floor. */
export function groove(p: TurnProfile, distance: number) {
  const i = Math.round(distance / p.cell), value = p.radii[i]
  if (!value || i < 1) return null
  let a=i, b=i
  while (a > 0 && Math.abs((p.radii[a-1] ?? 0)-value) < 0.001) a--
  while (b < p.radii.length-1 && Math.abs((p.radii[b+1] ?? 0)-value) < 0.001) b++
  if (a === b || (p.radii[a-1] ?? 0) <= value || (p.radii[b+1] ?? 0) <= value) return null
  return { start: roundMm(a*p.cell), end: roundMm(b*p.cell), width: roundMm((b-a)*p.cell) }
}

export function threadRows(moves: readonly Move[], lines: readonly string[], face: number, back: number) {
  const rows: { index:number; line:number; pass:number; diameter:number; from:number; to:number; lead:number; length:number; increment:number | null }[]=[]
  const roots = new Map<number,number>()
  let turnedFace = face
  for (const m of moves) {
    const at = m.points.at(-1)
    if (m.thread && at) roots.set(m.line, Math.hypot(at[0],at[1]))
  }
  let lastLine=-1, lastRadius=0, pass=0
  moves.forEach((m,index) => {
    const a=m.points[0], b=m.points.at(-1)
    if (m.kind!=='feed' || !a || !b) return
    if (!m.thread) {
      if (m.state.spindleOn && a[2] === b[2] && a[0]*b[0] <= 0 && a[1] === 0 && b[1] === 0)
        turnedFace = Math.min(turnedFace, b[2])
      return
    }
    const radius = Math.hypot(b[0],b[1])
    let increment: number | null = null
    if (m.line !== lastLine) {
      pass=0
      const code=(lines[m.line] ?? '').replace(/\([^)]*\)/g,'')
      if (/G0?76/i.test(code)) {
        const p=Number(/P\s*([0-9.]+)/i.exec(code)?.[1])
        if (p > 0) increment=roundMm((Number.isInteger(p) ? p/1000 : p) - Math.abs(radius - (roots.get(m.line) ?? radius)))
      }
    } else increment=roundMm(Math.abs(lastRadius - radius))
    const low=Math.max(back, Math.min(a[2],b[2])), high=Math.min(turnedFace, Math.max(a[2],b[2]))
    rows.push({index,line:m.line,pass:++pass,diameter:roundMm(radius*2),from:a[2],to:b[2],lead:m.state.feed,length:roundMm(Math.max(0,high-low)),increment})
    lastRadius=radius
    lastLine=m.line
  })
  return rows
}
