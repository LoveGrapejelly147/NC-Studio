/** Input move shape accepted by {@link traceIndex}, structurally compatible with simulator `Move`. */
export interface TraceMove {
  /** Zero-based source line index. */
  readonly line: number
  /** Optional zero-based caller line stack leading to this move. */
  readonly callPath?: readonly number[] | undefined
  /** True when the move is part of a threading operation. */
  readonly thread?: boolean | undefined
  /** Motion kind (e.g. `'rapid'`, `'feed'`, `'dwell'`). */
  readonly kind: string
}

/** Traceability record produced for a single simulated move, in motion order. */
export interface TraceEntry {
  /** Source file identifier. */
  file: string
  /** Zero-based source line index. */
  line: number
  /** Defensive copy of the move's call path (empty for top-level moves). */
  stack: number[]
  /** 1-based occurrence of `line` within `stack`. */
  visit: number
  /** Zero-based motion index in the input sequence. */
  index: number
  /** Collision-free key uniquely identifying `(file, stack, line, visit)`. */
  key: string
  /** 1-based threading pass number for threading feed moves on `line`, or `null` otherwise. */
  pass: number | null
}

/** Returns true only for threading cutting feed moves (excluding rapids and dwells). */
export function isThreadFeedMove(move: Pick<TraceMove, 'kind' | 'thread'>): boolean {
  return move.thread === true && move.kind === 'feed'
}

/** Builds an unambiguous, collision-free key for a trace occurrence. */
export function formatTraceKey(
  file: string,
  stack: readonly number[],
  line: number,
  visit: number,
): string {
  const stackPart = stack.length > 0 ? stack.join(',') : ''
  return `${file.length}:${file}|${stackPart}|${line}|${visit}`
}

/**
 * Builds traceability entries in motion order without mutating inputs.
 *
 * - Keeps 0-based `line` and 0-based motion `index`.
 * - Tracks 1-based `visit` per `(callPath, line)` occurrence.
 * - Tracks 1-based threading `pass` per `line` for threading feed moves only,
 *   independent of rapid/dwell or non-threading moves.
 */
export function traceIndex(file: string, moves: readonly TraceMove[]): TraceEntry[] {
  const entries: TraceEntry[] = []
  const visitCounts = new Map<string, number>()
  const threadPassCounts = new Map<number, number>()
  const filePrefix = `${file.length}:${file}`

  let index = 0
  for (const move of moves) {
    const stack: number[] = move.callPath !== undefined ? [...move.callPath] : []
    const stackPart = stack.length > 0 ? stack.join(',') : ''
    const scopeKey = `${stackPart}|${move.line}`

    const visit = (visitCounts.get(scopeKey) ?? 0) + 1
    visitCounts.set(scopeKey, visit)

    let pass: number | null = null
    if (isThreadFeedMove(move)) {
      const nextPass = (threadPassCounts.get(move.line) ?? 0) + 1
      threadPassCounts.set(move.line, nextPass)
      pass = nextPass
    }

    entries.push({
      file,
      line: move.line,
      stack,
      visit,
      index,
      key: `${filePrefix}|${scopeKey}|${visit}`,
      pass,
    })

    index += 1
  }

  return entries
}
