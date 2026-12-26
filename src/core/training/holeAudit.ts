type MillCycleCode = 'G81' | 'G83' | 'G84'
type MillCyclePhase = 'approach' | 'feed' | 'clear' | 'reenter' | 'reverse' | 'return'

interface MillCycleInfo {
  readonly code: MillCycleCode
  readonly phase: MillCyclePhase
  readonly peck: number
  readonly count: number
  readonly r: number
  readonly depth: number
  readonly returnZ: number
}

interface CycleMove {
  readonly position: { readonly X: number; readonly Y: number; readonly Z: number }
  readonly state: { readonly spindleCcw: boolean }
  readonly millCycle: MillCycleInfo
}

interface ActiveHole {
  readonly moveIndex: number
  readonly first: CycleMove
  readonly steps: CycleMove[]
}

interface HoleAuditResult {
  move: number
  issue: string
  pecks: number
  endZ: number
}

const TOLERANCE = 1e-5

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= TOLERANCE
}

function addIssue(issues: string[], message: string): void {
  if (!issues.includes(message)) {
    issues.push(message)
  }
}

function evaluateHole(hole: ActiveHole): HoleAuditResult {
  const firstMove = hole.first
  const firstCycle = firstMove.millCycle
  const issues: string[] = []

  let endZ = firstMove.position.Z
  let lastPhase: MillCyclePhase = firstCycle.phase
  const feedIndices: number[] = []
  const feedMoves: CycleMove[] = []

  for (let i = 0; i < hole.steps.length; i += 1) {
    const step = hole.steps[i]
    if (step === undefined) {
      continue
    }

    endZ = step.position.Z
    const mc = step.millCycle
    lastPhase = mc.phase

    if (mc.code !== firstCycle.code) {
      addIssue(issues, '循环代码变化')
    }
    if (
      !near(mc.r, firstCycle.r) ||
      !near(mc.depth, firstCycle.depth) ||
      !near(mc.returnZ, firstCycle.returnZ)
    ) {
      addIssue(issues, '循环参数不一致')
    }
    if (mc.count !== firstCycle.count) {
      addIssue(issues, '实际进给次数与循环设定不符')
    }
    if (
      !near(step.position.X, firstMove.position.X) ||
      !near(step.position.Y, firstMove.position.Y)
    ) {
      addIssue(issues, '孔中心 X、Y 发生偏移')
    }
    if (mc.phase === 'feed') {
      feedIndices.push(i)
      feedMoves.push(step)
    }
  }

  const expectedCount = firstCycle.count
  if (!Number.isInteger(expectedCount) || expectedCount < 1 || feedMoves.length !== expectedCount) {
    addIssue(issues, '实际进给次数与循环设定不符')
  }

  for (let j = 0; j < feedMoves.length; j += 1) {
    const feed = feedMoves[j]
    if (feed === undefined) {
      continue
    }
    if (feed.millCycle.peck !== j + 1) {
      addIssue(issues, '进给次序不连续')
    }
  }

  if (
    feedMoves.length > 1 &&
    firstCycle.r - firstCycle.depth > TOLERANCE &&
    firstCycle.r - firstMove.position.Z <= TOLERANCE
  ) {
    addIssue(issues, '进给 Z 未逐步加深')
  }

  let prevFeedZ = firstMove.position.Z
  for (let j = 1; j < feedMoves.length; j += 1) {
    const feed = feedMoves[j]
    if (feed === undefined) {
      continue
    }
    if (prevFeedZ - feed.position.Z <= TOLERANCE) {
      addIssue(issues, '进给 Z 未逐步加深')
    }
    prevFeedZ = feed.position.Z
  }

  if (firstCycle.code === 'G83') {
    for (let j = 0; j + 1 < feedIndices.length; j += 1) {
      const startIdx = feedIndices[j]
      const endIdx = feedIndices[j + 1]
      if (startIdx === undefined || endIdx === undefined) {
        continue
      }

      let hasClear = false
      let clearReachedR = true
      for (let k = startIdx + 1; k < endIdx; k += 1) {
        const mid = hole.steps[k]
        if (mid === undefined) {
          continue
        }
        if (mid.millCycle.phase === 'clear') {
          hasClear = true
          if (!near(mid.position.Z, firstCycle.r)) {
            clearReachedR = false
          }
        }
      }

      if (!hasClear) {
        addIssue(issues, 'G83 啄钻之间未退至 R 平面排屑')
      } else if (!clearReachedR) {
        addIssue(issues, 'G83 排屑时未退至 R 平面')
      }
    }
  }

  let lastFeed = firstMove
  let lastFeedIdx = 0
  if (feedMoves.length > 0) {
    const maybeLastFeed = feedMoves[feedMoves.length - 1]
    const maybeLastIdx = feedIndices[feedIndices.length - 1]
    if (maybeLastFeed !== undefined) {
      lastFeed = maybeLastFeed
    }
    if (maybeLastIdx !== undefined) {
      lastFeedIdx = maybeLastIdx
    }
  }

  if (!near(lastFeed.position.Z, firstCycle.depth)) {
    addIssue(issues, '末次进给未达设定孔深')
  }

  if (firstCycle.code === 'G84') {
    let hasReverse = false
    let firstReverseIdx = -1
    let firstReturnAfterFeedIdx = -1
    let reverseDirectionOk = true
    let reverseReachedR = false

    for (let k = lastFeedIdx + 1; k < hole.steps.length; k += 1) {
      const step = hole.steps[k]
      if (step === undefined) {
        continue
      }
      if (step.millCycle.phase === 'reverse') {
        if (!hasReverse) {
          firstReverseIdx = k
        }
        hasReverse = true
        if (step.state.spindleCcw === lastFeed.state.spindleCcw) {
          reverseDirectionOk = false
        }
        reverseReachedR = near(step.position.Z, firstCycle.r)
      } else if (step.millCycle.phase === 'return' && firstReturnAfterFeedIdx < 0) {
        firstReturnAfterFeedIdx = k
      }
    }

    if (!hasReverse) {
      addIssue(issues, 'G84 缺少反转退刀')
    } else {
      if (!reverseDirectionOk) {
        addIssue(issues, 'G84 退刀时主轴方向未反转')
      }
      if (!reverseReachedR) {
        addIssue(issues, 'G84 反转退刀未到 R 平面')
      }
      if (firstReturnAfterFeedIdx >= 0 && firstReturnAfterFeedIdx < firstReverseIdx) {
        addIssue(issues, 'G84 退刀顺序异常')
      }
    }
  }

  if (lastPhase === 'reenter') {
    addIssue(issues, '末步阶段异常')
  }

  if (!near(endZ, firstCycle.returnZ)) {
    addIssue(issues, '最终 Z 与指定退刀平面不符')
  }

  return {
    move: hole.moveIndex,
    issue: issues.join('。'),
    pecks: feedMoves.length,
    endZ,
  }
}

export function auditHoles(
  moves: readonly {
    position: { X: number; Y: number; Z: number }
    state: { spindleCcw: boolean }
    millCycle?: {
      code: 'G81' | 'G83' | 'G84'
      phase: 'approach' | 'feed' | 'clear' | 'reenter' | 'reverse' | 'return'
      peck: number
      count: number
      r: number
      depth: number
      returnZ: number
    }
  }[]
): { move: number; issue: string; pecks: number; endZ: number }[] {
  const results: HoleAuditResult[] = []
  let active: ActiveHole | null = null

  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i]
    if (move === undefined) {
      continue
    }

    const cycle = move.millCycle
    if (cycle === undefined || cycle.phase === 'approach') {
      if (active !== null) {
        results.push(evaluateHole(active))
        active = null
      }
      continue
    }

    const cycleMove: CycleMove = {
      position: move.position,
      state: move.state,
      millCycle: cycle,
    }

    if (cycle.phase === 'feed' && cycle.peck === 1) {
      if (active !== null) {
        results.push(evaluateHole(active))
      }
      active = {
        moveIndex: i,
        first: cycleMove,
        steps: [cycleMove],
      }
      continue
    }

    if (active !== null) {
      active.steps.push(cycleMove)
    }
  }

  if (active !== null) {
    results.push(evaluateHole(active))
  }

  return results
}
