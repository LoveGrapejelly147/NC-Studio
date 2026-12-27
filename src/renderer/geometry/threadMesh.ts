// Helical 3D thread geometry builder for turned bars (TurnedBar & LiveToolBar).
// Uses helix-aligned 4-strip ribbons (root, +Z flank, crest, -Z flank) with analytical split normals
// and depth-scaled ambient occlusion in vertex colors, plus Sutherland-Hodgman Z-clipping and
// end stitch rings.
import { flankOffset } from './threadStations'
import { MAX_COST, planHelix, previewFits } from '../../core/helixBudget'
import { BufferAttribute, BufferGeometry, Color } from 'three'
import { threadRadiusAt, threadRootAt, threadRootFlatFraction, type ThreadZone } from '@core/index'

const TWO_PI = Math.PI * 2

/** Contiguous axial run of profile cells governed by a single active thread zone. */
export interface ActiveThreadSpan {
  /** Cell index nearest the face (larger Z). */
  iStart: number
  /** Cell index nearest the chuck (smaller Z). */
  iEnd: number
  /** Exact axial interval [zMin, zMax] in part Z (zMin < zMax). */
  zMin: number
  zMax: number
  thread: ThreadZone
}

/** Finds contiguous axial spans where at least one thread zone cuts below the outer bar radius. */
export function activeThreadSpans(
  face: number,
  cell: number,
  count: number,
  threads: readonly ThreadZone[],
  maxOuterAt: (index: number) => number
): ActiveThreadSpan[] {
  if (!threads.length || count < 2 || !previewFits(threads, cell)) return []
  const spans: ActiveThreadSpan[] = []
  let active: ThreadZone | null = null
  let runStart = -1

  const flush = (end: number) => {
    if (!active || runStart < 0 || end <= runStart) return
    const zMax = Math.min(active.zMax, face - runStart * cell)
    const zMin = Math.max(active.zMin, face - end * cell)
    if (zMax - zMin > 1e-4) spans.push({ iStart: runStart, iEnd: end, zMin, zMax, thread: active })
  }

  for (let i = 0; i < count; i++) {
    const z = face - i * cell
    const outer = maxOuterAt(i)
    let best: ThreadZone | null = null
    let bestRoot = outer - 1e-4
    for (const t of threads) {
      if (z < t.zMin - cell * 0.5 || z > t.zMax + cell * 0.5) continue
      const r = threadRootAt(t, Math.min(t.zMax, Math.max(t.zMin, z)))
      if (r <= bestRoot) {
        bestRoot = r
        best = t
      }
    }
    if (best !== active) {
      if (active) flush(i - 1)
      active = best
      runStart = best ? i : -1
    }
  }
  if (active) flush(count - 1)
  let remaining = MAX_COST
  for (const s of spans) {
    const plan = planHelix(s.zMin, s.zMax, s.thread.lead, s.thread.phaseZ, remaining)
    if (!plan) return []
    remaining -= plan.cost
  }
  return spans
}

export interface ThreadSectionInput {
  span: ActiveThreadSpan
  /** Machined surface color (typically cutColor(stockColor)). */
  cut: Color
  /** Outer bar envelope radius at part coordinates (z, theta). */
  outerAt: (z: number, theta: number) => number
  /** Adjacent turned radius immediately to the chuck side of span.zMin (for stitching). */
  adjLeftAt: (theta: number) => number
  /** Adjacent turned radius immediately to the face side of span.zMax (for stitching). */
  adjRightAt: (theta: number) => number
  /**
   * True for TurnedBar (LatheGeometry Y-axis convention: part (x, y, z) -> geom (x, z, -y)).
   * False for LiveToolBar (direct part Z-axis coordinates).
   */
  yAxis: boolean
}

export interface RawMeshBuffers {
  pos: number[]
  nor: number[]
  col: number[]
}

interface ClipVertex {
  r: number
  theta: number
  z: number
  nx: number
  ny: number
  nz: number
  cr: number
  cg: number
  cb: number
}


interface Station {
  z: number
  r: number
}

const WHITE = new Color('#ffffff')
const SHADOW_TINT = new Color('#0e1720')

/** Clips a convex polygon in cylindrical/parametric space against z >= zPlane (keepAbove) or z <= zPlane. */
function clipPolyZ(poly: readonly ClipVertex[], zPlane: number, keepAbove: boolean): ClipVertex[] {
  const out: ClipVertex[] = []
  const n = poly.length
  if (!n) return out
  const inside = (v: ClipVertex) => (keepAbove ? v.z >= zPlane - 1e-7 : v.z <= zPlane + 1e-7)
  let prev = poly[n - 1] as ClipVertex
  let prevIn = inside(prev)
  for (let i = 0; i < n; i++) {
    const curr = poly[i] as ClipVertex
    const currIn = inside(curr)
    if (currIn !== prevIn) {
      const dz = curr.z - prev.z
      const f = Math.abs(dz) > 1e-12 ? Math.min(1, Math.max(0, (zPlane - prev.z) / dz)) : 0
      const nx = prev.nx + (curr.nx - prev.nx) * f
      const ny = prev.ny + (curr.ny - prev.ny) * f
      const nz = prev.nz + (curr.nz - prev.nz) * f
      const nLen = Math.hypot(nx, ny, nz) || 1
      out.push({
        r: prev.r + (curr.r - prev.r) * f,
        theta: prev.theta + (curr.theta - prev.theta) * f,
        z: zPlane,
        nx: nx / nLen,
        ny: ny / nLen,
        nz: nz / nLen,
        cr: prev.cr + (curr.cr - prev.cr) * f,
        cg: prev.cg + (curr.cg - prev.cg) * f,
        cb: prev.cb + (curr.cb - prev.cb) * f
      })
    }
    if (currIn) out.push(curr)
    prev = curr
    prevIn = currIn
  }
  return out
}

function pushVertex(out: RawMeshBuffers, x: number, y: number, z: number, nx: number, ny: number, nz: number, cr: number, cg: number, cb: number, yAxis: boolean): void {
  if (yAxis) {
    // Part (x, y, z) -> LatheGeometry (x, z, -y); proper rotation (det = +1) preserves handedness & winding.
    out.pos.push(x, z, -y)
    out.nor.push(nx, nz, -ny)
  } else {
    out.pos.push(x, y, z)
    out.nor.push(nx, ny, nz)
  }
  out.col.push(cr, cg, cb)
}

function emitClipVertex(out: RawMeshBuffers, v: ClipVertex, yAxis: boolean): void {
  const c = Math.cos(v.theta)
  const s = Math.sin(v.theta)
  pushVertex(out, v.r * c, v.r * s, v.z, v.nx, v.ny, v.nz, v.cr, v.cg, v.cb, yAxis)
}

/** Outward analytical normal at angle `theta` for a helical strip segment going from (r0, z0) to (r1, z1). */
function stripNormal(theta: number, rMid: number, dr: number, dz: number, drDTheta: number, dzDTheta: number): [number, number, number] {
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  // T_theta = dP/dtheta along the helix; T_u = dP/du across the strip (+z direction).
  const tx = -rMid * s + drDTheta * c
  const ty = rMid * c + drDTheta * s
  const tz = dzDTheta
  const ux = dr * c
  const uy = dr * s
  const uz = dz
  const nx = ty * uz - tz * uy
  const ny = tz * ux - tx * uz
  const nz = tx * uy - ty * ux
  const len = Math.hypot(nx, ny, nz)
  if (len < 1e-12) return [c, s, 0]
  return [nx / len, ny / len, nz / len]
}

/** Appends a flat annular stitch ring at `zEnd` connecting the wavy thread boundary to `adjAt`. */
function appendStitchRing(
  out: RawMeshBuffers,
  t: ThreadZone,
  zEnd: number,
  side: 1 | -1,
  nTheta: number,
  outerAt: (z: number, theta: number) => number,
  adjAt: (theta: number) => number,
  cut: Color,
  valley: Color,
  refDepth: number,
  yAxis: boolean
): void {
  const segs = Math.max(nTheta, 72)
  const step = TWO_PI / segs
  const col0 = new Color()
  const col1 = new Color()
  const rAt = (theta: number) => {
    const outer = outerAt(zEnd, theta)
    const rt = threadRadiusAt(t, outer, theta, zEnd)
    const root = threadRootAt(t, zEnd)
    const ao = outer > root + 1e-4 ? Math.min(1, Math.max(0, (outer - rt) / refDepth)) * 0.55 : 0
    return { rt, ra: adjAt(theta), ao }
  }

  const emitSector = (t0: number, t1: number, rIn0: number, rOut0: number, rIn1: number, rOut1: number, nz: 1 | -1, ao0: number, ao1: number) => {
    if (rOut0 - rIn0 < 1e-5 && rOut1 - rIn1 < 1e-5) return
    const c0 = Math.cos(t0), s0 = Math.sin(t0)
    const c1 = Math.cos(t1), s1 = Math.sin(t1)
    col0.copy(cut).lerp(valley, ao0)
    col1.copy(cut).lerp(valley, ao1)
    const p0: [number, number] = [rIn0 * c0, rIn0 * s0]
    const p1: [number, number] = [rOut0 * c0, rOut0 * s0]
    const p2: [number, number] = [rOut1 * c1, rOut1 * s1]
    const p3: [number, number] = [rIn1 * c1, rIn1 * s1]
    const v = (p: [number, number], col: Color) => pushVertex(out, p[0], p[1], zEnd, 0, 0, nz, col.r, col.g, col.b, yAxis)
    if (nz > 0) {
      v(p0, col0); v(p1, col0); v(p2, col1)
      v(p0, col0); v(p2, col1); v(p3, col1)
    } else {
      v(p0, col0); v(p2, col1); v(p1, col0)
      v(p0, col0); v(p3, col1); v(p2, col1)
    }
  }

  const emitPiece = (t0: number, t1: number, rt0: number, ra0: number, rt1: number, ra1: number, ao0: number, ao1: number) => {
    const d0 = rt0 - ra0
    const d1 = rt1 - ra1
    if (Math.abs(d0) < 1e-5 && Math.abs(d1) < 1e-5) return
    const threadOut = d0 + d1 >= 0
    const nz: 1 | -1 = threadOut ? side : (-side as 1 | -1)
    if (threadOut) emitSector(t0, t1, ra0, rt0, ra1, rt1, nz, ao0, ao1)
    else emitSector(t0, t1, rt0, ra0, rt1, ra1, nz, ao0, ao1)
  }

  let prev = rAt(0)
  for (let j = 0; j < segs; j++) {
    const t0 = j * step
    const t1 = (j + 1) * step
    const next = rAt(j + 1 === segs ? 0 : t1)
    const d0 = prev.rt - prev.ra
    const d1 = next.rt - next.ra
    if (d0 * d1 < 0) {
      // Split at the crossing angle so the annular wall never folds over itself.
      const f = d0 / (d0 - d1)
      const tm = t0 + f * step
      const rm = prev.ra + f * (next.ra - prev.ra)
      const aom = prev.ao + f * (next.ao - prev.ao)
      emitPiece(t0, tm, prev.rt, prev.ra, rm, rm, prev.ao, aom)
      emitPiece(tm, t1, rm, rm, next.rt, next.ra, aom, next.ao)
    } else {
      emitPiece(t0, t1, prev.rt, prev.ra, next.rt, next.ra, prev.ao, next.ao)
    }
    prev = next
  }
}

/** Appends a single helix-aligned 3D threaded section (plus end stitch rings) to `out`. */
export function appendThreadSection(out: RawMeshBuffers, input: ThreadSectionInput): void {
  const { span, cut, outerAt, adjLeftAt, adjRightAt, yAxis } = input
  const { zMin, zMax, thread: t } = span
  const lead = t.lead
  if (!(lead > 1e-4) || zMax - zMin <= 1e-4) return

  const tanHalf = Math.tan(((t.angle / 2) * Math.PI) / 180)
  const uRootBase = threadRootFlatFraction(t.angle) / 2
  const refDepth = Math.max(0.15, (((0.5 - uRootBase) * lead) / tanHalf) * 0.8)
  const plan = planHelix(zMin, zMax, lead, t.phaseZ, MAX_COST)
  if (!plan) return
  const { phase, first: kMin, last: kMax, segments: nTheta } = plan
  const dTheta = TWO_PI / nTheta
  const dzDTheta = (t.hand * lead) / TWO_PI

  const crestTint = cut.clone().lerp(WHITE, 0.14)
  const valleyTint = cut.clone().multiplyScalar(0.24).lerp(SHADOW_TINT, 0.35)
  const colA = new Color()
  const colB = new Color()

  const clampZ = (z: number) => Math.max(zMin, Math.min(zMax, z))
  const stationsAt = (base: number, theta: number) => {
    const outer = (z: number) => outerAt(clampZ(z), theta)
    const root = (z: number) => threadRootAt(t, clampZ(z))
    const depth = (z: number) => outer(z) - root(z)
    const shade = (z: number) => {
      const d = depth(z)
      return d > 1e-4 ? 0.32 + 0.68 * Math.pow(Math.min(1, d / refDepth), 0.75) : 0
    }
    // The two crests can meet a chamfer at different offsets. Solve at each actual
    // flank, then use its own turned envelope, including at the edges of a span.
    const right = flankOffset(base, 1, lead, uRootBase, tanHalf, depth)
    const left = flankOffset(base + lead, -1, lead, uRootBase, tanHalf, depth)
    const at = (u: number): Station => {
      const z = base + u * lead
      const rise = Math.max(0, Math.min(Math.abs(u), 1 - u) - uRootBase) * lead / tanHalf
      return { z, r: Math.min(outer(z), root(z) + rise) }
    }
    const s = [at(-uRootBase), at(uRootBase), at(right), at(1-left), at(1-uRootBase)] as const
    // Bound interpolation error where a wide crest crosses the transition from cone to cylinder.
    const middle = at((right + 1 - left) / 2)
    const crest = [s[2], at((3*right + 1 - left) / 4), middle, at((right + 3*(1-left)) / 4), s[3]] as const
    return { s, crest, ao0: shade(base), ao1: shade(base+lead) }
  }

  const emitStrip = (
    t0: number,
    t1: number,
    a: Station,
    b: Station,
    c: Station,
    d: Station,
    colLo0: Color,
    colHi0: Color,
    colLo1: Color,
    colHi1: Color
  ) => {
    // Skip zero-width or entirely outside [zMin, zMax] quads before clipping.
    const qMaxZ = Math.max(a.z, b.z, c.z, d.z)
    const qMinZ = Math.min(a.z, b.z, c.z, d.z)
    if (qMaxZ < zMin - 1e-6 || qMinZ > zMax + 1e-6) return
    const dz0 = d.z - a.z
    const dz1 = c.z - b.z
    if (dz0 <= 1e-6 && dz1 <= 1e-6) return

    const drDThetaLo = (b.r - a.r) / dTheta
    const drDThetaHi = (c.r - d.r) / dTheta
    const drDTheta = 0.5 * (drDThetaLo + drDThetaHi)
    const [nx0, ny0, nz0] = stripNormal(t0, 0.5 * (a.r + d.r), d.r - a.r, Math.max(dz0, 1e-6), drDTheta, dzDTheta)
    const [nx1, ny1, nz1] = stripNormal(t1, 0.5 * (b.r + c.r), c.r - b.r, Math.max(dz1, 1e-6), drDTheta, dzDTheta)

    const quad: ClipVertex[] = [
      { r: a.r, theta: t0, z: a.z, nx: nx0, ny: ny0, nz: nz0, cr: colLo0.r, cg: colLo0.g, cb: colLo0.b },
      { r: b.r, theta: t1, z: b.z, nx: nx1, ny: ny1, nz: nz1, cr: colLo1.r, cg: colLo1.g, cb: colLo1.b },
      { r: c.r, theta: t1, z: c.z, nx: nx1, ny: ny1, nz: nz1, cr: colHi1.r, cg: colHi1.g, cb: colHi1.b },
      { r: d.r, theta: t0, z: d.z, nx: nx0, ny: ny0, nz: nz0, cr: colHi0.r, cg: colHi0.g, cb: colHi0.b }
    ]

    let poly = quad
    if (qMinZ < zMin) poly = clipPolyZ(poly, zMin, true)
    if (poly.length < 3) return
    if (qMaxZ > zMax) poly = clipPolyZ(poly, zMax, false)
    if (poly.length < 3) return

    const v0 = poly[0] as ClipVertex
    for (let i = 1; i + 1 < poly.length; i++) {
      emitClipVertex(out, v0, yAxis)
      emitClipVertex(out, poly[i] as ClipVertex, yAxis)
      emitClipVertex(out, poly[i + 1] as ClipVertex, yAxis)
    }
  }


  for (let k = kMin; k <= kMax; k++) {
    let prevT = 0
    let prev = stationsAt(phase + k * lead, 0)
    for (let j = 0; j < nTheta; j++) {
      const nextT = (j + 1) * dTheta
      const zBaseNext = phase + (k + (t.hand * (j + 1)) / nTheta) * lead
      const next = stationsAt(zBaseNext, j + 1 === nTheta ? 0 : nextT)

      // Strip 0: Root valley [-uR, +uR]
      colA.copy(cut).lerp(valleyTint, prev.ao0)
      colB.copy(cut).lerp(valleyTint, next.ao0)
      emitStrip(prevT, nextT, prev.s[0], next.s[0], next.s[1], prev.s[1], colA, colA, colB, colB)

      // Strip 1: +Z flank [+uR, +uC] (AO gradient from darkened root to clean machined crest edge)
      colA.copy(cut).lerp(valleyTint, prev.ao0 * 0.85)
      colB.copy(cut).lerp(valleyTint, next.ao0 * 0.85)
      emitStrip(prevT, nextT, prev.s[1], next.s[1], next.s[2], prev.s[2], colA, cut, colB, cut)

      // Strip 2: Crest [+uC, 1 - uC] (bright metallic ridge contrast)
      colA.copy(cut).lerp(crestTint, Math.max(prev.ao0, prev.ao1))
      colB.copy(cut).lerp(crestTint, Math.max(next.ao0, next.ao1))
      // Use the same subdivisions on neighboring strips, including at the chamfer edge.
      for (const [i, edge] of [[0,1],[1,2],[2,3],[3,4]] as const) {
        emitStrip(prevT, nextT, prev.crest[i], next.crest[i], next.crest[edge], prev.crest[edge], colA, colA, colB, colB)
      }

      // Strip 3: -Z flank [1 - uC, 1 - uR]
      colA.copy(cut).lerp(valleyTint, prev.ao1 * 0.85)
      colB.copy(cut).lerp(valleyTint, next.ao1 * 0.85)
      emitStrip(prevT, nextT, prev.s[3], next.s[3], next.s[4], prev.s[4], cut, colA, cut, colB)

      prevT = nextT
      prev = next
    }
  }

  // Close axial ends seamlessly against adjacent turned shoulders, relief grooves, or faces.
  appendStitchRing(out, t, zMin, -1, nTheta, outerAt, adjLeftAt, cut, valleyTint, refDepth, yAxis)
  appendStitchRing(out, t, zMax, 1, nTheta, outerAt, adjRightAt, cut, valleyTint, refDepth, yAxis)
}

/** Converts raw position/normal/color arrays into a BufferGeometry (or empty geometry if no vertices). */
export function buffersToGeometry(buf: RawMeshBuffers, target?: BufferGeometry): BufferGeometry {
  // Release the old GPU buffers before replacing attributes on the reusable live-tool mesh.
  target?.dispose()
  const g = target ?? new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(buf.pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(buf.nor), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(buf.col), 3))
  g.setIndex(null)
  g.computeBoundingSphere()
  return g
}
