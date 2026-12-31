// @vitest-environment node
import {describe,it,expect} from 'vitest'
import fixture from './plane-fixture.json'
import {rectangleFromSegments,rasterPasses} from '../../src/renderer/cam/contour'
import {defaults,planeExample,recognize} from '../../src/renderer/cam/model'
import {post} from '../../src/renderer/cam/post'
import {preflight,reread} from '../../src/renderer/cam/verify'

type Segment={line:number;x1:number;y1:number;x2:number;y2:number}
const cases=fixture.cases as Array<{title:string;segments:Segment[];pass:boolean}>
const settings={...defaults('M01'),unit:'mm' as const,feature:'face' as const}
const nc=(text:string)=>new File([text],'plane.nc')

describe('P3 closed plane recognition and raster post',()=>{
  it('matches the DSH fixture cases',()=>{
    const first=cases[0]
    if(!first)throw Error('missing fixture')
    expect(rectangleFromSegments(first.segments)).toEqual({minX:-20,maxX:20,minY:-15,maxY:15,lines:[15,63,47,31]})
    for(const item of cases) {
      if(item.title==='rectangle outside stock') expect(()=>rectangleFromSegments(item.segments)).not.toThrow()
      else if(item.pass) expect(()=>rectangleFromSegments(item.segments)).not.toThrow()
      else expect(()=>rectangleFromSegments(item.segments)).toThrow()
    }
  })
  it('rejects fractional and non-positive line numbers',()=>{
    const first=cases[0]
    if(!first)throw Error('missing fixture')
    const valid=first.segments
    expect(()=>rectangleFromSegments(valid.map((s,i)=>i===0?{...s,line:15.5}:s))).toThrow()
    expect(()=>rectangleFromSegments(valid.map((s,i)=>i===0?{...s,line:0}:s))).toThrow()
  })
  it('creates clipped alternating raster blocks with decimal words',()=>{
    const blocks=rasterPasses({minX:-20,maxX:20,minY:-15,maxY:15,lines:[15,31,47,63]},8,5,0.2,20,420)
    expect(blocks.length).toBeGreaterThan(2)
    expect(blocks[0]).toEqual(['G00','Z20.000'])
    expect(blocks[1]).toEqual(['G00','X-16.000','Y-11.000'])
    expect(blocks[2]).toEqual(['G01','Z-4.800','F420.000'])
    expect(blocks.at(-1)).toEqual(['G00','Z20.000'])
    expect(blocks.flat().some(word=>word==='M3'||word==='M5'||word==='M30')).toBe(false)
  })
  it('recognizes the plane example and independently replays its NC',async()=>{
    const target=recognize(planeExample(),settings)
    expect(target.feature).toBe('face')
    expect(target.rectangle).toMatchObject({minX:-20,maxX:20,minY:-15,maxY:15})
    const plan=await preflight(post(planeExample(),settings,31))
    expect(plan.target.feature).toBe('face')
    expect(plan.calculated.samples).toHaveLength(5)
    expect(plan.calculated.size).toBeCloseTo(4.8,5)
    expect(plan.text).toContain('(T7 DIA 8 - RECTANGULAR PLANE)')
    expect(plan.text).not.toContain('T4 M6')
    const review=await reread(plan,nc(plan.text))
    expect(review.consistent).toBe(true)
    expect(review.actual.issue).toBe('')
  })
})
