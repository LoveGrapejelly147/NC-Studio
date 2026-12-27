// Meshes of the stock being cut, and the replay of the cuts as playback moves: plain three.js
// geometry, so the 3D view only draws it and the tests can check it.
import { BufferAttribute, BufferGeometry, Color, Sphere, Uint32BufferAttribute, Vector2, Vector3 } from 'three'
import type { Heightfield, Hole, Move, TurnProfile } from '@core/index'
import { sharpLathe } from './sharpLathe'
import { activeThreadSpans, appendThreadSection, buffersToGeometry, type RawMeshBuffers } from './threadMesh'

/** Machined surfaces get a light, cool tint, so cut and raw stock read apart at a glance. */
export const cutColor = (base: string) => new Color(base).lerp(new Color('#bfe6ff'), 0.55)

export interface Replay<T> {
  model: T
  /** Index of the last move applied (-1: raw stock). */
  applied: number
  /** Bumped whenever the model changes, so memos and effects can follow it. */
  version: number
  /** Copies of the model taken on the way forward, by the index of the last move applied. */
  checkpoints: { applied: number; model: T }[]
}

// Outside React: the cut model is a cache, mutated as playback goes. Each program/stock/tools
// combination gets its own key, so a new one starts from the raw stock.
const replays = new WeakMap<object, Replay<unknown>>()

/** At most this many checkpoints per replay (each is a copy of the heightfield or profile). */
const MAX_CHECKPOINTS = 64
const MIN_CHECKPOINT_STEP = 16

/**
 * Forward: applies the moves not applied yet. Backward: restarts from the last checkpoint at or
 * before the index (raw stock if none), so seeking back in a long program does not replay it all.
 */
export function replayTo<T>(
  key: object,
  create: () => T,
  copy: (model: T) => T,
  apply: (model: T, m: Move) => boolean,
  moves: Move[],
  index: number
): Replay<T> {
  let r = replays.get(key) as Replay<T> | undefined
  if (!r) {
    r = { model: create(), applied: -1, version: 0, checkpoints: [] }
    replays.set(key, r)
  } else if (index < r.applied) {
    let cp: Replay<T>['checkpoints'][number] | undefined
    for (const c of r.checkpoints) if (c.applied <= index && (!cp || c.applied > cp.applied)) cp = c
    r.model = cp ? copy(cp.model) : create()
    r.applied = cp ? cp.applied : -1
    r.version++
  }
  // Multi-axis stock models are more expensive than a turned profile or Z map.
  const limit = typeof r.model === 'object' && r.model && 'faceMap' in r.model ? 6 : MAX_CHECKPOINTS
  const every = Math.max(MIN_CHECKPOINT_STEP, Math.ceil(moves.length / limit))
  let changed = false
  for (let k = r.applied + 1; k <= index; k++) {
    const m = moves[k]
    if (m && apply(r.model, m)) changed = true
    if ((k + 1) % every === 0 && !r.checkpoints.some((c) => c.applied === k)) r.checkpoints.push({ applied: k, model: copy(r.model) })
  }
  r.applied = Math.max(r.applied, index)
  if (changed) r.version++
  return r
}

export const copyHeightfield = (h: Heightfield): Heightfield => ({ ...h, heights: h.heights.slice() })
export const copyProfile = (p: TurnProfile): TurnProfile => ({
  ...p,
  radii: p.radii.slice(),
  threads: p.threads.map((t) => ({ ...t }))
})

/** Whether the hole's center is on this stock (a program can drill parts in other vises too). */
const onStock = (h: Heightfield, hole: Hole) =>
  hole.x >= h.x0 && hole.x <= h.x0 + (h.nx - 1) * h.cell && hole.y >= h.y0 && hole.y <= h.y0 + (h.ny - 1) * h.cell

/** Cells drawn at the hole's bottom: inside it and one cell around, so no slanted triangle shows in it. */
export function seatHole(floor: Float32Array, h: Heightfield, hole: Hole) {
  if (!onStock(h, hole)) return
  const reach = hole.radius + h.cell * 1.5
  const i0 = Math.max(0, Math.floor((hole.x - reach - h.x0) / h.cell))
  const i1 = Math.min(h.nx - 1, Math.ceil((hole.x + reach - h.x0) / h.cell))
  const j0 = Math.max(0, Math.floor((hole.y - reach - h.y0) / h.cell))
  const j1 = Math.min(h.ny - 1, Math.ceil((hole.y + reach - h.y0) / h.cell))
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      if (Math.hypot(h.x0 + i * h.cell - hole.x, h.y0 + j * h.cell - hole.y) > reach) continue
      const k = j * h.nx + i
      floor[k] = Math.min(floor[k] ?? Infinity, Math.max(h.bottom, hole.bottom))
    }
}

const HOLE_SEGMENTS = 40

/**
 * The drilled holes as real round holes: a straight wall from the bottom up to the surface around the
 * hole, and a ring on the surface that covers the cells' jagged edge (and the lowered seat under it).
 */
export function holeGeometry(holes: readonly Hole[], h: Heightfield, color: string) {
  const wall: number[] = []
  const rim: number[] = []
  const rimColor: number[] = []
  const raw = new Color(color)
  const cut = cutColor(color)
  const heightAt = (x: number, y: number) => {
    const i = Math.min(h.nx - 1, Math.max(0, Math.round((x - h.x0) / h.cell)))
    const j = Math.min(h.ny - 1, Math.max(0, Math.round((y - h.y0) / h.cell)))
    return h.heights[j * h.nx + i] ?? h.top
  }
  for (const hole of holes) {
    if (!onStock(h, hole)) continue
    const outer = hole.radius + h.cell * 2.6
    // The surface the hole was drilled from: the highest point just outside the ring
    let top = -Infinity
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      top = Math.max(top, heightAt(hole.x + Math.cos(a) * (outer + h.cell), hole.y + Math.sin(a) * (outer + h.cell)))
    }
    const bottom = Math.max(h.bottom, hole.bottom)
    if (top <= bottom) continue
    const c = top < h.top - 1e-3 ? cut : raw
    for (let k = 0; k < HOLE_SEGMENTS; k++) {
      const a0 = (k / HOLE_SEGMENTS) * Math.PI * 2
      const a1 = ((k + 1) / HOLE_SEGMENTS) * Math.PI * 2
      const p = (r: number, a: number, z: number) => [hole.x + Math.cos(a) * r, hole.y + Math.sin(a) * r, z]
      const [w0, w1, w2, w3] = [p(hole.radius, a0, bottom), p(hole.radius, a1, bottom), p(hole.radius, a1, top), p(hole.radius, a0, top)]
      wall.push(...w0, ...w1, ...w2, ...w0, ...w2, ...w3)
      const z = top + 0.01
      const [r0, r1, r2, r3] = [p(hole.radius, a0, z), p(outer, a0, z), p(outer, a1, z), p(hole.radius, a1, z)]
      rim.push(...r0, ...r1, ...r2, ...r0, ...r2, ...r3)
      for (let n = 0; n < 6; n++) rimColor.push(c.r, c.g, c.b)
    }
  }
  const walls = new BufferGeometry()
  walls.setAttribute('position', new BufferAttribute(new Float32Array(wall), 3))
  walls.computeVertexNormals()
  const rims = new BufferGeometry()
  rims.setAttribute('position', new BufferAttribute(new Float32Array(rim), 3))
  rims.setAttribute('color', new BufferAttribute(new Float32Array(rimColor), 3))
  rims.computeVertexNormals()
  return { walls, rims }
}

/**
 * Writes positions, normals and colors of the cells in the region (plus one cell around, whose
 * normals depend on them) and uploads only those rows to the GPU.
 */
export function writeCells(g: BufferGeometry, h: Heightfield, [i0, j0, i1, j1]: readonly [number, number, number, number], color: string, floor?: Float32Array) {
  const pos = g.getAttribute('position') as BufferAttribute
  const nor = g.getAttribute('normal') as BufferAttribute
  const col = g.getAttribute('color') as BufferAttribute
  const raw = new Color(color)
  const cut = cutColor(color)
  const at = (i: number, j: number) => {
    const k = Math.min(h.ny - 1, Math.max(0, j)) * h.nx + Math.min(h.nx - 1, Math.max(0, i))
    return Math.min(h.heights[k] ?? h.top, floor?.[k] ?? Infinity)
  }
  const ja = Math.max(0, j0 - 1)
  const jb = Math.min(h.ny - 1, j1 + 1)
  const ia = Math.max(0, i0 - 1)
  const ib = Math.min(h.nx - 1, i1 + 1)
  for (let j = ja; j <= jb; j++)
    for (let i = ia; i <= ib; i++) {
      const k = j * h.nx + i
      const z = at(i, j)
      pos.setXYZ(k, h.x0 + i * h.cell, h.y0 + j * h.cell, z)
      // Normal of a heightfield from its slopes (central differences): cheaper than computeVertexNormals
      const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * h.cell)
      const dy = (at(i, j + 1) - at(i, j - 1)) / (2 * h.cell)
      const n = 1 / Math.hypot(dx, dy, 1)
      nor.setXYZ(k, -dx * n, -dy * n, n)
      const c = z < h.top - 1e-3 ? cut : raw
      col.setXYZ(k, c.r, c.g, c.b)
    }
  // Whole rows ja…jb are one contiguous range of the buffers
  const start = ja * h.nx * 3
  const count = (jb - ja + 1) * h.nx * 3
  for (const a of [pos, nor, col]) {
    a.clearUpdateRanges()
    a.addUpdateRange(start, count)
    a.needsUpdate = true
  }
  // Each cell is split along the diagonal that follows the surface (the one whose corners differ
  // least), so edges of pockets and slots run straight instead of in a zigzag
  const index = g.getIndex()
  if (!index) return
  const idx = index.array as Uint32Array
  const qa = Math.max(0, ja - 1)
  const qb = Math.min(h.ny - 2, jb)
  for (let j = qa; j <= qb; j++)
    for (let i = 0; i + 1 < h.nx; i++) {
      const a = j * h.nx + i
      const b = a + 1
      const c = a + h.nx + 1
      const d = a + h.nx
      const o = (j * (h.nx - 1) + i) * 6
      if (Math.abs(at(i, j) - at(i + 1, j + 1)) <= Math.abs(at(i + 1, j) - at(i, j + 1))) idx.set([a, b, c, a, c, d], o)
      else idx.set([a, b, d, b, c, d], o)
    }
  index.clearUpdateRanges()
  index.addUpdateRange(qa * (h.nx - 1) * 6, (qb - qa + 1) * (h.nx - 1) * 6)
  index.needsUpdate = true
}

/** Linearly interpolates the 1D turned outer profile radius at axial position `z`. */
function sampleProfileRadius(p: TurnProfile, z: number): number {
  const f = (p.face - z) / p.cell
  const i0 = Math.min(p.radii.length - 1, Math.max(0, Math.floor(f)))
  const i1 = Math.min(p.radii.length - 1, i0 + 1)
  const r0 = p.radii[i0] ?? p.radius
  const r1 = p.radii[i1] ?? p.radius
  return r0 + (r1 - r0) * Math.min(1, Math.max(0, f - i0))
}

/** Removes redundant collinear points on straight cylinders/cones so non-threaded bar sections stay compact. */
function simplifyLathePoints(pts: Vector2[], stockRadius: number): Vector2[] {
  if (pts.length <= 2) return pts
  const out: Vector2[] = [pts[0] as Vector2]
  const isCut = (r: number) => r < stockRadius - 1e-3
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = out[out.length - 1] as Vector2
    const p = pts[i] as Vector2
    const b = pts[i + 1] as Vector2
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    const dist = len > 1e-9 ? Math.abs(dx * (a.y - p.y) - dy * (a.x - p.x)) / len : Math.hypot(p.x - a.x, p.y - a.y)
    if (dist > 1e-4 || isCut(p.x) !== isCut(a.x) || isCut(p.x) !== isCut(b.x)) out.push(p)
  }
  out.push(pts[pts.length - 1] as Vector2)
  return out
}

/** Appends a sharpLathe segment (in Y-axis convention) into `out` and disposes the temporary lathe geometry. */
function appendLatheSegment(out: RawMeshBuffers, pts: Vector2[], stockRadius: number, raw: Color, cut: Color): void {
  if (pts.length < 2) return
  // LatheGeometry faces outward when the profile goes up its axis: from back (-Z) to face (+Z)
  const g = sharpLathe(simplifyLathePoints(pts, stockRadius).reverse(), 72)
  const pos = g.getAttribute('position') as BufferAttribute
  const nor = g.getAttribute('normal') as BufferAttribute
  const idx = g.getIndex()
  const push = (k: number) => {
    const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k)
    const nx = nor.getX(k), ny = nor.getY(k), nz = nor.getZ(k)
    const nLen = Math.hypot(nx, ny, nz) || 1
    const c = Math.hypot(x, z) < stockRadius - 1e-3 ? cut : raw
    out.pos.push(x, y, z)
    out.nor.push(nx / nLen, ny / nLen, nz / nLen)
    out.col.push(c.r, c.g, c.b)
  }
  if (idx) for (let i = 0; i < idx.count; i++) push(idx.getX(i))
  g.dispose()
}

/** Turned bar: plain sharpLathe when unthreaded, or combined lathe + helical 3D thread mesh when threaded. */
export function barGeometry(p: TurnProfile, color: string, _version = 0): BufferGeometry {
  const n = p.radii.length
  const back = p.face - (n - 1) * p.cell
  const raw = new Color(color)
  const cut = cutColor(color)
  const spans = activeThreadSpans(p.face, p.cell, n, p.threads, (i) => p.radii[i] ?? p.radius)

  if (!spans.length) {
    const pts = [new Vector2(0, p.face)]
    p.radii.forEach((r, i) => pts.push(new Vector2(Math.max(r, 0.01), p.face - i * p.cell)))
    pts.push(new Vector2(0, back))
    // LatheGeometry faces outward when the profile goes up its axis: from the back to the face
    const g = sharpLathe(pts.reverse(), 72)
    const pos = g.getAttribute('position') as BufferAttribute
    const colors = new Float32Array(pos.count * 3)
    for (let k = 0; k < pos.count; k++) {
      const c = Math.hypot(pos.getX(k), pos.getZ(k)) < p.radius - 1e-3 ? cut : raw
      colors.set([c.r, c.g, c.b], k * 3)
    }
    g.setAttribute('color', new BufferAttribute(colors, 3))
    return g
  }

  const out: RawMeshBuffers = { pos: [], nor: [], col: [] }
  const outerAt = (z: number) => sampleProfileRadius(p, z)

  // Adjacent turned radius on each side of a threaded span: smooth if continuous/chamfered, step wall if shouldered.
  const rightBoundary = (iStart: number) => {
    if (iStart <= 0) return { r: 0, facedOff: true }
    const prev = p.radii[iStart - 1] ?? 0
    if (prev <= 0.01) {
      let anySolid = false
      for (let k = 0; k < iStart; k++) if ((p.radii[k] ?? 0) > 0.01) { anySolid = true; break }
      if (!anySolid) return { r: 0, facedOff: true }
    }
    const curr = p.radii[iStart] ?? 0
    return { r: Math.abs(curr - prev) <= p.cell * 1.5 ? curr : prev, facedOff: false }
  }
  const leftBoundary = (iEnd: number) => {
    if (iEnd >= n - 1) return { r: 0, atBack: true }
    const curr = p.radii[iEnd] ?? 0
    const next = p.radii[iEnd + 1] ?? 0
    return { r: Math.abs(curr - next) <= p.cell * 1.5 ? curr : next, atBack: false }
  }

  // Non-threaded segment before the first span (face side: indices 0 .. first.iStart - 1)
  const first = spans[0] as (typeof spans)[number]
  const firstRight = rightBoundary(first.iStart)
  if (!firstRight.facedOff) {
    const pts = [new Vector2(0, p.face)]
    for (let i = 0; i < first.iStart; i++) pts.push(new Vector2(Math.max(p.radii[i] ?? 0, 0.01), p.face - i * p.cell))
    pts.push(new Vector2(Math.max(firstRight.r, 0.01), first.zMax))
    appendLatheSegment(out, pts, p.radius, raw, cut)
  }

  for (let s = 0; s < spans.length; s++) {
    const span = spans[s] as (typeof spans)[number]
    const rightB = s === 0 ? firstRight : rightBoundary(span.iStart)
    const leftB = leftBoundary(span.iEnd)

    appendThreadSection(out, {
      span,
      cut,
      outerAt,
      adjLeftAt: () => leftB.r,
      adjRightAt: () => rightB.r,
      yAxis: true
    })

    // Non-threaded segment after this span (up to the next span or the back face)
    const nextSpan = spans[s + 1]
    if (nextSpan) {
      const nextRight = rightBoundary(nextSpan.iStart)
      const pts = [new Vector2(Math.max(leftB.r, 0.01), span.zMin)]
      for (let i = span.iEnd + 1; i < nextSpan.iStart; i++) pts.push(new Vector2(Math.max(p.radii[i] ?? 0, 0.01), p.face - i * p.cell))
      pts.push(new Vector2(Math.max(nextRight.r, 0.01), nextSpan.zMax))
      appendLatheSegment(out, pts, p.radius, raw, cut)
    } else if (!leftB.atBack) {
      const pts = [new Vector2(Math.max(leftB.r, 0.01), span.zMin)]
      for (let i = span.iEnd + 1; i < n; i++) pts.push(new Vector2(Math.max(p.radii[i] ?? 0, 0.01), p.face - i * p.cell))
      pts.push(new Vector2(0, back))
      appendLatheSegment(out, pts, p.radius, raw, cut)
    }
  }

  return buffersToGeometry(out)
}

/** A heightfield's surface: one vertex per point, two triangles per cell (written by writeCells). */
export function gridGeometry(h: Heightfield) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(h.nx * h.ny * 3), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(h.nx * h.ny * 3), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(h.nx * h.ny * 3), 3))
  // The surface stays inside the stock box: a fixed bounding sphere, not recomputed per frame
  g.boundingSphere = new Sphere(new Vector3(h.x0 + (h.nx * h.cell) / 2, h.y0 + (h.ny * h.cell) / 2, (h.top + h.bottom) / 2), Math.hypot(h.nx * h.cell, h.ny * h.cell, h.top - h.bottom))
  // Two triangles per cell, their diagonal chosen per cell in writeCells
  g.setIndex(new Uint32BufferAttribute(new Uint32Array((h.nx - 1) * (h.ny - 1) * 6), 1))
  return g
}
