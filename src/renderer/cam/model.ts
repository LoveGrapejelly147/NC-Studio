import { bounds } from './bounds'
import { parseDxf, type Entity } from './dxf'
import { parseStl } from './stl'
import { parseStep } from './step'
import lathe from '../../../examples/cam/L01.dxf?raw'
import mill from '../../../examples/cam/M01.dxf?raw'
import drill from '../../../examples/cam/M01-drill.dxf?raw'
import {traceEdges} from './trace'
import {regionsOf,plannedRings,type RingChoice,type RingCut,type Region} from './regions'
import multi from '../../../examples/cam/M01-multi.dxf?raw'
import {faceLevels} from './turning'
import type {Edge} from './chain'
import trace from '../../../examples/cam/M01-trace.dxf?raw'
import plane from '../../../examples/cam/M01-plane.dxf?raw'
import {exact,frame,standard,validateFixture,type Fixture} from './fixture'
import {depthAt,type Hole} from './holes'
import type {Rectangle} from './contour'
import {featureCandidates,type Feature} from './features'

export type Part = 'L01' | 'M01'
export type Unit = 'mm' | 'inch' | null
export type FeatureChoice = 'auto'|'slot'|'holes'|'face'|'contour'|'pocket'|'shaft'|'facing'|'trace'|'multi'|'faceShaft'
export interface Setup {
  fixture: Fixture
  part: Part
  unit: Unit
  zeroX: number
  zeroY: number
  mirror: boolean
  depth: number
  tool: number
  post: 'teaching' | 'unavailable'
  feature: FeatureChoice
  faceDepth?: number
  output?: 'mm'|'inch'
  contours?: RingChoice[]
}
export const defaults = (part: Part): Setup => ({
  part, fixture:standard(), unit: null, output:'mm', zeroX: 0, zeroY: 0, mirror: false, depth: 5, tool: 2, post: 'teaching', feature: 'auto'
})

export function drawing(name: string, text: string) {
  const {unit, entities} = parseDxf(text)
  return {kind: 'drawing' as const, name, text, unit, entities, box: bounds(entities)}
}

export const example = (part: Part) => drawing(part+'.dxf', part==='L01' ? lathe : mill)
export const drillExample = () => drawing('M01-drill.dxf',drill)
export const multiExample = () => drawing('M01-multi.dxf',multi)
export const traceExample = () => drawing('M01-trace.dxf',trace)
export const planeExample = () => drawing('M01-plane.dxf',plane)

function mesh(name: string, buffer: ArrayBuffer, step:boolean) {
  const {triangles,unit,faces} = step
    ? parseStep(new TextDecoder('utf-8',{fatal:true}).decode(buffer))
    : {triangles:parseStl(buffer),unit:null,faces:[]}
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  triangles.forEach((n,i) => {
    const k=i%3
    min[k]=Math.min(min[k]??Infinity,n)
    max[k]=Math.max(max[k]??-Infinity,n)
  })
  return {kind:'mesh' as const, name, unit, triangles, min, max, faces}
}
export type Model = ReturnType<typeof drawing> | ReturnType<typeof mesh>

export async function importModel(file: File) {
  const dxf = /\.dxf$/i.test(file.name)
  const step=/\.(step|stp)$/i.test(file.name)
  if (!dxf && !step && !/\.stl$/i.test(file.name)) throw Error('支持平面 DXF、闭合 STL 或直边平面 STEP。')
  if (file.size > (dxf||step ? 2 : 4) * 1024 ** 2) throw Error('文件过大。请将 DXF、STEP 精简至 2 MiB、STL 至 4 MiB 以内。')
  const data=await file.arrayBuffer()
  if (!dxf) return mesh(file.name,data,step)
  return drawing(file.name, new TextDecoder('utf-8',{fatal:true}).decode(data))
}

export function scale(unit: Unit) { return unit==='inch' ? 25.4 : 1 }

export function placed(entities: Entity[], setup: Setup): Entity[] {
  const s=scale(setup.unit), flip=setup.mirror
  const mill=setup.part==='M01'
  const back=mill&&setup.fixture.face==='back'
  const {cx,cy}=mill?frame(setup.fixture):{cx:0,cy:0}
  const x=(v:number)=>(v*s-setup.zeroX)*(flip?-1:1)+cx
  const y=(v:number)=>(v*s-setup.zeroY)*(back?-1:1)+cy
  const angle=(v:number)=>flip?(back?180+v:180-v):back?-v:v
  return entities.map(e=>{
    if(e.kind==='line')return {...e,x1:x(e.x1),x2:x(e.x2),y1:y(e.y1),y2:y(e.y2)}
    if(e.kind==='circle')return {...e,x:x(e.x),y:y(e.y),r:s*e.r}
    return {...e,x:x(e.x),y:y(e.y),r:s*e.r,
      start:angle(flip!==back?e.end:e.start),end:angle(flip!==back?e.start:e.end)}
  })
}

export function candidates(model:ReturnType<typeof drawing>,setup:Setup):Hole[] {
  if(setup.part!=='M01')return []
  const rings=placed(model.entities,setup).filter(e=>e.kind==='circle')
  if(rings.length>32)throw Error('教学模板最多处理 32 个孔。')
  if(!rings.length)return []
  const lines=model.text.replace(/^\uFEFF/,'').split(/\r?\n/)
  return rings.map(({x,y,r,line})=>{
    const id='H'+String(line)
    const source=depthAt(lines,line,scale(setup.unit))
    const depth=setup.fixture.depths[id]
    const diameter=exact(2*r)
    if(!diameter)throw Error(id+' 孔径低于输出精度。')
    return {id,line,x:exact(x),y:exact(y),diameter,
      depth:depth!==undefined?depth:source===null?null:exact(source)}
  })
}

export interface Target {
  part: Part
  size: number
  span: number
  lines: number[]
  holes: Hole[]
  feature: Exclude<FeatureChoice,'auto'>
  trace?: Edge[]
  rectangle?: Rectangle
  rings?: RingCut[]
  faceDepth?: number
}

export type FeatureOption = {value:FeatureChoice;label:string}

// Validate the boundary for both the picker and the post. Keep values relative
// to the stock centre here and apply the selected G54 datum only at output.
function millBoundary(entities:Entity[],cx:number,cy:number):Feature {
  const edges=entities.filter(e=>e.kind==='line')
  const segments=edges.map(e=>({line:e.line,x1:exact(e.x1-cx),y1:exact(e.y1-cy),x2:exact(e.x2-cx),y2:exact(e.y2-cy)}))
  try {
    const first=featureCandidates(segments)[0]
    if(first)return first
  } catch {
    throw Error('请检查槽边是否平行等长，或矩形四条直边是否闭合且无重复。')
  }
  throw Error('未找到支持的特征。')
}

export function selectableRegions(model:Model,setup:Setup):Region[]{
  if(model.kind!=='drawing'||setup.part!=='M01'||model.entities.length<2)return []
  try {
    const regions=regionsOf(placed(model.entities,setup),setup.fixture,setup.mirror!==(setup.fixture.face==='back'))
    return regions.length>1||model.entities.some(e=>e.kind==='circle')?regions:[]
  } catch {return []}
}

export function featureOptions(model:Model,setup:Setup,regions=selectableRegions(model,setup)):FeatureOption[] {
  if(model.kind!=='drawing')return []
  if(setup.part==='L01')return [{value:'auto',label:'自动 · 阶梯轴轮廓'},{value:'shaft',label:'车削截面'},{value:'facing',label:'车削右端面'},{value:'faceShaft',label:'连续 · 端面 → 外圆'}]
  if(regions.length)return [{value:'auto',label:'请点选加工轮廓'},{value:'multi',label:'多轮廓 · 按序加工'}]
  const unknown:FeatureOption[]=[{value:'auto',label:'未识别加工特征'}]
  const free=():FeatureOption[]=>{
    if(model.entities.some(e=>e.kind==='circle'))return unknown
    try {
      traceEdges(placed(model.entities,setup),setup.mirror!==(setup.fixture.face==='back'))
      return [{value:'auto',label:'请确认刀心轨迹'},{value:'trace',label:'自由轮廓 · 沿线铣'}]
    } catch {return unknown}
  }
  if(model.entities.some(e=>e.kind==='arc'))return free()
  const count=model.entities.filter(e=>e.kind==='line').length
  const holes=count!==model.entities.length
  if(!count)return [{value:'auto',label:'自动 · 孔组'},{value:'holes',label:'孔组'}]
  if(count!==2&&(count!==4||holes))return free()
  try {
    const {cx,cy}=frame(setup.fixture)
    const feature=millBoundary(placed(model.entities,setup),cx,cy)
    if(feature.kind==='open-slot')return [
      {value:'auto',label:holes?'自动 · 通槽与钻孔':'自动 · 开口槽'},
      {value:'slot',label:holes?'开口槽与钻孔':'开口槽'},
    ]
    return [
      {value:'auto',label:'请确认加工特征'},
      {value:'face',label:'平面铣'},
      {value:'contour',label:'矩形轮廓'},
      {value:'pocket',label:'矩形型腔'},
    ]
  } catch {return free()}
}

export function recognize(model:Model,setup:Setup):Target {
  if(!setup.unit)throw Error('先确认原图单位。')
  if(model.kind!=='drawing')throw Error('STL / STEP 当前仅用于几何检查。请导入对应的二维加工线。')
  if(!Number.isFinite(setup.zeroX)||!Number.isFinite(setup.zeroY))throw Error('请填写有效的原点坐标。')
  const {part}=setup
  const entities=placed(model.entities,setup)
  const box=bounds(entities)
  const turn=part==='L01'
  if(!turn)validateFixture(setup.fixture)
  const {cx,cy,width,length}=frame(setup.fixture)
  const [xMin,xMax,yMin,yMax]=turn?[-80,0,0,20] as const:[cx-width/2,cx+width/2,cy-length/2,cy+length/2] as const
  if(box.minX<xMin-1e-8||box.maxX>xMax+1e-8||box.minY<yMin-1e-8||box.maxY>yMax+1e-8)
    throw Error('模型超出毛坯。请核对单位、方向及原点。')
  if(!turn&&setup.feature==='multi'){
    const regions=regionsOf(entities,setup.fixture,setup.mirror!==(setup.fixture.face==='back'))
    const holes=candidates(model,setup)
    if(regions.length<2&&!holes.length)throw Error('单个闭环请选择其对应的加工特征。')
    const rings=plannedRings(regions,setup.contours??[],setup.fixture,holes)
    return {part,feature:'multi',size:Math.max(...rings.map(r=>r.size)),span:0,lines:rings.flatMap(r=>r.lines),holes,rings}
  }
  if(!turn&&setup.feature==='trace'){
    const trace=traceEdges(entities,setup.mirror!==(setup.fixture.face==='back'))
    if(box.minX<xMin+4-1e-8||box.maxX>xMax-4+1e-8||box.minY<yMin+4-1e-8||box.maxY>yMax-4+1e-8)
      throw Error('自由轮廓为刀心轨迹，沿线距毛坯边缘至少留 T7 半径 4 mm。')
    const size=exact(setup.depth)
    if(size<1||size>8||size<=setup.fixture.allowance)throw Error('沿线铣深度须在 1～8 mm 内且大于底余量。')
    return {part,feature:'trace',size,span:0,lines:trace.map(e=>e.line),holes:[],trace}
  }
  if(!turn&&setup.feature==='auto'){
    const options=featureOptions(model,setup)
    if(options.some(o=>o.value==='multi'))throw Error('请点选轮廓并确认加工顺序。')
    if(options.some(o=>o.value==='trace'))
      throw Error('请点选轮廓，确认 DXF 为刀心轨迹。')
    // Preserve the geometric reason for rejecting an invalid arc or loop.
    if(!entities.some(e=>e.kind==='circle')&&
       (entities.some(e=>e.kind==='arc')||entities.length>4))
      traceEdges(entities,setup.mirror!==(setup.fixture.face==='back'))
  }
  const holes=candidates(model,setup)
  const edges=entities.filter(e=>turn||e.kind!=='circle')
  const lines=edges.map(e=>e.line)
  const segments=edges.map(e=>{
    if(e.kind!=='line')throw Error('第 '+String(e.line)+' 行含圆或弧。当前模板仅接受独立直线轮廓。')
    const dx=turn?0:cx,dy=turn?0:cy
    const [a,b,c,d]=[exact(e.x1-dx),exact(e.y1-dy),exact(e.x2-dx),exact(e.y2-dy)] as const
    if(a!==c&&b!==d)throw Error('第 '+String(e.line)+' 行为斜线。请选择正交轮廓。')
    return [Math.min(a,c),Math.min(b,d),Math.max(a,c),Math.max(b,d)]
  })
  const includes=(...row:number[])=>segments.some(seg=>row.every((n,i)=>n===seg[i]))
  if(turn) {
    if(!['auto','shaft','facing','faceShaft'].includes(setup.feature))throw Error('请选择车削截面或右端面。')
    const size=exact(box.minY*2)
    const span=-(segments.find(s=>s[0]===s[2])?.[0]??0)
    if(segments.length!==3||!includes(-span,size/2,0,size/2)||!includes(-span,size/2,-span,20)||!includes(-80,20,-span,20))
      throw Error('需要三段相接的阶梯轴上母线。右端为 Z0，纵坐标为半径。')
    if(size<20||size>38||span<15||span>45)throw Error('本模板支持直径 20～38、台阶长度 15～45 mm。')
    if(setup.feature==='facing'||setup.feature==='faceShaft'){
      const depth=setup.faceDepth??1
      faceLevels(depth)
      if(setup.feature==='faceShaft')return {part,size,span,lines,holes,feature:'faceShaft',faceDepth:exact(depth)}
      return {part,size:exact(depth),span:0,lines,holes,feature:'facing'}
    }
    return {part,size,span,lines,holes,feature:'shaft'}
  }
  if(!segments.length&&holes.length) {
    if(setup.feature!=='auto'&&setup.feature!=='holes')throw Error('当前图纸只支持孔组特征。')
    return {part,size:0,span:0,lines,holes,feature:'holes'}
  }
  if(holes.length&&segments.length!==2)throw Error('孔与封闭面不能在同一教学工序中混合。')
  if(segments.length===4){
    const {minX,maxX,minY,maxY}=millBoundary(entities,cx,cy)
    const rectangle={minX,maxX,minY,maxY,lines}
    const feature=setup.feature
    if(feature!=='face'&&feature!=='contour'&&feature!=='pocket')throw Error('请确认矩形的加工特征，选择平面铣、矩形轮廓或矩形型腔。')
    const narrow=Math.min(maxX-minX,maxY-minY)
    if(narrow<8)throw Error('矩形宽度小于 T7 刀径 8 mm。')
    if(feature!=='face'&&narrow<=8)throw Error('闭合刀路要求长宽均大于 T7 刀径 8 mm。')
    const size=exact(setup.depth)
    if(size<1||size>8)throw Error('教学铣削深度范围为 1～8 mm。')
    if(setup.fixture.allowance>=size)throw Error('粗铣底余量必须小于加工深度。')
    return {part,size,span:0,lines,holes,feature,rectangle}
  }
  if(setup.feature!=='auto'&&setup.feature!=='slot')throw Error('当前图纸只支持开口槽特征。')
  const slot=millBoundary(entities,cx,cy)
  const half=slot.maxX
  if(slot.kind!=='open-slot'||slot.minX!==-half||slot.minY!==-length/2||slot.maxY!==length/2)
    throw Error('需关于板料中心对称、两端贯通 Y 边界的两条槽边。开口槽不可按型腔加工。')
  const span=exact(half*2), size=exact(setup.depth)
  if(size<1||size>8)throw Error('教学槽深范围为 1～8 mm。')
  if(setup.fixture.allowance>=size)throw Error('粗铣底余量必须小于槽深。')
  return {part,size,span,lines,holes,feature:'slot'}
}
