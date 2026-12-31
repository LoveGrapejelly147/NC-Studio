import { bounds } from './bounds'
import { parseDxf, type Entity } from './dxf'
import { parseStl } from './stl'
import { parseStep } from './step'
import lathe from '../../../examples/cam/L01.dxf?raw'
import mill from '../../../examples/cam/M01.dxf?raw'
import drill from '../../../examples/cam/M01-drill.dxf?raw'
import plane from '../../../examples/cam/M01-plane.dxf?raw'
import {exact,frame,standard,validateFixture,type Fixture} from './fixture'
import {depthAt,type Hole} from './holes'
import {rectangleFromSegments,type Rectangle,type Segment} from './contour'

export type Part = 'L01' | 'M01'
export type Unit = 'mm' | 'inch' | null
export type FeatureChoice = 'auto'|'slot'|'holes'|'face'|'contour'|'pocket'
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
}
export const defaults = (part: Part): Setup => ({
  part, fixture:standard(), unit: null, zeroX: 0, zeroY: 0, mirror: false, depth: 5, tool: 2, post: 'teaching', feature: 'auto'
})

export function drawing(name: string, text: string) {
  const {unit, entities} = parseDxf(text)
  return {kind: 'drawing' as const, name, text, unit, entities, box: bounds(entities)}
}

export const example = (part: Part) => drawing(part+'.dxf', part==='L01' ? lathe : mill)
export const drillExample = () => drawing('M01-drill.dxf',drill)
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
  feature: 'shaft'|'slot'|'holes'|'face'|'contour'|'pocket'
  rectangle?: Rectangle
}

export type FeatureOption = {value:FeatureChoice;label:string}

export function featureOptions(model:Model,setup:Setup):FeatureOption[] {
  if(model.kind!=='drawing')return []
  if(setup.part==='L01')return [{value:'auto',label:'自动 · 阶梯轴轮廓'}]
  const lines=model.entities.filter(e=>e.kind==='line')
  const circles=model.entities.filter(e=>e.kind==='circle')
  if(circles.length&&!lines.length)return [{value:'auto',label:'自动 · 孔组'},{value:'holes',label:'孔组'}]
  if(lines.length===2&&!circles.length)return [{value:'auto',label:'自动 · 开口槽'},{value:'slot',label:'开口槽'}]
  if(lines.length===4&&!circles.length)return [
    {value:'auto',label:'自动 · 平面铣'},
    {value:'face',label:'平面铣'},
    {value:'contour',label:'矩形轮廓'},
    {value:'pocket',label:'矩形型腔'},
  ]
  return [{value:'auto',label:'自动识别'}]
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
    if(setup.feature!=='auto')throw Error('阶梯轴只支持自动轮廓特征。')
    const size=exact(box.minY*2)
    const span=-(segments.find(s=>s[0]===s[2])?.[0]??0)
    if(segments.length!==3||!includes(-span,size/2,0,size/2)||!includes(-span,size/2,-span,20)||!includes(-80,20,-span,20))
      throw Error('需要三段相接的阶梯轴上母线。右端为 Z0，纵坐标为半径。')
    if(size<20||size>38||span<15||span>45)throw Error('本模板支持直径 20～38、台阶长度 15～45 mm。')
    return {part,size,span,lines,holes,feature:'shaft'}
  }
  if(!segments.length&&holes.length) {
    if(setup.feature!=='auto'&&setup.feature!=='holes')throw Error('当前图纸只支持孔组特征。')
    return {part,size:0,span:0,lines,holes,feature:'holes'}
  }
  if(holes.length&&segments.length!==2)throw Error('孔与封闭面不能在同一教学工序中混合。')
  if(segments.length===4){
    if(setup.feature==='slot'||setup.feature==='holes')throw Error('请选择平面、轮廓或型腔特征。')
    const contourSegments:Segment[]=entities.filter((e): e is Extract<Entity,{kind:'line'}>=>e.kind==='line').map(e=>({line:e.line,x1:exact(e.x1-cx),y1:exact(e.y1-cy),x2:exact(e.x2-cx),y2:exact(e.y2-cy)}))
    const rectangle=rectangleFromSegments(contourSegments)
    if(rectangle.minX < -width/2 || rectangle.maxX > width/2 || rectangle.minY < -length/2 || rectangle.maxY > length/2)throw Error('封闭平面超出毛坯。')
    if(rectangle.maxX-rectangle.minX<8||rectangle.maxY-rectangle.minY<8)throw Error('平面尺寸不足以容纳教学刀具。')
    const size=exact(setup.depth)
    if(size<1||size>8)throw Error('教学平面深度范围为 1～8 mm。')
    if(setup.fixture.allowance>=size)throw Error('粗铣底余量必须小于平面深度。')
    const feature=setup.feature==='contour'?'contour':setup.feature==='pocket'?'pocket':'face'
    return {part,size,span:0,lines,holes,feature,rectangle}
  }
  if(setup.feature!=='auto'&&setup.feature!=='slot')throw Error('当前图纸只支持开口槽特征。')
  const half=exact(bounds(edges).maxX-cx)
  if(segments.length!==2||!includes(-half,-length/2,-half,length/2)||!includes(half,-length/2,half,length/2))
    throw Error('需关于板料中心对称、两端贯通 Y 边界的两条槽边。开口槽不可按型腔加工。')
  const span=exact(half*2), size=exact(setup.depth)
  if(size<1||size>8)throw Error('教学槽深范围为 1～8 mm。')
  if(setup.fixture.allowance>=size)throw Error('粗铣底余量必须小于槽深。')
  return {part,size,span,lines,holes,feature:'slot'}
}
