/**
 * Safe turn-budget planner for helical 3D preview geometry.
 *
 * Used by both plain and live tool bars to bound helix turn iteration
 * and reject degenerate or precision-compromised parameters before any
 * geometry allocation or loop execution. Returning null signals the
 * caller to fall back to a safe outline.
 */

export type HelixPlan = {
  phase: number
  first: number
  last: number
  segments: number
  cost: number
}

const MIN_LEAD = 1e-4
export const MAX_COST = 12000
const MAX_COORDINATE = 1e15
const MAX_SAFE_QUOTIENT = Number.MAX_SAFE_INTEGER
const RESOLUTION_GUARD_FACTOR = 4

/**
 * Selects angular subdivisions per turn from the span-to-lead ratio.
 */
function selectSegments(turns: number): number {
  if (turns <= 25) {
    return 72
  }
  if (turns <= 55) {
    return 48
  }
  if (turns <= 100) {
    return 36
  }
  return 24
}

/**
 * Normalizes -0 to +0 for deterministic integer and coordinate outputs.
 */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value
}

/**
 * Plans a bounded, precision-safe helix turn range and segment budget.
 *
 * Returns null without allocating geometry or iterating when inputs are
 * non-finite, inverted, too small in lead, exceed precision or coordinate
 * safety limits, exceed the remaining segment budget, or produce unsafe
 * or non-progressing endpoints.
 */
export function planHelix(
  zMin: number,
  zMax: number,
  lead: number,
  phaseZ: number,
  remaining: number,
): HelixPlan | null {
  if (
    !Number.isFinite(zMin) ||
    !Number.isFinite(zMax) ||
    !Number.isFinite(lead) ||
    !Number.isFinite(phaseZ) ||
    !Number.isFinite(remaining)
  ) {
    return null
  }

  if (lead <= MIN_LEAD) {
    return null
  }

  if (
    Math.abs(zMin) > MAX_COORDINATE ||
    Math.abs(zMax) > MAX_COORDINATE ||
    lead > MAX_COORDINATE
  ) {
    return null
  }

  if (zMax <= zMin) {
    return null
  }

  const budget = Math.min(remaining, MAX_COST)
  if (!Number.isFinite(budget) || budget <= 0) {
    return null
  }

  const span = zMax - zMin
  if (!Number.isFinite(span) || span <= 0) {
    return null
  }

  const turns = span / lead
  if (!Number.isFinite(turns) || turns <= 0) {
    return null
  }

  const segments = selectSegments(turns)
  const stepZ = lead / segments
  if (!Number.isFinite(stepZ) || stepZ <= 0) {
    return null
  }

  // Reject phase offsets whose quotient or floating-point ULP cannot
  // preserve sub-segment phase resolution relative to lead.
  const phaseDelta = zMin - phaseZ
  if (!Number.isFinite(phaseDelta)) {
    return null
  }

  const deltaQuotient = phaseDelta / lead
  const phaseQuotient = phaseZ / lead
  if (
    !Number.isFinite(deltaQuotient) ||
    !Number.isFinite(phaseQuotient) ||
    Math.abs(deltaQuotient) > MAX_SAFE_QUOTIENT ||
    Math.abs(phaseQuotient) > MAX_SAFE_QUOTIENT
  ) {
    return null
  }

  const maxScale = Math.max(Math.abs(phaseZ), Math.abs(zMin), Math.abs(zMax))
  if (maxScale * Number.EPSILON * RESOLUTION_GUARD_FACTOR > stepZ) {
    return null
  }

  // Normalize phase to a representative congruent with phaseZ (mod lead)
  // within half a lead of zMin using exact IEEE-754 remainder.
  const remPhase = phaseZ % lead
  const remZMin = zMin % lead
  if (!Number.isFinite(remPhase) || !Number.isFinite(remZMin)) {
    return null
  }

  let offset = (remPhase - remZMin) % lead
  const halfLead = lead * 0.5
  if (offset > halfLead) {
    offset -= lead
  } else if (offset < -halfLead) {
    offset += lead
  }

  const phase = normalizeZero(zMin + offset)
  if (!Number.isFinite(phase) || Math.abs(phase) > MAX_COORDINATE) {
    return null
  }

  const minTurnOffset = (zMin - phase) / lead
  const maxTurnOffset = (zMax - phase) / lead
  if (!Number.isFinite(minTurnOffset) || !Number.isFinite(maxTurnOffset)) {
    return null
  }

  const firstRaw = Math.floor(minTurnOffset) - 2
  const lastRaw = Math.ceil(maxTurnOffset) + 2
  if (
    !Number.isSafeInteger(firstRaw) ||
    !Number.isSafeInteger(lastRaw) ||
    !Number.isSafeInteger(firstRaw - 1) ||
    !Number.isSafeInteger(lastRaw + 1) ||
    firstRaw > lastRaw
  ) {
    return null
  }

  const first = normalizeZero(firstRaw)
  const last = normalizeZero(lastRaw)

  const turnCount = last - first + 1
  if (!Number.isSafeInteger(turnCount) || turnCount <= 0) {
    return null
  }

  const cost = turnCount * segments
  if (!Number.isSafeInteger(cost) || cost <= 0 || cost > budget) {
    return null
  }

  // Verify endpoint coordinates are finite, within safe coordinate bounds,
  // bracket [zMin, zMax], and strictly progress per turn and per segment.
  const startZ = phase + first * lead
  const endZ = phase + last * lead
  const startNextZ = phase + (first + 1) * lead
  const endPrevZ = phase + (last - 1) * lead
  const endNextZ = phase + (last + 1) * lead

  if (
    !Number.isFinite(startZ) ||
    !Number.isFinite(endZ) ||
    !Number.isFinite(startNextZ) ||
    !Number.isFinite(endPrevZ) ||
    !Number.isFinite(endNextZ)
  ) {
    return null
  }

  if (
    Math.abs(startZ) > MAX_COORDINATE ||
    Math.abs(endZ) > MAX_COORDINATE ||
    Math.abs(endNextZ) > MAX_COORDINATE
  ) {
    return null
  }

  if (
    !(startZ < endZ) ||
    !(startZ < zMin) ||
    !(endZ > zMax) ||
    !(startNextZ > startZ) ||
    !(endPrevZ < endZ) ||
    !(endNextZ > endZ)
  ) {
    return null
  }

  const startStepZ = startZ + stepZ
  const endStepZ = endZ + stepZ
  const endPrevStepZ = endZ - stepZ
  if (
    !Number.isFinite(startStepZ) ||
    !Number.isFinite(endStepZ) ||
    !Number.isFinite(endPrevStepZ) ||
    !(startStepZ > startZ) ||
    !(endStepZ > endZ) ||
    !(endPrevStepZ < endZ)
  ) {
    return null
  }

  return {
    phase,
    first,
    last,
    segments,
    cost,
  }
}

/** Overlapping helices require a true solid union. Never pick just the deepest pass. */
export function previewFits(zones: readonly { zMin:number; zMax:number; lead:number; phaseZ:number }[], cell: number) {
  if (!zones.length) return true
  if (zones.length > MAX_COST / (5 * 24)) return false
  let remaining = MAX_COST
  let end = -Infinity
  for (const t of [...zones].sort((a,b)=>a.zMin-b.zMin)) {
    if (t.zMin < end - 1e-7 || t.zMax - t.zMin < cell) return false
    const plan = planHelix(t.zMin,t.zMax,t.lead,t.phaseZ,remaining)
    if (!plan) return false
    remaining -= plan.cost
    end = t.zMax
  }
  return true
}
