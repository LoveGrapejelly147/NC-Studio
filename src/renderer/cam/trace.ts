import {orderedLoop,type Edge,type Point} from './chain'
import {exact} from './fixture'
import type {Entity} from './dxf'

const tau=Math.PI*2, eps=1e-7
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
const angle=(p:Point,c:Point)=>Math.atan2(p.y-c.y,p.x-c.x)
const wrap=(n:number)=>(n%tau+tau)%tau
const polar=(c:Point,r:number,t:number)=>({x:c.x+r*Math.cos(t),y:c.y+r*Math.sin(t)})
const sweep=(e:Edge,c:Point)=>wrap((e.cw?-1:1)*(angle(e.b,c)-angle(e.a,c)))
const endpoint=(e:Edge,p:Point)=>dist(e.a,p)<eps||dist(e.b,p)<eps

export function pointAt(e:Edge,t:number):Point {
  const c=e.center
  if(!c)return {x:e.a.x+t*(e.b.x-e.a.x),y:e.a.y+t*(e.b.y-e.a.y)}
  return polar(c,dist(e.a,c),angle(e.a,c)+(e.cw?-1:1)*sweep(e,c)*t)
}

function contains(e:Edge,p:Point){
  if(endpoint(e,p))return true
  const c=e.center
  if(!c)return Math.abs(dist(e.a,p)+dist(e.b,p)-dist(e.a,e.b))<eps
  return Math.abs(dist(c,p)-dist(c,e.a))<eps&&
    wrap((e.cw?-1:1)*(angle(p,c)-angle(e.a,c)))<sweep(e,c)
}

// Intersect the supporting lines/circles analytically. The loop validator
// already excluded branches, so a shared endpoint alone is legitimate.
function crosses(e:Edge,f:Edge):boolean {
  if(e.center&&!f.center)return crosses(f,e)
  const inside=(p:Point)=>contains(e,p)&&contains(f,p)&&!(endpoint(e,p)&&endpoint(f,p))
  const overlap=()=>[e.a,e.b,f.a,f.b,pointAt(e,0.5),pointAt(f,0.5)].some(inside)
  const a=e.a,b=f.a,c=e.center,d=f.center
  const ux=e.b.x-a.x,uy=e.b.y-a.y,vx=f.b.x-b.x,vy=f.b.y-b.y
  if(!d){
    const det=ux*vy-uy*vx
    if(Math.abs(det)<1e-10)return overlap()
    const t=((b.x-a.x)*vy-(b.y-a.y)*vx)/det
    return t>=-eps&&t<=1+eps&&inside(pointAt(e,t))
  }
  const r=dist(b,d)
  if(!c){
    const den=ux*ux+uy*uy
    const t=((d.x-a.x)*ux+(d.y-a.y)*uy)/den
    const h2=r*r-dist(pointAt(e,t),d)**2
    if(h2 < -eps)return false
    const delta=Math.sqrt(Math.max(0,h2)/den)
    return inside(pointAt(e,t+delta))||inside(pointAt(e,t-delta))
  }
  const len=dist(c,d),re=dist(a,c)
  if(len<eps)return Math.abs(re-r)<eps&&overlap()
  const x=(len*len+re*re-r*r)/(2*len)
  const h2=re*re-x*x
  if(h2 < -eps)return false
  const dx=(d.x-c.x)/len,dy=(d.y-c.y)/len
  return [-1,1].some(k=>{
    const h=k*Math.sqrt(Math.max(0,h2))
    return inside({x:c.x+x*dx-h*dy,y:c.y+x*dy+h*dx})
  })
}

export function rawEdges(entities:Entity[],reflected:boolean):Edge[]{
  return entities.map((e):Edge=>{
    const line=e.line
    if(e.kind==='circle')throw Error('独立圆按钻孔处理，不能与刀心线混用。')
    if(e.kind==='line')return {line,a:{x:e.x1,y:e.y1},b:{x:e.x2,y:e.y2}}
    const center={x:exact(e.x),y:exact(e.y)},r=exact(e.r)
    // Current simulator samples at no more than 3 degrees per chord.
    if(r<0.1||r>50)throw Error('教学圆弧半径限 0.1～50 mm。')
    const end=(degrees:number)=>{
      const p=polar(center,r,degrees*Math.PI/180)
      return {x:exact(p.x),y:exact(p.y)}
    }
    const a=end(reflected?e.end:e.start),b=end(reflected?e.start:e.end)
    if(dist(a,b)<0.01)throw Error('圆弧端点过近。')
    return {line,a,b,center,cw:reflected}
  })
}

export function traceEdges(entities:Entity[],reflected:boolean):Edge[]{
  if(entities.length>32)throw Error('自由轮廓最多 32 段。')
  const edges=rawEdges(entities,reflected)
  if(edges.length===1&&edges[0]?.center)return edges
  const loop=orderedLoop(edges)
  loop.forEach((edge,i)=>{
    for(const other of loop.slice(i+1))if(crosses(edge,other))
      throw Error('自由轮廓自交或重叠，请检查 DXF 第 '+String(edge.line)+'、'+String(other.line)+' 行。')
  })
  return loop
}

// True distance to the original line or bounded circular arc, not a chord.
export function edgeDistance(e:Edge,p:Point):number {
  const c=e.center
  if(c){
    const a=wrap((e.cw?-1:1)*(angle(p,c)-angle(e.a,c)))
    if(a<=sweep(e,c)+1e-10)return Math.abs(dist(p,c)-dist(e.a,c))
    return Math.min(dist(p,e.a),dist(p,e.b))
  }
  const dx=e.b.x-e.a.x,dy=e.b.y-e.a.y
  const t=((p.x-e.a.x)*dx+(p.y-e.a.y)*dy)/(dx*dx+dy*dy)
  return dist(p,pointAt(e,Math.max(0,Math.min(1,t))))
}

const numberWord=(v:number)=>exact(v).toFixed(3)
export function traceBlock(e:Edge){
  const xy=' X'+numberWord(e.b.x)+' Y'+numberWord(e.b.y)
  if(!e.center)return 'G01'+xy
  return (e.cw?'G02':'G03')+xy+' I'+numberWord(e.center.x-e.a.x)+' J'+numberWord(e.center.y-e.a.y)
}
