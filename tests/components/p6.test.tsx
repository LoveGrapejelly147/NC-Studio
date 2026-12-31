// @vitest-environment node
import {describe,it,expect} from 'vitest'
import {simulate} from '@core/index'
import {simulationInput} from '../../src/renderer/simulationInput'
import {defaults,example,traceExample,planeExample,multiExample,drillExample,drawing,selectableRegions,
  type Setup,type Model} from '../../src/renderer/cam/model'
import {post,teachingJob} from '../../src/renderer/cam/post'
import {preflight,reread} from '../../src/renderer/cam/verify'
import {depthsAt} from '../../src/renderer/cam/surface'
import {unpackDepths} from '../../src/renderer/cam/gridRuns'
import {saveProcess,openProcess} from '../../src/renderer/cam/process'
import {inchTag} from '../../src/core/interp/camInch'

const nc=(text:string)=>new File([text],'disk.nc')
const mill:Setup={...defaults('M01'),unit:'mm',feature:'slot'}
const turn:Setup={...defaults('L01'),unit:'mm',feature:'faceShaft',faceDepth:1.2}
const multi:Setup={...mill,feature:'multi',contours:[
  {id:'C25',kind:'trace',depth:2.6},{id:'C15',kind:'pocket',depth:5},{id:'C35',kind:'contour',depth:1.5}
]}
const drill:Setup={...mill,fixture:{...mill.fixture,drill:4}}
const shaft=example('L01'),slot=example('M01'),loops=multiExample(),plate=drillExample(),trace=traceExample()
const holes=drawing('holes.dxf',plate.text.slice(0,plate.text.indexOf('0\nLINE\n'))+plate.text.slice(plate.text.indexOf('0\nCIRCLE\n')))
const matrix:[string,Model,Setup][]=[
  ['shaft',shaft,{...turn,feature:'shaft'}],['facing',shaft,{...turn,feature:'facing'}],['combined',shaft,turn],
  ['slot',slot,mill],['slot & drill',plate,drill],['holes',holes,{...drill,feature:'holes'}],
  ['face',planeExample(),{...mill,feature:'face'}],['contour',planeExample(),{...mill,feature:'contour'}],
  ['pocket',planeExample(),{...mill,feature:'pocket'}],['trace',trace,{...mill,feature:'trace'}],['multi',loops,multi]
]

function direct(text:string,s:Setup){
  const {machine,control,alarms,setup}=teachingJob(s.part,s.fixture)
  return simulate(simulationInput(text,machine,control,alarms,setup))
}

for(const output of ['mm','inch'] as const)describe('P6 '+output,()=>{
  it.each(matrix)('runs %s from a separate NC file',async(_,model,recipe)=>{
    const setup={...recipe,output}
    const plan=post(model,setup,17)
    const run=direct(plan.text,setup)
    expect(run.diagnostics,plan.text.slice(0,500)).toEqual([])
    expect(run.finished).toBe(true)
    const p=await preflight(plan)
    const review=await reread(p,nc(plan.text))
    expect(review.consistent).toBe(true)
    expect(review.comparison.identical).toBe(true)
    expect(review.comparison.stages.every(s=>s.over+s.under===0)).toBe(true)
    expect(review.actual.surface).not.toBe(p.calculated.surface)
    expect(review.actual.surface).toEqual(p.calculated.surface)
    expect(review.actual.surface.stages.every(s=>s.vsModel.total===(setup.part==='L01'?801:51156))).toBe(true)
    expect(plan.text.match(/^M30;?$/gm)).toHaveLength(1)
    expect(plan.text).toMatch(output==='inch'?/^G20;?$/m:/^G21;?$/m)
    expect(plan.text.includes(inchTag)).toBe(output==='inch')
    expect(plan.conversion.maxErrorMm).toBeLessThanOrEqual(0.000127)
    expect(JSON.stringify({plan:p,review}).length).toBeLessThan(4000000)
  })
  it('keeps G54 on the original face and measures shoulder from the new face',async()=>{
    const p=await preflight(post(shaft,{...turn,output},1))
    expect(p.calculated).toMatchObject({faceDepth:1.2,faceAllowance:0.2,span:25,shoulderZ:26.2,sloped:false})
    expect(p.calculated.size).toBeCloseTo(30,3)
    expect(p.calculated.radialAllowance).toBeCloseTo(0.2,3)
    expect(p.calculated.surface.stages.map(s=>s.operation)).toEqual([
      'T1 端面粗车 · 第 1 刀','T2 端面精车','T1 外圆粗车','T2 外圆精车'
    ])
    const d=depthsAt(p.calculated.surface,3)
    expect(d.slice(0,13).every(z=>z===20)).toBe(true)
    expect(d.slice(13,263).every(z=>Math.abs(z-5)<0.0002)).toBe(true)
    expect(d.slice(263).every(z=>z===0)).toBe(true)
    expect(p.calculated.surface.stages.at(-1)?.vsModel.first).toBeNull()
  })
  it('saves and restores the selected order, kind and depth before regenerating',async()=>{
    const setup={...multi,output}
    const json=await saveProcess(loops,setup,2,[{revision:2,fields:['contours']}])
    const restored=await openProcess(new File([json],'sample.nccam'))
    expect(restored.setup).toEqual(setup)
    const plan=await preflight(post(restored.model,restored.setup,restored.revision))
    expect(plan.calculated.rings.map(r=>r.id)).toEqual(['C25','C15','C35'])
    expect(plan.calculated.rings.map(r=>Number(r.size.toFixed(3)))).toEqual([2.6,5,1.5])
    expect(plan.text.match(/^T7 M6$/gm)).toHaveLength(1)
    expect(plan.text.match(/^\(RING .+$/gm)).toEqual(['(RING C25 TRACE)','(RING C15 POCKET)','(RING C35 CONTOUR)'])
    expect(new Set(plan.sourceMap.filter(r=>r.dxfLine).map(r=>r.ringId))).toEqual(new Set(['C25']))
    expect(plan.calculated.rings[0]?.traceCheck?.sections).toBe(9)
    expect(unpackDepths(plan.calculated.surface.goal)).toContain(2.6)
  })
})

describe('P6 input integrity',()=>{
  it('discovers independent loops from interleaved entities and refuses ambiguous topology',()=>{
    expect(selectableRegions(loops,multi).map(r=>[r.id,r.lines.length,!!r.rectangle])).toEqual([
      ['C15',4,true],['C25',3,false],['C35',4,true]
    ])
    expect(()=>post(loops,mill,1)).toThrow()
    expect(()=>post(loops,{...multi,contours:[]},1)).toThrow()
    expect(()=>post(loops,{...multi,contours:[{id:'C25',kind:'pocket',depth:3}]},1)).toThrow(/矩形/)
  })
})
describe('independent map and changed file evidence',()=>{
  it('retains a roughing-only discrepancy even under identical final samples and surface',async()=>{
    const p=await preflight(post(slot,mill,1))
    const file=p.text.replace('G1 Z-2. F180.','G1 Z-1. F180.')
    const r=await reread(p,nc(file))
    expect(r.matches).toBe(false)
    expect(r.actual.samples).toEqual(p.calculated.samples)
    expect(r.actual.allowance).toBe(p.calculated.allowance)
    expect(r.comparison.first).toBe(0)
    expect(r.comparison.stages[0]?.under).toBeGreaterThan(4000)
    expect(r.comparison.stages[0]?.maxUnder).toBe(1)
    expect(r.comparison.stages.at(-1)?.first).toBeNull()
    // Inclusive tangent nodes. Midpoint integration for two vertical walls
    // has at most one cell of combined width uncertainty.
    const volume=r.actual.surface.stages[0]?.volumeMm3??NaN
    expect(volume).toBeCloseTo(27*(80/260)*60,5)
    expect(Math.abs(volume-8*60)).toBeLessThanOrEqual(60*r.actual.resolution+1e-6)
  })
  it('compares the uncut material as well as nominal corners and the floor',async()=>{
    const p=await preflight(post(planeExample(),{...mill,feature:'pocket'},1))
    const surface=p.calculated.surface
    const last=surface.stages.at(-1)
    expect(last?.vsModel.over).toBe(0)
    expect(last?.vsModel.under).toBeGreaterThan(0)
    expect(last?.vsModel.maxUnder).toBe(5)
    expect(surface.stages.at(-2)?.minStock).toBe(0.2)
    expect(surface.stages.at(-2)?.maxStock).toBe(0.2)
    const goal=unpackDepths(surface.goal)
    const z=depthsAt(surface,surface.stages.length-1)
    expect(z.length).toBe(51156)
    expect(z.every((v,k)=>v<=(goal[k]??0))).toBe(true)
    expect(z[0]).toBe(0)
    expect(z[130+98*261]).toBe(5)
    expect((await reread(p,nc(p.text))).comparison.identical).toBe(true)
  })
  it('keeps exact G71 references and converts G83 peck, feeds and cutting positions',async()=>{
    const a=await preflight(post(shaft,{...turn,output:'inch'},1))
    expect(a.text).toContain('G71 U0.05906 R0.01969;')
    expect(a.text).toContain('G71 P10 Q20 U0.01575 W0.00394 F0.00709;')
    expect(a.text).toContain('N10 G00 X1.18110;')
    expect(a.text).toContain('G01 Z-1.03150 F0.00394;')
    expect(a.text).toContain('G70 P10 Q20;')
    const b=await preflight(post(plate,{...drill,output:'inch'},1))
    expect(b.text).toContain('G99 G83 Z-0.47244 R0.07874 Q0.19685 F8.66142')
    expect(b.calculated.holes.map(h=>h.passes)).toEqual([2,2,3,3])
    expect(b.calculated.holes[0]?.depth).toBe(5.999988)
    expect(b.calculated.holes.at(-1)?.depth).toBe(11.999976)
    const changed=b.text.replace('Z-0.47244 R','Z-0.35433 R')
    const r=await reread(b,nc(changed))
    expect(r.matches).toBe(false)
    expect(r.changes[0]?.operation).toMatch(/^T4 钻孔 H/)
    expect(r.actual.holes[2]?.depth).toBe(8.999982)
    expect(r.comparison.stages.at(-1)?.maxUnder).toBeCloseTo(3,3)
    expect(r.comparison.stages.at(-1)?.under).toBeGreaterThan(500)
  })
  it('rejects a second unit, missing marker, invalid template, source code edits and excess precision',async()=>{
    const setup={...drill,output:'inch' as const}
    const a=await preflight(post(plate,setup,1))
    for(const file of [a.text.replace('G20\n','G20\nG21\n'),a.text.replace(inchTag,''),a.text.replace('G20','G20 G17'),
      a.text.replace('G20','G21'),a.text.replace('Q0.19685','Q0.196850'),a.text.replace('O0401','O0402')]){
      expect(file).not.toBe(a.text)
      const run=direct(file,setup)
      expect(run.diagnostics.some(d=>d.code==='cam-inch-invalid')).toBe(true)
      expect(run.moves).toHaveLength(0)
      await expect(reread(a,nc(file))).rejects.toThrow()
    }
    for(const file of [a.text.replace('Q0.19685','Q0.19684'),a.text.replace('H7','H4'),a.text.replace('F8.66142','F8.66143'),
      a.text.replace('Z-0.47244','Z-0.472440'),a.text.replace('Z-0.47244','Z-0.47244 G21')])
      await expect(reread(a,nc(file))).rejects.toThrow(/拒绝/)
    expect(()=>post(plate,{...setup,post:'unavailable'},1)).toThrow(/禁止/)
  })
  it('keeps every phase independent on a back-face corner datum after reflection',async()=>{
    const s:Setup={...multi,output:'inch',mirror:true,fixture:{...multi.fixture,face:'back',datum:'corner'}}
    const p=await preflight(post(loops,s,1))
    const disk=p.text.replace('G01 Z-0.07874 F16.53543','G01 Z-0.05906 F16.53543')
    const r=await reread(p,nc(disk))
    expect(r.changes[0]?.operation).toContain('C25')
    expect(r.comparison.first).toBe(0)
    expect(r.comparison.stages[0]?.maxUnder).toBeCloseTo(0.5,3)
    expect(r.comparison.stages.at(-1)?.first).toBeNull()
    expect(r.actual.rings).toEqual(p.calculated.rings)
    expect(r.consistent).toBe(false)
    const clean=await reread(p,nc(p.text.replaceAll('\n','\r\n')))
    expect(clean.matches).toBe(true)
    expect(clean.consistent).toBe(false)
  })
  it('carries a blind hole on the same stock after the selected loops',async()=>{
    const cut=drawing('multi-hole.dxf',loops.text.replace('0\nENDSEC\n0\nEOF','0\nCIRCLE\n8\nDRILL_D6\n10\n25\n20\n20\n40\n4.25\n0\nENDSEC\n0\nEOF'))
    const p=await preflight(post(cut,{...multi,fixture:drill.fixture,output:'inch'},2))
    expect(p.text.match(/M30/g)).toHaveLength(1)
    expect(p.text.indexOf('T4 M6')).toBeGreaterThan(p.text.indexOf('(RING C35'))
    expect(p.calculated.holes[0]?.depth).toBeCloseTo(6,3)
    expect(p.calculated.surface.stages.at(-1)?.operation).toMatch(/T4 钻孔/)
    expect((await reread(p,nc(p.text))).consistent).toBe(true)
    const clash=drawing('collision.dxf',cut.text.replace('10\n25\n20\n20\n40','10\n-20\n20\n20\n40'))
    expect(()=>post(clash,{...multi,fixture:drill.fixture},1)).toThrow(/之间/)
  })
  it('detects edited facing and edited diameter while keeping both operations in the result',async()=>{
    const p=await preflight(post(shaft,turn,2))
    const r=await reread(p,nc(p.text.replace('G01 X0.000 Z-1.200','G01 X0.000 Z-1.500')))
    expect(r.actual).toMatchObject({sloped:true,faceDepth:1.5,span:24.7})
    expect(r.comparison.first).toBe(1)
    expect(r.comparison.stages.at(-1)?.over).toBeGreaterThan(0)
    const r2=await reread(p,nc(p.text.replace('N10 G00 X30.;','N10 G00 X28.;')))
    expect(r2.actual.size).toBe(28)
    expect(r2.comparison.first).toBe(2)
    expect(r2.matches).toBe(false)
  })
})

describe('independent verification of planned cutter coverage',()=>{
  it('refuses a short wall cut on an early layer with correct endpoints in the final result',async()=>{
    const p=post(planeExample(),{...mill,feature:'contour'},7)
    const text=p.text.replace('G01 X16.000 Y-11.000','G01 X15.000 Y-11.000')
    expect(text).not.toBe(p.text)
    const lines=text.split('\n')
    const sourceMap=p.sourceMap.map((row,i)=>({...row,block:lines[i]??''}))
    await expect(preflight({...p,text,sourceMap})).rejects.toThrow(/扫掠范围不符/)
  })
  it('binds to verified teaching revisions and marks cutter residuals separately',async()=>{
    const p=await preflight(post(planeExample(),{...mill,feature:'pocket'},10))
    expect(p.binding).toMatchObject({rule:'NC06.1 / 537230d',controlDigest:'c30290a7ab4efd03',postVersion:'0.7.0-p6'})
    expect(p.text).toMatch(/^G21$/m)
    for(const s of p.calculated.surface.stages){
      expect(s.vsProcess.first).toBeNull()
      expect(s.vsModel.under).toBeGreaterThan(0)
    }
    expect(p.calculated.surface.stages.at(-1)?.vsModel.under).toBe(184)
    // The first raster strip is also cut by the same layer's closing
    // profile. Changing it affects the feed, but need not change the map.
    const hidden=await reread(p,nc(p.text.replace('G01 Z-2.000 F420.000','G01 Z-1.000 F420.000')))
    expect(hidden.matches).toBe(false)
    expect(hidden.comparison.identical).toBe(true)
    expect(hidden.feedDifferences[0]?.line).toBe(hidden.changes[0]?.line)
    expect(hidden.feedDifferences).toHaveLength(2)
    const r=await reread(p,nc(p.text.replace('X-9.600 Y11.000\nG01 Z-2.000','X-9.600 Y11.000\nG01 Z-1.000')))
    expect(r.actual.surface.stages[0]?.vsProcess.under).toBeGreaterThan(0)
    expect(r.actual.surface.stages.at(-1)?.vsProcess.first).toBeNull()
  })
  it.each(['inch','mm'] as const)('checks rounded long and small planar arcs in %s',async output=>{
    const make=(r:number,end:number)=>drawing('arc.dxf',['0','SECTION','2','ENTITIES','0','ARC','10','0','20','0','40',String(r),'50','0','51',String(end),'0','ENDSEC','0','EOF',''].join('\n'))
    const s={...mill,feature:'trace' as const,output,fixture:{...mill.fixture,width:120,length:120}}
    for(const r of [0.1,50]){
      const p=await preflight(post(make(r,270),s,1))
      expect(p.calculated.traceCheck?.maxChordError).toBeLessThan(.019)
      expect((await reread(p,nc(p.text))).consistent).toBe(true)
    }
    for(const r of [0.099,50.001,0.1001])expect(()=>post(make(r,270),s,1)).toThrow()
    expect(()=>post(make(50,269),s,1)).toThrow(/精度/)
  })
  it('correctly classifies material near the rounded seam, including uncut tangent nodes',async()=>{
    const p=await preflight(post(plate,{...drill,fixture:{...drill.fixture,face:'back',datum:'corner'},output:'inch'},1))
    const s=p.calculated.surface.stages.at(-1)
    expect(s?.vsModel.under).toBe(196)
    expect(s?.vsProcess.uncertain).toBeGreaterThanOrEqual(196)
    expect(s?.vsProcess.under).toBe(0)
  })
  it('supports independent post units when the source is in inches',async()=>{
    const inches=drawing('inch.dxf',slot.text.replace('70\n4','70\n1').replaceAll('12',String(12/25.4)).replaceAll('30',String(30/25.4)))
    const p=await preflight(post(inches,{...mill,unit:'inch',output:'inch'},1))
    const q=await preflight(post(slot,{...mill,unit:'mm',output:'inch'},1))
    expect(p.text).toBe(q.text)
    expect(p.calculated.surface).toEqual(q.calculated.surface)
  })
})

describe('P6 adversarial templates and clamping limits',()=>{
  it('raises a fixture contact when a disk file drills past the seat',async()=>{
    const p=await preflight(post(plate,drill,8))
    const r=await reread(p,nc(p.text.replace('Z-12. R2. Q5.','Z-26. R2. Q5.')))
    expect(r.actual.issue).toMatch(/L\d+.*干涉/)
    expect(r.actual.issue).toContain('L'+String(r.changes[0]?.line))
    expect(r.matches).toBe(false)
    expect(p.calculated.issue).toBe('')
    expect(r.actual.holes[2]?.depth).toBe(20)
    expect(r.actual.holes[2]?.z).toBe(-26)
  })
  it('rejects unknown IDs, duplicate operations and phase contact',async()=>{
    const ring={id:'C15',kind:'trace' as const,depth:3}
    const invalid=[{...ring,id:'C45'},{...ring,id:'C999'},{...ring,depth:8.001},{...ring,depth:1.0001}]
    for(const item of invalid)expect(()=>post(loops,{...multi,contours:[item]},3)).toThrow()
    expect(()=>post(loops,{...multi,contours:[ring,ring]},3)).toThrow(/重复/)
    await expect(saveProcess(loops,{...multi,contours:[{...ring,id:'C45'}]},3,[])).rejects.toThrow(/轮廓/)
    await expect(saveProcess(loops,{...multi,contours:[ring,ring]},3,[])).rejects.toThrow(/重复/)
    const clash=drawing('clash.dxf',loops.text.replaceAll('20\n13\n','20\n6\n').replaceAll('21\n13\n','21\n6\n'))
    expect(()=>post(clash,{...multi,contours:[ring,{...ring,id:'C35'}]},2)).toThrow(/重叠/)
  })
  it.each(['inch','mm'] as const)('handles offset, mirrored and clipped-to-stock dimensions in %s',async output=>{
    for(const part of [[20,15,0.3],[38,45,3],[30.004,16.051,1.2],[33.332,24.939,0.7]]){
      const [size,span,faceDepth]=part
      if(!size||!span||!faceDepth)throw Error()
      const piece=drawing('var.dxf',shaft.text.replaceAll('\n15\n','\n'+String(size/2)+'\n').replaceAll('-25','-'+String(span)))
      const p=await preflight(post(piece,{...turn,faceDepth,output},1))
      expect(p.calculated.size).toBeCloseTo(size,3)
      expect(Math.abs(p.calculated.span-span)).toBeLessThan(.051)
      expect(p.calculated.faceDepth).toBe(faceDepth)
      expect(p.calculated.surface.stages.at(-1)?.vsProcess.first).toBeNull()
    }
    for(const width of [80.002,111.998,160]){
      const setup={...multi,output,mirror:true,fixture:{...multi.fixture,face:'back' as const,datum:'corner' as const,width,length:61.114}}
      const p=await preflight(post(loops,setup,5))
      const {nx,ny,cell}=p.calculated.surface.grid
      expect(nx).toBe(261)
      expect((ny-1)*cell).toBeLessThanOrEqual(61.114+1e-8)
      expect(ny*cell).toBeGreaterThan(61.114)
      expect((await reread(p,nc(p.text))).matches).toBe(true)
    }
  })
})

describe('P6 geometric limits',()=>{
  const arcs=(records:number[][])=>drawing('limit.dxf',['0','SECTION','2','ENTITIES',...records.flatMap(([x,y,r,a,b])=>
    [0,'ARC',10,x,20,y,40,r,50,a,51,b]),0,'ENDSEC',0,'EOF',''].join('\n'))
  it('accepts a near-limit I/J residual and refuses only the damaged inch contour',async()=>{
    const high=arcs([[.123,.001,18.98,126.86989764584405,292.61986494804046]])
    const close=arcs([[.019,.068,9.425,59.48976259388445,180]])
    const s:Setup={...mill,feature:'trace',output:'inch'}
    const ok=await preflight(post(close,s,1))
    expect(ok.calculated.traceCheck?.maxRadiusMismatch).toBeCloseTo(.000492,6)
    expect((await reread(ok,nc(ok.text))).consistent).toBe(true)
    const exact=await preflight(post(high,{...s,output:'mm'},2))
    expect((await reread(exact,nc(exact.text))).consistent).toBe(true)
    await expect(preflight(post(high,s,3))).rejects.toThrow(/首尾半径差超过 0.0005/)
  })
  it.each(['inch','mm'] as const)('restores eight isolated two-arc rings with forty stages in %s',async output=>{
    const coords=[-30,-10,10,30].flatMap(x=>[-12,12].flatMap(y=>[[x,y,3,0,180],[x,y,3,180,0]]))
    const d=arcs(coords)
    const choices=selectableRegions(d,mill)
    expect(choices).toHaveLength(8)
    const s:Setup={...multi,output,contours:choices.slice().reverse().map(r=>({id:r.id,kind:'trace',depth:8}))}
    const p=await preflight(post(d,s,3))
    const r=await reread(p,nc(p.text))
    expect(r.consistent).toBe(true)
    expect(r.actual.surface.stages).toHaveLength(40)
    expect(r.actual.rings.map(r=>r.id)).toEqual(s.contours?.map(c=>c.id))
    expect(r.actual.rings.every(a=>a.traceCheck?.sections===10)).toBe(true)
    expect(r.actual.surface.stages.every(stage=>stage.vsProcess.first===null)).toBe(true)
    expect(new TextEncoder().encode(JSON.stringify({plan:p,review:r})).length).toBeLessThan(4000000)
    expect(selectableRegions(arcs([...coords,[0,0,3,0,180],[0,0,3,180,0]]),mill)).toEqual([])
  })
})
