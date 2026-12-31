// @vitest-environment node
import {describe,it,expect} from 'vitest'
import fixture from './features-fixture.json'
import {featureCandidates,profilePasses,type Segment} from '../../src/renderer/cam/features'
import {defaults,example,featureOptions,planeExample,recognize} from '../../src/renderer/cam/model'
import {post} from '../../src/renderer/cam/post'
import {preflight} from '../../src/renderer/cam/verify'

type Case={title:string;segments:Segment[];expected:string[];pass:boolean}
const cases=fixture.cases as Case[]
const settings={...defaults('M01'),unit:'mm' as const}

describe('P4 feature candidates',()=>{
  it('matches the DSH open-slot and rectangle cases',()=>{
    for(const item of cases) {
      if(item.pass&&item.expected.every(value=>['open-slot','contour','pocket'].includes(value.replace('_','-')))) {
        const found=featureCandidates(item.segments).map(feature=>feature.kind)
        expect(found).toEqual(item.expected.map(value=>value.replace('_','-')))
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
      expect(plan.calculated.samples).toHaveLength(feature==='contour'?4:5)
      expect(plan.calculated.size).toBeCloseTo(4.8,5)
      expect(plan.text).toContain(feature==='contour'?'RECTANGULAR CONTOUR':'RECTANGULAR POCKET')
    }
  })
})
