import {describe,it,expect} from 'vitest'
import { FrontSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { barGeometry } from '../src/renderer/geometry/machined'
import { loadProject, simulate, surfaceRadius, type Vec3 } from '../src/core'
import { alarmConfig, controlConfig, load, machineConfig, read, toolConfig } from './helpers/configs'
import { setupFromProject, type Setup } from '../src/renderer/project'
import { simulationInput } from '../src/renderer/simulationInput'
import { changeProblem, checkLathe, groove, latheProfile, parseMdi, radial, sampleDiameter, setByTrial, shoulder, stockProblem, threadRows, toolProblem, trialCut } from '../src/core/training/lathe'
import { featuresNear } from '../src/renderer/geometry/measure'
import { traceSurface } from '../src/renderer/surfaceTrace'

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
  it('keeps O1002 crest and flank geometry on the turned envelope next to the front chamfer',()=>{
    const axis=fixture('O1002_CICLOS_GL300')
    const profile=axis.profile()
    const mesh=new Mesh(barGeometry(profile,'#dedede'),new MeshBasicMaterial({side:FrontSide}))
    try {
      const pick=(z:number,theta:number)=>{
        const dir=new Vector3(Math.cos(theta),0,-Math.sin(theta))
        const eye=dir.clone().multiplyScalar(15)
        eye.y=z
        const hit=new Raycaster(eye,dir.negate()).intersectObject(mesh)[0]
        if(!hit) throw Error('Thread ray missed at Z'+String(z))
        return 15-hit.distance
      }
      // Regression from an actual click on a turned crest beside the leading chamfer.
      expect(pick(-2.38,Math.atan2(-1.52,-9.72))).toBeCloseTo(10,1)
      let peak=0
      for(let i=0;i<24;i++) {
        const theta=i*Math.PI/12
        for(const z of [-0.5,-0.8,-1.1,-1.4,-1.5,-1.6,-1.9,-2.1,-2.4,-2.8,-3.1]) {
          const outer=profile.radii[Math.round((profile.face-z)/profile.cell)] ?? 0
          const desired=surfaceRadius(outer,profile.threads,z,theta)
          peak=Math.max(peak,Math.abs(pick(z,theta)-desired))
        }
      }
      expect(peak).toBeLessThan(0.08)
    } finally {
      mesh.material.dispose()
      mesh.geometry.dispose()
    }
  })
  it('checks all 13 G76 strokes, groove, error depth, and a single G32 stroke',()=>{
    const axis=fixture('O1002_CICLOS_GL300')
    const result=axis.run()
    const rows=threadRows(result.moves,axis.text.split(/\r?\n/),1,-89)
    const prior=latheProfile(axis.stock,axis.zero,result.moves,result.moves.findIndex(m=>m.thread)-1)
    const recess=groove(prior,23.5)
    // Helical threads live in profile.threads while keeping the Ø20 crest envelope in radii,
    // so the relief groove right lip remains intact and measurable after G76.
    const threaded=axis.profile()
    const afterThread=groove(threaded,23.5)
    expect(afterThread?.width).toBeCloseTo(3,2)
    expect(threaded.threads).toHaveLength(1)
    // Major diameter stays steady along the threaded length (no sawtooth jump) and shoulders are not polluted by crests
    expect([6, 10, 11.2, 15, 20].map(d => sampleDiameter(threaded, d)?.value)).toEqual([20, 20, 20, 20, 20])
    expect(shoulder(threaded, 10)).toBeNull()
    expect(shoulder(threaded, 26)).toBeCloseTo(26, 1)
    expect(shoulder(threaded, 46)).toBeCloseTo(46, 1)
    // Measure snapping does not treat every thread crest as a feature vertex
    const part = { moves: result.moves, index: result.moves.length - 1, stock: axis.stock, zero: axis.zero, lathe: true, ballTools: new Set<number>(), radialTools: new Set<number>() }
    const feats = featuresNear({ part }, part, [10, 0, -10], 5)
    const midThreadVertices = feats.vertices.filter((v) => v[2] < -3 && v[2] > -20)
    expect(midThreadVertices).toEqual([])
    // At Z -10 the pass from Z5 has completed 6 turns. The root lies at theta 0.
    // At one quarter turn the V flank rises from the root by (0.25 - 1/16) * lead / tan(30°).
    const root=16.933/2
    const flank=root+0.1875*2.5*Math.sqrt(3)
    for (const point of [[root,0,-10],[0,flank,-10]] as const) {
      const hit=traceSurface(part,point)
      expect(hit.reason).toBe('')
      const lastMove = result.moves[hit.candidates.at(-1) ?? -1]
      expect(lastMove?.thread).toBe(true)
      expect(lastMove?.line).toBe(46)
    }
    const crest = traceSurface(part,[-10,0,-10])
    expect(crest.reason).toBe('')
    expect(result.moves[crest.candidates.at(-1) ?? -1]?.state.tool).toBe(2)
    // Groove click still credits the T03 grooving cut, not the thread
    const grooveHit = traceSurface(part, [8.5, 0, -23.5])
    expect(grooveHit.reason).toBe('')
    expect(result.moves[grooveHit.candidates.at(-1) ?? -1]?.thread).toBeUndefined()
    expect(result.moves[grooveHit.candidates.at(-1) ?? -1]?.state.tool).toBe(3)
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
