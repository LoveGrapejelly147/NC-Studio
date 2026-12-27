// Guided exercises: a statement, a starting program and a reference solution. The student's part is
// checked against the part the solution machines, cell by cell, on the same stock.
import { previewFits } from './helixBudget'
import { sampleAngles } from './helixComparison'
import { z } from 'zod'
import { parse, validate, type LoadResult } from './config/load'
import { StockSchema, WorkOffsetsSchema, type Stock } from './config/project'
import { LocalizedTextSchema } from './config/schema'
import { createHeightfield, createProfile, cutHeightfield, cutProfile, surfaceRadius } from './removal'
import type { Move, Vec3 } from './types'

export const ExerciseSchema = z.object({
  format: z.literal('cnc-simulator-exercise'),
  version: z.literal(1),
  title: LocalizedTextSchema,
  /** What to make, step by step; lines are kept. */
  statement: LocalizedTextSchema,
  /** 1 first steps, 2 cycles and compensation, 3 parametric programs. */
  level: z.number().int().min(1).max(3),
  machine: z.string(),
  control: z.string(),
  stock: StockSchema,
  workOffsets: WorkOffsetsSchema.optional(),
  /** Largest difference accepted between the student's part and the solution's, in mm. */
  tolerance: z.number().positive().default(0.1),
  /** Program the student starts from, and the reference solution. */
  start: z.string(),
  solution: z.string()
})
export type Exercise = z.infer<typeof ExerciseSchema>

export function loadExercise(data: unknown, source = 'exercise'): LoadResult<Exercise> {
  const j = parse(data, source)
  return j.ok ? validate(ExerciseSchema, j.value, source) : j
}

/** How far the student's part is from the solution's. Lathes give diameters. */
export interface PartComparison {
  review?: boolean
  /** Material still there that the solution removes (mm), and where the most is. */
  left: number
  leftAt: Vec3 | null
  /** Material removed that the solution keeps: a cut into the part (mm), and where the deepest is. */
  gouge: number
  gougeAt: Vec3 | null
}

/**
 * Machines the same stock with both move lists and compares the result: the turned radius along Z
 * on lathes (reported as a diameter), the top-face height over X/Y on block stock.
 */
export function compareParts(reference: readonly Move[], student: readonly Move[], stock: Stock, zero: Vec3, lathe: boolean, ballTools: ReadonlySet<number> = new Set()): PartComparison {
  const out: PartComparison = { left: 0, leftAt: null, gouge: 0, gougeAt: null }
  if (lathe) {
    const ref = createProfile(stock, zero)
    const got = createProfile(stock, zero)
    for (const m of reference) cutProfile(ref, m)
    for (const m of student) cutProfile(got, m)
    if (!previewFits(ref.threads, ref.cell) || !previewFits(got.threads, got.cell) ||
        [reference,student].some(list=>list.some(m=>m.thread && (!(m.state.feed > 1e-4) || !Number.isFinite(m.state.feed))))) {
      out.review = true
    }
    for (let i = 0; i < ref.radii.length; i++) {
      const z = ref.face - i * ref.cell
      const rRef = ref.radii[i] ?? 0
      const rGot = got.radii[i] ?? 0
      const d = 2 * (rGot - rRef)
      const at: Vec3 = [rRef, 0, z]
      if (d > out.left) Object.assign(out, { left: d, leftAt: at })
      if (-d > out.gouge) Object.assign(out, { gouge: -d, gougeAt: at })
      if (out.review || (!ref.threads.length && !got.threads.length)) continue
      const active = (t: {zMin:number; zMax:number}) => t.zMin <= z && z <= t.zMax
      const a = ref.threads.filter(active)
      const b = got.threads.filter(active)
      if (!a.length && !b.length) continue
      if (a.length > 1 || b.length > 1) {
        out.review = true
        continue
      }
      for (const theta of sampleAngles(z, a, b)) {
        const r = surfaceRadius(rRef, a, z, theta)
        const diff = 2 * (surfaceRadius(rGot, b, z, theta) - r)
        const point: Vec3 = [r * Math.cos(theta), r * Math.sin(theta), z]
        if (diff > out.left + 1e-9) Object.assign(out, { left: diff, leftAt: point })
        if (-diff > out.gouge + 1e-9) Object.assign(out, { gouge: -diff, gougeAt: point })
      }
    }
    return out
  }
  const ref = createHeightfield(stock, zero)
  const got = createHeightfield(stock, zero)
  for (const m of reference) cutHeightfield(ref, m, ballTools.has(m.state.tool))
  for (const m of student) cutHeightfield(got, m, ballTools.has(m.state.tool))
  for (let j = 0; j < ref.ny; j++)
    for (let i = 0; i < ref.nx; i++) {
      const k = j * ref.nx + i
      const d = (got.heights[k] ?? 0) - (ref.heights[k] ?? 0)
      const at: Vec3 = [ref.x0 + i * ref.cell, ref.y0 + j * ref.cell, ref.heights[k] ?? 0]
      if (d > out.left) Object.assign(out, { left: d, leftAt: at })
      if (-d > out.gouge) Object.assign(out, { gouge: -d, gougeAt: at })
    }
  return out
}
