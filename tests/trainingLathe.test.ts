import {describe,it,expect} from 'vitest'
import { loadProject, simulate, type Vec3 } from '../src/core'
import { alarmConfig, controlConfig, load, machineConfig, read, toolConfig } from './helpers/configs'
import { setupFromProject, type Setup } from '../src/renderer/project'
import { simulationInput } from '../src/renderer/simulationInput'
import { changeProblem, checkLathe, groove, latheProfile, parseMdi, radial, sampleDiameter, setByTrial, shoulder, stockProblem, threadRows, toolProblem, trialCut } from '../src/core/training/lathe'

function fixture(id:string) {
  const project=load(loadProject(read('examples/'+id+'.cncsim'),id))
  const text=read('examples/'+project.program)
  const machine=machineConfig(project.machine)
  const control=controlConfig(project.control)
  const setup=setupFromProject(project,machine,[toolConfig('lathe-turning')])
  if(!setup.stock)throw Error('Missing stock')
  const stock=setup.stock
  const zero:Vec3=[0,0,0]
  const run=(source=text,job:Setup=setup)=>simulate(simulationInput(source,machine,control,control.alarms?[alarmConfig(control.alarms)]:[],job))
  const issue=(source=text,job:Setup=setup)=>checkLathe(machine,job,run(source,job).moves,zero,source.split(/\r?\n/))
  const profile=(source=text)=>{
    const result=run(source)
    expect(result.diagnostics).toEqual([])
    expect(result.finished).toBe(true)
    return latheProfile(stock,zero,result.moves,result.moves.length-1)
  }
  return {run,text,profile,machine,setup,zero,stock,issue}
}

describe('L01 teaching lathe',()=>{
  const {machine,setup,stock,zero,text,run,issue,profile}=fixture('L01_阶梯轴')
  it('locates stock, tooling, change clearance and travel problems before running',()=>{
    const badChange=text.replace('G00 X100. Z50.;','G00 X42. Z-15.;')
    const empty={...setup,tools:setup.tools?{...setup.tools,tools:setup.tools.tools.filter(t=>t.number!==2)}:null}
    const checks=[issue(),stockProblem(machine,40,-5,15),issue(text,empty),issue(badChange),issue(text.replace('X42. Z2.','X190. Z2.')),toolProblem(setup,1,{tip:0}),toolProblem(setup,1,{nose:-1}),changeProblem(stock,zero,machine,[5,0,-76])]
    console.warn(JSON.stringify({checks}))
    expect(checks).toEqual(['',expect.stringMatching(/伸出无效/),expect.stringMatching(/L16.*缺刀/),expect.stringMatching(/L16.*棒料干涉/),expect.stringMatching(/X 轴超程/),expect.stringMatching(/朝向/),expect.stringMatching(/半径/),expect.stringMatching(/卡爪|卡盘/)])
  })
  it('keeps wear separate, with a factor of two between diameter and radius',()=>{
    const offsets={x:1,xWear:0.2,z:3,zWear:0.05}
    const cut=trialCut(stock,zero,'x',0.5,offsets)
    const face=trialCut(stock,zero,'z',0.5,offsets)
    const updated=setByTrial(offsets,'x',cut.indicated,cut.reading,'diameter')
    expect(updated).toEqual({...offsets,x:0.8})
    expect(setByTrial(offsets,'x',cut.indicated/2,cut.reading/2,'radius')).toEqual(updated)
    expect(setByTrial(offsets,'z',face.indicated,face.reading,'diameter')).toEqual({...offsets,z:2.95})
    expect(radial(2,'diameter')).toBe(1)
    expect(parseMdi('G01 U-2 V1 F0.2',[20,0,3],'diameter')?.to).toEqual([19,0,4])
    expect(parseMdi('G01 U-2 V1 F0.2',[20,0,3],'radius')?.to).toEqual([18,0,4])
    expect(parseMdi('G01 X20',[20,0,3],'radius')).toBeNull()
    console.warn(JSON.stringify({offsets,cut,face,updated}))
  })
  it('matches hand-written passes to the G71/G70 profile on all axial cells',()=>{
    const manual=text.slice(0,text.indexOf('G71'))+ [37,34,31,30].map(d=>'G00 X'+String(d)+'. Z2.;\nG01 Z-25. F0.12;\nX42.;\nG00 Z2.;\n').join('')+'G00 X100. Z50.;\nM05;\nM30;\n%'
    const a=profile(), b=profile(manual)
    const diameters=[10,40].map(z=>sampleDiameter(a,z)?.value)
    const length=shoulder(a,25)
    const diff=Math.max(...a.radii.map((r,i)=>Math.abs(r-(b.radii[i]??0))))
    console.warn(JSON.stringify({diameters,length,diff,count:a.radii.length,cell:a.cell}))
    expect(diameters).toEqual([30,40])
    expect(length).toBeCloseTo(25,2)
    expect(diff).toBeLessThan(0.001)
  })
  it.each(['P10','Q20'])('keeps the prior state for absent %s',key=>{
    const bad=run(text.replace(key,key.charAt(0)+'910'))
    console.warn(JSON.stringify({key,diagnostics:bad.diagnostics,prior:bad.moves.length}))
    expect(bad.diagnostics).toContainEqual(expect.objectContaining({code:'cycle-sequence-missing',line:9}))
    expect(bad.moves.length).toBeGreaterThan(0)
    expect(bad.moves).toEqual(run().moves.slice(0,bad.moves.length))
  })
  it('checks all 13 G76 strokes, groove, error depth, and a single G32 stroke',()=>{
    const axis=fixture('O1002_CICLOS_GL300')
    const result=axis.run()
    const rows=threadRows(result.moves,axis.text.split(/\r?\n/),1,-89)
    const prior=latheProfile(axis.stock,axis.zero,result.moves,result.moves.findIndex(m=>m.thread)-1)
    const recess=groove(prior,23.5)
    // The later G76 root removes the right lip. The revolved profile no longer has two measurable sides.
    const afterThread=groove(axis.profile(),23.5)
    expect(afterThread).toBeNull()
    const bad=axis.run(axis.text.replace('Q400','Q0'))
    console.warn(JSON.stringify({rows,recess,afterThread,diagnostics:bad.diagnostics}))
    expect(rows).toHaveLength(13)
    expect(rows.every((r,i)=>r.pass===i+1&&r.lead===2.5&&r.from===5&&r.to===-22&&r.length===22)).toBe(true)
    expect(rows.at(-1)?.diameter).toBeCloseTo(16.933,4)
    expect(rows.map(r=>r.increment).reduce<number>((sum,d)=>sum+(d??0),0)).toBeCloseTo(1.534,3)
    expect(recess?.width).toBeCloseTo(3,2)
    expect(bad.diagnostics).toContainEqual(expect.objectContaining({line:46,code:'cycle-depth-invalid'}))
    expect(bad.moves.some(m=>m.thread)).toBe(false)
    const single=axis.run(axis.text.replace('G76 P020060 Q100 R0.05;','').replace('G76 X16.933 Z-22. P1534 Q400 F2.5;','G32 Z-22. F2.5;'))
    expect(single.moves.filter(m=>m.thread&&m.kind==='feed')).toHaveLength(1)
  })
})
