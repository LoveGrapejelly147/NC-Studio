type MagazinePhase = 'release' | 'transfer' | 'lock'

const PHASE_LABELS: Record<MagazinePhase, string> = {
  release: '松刀',
  transfer: '传递',
  lock: '锁紧',
}

function isNonNegativeInt(value: number): boolean {
  return Number.isInteger(value) && value >= 0
}

function formatNumber(value: number): string {
  if (Number.isNaN(value)) {
    return '非数字'
  }
  if (!Number.isFinite(value)) {
    return '无穷大'
  }
  return String(value)
}

function formatTool(tool: number): string {
  return tool === 0 ? '空(0)' : `T${tool}`
}

function formatPhase(phase: string): string {
  if (phase === 'release') {
    return PHASE_LABELS.release
  }
  if (phase === 'transfer') {
    return PHASE_LABELS.transfer
  }
  if (phase === 'lock') {
    return PHASE_LABELS.lock
  }
  return '未知阶段'
}

export function auditMagazine(
  stages: readonly {
    index: number
    from: number
    to: number
    phase: 'release' | 'transfer' | 'lock'
    spindle: number
    hand: number
    occupied: readonly number[]
    duration: number
  }[],
  slots: readonly number[],
): { index: number; reason: string } | null {
  const firstStage = stages[0]
  if (firstStage === undefined) {
    return null
  }

  const knownTools = new Set<number>()
  for (const tool of slots) {
    if (!isNonNegativeInt(tool)) {
      return { index: firstStage.index, reason: `刀库清单包含非法刀号 ${formatNumber(tool)}` }
    }
    if (tool === 0) {
      continue
    }
    if (knownTools.has(tool)) {
      return { index: firstStage.index, reason: `刀库清单存在重复刀号 T${tool}` }
    }
    knownTools.add(tool)
  }

  let prevIndex: number | null = null
  let prevLockedTool: number | null = null
  let exchangeFrom = 0
  let exchangeTo = 0
  let lastIndex = firstStage.index
  let step = 0

  for (const stage of stages) {
    if (!Number.isInteger(stage.index)) {
      return {
        index: stage.index,
        reason: `运动序号必须为整数（当前为 ${formatNumber(stage.index)}）`,
      }
    }
    if (stage.index < 0) {
      return {
        index: stage.index,
        reason: `运动序号不能为负数（当前为 ${stage.index}）`,
      }
    }
    if (prevIndex !== null && stage.index <= prevIndex) {
      return {
        index: stage.index,
        reason: `运动序号未严格递增（前序为 ${prevIndex}）`,
      }
    }

    const phaseStep = step % 3
    const expectedPhase: MagazinePhase =
      phaseStep === 0 ? 'release' : phaseStep === 1 ? 'transfer' : 'lock'
    if (stage.phase !== expectedPhase) {
      return {
        index: stage.index,
        reason: `换刀阶段顺序错误，期望${formatPhase(expectedPhase)}，实际为${formatPhase(stage.phase)}`,
      }
    }

    if (phaseStep !== 0 && prevIndex !== null && stage.index !== prevIndex + 1) {
      return {
        index: stage.index,
        reason: `同一次换刀内${formatPhase(expectedPhase)}阶段序号必须连续（期望 ${prevIndex + 1}，实际为 ${stage.index}）`,
      }
    }

    prevIndex = stage.index
    lastIndex = stage.index

    if (!Number.isFinite(stage.duration) || stage.duration <= 0) {
      return {
        index: stage.index,
        reason: `阶段耗时必须为正数（当前为 ${formatNumber(stage.duration)}）`,
      }
    }

    if (!isNonNegativeInt(stage.from)) {
      return { index: stage.index, reason: `源刀号非法：${formatNumber(stage.from)}` }
    }
    if (stage.from !== 0 && !knownTools.has(stage.from)) {
      return { index: stage.index, reason: `源刀号 T${stage.from} 不在刀库清单中` }
    }
    if (!isNonNegativeInt(stage.to) || stage.to === 0) {
      return { index: stage.index, reason: `目标刀号非法：${formatNumber(stage.to)}` }
    }
    if (!knownTools.has(stage.to)) {
      return { index: stage.index, reason: `目标刀号 T${stage.to} 不在刀库清单中` }
    }
    if (stage.from === stage.to) {
      return { index: stage.index, reason: `源刀号与目标刀号相同（T${stage.to}）` }
    }

    if (phaseStep === 0) {
      if (prevLockedTool !== null && stage.from !== prevLockedTool) {
        return {
          index: stage.index,
          reason: `换刀不连续，期望从上次锁紧刀号 T${prevLockedTool} 开始，实际为 ${formatTool(stage.from)}`,
        }
      }
      exchangeFrom = stage.from
      exchangeTo = stage.to
    } else if (stage.from !== exchangeFrom || stage.to !== exchangeTo) {
      return {
        index: stage.index,
        reason: `同一次换刀的刀号不一致（期望 ${formatTool(exchangeFrom)}→T${exchangeTo}，实际 ${formatTool(stage.from)}→T${stage.to}）`,
      }
    }

    if (!isNonNegativeInt(stage.spindle)) {
      return { index: stage.index, reason: `主轴刀号非法：${formatNumber(stage.spindle)}` }
    }
    if (stage.spindle !== 0 && !knownTools.has(stage.spindle)) {
      return { index: stage.index, reason: `主轴出现未知刀号 T${stage.spindle}` }
    }

    if (!isNonNegativeInt(stage.hand)) {
      return { index: stage.index, reason: `机械手刀号非法：${formatNumber(stage.hand)}` }
    }
    if (stage.hand !== 0 && !knownTools.has(stage.hand)) {
      return { index: stage.index, reason: `机械手出现未知刀号 T${stage.hand}` }
    }

    const seen = new Set<number>()
    if (stage.spindle !== 0) {
      seen.add(stage.spindle)
    }
    if (stage.hand !== 0) {
      if (seen.has(stage.hand)) {
        return { index: stage.index, reason: `刀号 T${stage.hand} 同时出现在主轴和机械手` }
      }
      seen.add(stage.hand)
    }

    const occupiedSet = new Set<number>()
    for (const tool of stage.occupied) {
      if (!isNonNegativeInt(tool)) {
        return { index: stage.index, reason: `刀库占位包含非法刀号 ${formatNumber(tool)}` }
      }
      if (tool === 0) {
        continue
      }
      if (!knownTools.has(tool)) {
        return { index: stage.index, reason: `刀库占位出现未知刀号 T${tool}` }
      }
      if (occupiedSet.has(tool)) {
        return { index: stage.index, reason: `刀库占位中刀号 T${tool} 重复` }
      }
      if (seen.has(tool)) {
        return { index: stage.index, reason: `刀号 T${tool} 同时出现在刀库与主轴或机械手` }
      }
      occupiedSet.add(tool)
      seen.add(tool)
    }

    for (const tool of knownTools) {
      if (!seen.has(tool)) {
        return { index: stage.index, reason: `刀号 T${tool} 缺失，未出现在主轴、机械手或刀库` }
      }
    }

    if (phaseStep === 0) {
      if (stage.spindle !== stage.from) {
        return {
          index: stage.index,
          reason: `松刀阶段主轴应为 ${formatTool(stage.from)}，实际为 ${formatTool(stage.spindle)}`,
        }
      }
      if (stage.hand !== 0) {
        return {
          index: stage.index,
          reason: `松刀阶段机械手应为空(0)，实际为 T${stage.hand}`,
        }
      }
    } else if (phaseStep === 1) {
      if (stage.spindle !== 0) {
        return {
          index: stage.index,
          reason: `传递阶段主轴应为空(0)，实际为 T${stage.spindle}`,
        }
      }
      if (stage.hand !== stage.to) {
        return {
          index: stage.index,
          reason: `传递阶段机械手应为 T${stage.to}，实际为 ${formatTool(stage.hand)}`,
        }
      }
      if (stage.from !== 0 && !occupiedSet.has(stage.from)) {
        return {
          index: stage.index,
          reason: `传递阶段旧刀 T${stage.from} 未回到刀库`,
        }
      }
    } else {
      if (stage.spindle !== stage.to) {
        return {
          index: stage.index,
          reason: `锁紧阶段主轴应为 T${stage.to}，实际为 ${formatTool(stage.spindle)}`,
        }
      }
      if (stage.hand !== 0) {
        return {
          index: stage.index,
          reason: `锁紧阶段机械手应为空(0)，实际为 T${stage.hand}`,
        }
      }
      prevLockedTool = stage.to
    }

    step += 1
  }

  const remainder = step % 3
  if (remainder !== 0) {
    const missing = remainder === 1 ? '传递、锁紧' : '锁紧'
    return {
      index: lastIndex,
      reason: `末尾换刀未完成，缺少${missing}阶段`,
    }
  }

  return null
}
