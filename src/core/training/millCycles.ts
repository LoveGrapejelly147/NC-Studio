import type { Move } from '../types'

/** Each stage is a real, timed move, so replay and single-block stepping see the same tool state. */
export interface MillExchange {
  from: number
  to: number
  phase: 'release' | 'transfer' | 'lock'
}

export interface MillCycle {
  code: 'G81' | 'G83' | 'G84'
  plane: 'G98' | 'G99'
  /** Planes in the active work coordinate system. */
  r: number
  depth: number
  returnZ: number
  peck: number
  count: number
  phase: 'approach' | 'feed' | 'clear' | 'reenter' | 'reverse' | 'return'
}

/** One hole along −Z. Initial, R and depth are absolute in scene coordinates.
 * G83 clears to R and approaches the preceding cut from above, using a 1 mm
 * teaching clearance limited by the previous infeed. G84 depicts feed reversal
 * only. These moves cannot establish pitch or synchronous tapping quality.
 */
export function drillSteps(
  code: MillCycle['code'], initial: number, r: number, depth: number, q: number,
  returnToR: boolean, shift: number, maxMoves: number,
  emit: (kind: 'rapid' | 'feed', z: number, reversing: boolean) => Move | null,
  overflow: () => never
): void {
  const count = code === 'G83' ? Math.max(1, Math.ceil((r - depth) / q - 1e-10)) : 1
  if (!Number.isFinite(count) || count > maxMoves) overflow()
  const returnZ = returnToR ? r : Math.max(r, initial)
  const step = (phase: MillCycle['phase'], z: number, peck: number) => {
    const kind = phase === 'feed' || phase === 'reverse' ? 'feed' : 'rapid'
    const move = emit(kind, z, phase === 'reverse')
    if (!move) return
    move.millCycle = {
      code, plane: returnToR ? 'G99' : 'G98', r: r - shift, depth: depth - shift,
      returnZ: returnZ - shift, peck, count, phase
    }
  }
  step('approach', r, 0)
  for (let pass = 1; pass <= count; pass++) {
    const bottom = pass === count ? depth : r - q * pass
    step('feed', bottom, pass)
    if (pass < count) {
      step('clear', r, pass)
      step('reenter', Math.min(r, bottom + 1), pass)
    }
  }
  if (code === 'G84') step('reverse', r, 1)
  step('return', returnZ, count)
}

export interface HoleRecord {
  move: number
  line: number
  x: number
  y: number
  cycle: MillCycle
  feeds: { index: number; z: number }[]
}

export function holeRecords(moves: readonly Move[]): HoleRecord[] {
  const holes: HoleRecord[] = []
  for (const [index, move] of moves.entries()) {
    const c = move.millCycle
    if (!c || c.phase !== 'feed') continue
    if (c.peck === 1) holes.push({ move: index, line: move.line, x: move.position.X, y: move.position.Y, cycle: c, feeds: [] })
    holes.at(-1)?.feeds.push({ index, z: move.position.Z })
  }
  return holes
}
