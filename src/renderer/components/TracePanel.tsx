import { useMemo } from 'react'
import type { Move } from '@core/index'
import { traceIndex } from '../traceIndex'
import type { SurfaceTrace } from '../surfaceTrace'

export interface TraceChoice {
  line: number
  surface?: SurfaceTrace
  focus?: number
}

interface Props {
  source: string
  lines: readonly string[]
  moves: readonly Move[]
  index: number
  choice: TraceChoice | null
  select: (k: number, isolate: boolean) => void
  clear: () => void
}

export function TracePanel({ source, lines, moves, index, choice, select, clear }: Props) {
  const records = useMemo(() => traceIndex(source, moves), [source, moves])
  const line = choice?.line ?? moves[index]?.line ?? -1
  const surface = choice?.surface
  const visits = useMemo(() => {
    const sameLine = records.filter(r => r.line === line)
    return sameLine.some(r => r.pass !== null) ? sameLine.filter(r => r.pass !== null) : sameLine
  }, [line, records])
  const shown = surface ? surface.candidates.slice().reverse() : visits.map(r => r.index)
  const renderEntry = (k: number) => {
    const item = records[k]
    const motion = moves[k]
    if (!item || !motion) return null
    return <li key={item.key} data-motion={k} className={k === index ? 'here' : ''}>
      <button type="button" className="trace-visit" onClick={() => select(k, false)}>
        <b>L{item.line + 1} · {item.pass ? `第 ${item.pass} 刀` : `执行 ${item.visit}`} · T{motion.state.tool}</b>
        <span>{item.stack.length ? '调用 ' + item.stack.map(v => `L${v + 1}`).join(' → ') : '主程序'} · 循环 {motion.iteration ?? 1} · #{k + 1}</span>
      </button>
      <button className="btn tiny" onClick={() => select(k, true)}>仅播此段</button>
    </li>
  }
  return <section className="trace-info">
    <div className="wb-row"><b>执行追踪</b><button className="btn tiny" onClick={clear}>解除定位</button></div>
    <p className="trace-source" title={source}>{source}</p>
    {surface && <p className="surface-result">{surface.reason || `上次切削 → #${(surface.candidates.at(-1) ?? -1) + 1}`}<br/>{surface.point.map(x => x.toFixed(2)).join(' / ')} mm</p>}
    {line >= 0 && <pre>L{line + 1} · {lines[line]}</pre>}
    {shown.length > 0 ? <>
      <p>{surface ? '去料历史' : '本行记录'} · {shown.length} {visits[0]?.pass ? ` / 螺纹进刀 ${visits.length}` : ''}</p>
      <ol>{shown.map(renderEntry)}</ol>
    </> : !surface && <p>选择程序行或点选已加工表面。无运动的程序行没有刀路。</p>}
    {surface && visits.some(r => r.pass !== null) && <details><summary>本循环全部进刀 · {visits.length}</summary><ol>{visits.map(r => renderEntry(r.index))}</ol></details>}
  </section>
}
