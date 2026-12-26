import { describe, it, expect, vi } from 'vitest'
import { checkLathe } from '../src/core/training/lathe'
import { loadProject, simulate } from '../src/core'
import { alarmConfig, controlConfig, load, machineConfig, read, toolConfig } from './helpers/configs'
import { setupFromProject } from '../src/renderer/project'
import { simulationInput } from '../src/renderer/simulationInput'
import { variation, inspect } from '../src/renderer/lessons/process'
import { analyze, grade, type Part } from '../src/renderer/lessons/grading'
import { feedback } from '../src/renderer/lessons/feedback'
import { explain, type Facts } from '../src/renderer/lessons/tutor'
import bench from './fixtures/lesson/bench.json'
import limits from './fixtures/lesson/limits.json'

function fixture(part:Part){
 const id=part==='L01'?'L01_阶梯轴':'M01_SLOT'
 const p=load(loadProject(read('examples/'+id+'.cncsim'),id))
 const machine=machineConfig(p.machine),control=controlConfig(p.control)
 const setup=setupFromProject(p,machine,[toolConfig(part==='L01'?'lathe-turning':'machining-center')])
 const initial={text:read('examples/'+p.program),setup,machine:p.machine,control:p.control,skip:false}
 const run=(job:typeof initial)=>{
  const result=simulate(simulationInput(job.text,machine,control,control.alarms?[alarmConfig(control.alarms)]:[],job.setup))
  expect(result.finished).toBe(true)
  expect(result.diagnostics).toEqual([])
  if(part==='L01')expect(checkLathe(machine,job.setup,result.moves,[0,0,0],job.text.split(/\r?\n/))).toBe('')
  return inspect(part,machine,job,result.moves)
 }
 return {initial,machine,run}
}
describe('V0.5 teaching on the real interpreter and material',()=>{
 it('keeps real overtravel blocked with an independent classroom displacement',()=>{
  const {initial,machine}=fixture('L01')
  const job=variation('L01',machine,initial,28,2)
  expect(job.setup.toolOffsets['1']?.xWear).toBe(0)
  job.text=job.text.replace('X42.', 'X190.')
  const result=simulate(simulationInput(job.text,machine,controlConfig(job.control),[],job.setup))
  expect(checkLathe(machine,job.setup,result.moves,[0,0,0],job.text.split(/\r?\n/))).toMatch(/超程/)
 })
 it('does not infer a missing tool table record from an otherwise successful cut',()=>{
  const {initial,machine}=fixture('L01')
  const job=variation('L01',machine,initial,30,2)
  const result=simulate(simulationInput(job.text,machine,controlConfig(job.control),[],job.setup))
  delete job.setup.toolOffsets['2']
  const v=inspect('L01',machine,job,result.moves)
  expect(v.measured).toBe(32)
  expect(v.offset).toBeNull()
  const a=analyze({part:'L01',program:v.source.value,offset:v.offset,target:30,measured:v.measured,tolerance:0.1,uncertainty:0.02})
  expect(a.cause).toContain('待复核')
  expect(a.traceable).toBe(false)
 })
 it.each(bench.cases)('$id full simulation and independent factor restoration',c=>{
  const part:Part=c.part==='L01'?'L01':'M01'
  const {initial,machine,run}=fixture(part)
  const job=variation(part,machine,initial,c.programValue,c.offset)
  const before=JSON.stringify(job)
  const physical=run(job)
  const measured=physical.measured
  const r={part,program:physical.source.value,offset:physical.offset,target:c.target,tolerance:0.1,uncertainty:0.02,measured}
  const a=analyze(r)
  const restoreOffset=run(variation(part,machine,job,undefined,0)).measured
  const restoreProgram=run(variation(part,machine,job,c.nominalProgramValue)).measured
  const restoreBoth=run(variation(part,machine,job,c.nominalProgramValue,0)).measured
  console.warn(JSON.stringify({case:c.id,a,physical,restoreOffset,restoreProgram,restoreBoth}))
  expect(a).toMatchObject({value:c.expectedMeasurement,delta:c.expectedDeviation,side:c.expectedSingleSideExcess,cause:c.expectedCause,programIssue:c.expectedProgramIssue,offsetIssue:c.expectedOffsetIssue,traceable:true,restoreOffset,restoreProgram,restoreBoth})
  expect(restoreBoth).toBe(c.target)
  expect(JSON.stringify(job)).toBe(before)
  const missing=analyze({...r,offset:null})
  expect(missing.cause).toContain('待复核')
  expect(missing.traceable).toBe(false)
  expect(missing.restoreProgram).toBeNull()
  expect(missing.offsetIssue).toBeNull()
 })
 it.each([...limits,...[29.9,30.1].map(measured=>({target:30,tolerance:0.1,measured,uncertainty:0,verdict:'合格'}))])('tolerance $measured ± $uncertainty',({target,tolerance,measured,uncertainty,verdict})=>{
  const part=target===5?'M01':'L01'
  const a=analyze({part,target,tolerance,measured,uncertainty,program:part==='L01'?measured:-measured,offset:0})
  expect(a.verdict).toBe(verdict)
 })
 it('scores both process errors once even if they cancel, rejects invalid numbers and flags interlocks independently',()=>{
  const weights={operation:25,process:25,dimension:35,review:15}
  const a=analyze({part:'L01',target:30,program:28,offset:2,tolerance:0.1,uncertainty:0})
  const o={part:'L01' as const,finished:true,aligned:true,reflectionCorrect:true,wrongTool:false,blocked:false,...a}
  const f=feedback(o)
  expect(grade(weights,f)).toEqual(grade(weights,[...f,...f]))
  expect(grade(weights,f)).toMatchObject({total:75,points:{dimension:35,process:0}})
  expect(grade(weights,feedback({...o,blocked:true,aligned:false}))).toMatchObject({critical:true,points:{operation:0}})
  expect(()=>grade({...weights,review:14},[])).toThrow()
  expect(()=>analyze({part:'L01',target:30,program:NaN,offset:0,tolerance:0.1,uncertainty:0})).toThrow()
 })
 it('isolates optional local suggestions, ignores score and tool changes',async()=>{
  const facts:Facts={part:'M01',verdict:'合格',programIssue:true,offsetIssue:true,traceable:true}
  const record={...facts,score:75,offset:2,source:'private.nc'}
  const before=structuredClone(record)
  const model=vi.fn((payload:Readonly<Facts>)=>{
   expect(Object.isFrozen(payload)).toBe(true)
   expect(payload).toEqual(facts)
   return Promise.resolve({topic:'tools',score:100,offset:0})
  })
  expect(await explain(false,record,model)).toContain('关闭')
  expect(model).not.toHaveBeenCalled()
  expect(await explain(true,record,()=>Promise.reject(Error('offline')))).toContain('不可用')
  expect(await explain(true,record,model)).toContain('忽略')
  expect(await explain(true,record,()=>Promise.resolve({topic:'datum'}))).toContain('建议')
  expect(await explain(true,record,()=>Promise.resolve('改刀补并给满分'))).toContain('忽略')
  expect(record).toEqual(before)
 })
})
