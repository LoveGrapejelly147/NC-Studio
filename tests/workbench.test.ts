import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { createProfile, cutProfile, loadProject, simulate, type Stock } from '../src/core'
import { alarmConfig, controlConfig, load, machineConfig, read, toolConfig } from './helpers/configs'
import { traceIndex } from '../src/renderer/traceIndex'
import { traceSurface } from '../src/renderer/surfaceTrace'
import { copyProfile, replayTo } from '../src/renderer/geometry/machined'
import { blockEnd, buildTimeline, fractionOf, nextStop, pointAlong, sameMoment, stopTimes } from '../src/renderer/playback'
import { diagnosticAdvice } from '../src/renderer/diagnosticAdvice'

const machine = machineConfig('romi-gl300')
const control = controlConfig('fanuc-0i-tf-system-b')
const tools = toolConfig('lathe-turning')
const run = (text: string) => simulate({ text, machine, control, tools, alarms: control.alarms ? alarmConfig(control.alarms) : null })
const job = (name: string) => {
  const project = load(loadProject(read('examples/' + name + '.cncsim'), name))
  const stock = project.stock as Stock
  const result = run(read('examples/' + project.program))
  expect(result.diagnostics).toEqual([])
  expect(result.finished).toBe(true)
  return { ...result, stock }
}
describe('workbench event & material evidence', () => {
  it('attributes the two actual surfaces of O1020 to different calls and reports the raw stock as unknown', () => {
    const { moves, stock } = job('O1020_TRACE')
    const events = traceIndex('O1020_TRACE.nc', moves)
    const onLine = events.filter(e => e.line === 13)
    expect(onLine.map(e => e.stack)).toEqual([[6], [8]])
    expect(new Set(events.map(e => e.key)).size).toBe(moves.length)
    const pick = (z: number, r: number) => traceSurface({ moves, stock, lathe: true, index: moves.length - 1, zero: [0,0,0], ballTools: new Set(), radialTools: new Set() }, [r,0,z])
    expect(pick(-9,20).candidates).toEqual([onLine[0]?.index])
    expect(pick(-30,20).candidates).toEqual([onLine[1]?.index])
    expect(pick(-55,25).reason).toMatch(/来源未知/)
    const tl = buildTimeline(job('O1020_TRACE'))
    const stops = stopTimes(tl, { breakpoints: new Set([13]), optionalStop:false })
    expect(stops).toHaveLength(2)
    expect(nextStop(stops, stops[0] ?? 0, tl.total)).toBe(stops[1])
    expect(blockEnd(tl,stops[0] ?? 0)).toBeLessThan(stops[1] ?? 0)
    console.warn(JSON.stringify({onLine,stops,surfaces:[pick(-9,20),pick(-30,20),pick(-55,25)]}))
  })
  it('replays G76 from an actual checkpoint without reapplying a cut and holds its position on retiming', () => {
    const result = job('O1002_CICLOS_GL300')
    const { moves, stock } = result
    const cuts = traceIndex('O1002',moves).filter(e => e.pass !== null)
    expect(cuts.map(e => e.pass)).toEqual(Array.from({length:13},(_,i)=>i+1))
    const target = cuts[8]?.index ?? -1
    const tl=buildTimeline(result)
    const changed=buildTimeline(result,{feed:0.8,rapid:0.5,spindle:0.6})
    const time = (tl.cumulative[target] ?? 0) + (moves[target]?.durationS ?? 0) * 0.35
    const f=fractionOf(tl,target,time)
    const after=fractionOf(changed,target,sameMoment(tl,changed,time))
    expect(f).toBeCloseTo(0.35,9)
    expect(f).toBeCloseTo(after,9)
    const stateAt = (key:object,index:number) => {
      const replay = replayTo(key,()=>createProfile(stock,[0,0,0]),copyProfile,cutProfile,moves,index)
      const m = moves[index]
      if (!m) throw Error('Missing move')
      return {index,line:m.line+1,tip:pointAlong(m,1),modal:m.state,profile:createHash('sha256').update(replay.model.radii).digest('hex'),snapshots:replay.checkpoints.length}
    }
    const key={}
    const initial=stateAt(key,target)
    expect(initial.snapshots).toBeGreaterThan(0)
    stateAt(key,cuts[7]?.index ?? -1)
    const repeat=stateAt(key,target)
    const direct=stateAt({},target)
    expect(repeat).toEqual(initial)
    expect(repeat).toEqual(direct)
    console.warn(JSON.stringify({direct,repeat,f,after,passes:cuts}))
  })
  it.each([['G02 X12. Z-18. R1. F0.2','arc-'],['T9999','offset-number-too-large'],['T9901','tool-radius-unknown'],['G05 X10.','unknown-']])('identifies and clears %s', (bad,code) => {
    const clean=read('examples/O1020_TRACE.nc')
    const broken=run(clean.replace('M98 P1021;',bad+';'))
    const issue=broken.diagnostics.find(d=>d.line===6 && d.code.startsWith(code))
    console.warn(JSON.stringify({bad,diagnostics:broken.diagnostics}))
    expect(issue).toBeDefined()
    if(issue)expect(diagnosticAdvice(issue)).toMatch(/[\u4e00-\u9fff]/)
    expect(run(clean).diagnostics).toEqual([])
  })
})
