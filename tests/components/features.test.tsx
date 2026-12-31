// @vitest-environment node
import {describe,it,expect} from 'vitest'
import {millLayers} from '../../src/renderer/cam/layers'
import layers from './layers.json'
import fixture from './features-fixture.json'
import {featureCandidates,profilePasses,type Segment} from '../../src/renderer/cam/features'
import {defaults,example,featureOptions,planeExample,recognize} from '../../src/renderer/cam/model'
import {post} from '../../src/renderer/cam/post'
import {openProcess,saveProcess} from '../../src/renderer/cam/process'
import {preflight,reread,digest} from '../../src/renderer/cam/verify'

type Case={title:string;segments:Segment[];expected:string[];pass:boolean}
const cases=fixture.cases as Case[]
const settings={...defaults('M01'),unit:'mm' as const}

describe('P4 feature candidates',()=>{
  it.each(layers)('plans depth $depth with allowance $allowance',({depth,allowance,expected})=>{
    for(const feature of ['pocket','contour'] as const){
      const plan=()=>millLayers(feature,depth,allowance)
      if(!expected){expect(plan).toThrow();continue}
      expect(plan()).toEqual(expected.map((value,i)=>({
        depth:value,finish:i===expected.length-1,paths:feature==='pocket'?['raster','profile']:['profile'],
      })))
    }
  })
  it('matches the DSH open-slot and rectangle cases',()=>{
    for(const item of cases) {
      if(item.pass) {
        const found=featureCandidates(item.segments).map(feature=>feature.kind)
        expect(found).toEqual(item.expected)
      } else expect(()=>featureCandidates(item.segments)).toThrow()
    }
  })
  it('creates a guarded contour profile path',()=>{
    const rectangle=featureCandidates(cases[1]?.segments??[]).find(feature=>feature.kind==='contour')
    if(!rectangle)throw Error('missing contour fixture')
    const blocks=profilePasses(rectangle,8,5,0.2,20,420)
    expect(blocks).toEqual([
      ['G00','Z20.000'],['G00','X4.000','Y4.000'],['G01','Z-4.800','F420.000'],
      ['G01','X36.000','Y4.000'],['G01','X36.000','Y26.000'],['G01','X4.000','Y26.000'],
      ['G01','X4.000','Y4.000'],['G00','Z20.000'],
    ])
    expect(blocks.flat().some(word=>word.startsWith('M'))).toBe(false)
  })
  it('requires explicit confirmation for a rectangle and validates real geometry before offering it',()=>{
    const model=planeExample()
    expect(()=>post(model,settings,1)).toThrow(/确认/)
    expect(()=>post(model,{...settings,feature:'slot'},1)).toThrow()
    expect(()=>post(example('M01'),{...settings,feature:'pocket'},1)).toThrow()
    const broken={...model,entities:model.entities.map((e,i)=>!i&&e.kind==='line'?{...e,x1:e.x1+1}:e)}
    expect(featureOptions(broken,settings).map(o=>o.value)).toEqual(['auto'])
    expect(()=>post(broken,{...settings,feature:'pocket'},1)).toThrow()
  })
  it('verifies older recipe bytes before adding a feature default',async()=>{
    const data=await saveProcess(example('M01'),settings,1,[])
    const {project}=JSON.parse(data) as {project:{setup:{feature?:string}}}
    delete project.setup.feature
    const sha256=await digest(new TextEncoder().encode(JSON.stringify(project)).buffer)
    const job=()=>new File([JSON.stringify({project,sha256})],'v1.nccam')
    expect((await openProcess(job())).setup.feature).toBe('auto')
    project.setup.feature='slot'
    await expect(openProcess(job())).rejects.toThrow(/摘要/)
  })
  it.each(['slot','contour','pocket'] as const)('persists and replays %s including a changed finish',async feature=>{
    const setup={...settings,feature}
    const model=feature==='slot'?example('M01'):planeExample()
    const data=await saveProcess(model,setup,4,[{revision:4,fields:['feature']}])
    const restored=await openProcess(new File([data],'test.nccam'))
    expect(restored.setup).toEqual(setup)
    const plan=await preflight(post(restored.model,restored.setup,restored.revision))
    const file=(text:string)=>new File([text],'cut.nc')
    expect((await reread(plan,file(plan.text))).consistent).toBe(true)
    const last=[...plan.sourceMap].reverse().find(r=>/^G0?1 Z-5\./.test(r.block))
    if(!last)throw Error('no finish')
    const edited=plan.text.split('\n')
    edited[last.line-1]=last.block.replace('Z-5.','Z-6.')
    const result=await reread(plan,file(edited.join('\n')))
    expect(result.changes).toMatchObject([{line:last.line,operation:last.operation}])
    expect(result.actual.samples).toContain(6)
    expect(result.matches).toBe(false)
    await expect(reread(plan,file(plan.text+'\nM30'))).rejects.toThrow()
  })
  it.each(['face','contour','pocket'] as const)('samples %s in the shifted work frame, including back face',async feature=>{
    const fixture={...settings.fixture,face:'back' as const,datum:'corner' as const,width:120,length:100}
    const setup={...settings,fixture,feature,zeroX:29,zeroY:20,mirror:true,depth:4.2}
    const plan=await preflight(post(planeExample(),setup,12))
    expect(plan.target.rectangle).toMatchObject({minX:9,maxX:49,minY:5,maxY:35})
    expect(plan.text).toContain('G00 X73.000 Y59.000')
    expect(plan.calculated.samples.every(v=>v===(feature==='face'?4:4.2))).toBe(true)
    expect(plan.calculated.centreDepth).toBe(feature==='contour'?0:feature==='face'?4:4.2)
  })
  it('checks contour edges and rough allowance independently of the finished depth',async()=>{
    const plan=await preflight(post(planeExample(),{...settings,feature:'contour'},9))
    const read=(text:string)=>reread(plan,new File([text],'test.nc'))
    const rough=await read(plan.text.replace('Z-4.800 F','Z-4.500 F'))
    expect(rough.actual.allowance).toBe(0.5)
    expect(rough.actual.size).toBe(5)
    expect(rough.matches).toBe(false)
    expect(rough.changes[0]?.operation).toContain('粗铣')
    const edge=await read(plan.text.replace('G01 X16.000 Y-11.000','G01 X15.000 Y-11.000'))
    expect(edge.pathChanged).toBe(true)
    expect(edge.matches).toBe(false)
    expect(edge.changes).toHaveLength(1)
    await expect(read(plan.text.replace('G01 X16.000 Y-11.000','G01 X16.000 Y-11.000 M30'))).rejects.toThrow(/拒绝/)
    await expect(read(plan.text.replace('F420.000','F999.000'))).rejects.toThrow(/拒绝/)
  })
  it('refuses an oversized tool, collapsing corners and an invalid allowance',()=>{
    const model=planeExample()
    const tiny={...model,entities:model.entities.map(e=>e.kind==='line'?{...e,x1:e.x1/5,x2:e.x2/5}:e)}
    expect(()=>post(tiny,{...settings,feature:'pocket'},1)).toThrow(/刀径/)
    expect(()=>post(model,{...settings,feature:'contour',depth:1,fixture:{...settings.fixture,allowance:1}},1)).toThrow(/余量/)
    const [rect]=featureCandidates(cases[1]?.segments??[])
    if(!rect)throw Error()
    expect(()=>profilePasses(rect,30,5,0.2,20,420)).toThrow()
    expect(()=>profilePasses(rect,8,5,0.2,14,420)).toThrow()
  })
  it('exposes explicit feature choices and produces contour and pocket plans',async()=>{
    expect(featureOptions(example('M01'),settings).map(option=>option.value)).toEqual(['auto','slot'])
    const options=featureOptions(planeExample(),settings).map(option=>option.value)
    expect(options).toEqual(['auto','face','contour','pocket'])
    for(const feature of ['contour','pocket'] as const) {
      const setup={...settings,feature}
      const target=recognize(planeExample(),setup)
      expect(target.feature).toBe(feature)
      const plan=await preflight(post(planeExample(),setup,4))
      expect(plan.target.feature).toBe(feature)
      expect(plan.calculated.samples).toHaveLength(feature==='contour'?8:9)
      expect(plan.calculated.size).toBeCloseTo(5,5)
      expect(plan.calculated.allowance).toBeCloseTo(0.2,5)
      expect(plan.calculated.centreDepth).toBe(feature==='contour'?0:5)
      expect(plan.calculated.roughSamples).toEqual(plan.calculated.samples.map(()=>4.8))
      expect(plan.levels).toEqual([2,4,4.8,5])
      expect(plan.text).toContain(feature==='contour'?'RECTANGULAR CONTOUR':'RECTANGULAR POCKET')
    }
  })
})
