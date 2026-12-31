// @vitest-environment node
import {describe,it,expect} from 'vitest'
import {inchWord,inchAsMm} from '../../src/core/training/inch'
import {compareDepths} from '../../src/renderer/cam/deviation'
import {loopGroups} from '../../src/renderer/cam/components'
import {packDepths,unpackDepths} from '../../src/renderer/cam/gridRuns'
import cases from './deviations.json'
import units from './units.json'
import rings from './rings.json'

describe('P6 independent unit fixtures',()=>{
  it.each(units)('$mm mm converts to $inch and back',({mm,inch,back})=>{
    if(inch===null){expect(()=>inchWord(mm)).toThrow();return}
    expect(inchWord(mm)).toBe(inch)
    expect(inchAsMm(inch)).toBe(back)
  })
  it('limits the error on both signs and refuses noncanonical tokens',()=>{
    for(const w of ['',' 1.00000','1.00000 ','1.00000\n','1e2','-0.00000','+1.00000','01.00000','.10000','1.000000','1.0000','39.37009'])
      expect(()=>inchAsMm(w)).toThrow()
    for(const n of [NaN,Infinity,-Infinity,1000.001,-0.0009])expect(()=>inchWord(n)).toThrow()
    let max=0
    for(let n=-1000000;n<=1000000;n+=19){
      const mm=n/1000
      max=Math.max(max,Math.abs(inchAsMm(inchWord(mm))-mm))
    }
    expect(max).toBeGreaterThan(0.00012)
    expect(max).toBeLessThanOrEqual(0.0001270001)
  })
})
describe('P6 depth comparison and ring assignment',()=>{
  it.each(cases)('$title',({reference,measured,tolerance,expected})=>{
    if(expected===null)expect(()=>compareDepths(reference,measured,tolerance)).toThrow()
    else expect(compareDepths(new Float64Array(reference),measured,tolerance)).toEqual(expected)
  })
  it('counts all cells and rejects incomplete or unbounded grids',()=>{
    const blank=new Float64Array(500000)
    expect(compareDepths(blank,blank,0).total).toBe(blank.length)
    for(const data of [[],new Array<number>(1),[Infinity],[NaN],[-0.1],[100001],new Float64Array(500001)])
      expect(()=>compareDepths(data,data,0)).toThrow()
    expect(()=>compareDepths(blank,new Float64Array(500000).fill(100000),0)).toThrow(/整数/)
  })
  it.each(rings)('$title',({edges,groups})=>{
    const before=structuredClone(edges)
    if(groups===null)expect(()=>loopGroups(edges)).toThrow()
    else expect(loopGroups(edges)).toEqual(groups)
    expect(edges).toEqual(before)
  })
  it('accepts eight groups and refuses a ninth',()=>{
    const lines=Array.from({length:18},(_,i)=>({line:i+1,a:{x:Math.floor(i/2),y:1},b:{x:Math.floor(i/2),y:2}}))
    expect(loopGroups(lines.slice(0,16))).toHaveLength(8)
    expect(()=>loopGroups(lines)).toThrow()
  })
})

describe('P6 canonical grid runs',()=>{
  it('rounds once, preserves every row-major cell and rejects invalid inputs',()=>{
    const x=[1,1,0,0.000001,0.0000011,100]
    const runs=packDepths(x)
    expect(runs).toEqual({length:6,data:[2,1000000,1,0,2,1,1,100000000]})
    expect([...unpackDepths(runs)]).toEqual([1,1,0,0.000001,0.000001,100])
    expect(x[4]).toBe(0.0000011)
    const large=Float64Array.from({length:100000},(_,i)=>i%2)
    expect(unpackDepths(packDepths(large))).toEqual(large)
    for(const xs of [[],new Array<number>(1),[NaN],[Infinity],[-1],[100.000001],new Float64Array(100001)])
      expect(()=>packDepths(xs)).toThrow()
    for(const data of [[],[2],[0,0],[1,2],[2.5,0],[2,0.1],[1,1,1,1],[2,NaN],[2,-1],[2,100000001],[3,0],new Array<number>(4)])
      expect(()=>unpackDepths({length:2,data})).toThrow()
    for(const length of [-1,1.5,0,100001,Infinity,NaN])
      expect(()=>unpackDepths({length,data:[length,0]})).toThrow()
  })
})
