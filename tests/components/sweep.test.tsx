// @vitest-environment node
import {describe,it,expect} from 'vitest'
import {sweepSegment} from '../../src/core/sweep'
import cases from './sweep.json'

const fixed={x0:-2,y0:-2,nx:5,ny:5,cell:1}
type Input={ax:number;ay:number;bx:number;by:number;r:number}
function collect({ax,ay,bx,by,r}:Input,g=fixed){
  const out:number[]=[]
  sweepSegment(g,ax,ay,bx,by,r,(i,j)=>{
    if(i<0||j<0||i>=g.nx||j>=g.ny||!Number.isInteger(i+j))throw Error('Invalid cell')
    out.push(j*g.nx+i)
  })
  return out
}

// Independent exhaustive reference. Use an area and endpoint test instead
// of projecting pixels and compare all nodes, including tangent cells.
function full({ax,ay,bx,by,r}:Input,g=fixed){
  const out:number[]=[]
  const dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy
  for(let j=0;j<g.ny;j++)for(let i=0;i<g.nx;i++){
    const a=g.x0+i*g.cell-ax,b=g.y0+j*g.cell-ay
    const dp=dx*a+dy*b
    const square=dp<=0?a*a+b*b:dp>=den?(a-dx)**2+(b-dy)**2:(a*dy-b*dx)**2/den
    if(square<=r*r+1e-9)out.push(j*g.nx+i)
  }
  return out
}

describe('P6 finite tool sweep',()=>{
  it.each(cases)('$title',c=>{
    expect(full(c)).toEqual(c.indices)
    expect(collect(c)).toEqual(c.indices)
    expect(collect({ax:c.bx,ay:c.by,bx:c.ax,by:c.ay,r:c.r})).toEqual(c.indices)
  })
  it('matches exhaustive coverage on 768 shifted and clipped grids',()=>{
    for(let k=0;k<768;k++){
      const g={nx:11+k%9,ny:13+k%7,x0:Math.cos(k)*5,y0:Math.sin(k)*7,cell:[0.001,0.3,1,2][k%4]??1}
      const ax=g.x0+Math.sin(k*13)*20*g.cell,ay=g.y0+Math.cos(k*17)*30*g.cell
      const b=[ax,ax+1e-10,ax+Math.cos(k)*g.cell*31,ax-100]
      const input={ax,ay,bx:b[k%4]??0,by:ay+(k%5===0?0:Math.sin(k)*42*g.cell),r:(k%12+1)*g.cell/3}
      expect(collect(input,g),String(k)).toEqual(full(input,g))
    }
  })
})
