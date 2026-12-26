import { describe, expect, it } from 'vitest'
import { loadProject, simulate } from '../src/core'
import { alarmConfig, controlConfig, load, machineConfig, read, toolConfig } from './helpers/configs'
import { setupFromProject } from '../src/renderer/project'
import { simulationInput } from '../src/renderer/simulationInput'
import { centreSlot, plateOf, replacePlate, shiftZero, studyMill, surfacePoint, occupancy } from '../src/core/training/millStudy'
import { auditHoles } from '../src/core/training/holeAudit'
import { auditMagazine } from '../src/core/training/magazineAudit'
import { holeRecords } from '../src/core/training/millCycles'
import { diagnosticAdvice } from '../src/renderer/diagnosticAdvice'

function fixture(id:string){
  const proj=load(loadProject(read('examples/'+id+'.cncsim'),id))
  const machine=machineConfig(proj.machine)
  const control=controlConfig(proj.control)
  const text=read('examples/'+proj.program)
  const setup=setupFromProject(proj,machine,[toolConfig('machining-center')])
  if(!setup.stock)throw Error('Missing plate')
  const job={machine,...setup,stock:setup.stock}
  const run=(source=text,params=job)=>simulate(simulationInput(source,machine,control,control.alarms?[alarmConfig(control.alarms)]:[],params))
  return {job,text,run}
}
const m=fixture('M01_SLOT')
const o=fixture('O2001_PLACA_D600')
const normal=m.run()
const plate=plateOf(m.job)
const mill=studyMill(m.job,normal.moves)
const code=o.run()
const holes=holeRecords(code.moves)
describe('M01 and O2001',()=>{
  it('reseats a different plate without moving the zero, validates travel and keeps the vise fixed',()=>{
    expect(plate).toEqual({width:80,length:60,thick:20,x:0,y:0,seat:-340})
    const stock=replacePlate(m.job,{...plate,thick:22})
    const thicker={...m.job,stock}
    expect(plateOf(thicker)).toEqual({...plate,thick:22})
    expect(thicker.workOffsets.G54?.Z).toBe(-320)
    expect(centreSlot(studyMill(thicker,m.run(m.text,thicker).moves).h,0)?.depth).toBe(7)
    expect(()=>replacePlate(m.job,{...plate,x:600})).toThrow(/工作台/)
    const travel=m.run(m.text.replace('X0. Y-36.', 'X330. Y-36.'))
    expect(travel.diagnostics).toContainEqual(expect.objectContaining({line:7,code:'overtravel'}))
    expect(studyMill(m.job,travel.moves).travel).toMatch(/L8.*超程/)
  })
  it('separates G54 height and the wrong H register from actual stock position',()=>{
    const shifted={...m.job,...shiftZero(m.job,'G54',[0,0,-318])}
    expect(plateOf(shifted)).toEqual(plate)
    const moved=m.run(m.text,shifted)
    expect(centreSlot(studyMill(shifted,moved.moves).h,0)).toMatchObject({width:24,depth:3})
    expect((moved.moves[6]?.machinePosition.Z??0)-(normal.moves[6]?.machinePosition.Z??0)).toBe(2)
    expect(moved.diagnostics).toEqual([])
    const wrong=m.run(m.text.replace('H2','H1'))
    expect(wrong.diagnostics.find(d=>d.code==='length-offset-mismatch')).toMatchObject({line:20,params:{diff:-20,h:1,tool:2}})
    expect(plateOf(m.job)).toEqual(plate)
  })
  it('assigns the tool exactly once at each stage and stops on an empty station',()=>{
    expect(normal.finished).toBe(true)
    expect(normal.diagnostics).toEqual([])
    const events=normal.moves.filter(v=>v.millExchange)
    expect(events.map(v=>v.millExchange?.phase)).toEqual(['release','transfer','lock','release','transfer','lock'])
    expect(events.map(v=>v.durationS)).toEqual([.6,1.2,.6,.6,1.2,.6])
    expect(events.map(v=>v.state.tool)).toEqual([0,0,7,7,0,2])
    expect(events.map(v=>occupancy(v,m.job.tools).hand)).toEqual([0,7,0,0,2,0])
    for(const e of events){
      const {spindle,hand,occupied}=occupancy(e,m.job.tools)
      expect([...occupied,spindle,hand].filter(Boolean).sort()).toEqual([1,2,3,4,5,6,7])
    }
    const empty=m.run(m.text.replace('T7 M6','T8 M6'))
    expect(empty.moves).toHaveLength(0)
    expect(empty.stoppedBy).toMatchObject({code:'tool-radius-unknown',line:6})
  })
  it('rejects interrupted, misordered, duplicate and orphaned tool transfers',()=>{
    const slots=m.job.tools?.tools.map(t=>t.number)??[]
    const stages=normal.moves.flatMap((move,index)=>move.millExchange?
      [{index,...move.millExchange,...occupancy(move,m.job.tools),duration:move.durationS}]:[])
    expect(auditMagazine(stages,slots)).toBeNull()
    expect(auditMagazine([],slots)).toBeNull()
    const fail=(n:number,delta:Partial<(typeof stages)[number]>)=>auditMagazine(stages.map((s,i)=>i===n?{...s,...delta}:s),slots)
    expect(fail(0,{index:-1})?.index).toBe(-1)
    expect(fail(1,{index:2})?.reason).toMatch(/连续/)
    expect(fail(1,{hand:9})?.index).toBe(1)
    expect(fail(1,{occupied:slots})?.index).toBe(1)
    expect(fail(3,{from:1})?.index).toBe(10)
    expect(fail(4,{phase:'lock'})?.reason).toMatch(/传递/)
    expect(fail(2,{duration:0})?.index).toBe(2)
    expect(auditMagazine(stages.slice(0,5),slots)?.reason).toMatch(/锁紧/)
  })
  it('cuts a 24 by 5 slot across the plate and checks the floor, stock edges and corners',()=>{
    expect(mill.incomplete).toBe(false)
    for(const y of [-30,-24,-15,0,15,24,30]){
      expect(centreSlot(mill.h,y)).toMatchObject({width:24,depth:5,centre:0,left:-12,right:12})
      expect(surfacePoint(mill.h,-13,y)?.[2]).toBe(0)
      expect(surfacePoint(mill.h,13,y)?.[2]).toBe(0)
      expect(surfacePoint(mill.h,0,y)?.[2]).toBe(-5)
    }
    expect(code.finished).toBe(true)
    const other=studyMill(o.job,code.moves)
    expect(other.incomplete).toBe(false)
    const probes=[[10,10,0],[60,40,-6],[100,10,-24],[-2,40,-12],[15,15,-29],[105,65,-29],[0,0,-12],[5,5,0]] as const
    for(const [x,y,z] of probes) expect(surfacePoint(other.h,x,y)).toEqual([x,y,z])
    expect(other.hits[0]).toMatchObject({index:168,line:114,part:'刀具',target:'活动钳口'})
    expect(code.moves.some(v=>v.millOffset?.d===2&&v.toolCenter?.length)).toBe(true)
    expect(code.moves.some(v=>v.kind==='feed'&&v.points.length>10)).toBe(true)
  })
  it('records four centres per cycle and explicit return planes, seven G83 pecks and simulated G84 reversal',()=>{
    expect(holes).toHaveLength(12)
    for (const key of ['G81','G83','G84']){
      const group=holes.filter(h=>h.cycle.code===key)
      expect(group.map(h=>[h.x,h.y])).toEqual([[15,15],[105,15],[105,65],[15,65]])
      const r=key==='G84'?5:2
      expect(group.map(h=>h.cycle.returnZ)).toEqual([r,r,r,50])
      for(const h of group){
        const path=code.moves.slice(h.move,holes[holes.indexOf(h)+1]?.move)
        const last=path.filter(m=>m.millCycle?.code===key&&m.millCycle.phase!=='approach').at(-1)
        expect(last?.position.Z).toBe(h.cycle.returnZ)
        if(key==='G83')expect(h.feeds.map(x=>x.z)).toEqual([-3,-8,-13,-18,-23,-28,-29])
      }
    }
    const reverse=code.moves.filter(v=>v.millCycle?.phase==='reverse')
    expect(reverse).toHaveLength(4)
    expect(reverse.every(v=>v.kind==='feed'&&v.state.spindleCcw&&v.position.Z===5)).toBe(true)
    const changed=holeRecords(o.run(o.text.replace('G99 G83','G98 G83')).moves).filter(h=>h.cycle.code==='G83')
    expect(changed.map(h=>h.cycle.returnZ)).toEqual([50,50,50,50])
    const bad=o.run(o.text.replace('Q5.',''))
    expect(bad.stoppedBy).toMatchObject({line:75,code:'peck-q-missing'})
    expect(holes.some(h=>h.cycle.phase==='reverse')).toBe(false)
    expect(o.run(o.text.replace('G81 Z-2.5 R2.', 'G81 Z-2.5')).stoppedBy?.code).toBe('cycle-depth-invalid')
  })
  it('checks every observed peck, clear and return, flags XY drift and wrong G84 reversal',()=>{
    const results=auditHoles(code.moves)
    expect(results).toEqual(holes.map(h=>({move:h.move,issue:'',pecks:h.feeds.length,endZ:h.cycle.returnZ})))
    const tap=code.moves.findIndex(m=>m.millCycle?.phase==='reverse')
    const clear=code.moves.findIndex(m=>m.millCycle?.phase==='clear')
    const bad=code.moves.map((m,i)=>i===tap?{...m,state:{...m.state,spindleCcw:false}}:
      i===clear?{...m,position:{...m.position,Y:m.position.Y+1,Z:0}}:m)
    const failures=auditHoles(bad).filter(h=>h.issue)
    expect(failures).toHaveLength(2)
    expect(failures[0]?.issue).toMatch(/偏移.*排屑/)
    expect(failures[1]?.issue).toMatch(/反转/)
  })
  it('locates first stock/holder and fixture/cutter contacts in separate comparisons',()=>{
    expect(mill.hits).toEqual([])
    expect(mill.kinds).toContain('切削')
    expect(mill.kinds).toContain('空走')
    const short=studyMill(m.job,normal.moves,{short:3})
    const jaw=studyMill(m.job,normal.moves,{jawRise:10})
    expect(short.hits[0]).toMatchObject({line:10,index:6,tool:7,part:'刀柄',target:'工件',point:[0,-36,-3.5]})
    expect(jaw.hits[0]).toMatchObject({line:10,index:6,tool:7,part:'刀具',target:'活动钳口',point:[0,-36,-2.5]})
    expect(jaw.kinds[6]).toBe('异常入料')
  })
  it('distinguishes a missing feed from a return-mode word in the localized diagnostic',()=>{
    const d=o.run(o.text.replace('G83 Z-29. R2. Q5. F220.', 'G83 Z-29. R2. Q5. F0.')).stoppedBy
    expect(d?.code).toBe('feed-undefined')
    if(d){
      expect(diagnosticAdvice(d)).toMatch(/进给/)
      expect(diagnosticAdvice(d)).not.toMatch(/G9[89]/)
    }
  })
})
