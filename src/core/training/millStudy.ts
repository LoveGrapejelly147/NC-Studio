import { keepStockOnTable, stockSize, workZero, type Stock, type WorkOffsets } from '../config/project'
import type { Machine, ToolLibrary } from '../config/schema'
import { tableLayout, type TableLayout } from '../fixtures'
import { createHeightfield, cutHeightfield, stockOrigin, type Heightfield } from '../removal'
import { holderOf, holderOutline } from '../tooling'
import type { Move, Vec3 } from '../types'

export interface MillJob {
  machine: Machine
  stock: Stock
  tools: ToolLibrary | null
  workOffsets: WorkOffsets
}

export interface Plate {
  width: number
  length: number
  thick: number
  /** X/Y of the plate centre, and Z of the fixed seat, in machine space. */
  x: number
  y: number
  seat: number
}

export function plateOf({ stock, workOffsets }: MillJob): Plate {
  const o = stockOrigin(stock, workZero(workOffsets, stock.workOffset ?? 'G54', false))
  const base = workOffsets['G54']
  const { x, y, z } = stockSize(stock)
  return { width: x, length: y, thick: z, x: (base?.X ?? 0) + o[0] + x / 2, y: (base?.Y ?? 0) + o[1] + y / 2, seat: (base?.Z ?? 0) + o[2] - z }
}

export function replacePlate(job: MillJob, plate: Plate): Stock {
  const { width, length, thick, x, y, seat } = plate
  const { machine, stock, workOffsets } = job
  const table = machine.table
  if (![x, y, seat, width, length, thick].every(Number.isFinite) || Math.min(width, length, thick) <= 0) throw Error('板料尺寸需为正，且位置必须是有限数值。')
  if (table && (
    Math.abs(x - (table.center?.X ?? 0)) + width / 2 > table.length / 2 ||
    Math.abs(y - (table.center?.Y ?? 0)) + length / 2 > table.width / 2
  )) throw Error('板料超出工作台范围，请检查尺寸和装夹位置。')
  if (length >= 250 || (table?.top !== undefined && (seat < table.top + 40 || seat > table.top + 300))) throw Error('超出教学平口钳开口或钳座高度范围。')
  const o = workOffsets[stock.workOffset ?? 'G54'] ?? {}
  return { ...stock, x: width, y: length, z: thick, offset: {
    X: x - width / 2 - (o.X ?? 0), Y: y - length / 2 - (o.Y ?? 0), Z: seat + thick - (o.Z ?? 0)
  } }
}

export function shiftZero(job: MillJob, key: string, position: Vec3) {
  if (!/^G5[4-9]$/.test(key) || !position.every(Number.isFinite)) throw Error('请选择有效的工件坐标和位置。')
  const [X,Y,Z] = position
  const workOffsets = { ...job.workOffsets, [key]: { ...job.workOffsets[key], X, Y, Z } }
  return { workOffsets, stock: keepStockOnTable(job.stock, job.workOffsets, workOffsets) }
}

/** A handwheel moves the actual tip in drawing space. Z travel applies to
 * the gauge line, not to the tip. No virtual stock removal in handwheel mode. */
export function travelMessage(machine: Machine, machineXYZ: Vec3) {
  for (const [i, name] of ['X','Y','Z'].entries()) {
    const axis = machine.axes.find(a => a.name === name)
    const v = machineXYZ[i]
    if (axis && v !== undefined && (!Number.isFinite(v) || v < axis.min - 1e-6 || v > axis.max + 1e-6))
      return name + ' 轴超程，机床坐标 ' + v.toFixed(3) + '，范围 ' + String(axis.min) + ' 至 ' + String(axis.max) + ' mm。'
  }
  return ''
}

export function workToMachine(tip: Vec3, offsets: WorkOffsets, gauge: number): Vec3 {
  const zero = offsets.G54
  return [tip[0] + (zero?.X ?? 0), tip[1] + (zero?.Y ?? 0), tip[2] + (zero?.Z ?? 0) + gauge]
}

export function occupancy(move: Move | undefined, library: ToolLibrary | null) {
  const change = move?.millExchange
  const spindle = move?.state.tool ?? 0
  const hand = change?.phase === 'transfer' ? change.to : 0
  const occupied = library?.tools.map(tool => tool.number).filter(n => n !== spindle && n !== hand) ?? []
  return { spindle, hand, occupied }
}

export type Contact = {
  index: number
  line: number
  tool: number
  part: '刀具' | '刀柄'
  target: '工件' | '活动钳口' | '固定钳口' | '钳座' | '工作台'
  point: Vec3
}
type Box = { target: Contact['target']; x: [number,number]; y: [number,number]; z: [number,number] }
interface Cylinder { part: Contact['part']; radius: number; low: number; high: number; ball?: boolean }

function fixtureBoxes(table: TableLayout, jawRise: number) {
  const [x,y] = table.center
  const boxes: Box[] = [{ target: '工作台', x: [x - table.length/2, x + table.length/2], y: [y - table.width/2, y + table.width/2], z: [table.top - table.height, table.top] }]
  const v = table.vise
  if (v) {
    // Dimensions follow Fixtures.tsx. Jaw plate 6 + carrier 32, display gap 0.6.
    const [front, back] = v.y
    boxes.unshift(
      { target:'活动钳口', x:v.x, y:[front - 38.6, front - .6], z:[v.seat,v.jawTop + jawRise] },
      { target:'固定钳口', x:v.x, y:[back + .6, back + 38.6], z:[v.seat,v.jawTop + jawRise] },
      { target:'钳座', x:v.x, y:[front - 78.6, back + 38.6], z:[v.base,v.seat - .6] }
    )
  }
  return boxes
}

function againstBox([x,y,z]: Vec3, c: Cylinder, box: Box) {
  if (z+c.low >= box.z[1] || z+c.high <= box.z[0]) return false
  const dx = Math.max(box.x[0]-x,x-box.x[1],0)
  const dy = Math.max(box.y[0]-y,y-box.y[1],0)
  return dx*dx + dy*dy < c.radius*c.radius - 1e-8
}

/** Current stock, including cuts from prior moves. Ignore exact tangencies. */
function againstPart([x,y,z]: Vec3, c: Cylinder, h: Heightfield) {
  const lower = z + c.low
  if (lower >= h.top - 1e-5 || z+c.high <= h.bottom) return false
  const i0 = Math.max(0, Math.ceil((x - c.radius - h.x0)/h.cell))
  const i1 = Math.min(h.nx - 1, Math.floor((x + c.radius - h.x0)/h.cell))
  const j0 = Math.max(0, Math.ceil((y - c.radius - h.y0)/h.cell))
  const j1 = Math.min(h.ny - 1, Math.floor((y + c.radius - h.y0)/h.cell))
  for (let j = j0; j <= j1; j++) {
    const dy = h.y0 + j*h.cell - y
    for (let i = i0; i <= i1; i++) {
      const dx = h.x0 + i*h.cell - x
      const square = c.radius*c.radius - dx*dx - dy*dy
      if (square <= 1e-8) continue
      const level = h.heights[j*h.nx+i] ?? h.bottom
      const floor = c.ball ? lower + c.radius - Math.sqrt(square) : lower
      if (level > h.bottom + 1e-5 && floor < level - 1e-5) return true
    }
  }
  return false
}

function bodies(toolNumber: number, tools: ToolLibrary | null, short?: number) {
  const tool = tools?.tools.find(t=>t.number===toolNumber)
  if (!tool) return []
  const length = short ?? tool.length
  const cylinders: Cylinder[] = [{part:'刀具', radius:tool.diameter/2, low:0, high:length, ball:tool.type==='ball-endmill'}]
  const holder = holderOf(tool, tools, false)
  if (holder) {
    const profile=holderOutline(holder, length)
    for (let i=1;i<profile.length;i++){
      const a=profile[i-1], b=profile[i]
      if (a && b && b[1]>a[1]) cylinders.push({part:'刀柄', radius:Math.max(a[0],b[0]), low:a[1], high:b[1]})
    }
  }
  return cylinders
}

export type StudyOptions = { jawRise?: number; short?: number; last?: number; afterFeed?: (index: number, h: Heightfield) => void }
export type CuttingKind = '切削' | '空走' | '异常入料' | '换刀' | '停留'
export function studyMill(job: MillJob, moves: readonly Move[], options: StudyOptions = {}) {
  const { machine, workOffsets, tools, stock } = job
  const zero = workZero(workOffsets, stock.workOffset ?? 'G54', false)
  const h = createHeightfield(stock,zero)
  const table = tableLayout(machine, stock, workOffsets, zero)
  const fixtures = table ? fixtureBoxes(table, options.jawRise ?? 0) : []
  const kinds: CuttingKind[] = []
  const hits: Contact[] = []
  const limit = Math.min(moves.length-1, options.last ?? moves.length-1)
  const catalog = new Map(tools?.tools.map(t=>[t.number, bodies(t.number, tools, options.short)]))
  const balls = new Set(tools?.tools.filter(t=>t.type==='ball-endmill').map(t=>t.number))
  let travel = ''
  let incomplete = false
  let stepsLeft = 120000
  for (let index=0;index<=limit;index++) {
    const m=moves[index]
    if (!m) continue
    const q=m.machinePosition
    if (!travel) {
      const warning = travelMessage(machine,[q.X,q.Y,q.Z])
      if (warning) travel='L'+String(m.line+1)+' '+warning
    }
    if (m.kind==='dwell') {
      kinds.push(m.millExchange ? '换刀' : '停留')
      continue
    }
    const path=m.toolCenter ?? m.points
    const tool=m.state.tool
    const checkStock = m.kind==='rapid' || !m.state.spindleOn
    const geometry=catalog.get(tool) ?? []
    if(!geometry.length && m.kind==='feed') incomplete=true
    let interference=false
    // The same piecewise path the viewport displays. Limit untrusted, very
    // long programs explicitly instead of reporting a partial scan as clear.
    scan: for(let i=1;i<path.length;i++) {
      const a=path[i-1], b=path[i]
      if(!a || !b || !geometry.length)continue
      if(Math.min(a[2], b[2])>=Math.max(h.top,(table?.vise?.jawTop ?? h.top)+(options.jawRise??0)))continue
      const n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]) / .5))
      for(let k=0;k<=n;k++) {
        if(--stepsLeft<0){incomplete=true;break scan}
        const p:Vec3=[a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n,a[2]+(b[2]-a[2])*k/n]
        for(const body of geometry){
          const fixture=fixtures.find(box=>againstBox(p,body,box))
          const touches=(body.part==='刀柄'||checkStock) && againstPart(p,body,h)
          if(fixture || touches){
            hits.push({index,line:m.line,tool,part:body.part,target:fixture?.target ?? '工件',point:p})
            interference=true
            break scan
          }
        }
      }
    }
    const cut = cutHeightfield(h,m,balls.has(tool))
    if(m.kind==='feed')options.afterFeed?.(index,h)
    kinds.push(interference || (cut && !m.state.spindleOn) ? '异常入料' : cut ? '切削' : '空走')
  }
  return { h, kinds, hits, travel, incomplete }
}

/** Sample a point on the actual topography. No extrapolation beyond the plate. */
export function surfacePoint(h: Heightfield, x: number, y: number): Vec3 | null {
  const i=Math.round((x-h.x0)/h.cell), j=Math.round((y-h.y0)/h.cell)
  if(!Number.isFinite(i) || !Number.isFinite(j) || i<0 || i>=h.nx || j<0 || j>=h.ny)return null
  return [h.x0+i*h.cell,h.y0+j*h.cell,h.heights[j*h.nx+i] ?? h.top]
}

export function sectionAt(h: Heightfield, y: number) {
  const j=Math.round((y-h.y0)/h.cell)
  if(!Number.isFinite(j) || j<0 || j>=h.ny)return []
  return Array.from({length:h.nx},(_,i)=>[h.x0+i*h.cell,h.y0+j*h.cell,h.heights[j*h.nx+i] ?? h.top] as Vec3)
}

/** Connected span of the flat-bottom cut containing X0. Report both edges
 * at sampled grid centres, with the finite resolution visible to the user. */
export function centreSlot(h: Heightfield, y: number) {
  const row=sectionAt(h,y), mid=Math.round(-h.x0/h.cell)
  const z=row[mid]?.[2]
  if (z===undefined || z>=h.top-1e-5) return null
  let i=mid,j=mid
  while (i>0 && Math.abs((row[i-1]?.[2] ?? Infinity)-z)<1e-5)i--
  while (j<row.length-1 && Math.abs((row[j+1]?.[2] ?? Infinity)-z)<1e-5)j++
  if(i===0 || j===row.length-1)return null
  const left=h.x0+i*h.cell,right=h.x0+j*h.cell
  return {left,right,width:right-left,depth:h.top-z,centre:(left+right)/2,resolution:h.cell}
}
