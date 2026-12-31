// @vitest-environment node
import {describe,it,expect} from 'vitest'
import {lowestPass} from '@core/ramp'
import ramps from './ramps.json'
import {cutHeightfield,takeDirty,type Heightfield} from '@core/removal'
import type {Move,Vec3} from '@core/types'

function stock():Heightfield{
  return {nx:11,ny:5,x0:0,y0:-2,cell:1,top:0,bottom:-12,heights:new Float32Array(55),dirty:null}
}
function feed(points:Vec3[],toolRadius=1.25):Move{
  return {kind:'feed',points,toolRadius} as Move
}

describe('flat end mill linear height envelope',()=>{
  it('covers fractional chord ends, tangencies and both endpoint caps',()=>{
    const a:Vec3=[0,0,0],b:Vec3=[10,0,-10]
    for(const path of [[a,b],[b,a]]){
      const h=stock()
      expect(cutHeightfield(h,feed(path),false)).toBe(true)
      const expected=[]
      for(let y=-2;y<=2;y++)for(let x=0;x<=10;x++){
        // For radius 1.25 and |y|=1, half the available chord is exactly 0.75.
        expected.push(Math.abs(y)>1?0:-Math.min(10,x+(y===0?1.25:.75)))
      }
      expect([...h.heights]).toEqual(expected)
      expect(takeDirty(h)).toEqual([0,1,10,3])
      expect(cutHeightfield(h,feed(path),false)).toBe(false)
      expect(takeDirty(h)).toBeNull()
      const t=stock()
      cutHeightfield(t,feed(path,1),false)
      expect(t.heights[11+3]).toBe(-3)
    }
  })
  it('works for a mixed plunge, ramp, return, air cut and clipped depth with compensation',()=>{
    const h=stock()
    const move=feed([[0,500,0],[10,500,-10]])
    move.toolCenter=[[0,0,2],[0,0,-1],[10,0,-11],[10,0,-22],[10,0,2],[0,0,2]]
    expect(cutHeightfield(h,{...move,kind:'rapid'},false)).toBe(false)
    expect(cutHeightfield(h,move,false)).toBe(true)
    expect(h.heights[22+5]).toBe(-7.25)
    expect(h.heights[11+5]).toBe(-6.75)
    expect(h.heights[22+10]).toBe(-12)
    expect(h.heights[22+9]).toBe(-12)
    expect(h.heights[11+9]).toBe(-10.75)
    expect(h.heights[44]).toBe(0)
  })
  it('does not mark a second identical float32 cut dirty',()=>{
    const h=stock()
    const move=feed([[0,0,1],[0,0,-.7],[10,0,-.7]])
    expect(cutHeightfield(h,move,false)).toBe(true)
    expect(takeDirty(h)).toEqual([0,1,10,3])
    expect(cutHeightfield(h,move,false)).toBe(false)
    expect(takeDirty(h)).toBeNull()
  })
})

// Reference calculation independent of the closed-form segment solution.
// Start at the covered projection and bisect towards the lower endpoint.
function reference(x:number,y:number,a:Vec3,b:Vec3,r:number) {
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2]
  const distance=(t:number)=>Math.hypot(x-a[0]-dx*t,y-a[1]-dy*t)
  const z=(t:number)=>a[2]+dz*t
  const den=dx*dx+dy*dy
  if(den===0)return distance(0)<=r?Math.min(a[2],b[2]):null
  let inside=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/den))
  if(distance(inside)>r)return null
  let outside=dz>0?0:1
  if(distance(outside)<=r)return z(outside)
  for(let i=0;i<56;i++){
    const mid=(inside+outside)/2
    if(distance(mid)<=r)inside=mid
    else outside=mid
  }
  return z(inside)
}

describe('P6 continuous flat cutter depth',()=>{
  it.each(ramps)('$title',({a,b,x,y,r,z})=>{
    const tuple=(p:number[]):Vec3=>{
      const [x,y,z]=p
      if(x===undefined||y===undefined||z===undefined)throw Error('Invalid fixture')
      return [x,y,z]
    }
    const A=tuple(a),B=tuple(b)
    const result=lowestPass(x,y,...A,...B,r)
    const reversed=lowestPass(x,y,...B,...A,r)
    if(z===null){
      expect(result).toBeNull()
      expect(reversed).toBeNull()
    }else{
      expect(result).toBeCloseTo(z,9)
      expect(reversed).toBeCloseTo(z,9)
    }
  })
  it('matches a bisection reference for 2048 oblique and reversed feed segments',()=>{
    for(let k=0;k<2048;k++){
      const a:Vec3=[Math.sin(21*k)*100,Math.cos(13*k)*140,Math.cos(k*.39)*50]
      const b:Vec3=[a[0]+Math.sin(27*k)*17,a[1]+Math.cos(k*14)*40,Math.sin(31*k)*31]
      const t=(k%32-4)/23
      const r=.001+((k%57+1)**2)/210
      const x=a[0]+(b[0]-a[0])*t+Math.sin(39*k)*1.2*r
      const y=a[1]+(b[1]-a[1])*t+Math.cos(21*k)*.65*r
      const result=reference(x,y,a,b,r)
      for(const value of [lowestPass(x,y,...a,...b,r),lowestPass(x,y,...b,...a,r)]){
        if(result===null)expect(value,String(k)).toBeNull()
        else expect(value,String(k)).toBeCloseTo(result,8)
      }
    }
  })
  it('resolves true contact midway through a near-vertical pass',()=>{
    const half=2**-35
    expect(lowestPass(1+half,0,0,0,0,half*2,0,10,1)).toBeCloseTo(5,8)
    expect(lowestPass(1+half,0,half*2,0,10,0,0,0,1)).toBeCloseTo(5,8)
  })
  it('keeps the small exterior tolerance separate from actual material removal',()=>{
    expect(lowestPass(2,1+1e-10,0,0,-1,4,0,-5,1)).toBeCloseTo(-3,9)
    expect(lowestPass(2,1+1e-8,0,0,-1,4,0,-5,1)).toBeNull()
    expect(lowestPass(0,1,0,0,0,1e-11,0,10,1)).toBeCloseTo(0,9)
    expect(lowestPass(0,0,0,0,10,1e-11,0,-4,1)).toBeCloseTo(-4,9)
  })
})
