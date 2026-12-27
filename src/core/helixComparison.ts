const TWO_PI = 2 * Math.PI
const UNIFORM_SAMPLE_COUNT = 24
const ANGLE_DEDUP_TOL_RAD = 1e-10
const LEAD_ABS_TOL_MM = 1e-9
const PHASE_Z_MOD_TOL_MM = 1e-7

/** Parametric definition of a helical thread segment along the Z axis. */
export interface Helix {
  zMin: number
  zMax: number
  hand: 1 | -1
  lead: number
  phaseZ: number
}

function isValidHand(hand: number): hand is 1 | -1 {
  return hand === 1 || hand === -1
}

function isValidActiveHelix(helix: Helix, z: number): boolean {
  if (!isValidHand(helix.hand)) {
    return false
  }
  if (
    !Number.isFinite(helix.lead) ||
    helix.lead <= 0 ||
    !Number.isFinite(helix.phaseZ) ||
    !Number.isFinite(helix.zMin) ||
    !Number.isFinite(helix.zMax)
  ) {
    return false
  }
  if (helix.zMin > helix.zMax) {
    return false
  }
  return z >= helix.zMin && z <= helix.zMax
}

/** Wraps a cycle count into [0, 1). */
function wrapUnit(value: number): number {
  const wrapped = ((value % 1) + 1) % 1
  return wrapped >= 1 ? 0 : wrapped
}

/** Wraps an angle in radians into [0, 2*PI), snapping values near 2*PI to 0. */
function wrapAngle(radians: number): number {
  const wrapped = ((radians % TWO_PI) + TWO_PI) % TWO_PI
  if (wrapped >= TWO_PI || TWO_PI - wrapped <= ANGLE_DEDUP_TOL_RAD) {
    return 0
  }
  return wrapped === 0 ? 0 : wrapped
}

/** Appends exact root and crest angles for every valid helix active at z. */
function appendActiveHelixAngles(
  z: number,
  helices: readonly Helix[],
  out: number[],
): void {
  for (const helix of helices) {
    if (!isValidActiveHelix(helix, z)) {
      continue
    }
    const cycles = (z - helix.phaseZ) / helix.lead
    if (!Number.isFinite(cycles)) {
      continue
    }
    // Phase convention: (z - phaseZ) / lead - hand * theta / (2*PI)
    // is an integer at root and a half-integer at crest.
    const rootFraction = wrapUnit(helix.hand * cycles)
    const crestFraction = wrapUnit(rootFraction + 0.5)
    out.push(wrapAngle(rootFraction * TWO_PI))
    out.push(wrapAngle(crestFraction * TWO_PI))
  }
}

/** Sorts and deduplicates normalized angles in [0, 2*PI) deterministically. */
function deduplicateAngles(angles: readonly number[]): number[] {
  const sorted = [...angles].sort((x, y) => x - y)
  const result: number[] = []

  for (const angle of sorted) {
    const prev = result[result.length - 1]
    if (prev === undefined || angle - prev > ANGLE_DEDUP_TOL_RAD) {
      result.push(angle)
    }
  }

  return result
}

/**
 * Returns at least 24 uniform angles in [0, 2*PI) radians plus exact root and
 * crest angles for every valid helix active at z on either side.
 */
export function sampleAngles(
  z: number,
  a: readonly Helix[],
  b: readonly Helix[],
): number[] {
  const candidates: number[] = []

  for (let i = 0; i < UNIFORM_SAMPLE_COUNT; i += 1) {
    candidates.push((i * TWO_PI) / UNIFORM_SAMPLE_COUNT)
  }

  if (Number.isFinite(z)) {
    appendActiveHelixAngles(z, a, candidates)
    appendActiveHelixAngles(z, b, candidates)
  }

  return deduplicateAngles(candidates)
}

/**
 * Checks whether two helices share handedness, finite positive leads within
 * tolerance, and equivalent phaseZ modulo lead, independent of Z span.
 */
export function sameHelix(a: Helix, b: Helix): boolean {
  if (!isValidHand(a.hand) || !isValidHand(b.hand) || a.hand !== b.hand) {
    return false
  }
  if (
    !Number.isFinite(a.lead) ||
    !Number.isFinite(b.lead) ||
    a.lead <= 0 ||
    b.lead <= 0
  ) {
    return false
  }
  if (Math.abs(a.lead - b.lead) > LEAD_ABS_TOL_MM) {
    return false
  }
  if (!Number.isFinite(a.phaseZ) || !Number.isFinite(b.phaseZ)) {
    return false
  }

  const refLead = a.lead === b.lead ? a.lead : a.lead / 2 + b.lead / 2
  const rawDiff = a.phaseZ - b.phaseZ
  const phaseDiff = Number.isFinite(rawDiff)
    ? rawDiff
    : (a.phaseZ % refLead) - (b.phaseZ % refLead)
  const remainder = Math.abs(phaseDiff % refLead)
  const modDistance = Math.min(remainder, refLead - remainder)

  return modDistance <= PHASE_Z_MOD_TOL_MM
}
