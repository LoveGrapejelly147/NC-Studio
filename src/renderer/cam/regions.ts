import {bounds} from './bounds'
import {loopGroups} from './components'
import {rectangleFromSegments,type Rectangle} from './contour'
import type {Entity} from './dxf'
import type {Edge} from './chain'
import type {Hole} from './holes'
import {exact,frame,type Fixture} from './fixture'
import {rawEdges,traceEdges} from './trace'

export type RingKind='contour'|'pocket'|'trace'|'face'
export interface RingChoice {id:string;kind:RingKind;depth:number}
export interface Region {
  id:string
  lines:number[]
  box:ReturnType<typeof bounds>
  rectangle?:Rectangle
  trace:Edge[]
}
export interface RingCut {
  id:string
  lines:number[]
  size:number
  feature:RingKind
  trace?:Edge[]
  rectangle?:Rectangle
}

export const methodNames={contour:'内轮廓',pocket:'型腔',trace:'沿刀心线',face:'平面粗铣'} as const

// IDs use DXF line numbers and remain stable across translations, reflections,
// and reordering of the process list. Every edge of every island is checked.
export function regionsOf(entities:Entity[],f:Fixture,reflected:boolean):Region[]{
  const drawing=entities.filter(e=>e.kind!=='circle')
  if(drawing.length>128)throw Error('多轮廓总计最多 128 段。')
  const groups=loopGroups(rawEdges(drawing,reflected))
  const {cx,cy}=frame(f)
  return groups.map(lines=>{
    const ids=new Set(lines)
    const items=drawing.filter(e=>ids.has(e.line))
    const trace=traceEdges(items,reflected)
    const region:Region={id:'C'+String(lines[0]),lines,box:bounds(items),trace}
    if(items.length===4&&items.every(e=>e.kind==='line'&&(e.x1===e.x2||e.y1===e.y2))){
      const segments=items.flatMap(e=>e.kind==='line'?[{line:e.line,x1:exact(e.x1-cx),y1:exact(e.y1-cy),x2:exact(e.x2-cx),y2:exact(e.y2-cy)}]:[])
      region.rectangle=rectangleFromSegments(segments)
    }
    return region
  })
}

export function plannedRings(regions:Region[],list:RingChoice[],f:Fixture,holes:Hole[]):RingCut[]{
  if(!list.length||list.length>8)throw Error('请点选至少一条闭合轮廓，最多 8 条。')
  const {width,length,cx,cy}=frame(f)
  const taken=new Set<string>()
  const boxes:(Region['box']&{id:string})[]=[]
  return list.map(({id,kind,depth})=>{
    const item=regions.find(r=>r.id===id)
    if(!item||taken.has(id))throw Error('工程中的轮廓已不存在或重复，请重新选取。')
    taken.add(id)
    const size=exact(depth)
    if(size<1||size>8||size<=f.allowance)throw Error(id+' 深度限 1～8 mm 且须大于底余量。')
    if(!Object.hasOwn(methodNames,kind))throw Error('未知轮廓工序。')
    const along=kind==='trace'
    const rect=item.rectangle
    if(!along&&(!rect||Math.min(rect.maxX-rect.minX,rect.maxY-rect.minY)<=8))
      throw Error(id+' 内轮廓、型腔与平面需要长宽大于 T7 刀径 8 mm 的矩形。')
    const {minX,maxX,minY,maxY}=item.box,r=along?4:0
    const box={minX:minX-r,maxX:maxX+r,minY:minY-r,maxY:maxY+r,id}
    if(box.minX<cx-width/2-1e-8||box.maxX>cx+width/2+1e-8||box.minY<cy-length/2-1e-8||box.maxY>cy+length/2+1e-8)
      throw Error(id+' 加工范围越过板边，请核对刀具半径和基准。')
    // Independently selected regions must not share stock. Reject ambiguous
    // overlap and nesting conservatively, even when outlines do not intersect.
    for(const p of boxes){
      if(box.minX<=p.maxX&&p.minX<=box.maxX&&box.minY<=p.maxY&&p.minY<=box.maxY)
        throw Error(id+' 与 '+p.id+' 加工包围盒接触或重叠。请分开选择。')
    }
    for(const h of holes){
      const d=Math.hypot(Math.max(box.minX-h.x,h.x-box.maxX,0),Math.max(box.minY-h.y,h.y-box.maxY,0))
      if(d<h.diameter/2+1-1e-8)throw Error(id+' 与 '+h.id+' 之间须留 1 mm。')
    }
    boxes.push(box)
    return {id,feature:kind,size,lines:item.lines,...(along?{trace:item.trace}:{rectangle:rect})}
  })
}
