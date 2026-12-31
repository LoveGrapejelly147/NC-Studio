// @vitest-environment node
import {describe,it,expect} from 'vitest'
import {wallMap} from '../../src/renderer/cam/walls'
import {wallStats} from '../../src/renderer/cam/wallStats'
import {bindFirst,materialAt,restoreFirst,transfer,transferReport} from '../../src/renderer/cam/transfer'
import {captureFirst,openProcess,saveProcess} from '../../src/renderer/cam/process'
import {defaults,drillExample,drawing,example,type Setup} from '../../src/renderer/cam/model'
import {post} from '../../src/renderer/cam/post'
import {preflight,reread} from '../../src/renderer/cam/verify'
import {unpackDepths} from '../../src/renderer/cam/gridRuns'
import cases from './wallCases.json'
import vectors from './walls.json'

const f=(a:number[])=>new Float64Array(a)
const plate=drillExample()
const a:Setup={...defaults('M01'),feature:'slot',unit:'mm',fixture:{...defaults('M01').fixture,drill:4}}
const b:Setup={...a,fixture:{...a.fixture,face:'back',datum:'corner',depths:{H59:13.999,H71:8,H83:10}}}
const nc=(s:string)=>new File([s],'front.nc')
const recipe=(s:string)=>new File([s],'pair.nccam')
async function front(s=a,edit=(text:string)=>text,model=plate){
  const plan=await preflight(post(model,s,3))
  const review=await reread(plan,nc(edit(plan.text)))
  return bindFirst(captureFirst(model,s,3,[],plan.hash,review.name,review.hash),plan,review)
}

describe('P7 discrete material',()=>{
  it.each(vectors)('$title',({nx,ny,thick,first,second,prior,wall,added,overlap,...rest})=>{
    const x=f(first),y=f(second)
    const result=wallMap(nx,ny,thick,x,y)
    expect([x,y]).toEqual([f(first),f(second)])
    const {title,...summary}=rest
    expect(result,title).toEqual({...summary,prior:f(prior),wall:f(wall),added:f(added),overlap:f(overlap)})
  })
  it.each(cases.rows)('weights $nx x $ny, $width by $length',row=>{
    const {nx,ny,cell,width,length,thick,prior,wall,added,overlap}=row
    const volumes=wallStats(nx,ny,cell,width,length,thick,f(prior),f(wall),f(added),f(overlap))
    expect(row).toMatchObject(volumes)
  })
  it.each([-1,NaN,Infinity,20.000001,0.0000004])('rejects depth %s',v=>{
    const good=f([0,1,2,3]),bad=f([0,v,1,3])
    expect(()=>wallMap(2,2,20,bad,good)).toThrow()
    expect(()=>wallMap(2,2,20,good,bad)).toThrow()
  })
  it('rejects malformed, oversized and non-conserving grids',()=>{
    const z=new Float64Array(4)
    expect(()=>wallMap(2,3,20,z,z)).toThrow()
    expect(()=>wallMap(500,501,20,z,z)).toThrow()
    expect(()=>wallMap(2,2,11,z,z)).toThrow()
    expect(()=>wallStats(2,2,1,1,1,20,z,z,z,z)).toThrow()
  })
})

describe('P7 real NC transfer',()=>{
  it('aligns corner to centre, separates a thin wall, a touch and an overlap',async()=>{
    const c=await front(),p=await preflight(post(plate,b,4))
    const t=transfer(c,p,p.calculated)
    expect(t.holes.map(h=>[h.materialX,h.materialY,h.min,h.max,h.overlap]))
      .toEqual(cases.holes.map(h=>[h.x,h.y,h.wall,h.wall,h.overlap]))
    expect(t.holes.map(h=>h.points)).toEqual([600,593,604,593])
    expect(t.first).toBe(6)
    expect(t.stages.at(-1)).toMatchObject({touch:604,through:1197,minWall:0.001,
      remainingMm3:77344.434840,overlapMm3:112.284024,throughMm2:113.325444})
    let before=0
    for(const [index,stage] of t.stages.entries()){
      expect(stage.remainingMm3+stage.removedMm3).toBeCloseTo(96000,5)
      expect(stage.addedMm3).toBeGreaterThanOrEqual(before)
      expect(materialAt(c,p,p.calculated,index).stats.addedMm3).toBe(stage.addedMm3)
      before=stage.addedMm3
    }
  })
  it('retains an edited first cut, requires original content again and rejects recipe tampering',async()=>{
    const c=await front(a,s=>s.replace(/Z-12\.(?![\s\S]*Z-12\.)/,'Z-9.'))
    expect(c.review.consistent).toBe(false)
    const body=await saveProcess(plate,b,4,[],c.first)
    const data=await openProcess(recipe(body))
    expect(data.first).toEqual(c.first)
    expect(body).not.toContain('G99 G83')
    await expect(openProcess(recipe(body.replace('13.999','13.998')))).rejects.toThrow(/摘要/)
    await expect(restoreFirst(c.first,nc(c.plan.text))).rejects.toThrow(/摘要/)
    await expect(restoreFirst({...c.first,planHash:'a'.repeat(64)},nc(c.review.text))).rejects.toThrow(/复算/)
    const restored=await restoreFirst(c.first,nc(c.review.text))
    const p=await preflight(post(data.model,data.setup,data.revision))
    const r=await reread(p,nc(p.text))
    const report=transferReport(restored,p,r)
    expect(report.consistent).toBe(false)
    expect(report.actual).toEqual(report.preview)
    expect(report.actual.holes.at(-1)).toMatchObject({min:1,through:0,overlap:0})
    expect(unpackDepths(report.wall).length).toBe(261*196)
  })
  it('rejects the same face, mixed stock, mixed templates and first-side interference',async()=>{
    const c=await front()
    for(const setup of [a,...(['width','length','thick'] as const).map(k=>({...b,fixture:{...b.fixture,[k]:b.fixture[k]+0.01}}))]){
      await expect(saveProcess(plate,setup,4,[],c.first)).rejects.toThrow(/板料|尺寸/)
    }
    expect(()=>captureFirst(example('L01'),{...defaults('L01'),unit:'mm'},1,[],c.plan.hash,'a.nc',c.plan.hash)).toThrow()
    await expect(front(a,s=>s.replace('G83 Z-6.', 'G83 Z-26.'))).rejects.toThrow()
  })
  it('recomputes partial breakthrough after a moved hole on side two',async()=>{
    const c=await front(),p=await preflight(post(plate,b,4))
    const review=await reread(p,nc(p.text.replace('G0 X64. Y44.','G0 X62. Y43.')))
    const t=transferReport(c,p,review)
    expect(t.consistent).toBe(false)
    expect(t.preview.holes.at(-1)?.state).toBe('全部贯通')
    expect(t.actual.holes.at(-1)).toMatchObject({state:'部分贯通',through:399,points:600})
    expect(t.actual.stages.at(-1)).toMatchObject({through:1003,throughMm2:94.958580})
    expect(t.actual.stages.at(-1)?.overlapMm3).toBeLessThan(t.preview.stages.at(-1)?.overlapMm3??0)
  })
  it.each(['inch','mm'] as const)('reprojects the end strip from %s NC and checks every drill footprint',async output=>{
    const holes=drawing('holes.dxf',plate.text.slice(0,plate.text.indexOf('0\nLINE\n'))+plate.text.slice(plate.text.indexOf('0\nCIRCLE\n')))
    const s:Setup={...a,output,feature:'holes',fixture:{...a.fixture,length:60.2}}
    const c=await front(s,undefined,holes)
    const p=await preflight(post(holes,{...s,output:output==='inch'?'mm':'inch',fixture:{...s.fixture,face:'back',datum:'corner'}},4))
    const {map,grid:g}=materialAt(c,p,p.calculated,0)
    expect(c.offset).toBeCloseTo(0.2,6)
    let wrong=0
    for(let j=0;j<g.ny;j++)for(let i=0;i<g.nx;i++){
      const x=g.x0+g.cell*i-40,y=30.1-g.y0-g.cell*j
      const h=c.review.actual.holes.find(row=>(x-row.x)**2+(y-row.y)**2<=4.25**2+1e-9)
      if(map.prior[j*g.nx+i]!== (h?.depth??0))wrong++
    }
    expect(wrong).toBe(0)
  })
})
