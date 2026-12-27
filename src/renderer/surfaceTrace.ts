import { surfaceCuts } from './surfaceCuts'
import { previewFits } from '../core/helixBudget'
import { createHeightfield, createProfile, cutHeightfield, cutProfile, hasLiveCuts, surfaceRadius, type Vec3 } from '@core/index'
import type { MeasurePart } from './geometry/measure'

export interface SurfaceTrace {
  point: Vec3
  candidates: number[]
  reason: string
}

// Re-run the same material model used by Machining. Only a move that actually
// removed material at the sampled cell can be credited. Never use a nearby rapid.
export function traceSurface(part: MeasurePart | null, point: Vec3): SurfaceTrace {
  const unknown = (reason: string): SurfaceTrace => ({ point, candidates: [], reason: '来源未知 · ' + reason })
  if (!part || part.index < 0) return unknown('此时没有切削记录')
  if (part.lathe && hasLiveCuts(part.moves)) return unknown('动力刀的周向表面未建立索引')
  const { stock, zero, moves, lathe } = part
  const p = lathe ? createProfile(stock, zero) : null
  const h = lathe ? null : createHeightfield(stock, zero)
  const [x, y, z] = point
  const cell = p?.cell ?? h?.cell ?? 0
  const i = p ? Math.round((p.face - z) / cell) : Math.round((x - (h?.x0 ?? 0)) / cell)
  const j = h ? Math.round((y - h.y0) / cell) : 0
  if (i < 0 || j < 0 || (h && (i >= h.nx || j >= h.ny))) return unknown('选点不在毛坯范围')
  const value = () => (p ? p.radii[i] : h?.heights[j * h.nx + i])
  let before = value()
  if (before === undefined) return unknown('选点不在毛坯范围')
  const history: {index:number;radius:number}[] = []
  const theta = Math.atan2(y,x)
  const candidates: number[] = []
  const sampled = p ? Math.hypot(x, y) : z
  for (let k = 0; k <= Math.min(part.index, moves.length - 1); k++) {
    const m = moves[k]
    if (m?.kind !== 'feed') continue
    if (h) cutHeightfield(h, m, part.ballTools.has(m.state.tool))
    if (p) cutProfile(p, m)
    const after = value()
    if (p && after !== undefined) {
      const radius = surfaceRadius(after, p.threads, z, theta)
      if (!history.length || history.at(-1)?.radius !== radius) history.push({index:k, radius})
    } else if (after !== undefined && after < before - 1e-7) {
      candidates.push(k)
      before = after
    }
  }
  if (p) {
    if (!previewFits(p.threads, cell)) return unknown('螺纹超出可追溯范围')
    const cuts = surfaceCuts(history, p.radius, sampled, 1.5 * cell)
    if (cuts.length) return { point, candidates: cuts, reason: '' }
    if (Math.abs((history.at(-1)?.radius ?? p.radius) - sampled) > 1.5 * cell) return unknown('选点与切削表面不符')
  }
  if (!candidates.length) return unknown('选中的是原始表面')
  if (Math.abs(before - sampled) > 1.5 * cell) return unknown('侧面或台阶边界无法由单一网格判定')
  return { point, candidates, reason: '' }
}
