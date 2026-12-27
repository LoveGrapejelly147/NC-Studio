import { bounds } from './bounds'
import { parseDxf, type Entity } from './dxf'
import { parseStl } from './stl'
import { parseStep } from './step'
import lathe from '../../../examples/cam/L01.dxf?raw'
import mill from '../../../examples/cam/M01.dxf?raw'

export type Part = 'L01' | 'M01'
export type Unit = 'mm' | 'inch' | null
export interface Setup {
  part: Part
  unit: Unit
  zeroX: number
  zeroY: number
  mirror: boolean
  depth: number
  tool: number
  post: 'teaching' | 'unavailable'
}
export const defaults = (part: Part): Setup => ({
  part, unit: null, zeroX: 0, zeroY: 0, mirror: false, depth: 5, tool: 2, post: 'teaching'
})

export function drawing(name: string, text: string) {
  const {unit, entities} = parseDxf(text)
  return {kind: 'drawing' as const, name, unit, entities, box: bounds(entities)}
}

export const example = (part: Part) => drawing(part+'.dxf', part==='L01' ? lathe : mill)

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
  const x=(v:number)=>(v*s-setup.zeroX)*(flip?-1:1)
  const y=(v:number)=>v*s-setup.zeroY
  return entities.map(e=>{
    if(e.kind==='line')return {...e,x1:x(e.x1),x2:x(e.x2),y1:y(e.y1),y2:y(e.y2)}
    if(e.kind==='circle')return {...e,x:x(e.x),y:y(e.y),r:s*e.r}
    return {...e,x:x(e.x),y:y(e.y),r:s*e.r,
      start:flip?180-e.end:e.start,end:flip?180-e.start:e.end}
  })
}

// Precision is a property of these educational templates, not of the controller.
function exact(value:number) {
  const mm=Number(value.toFixed(3))
  if(!Number.isFinite(value)||Math.abs(mm-value)>1e-8)throw Error('轮廓超出 0.001 mm 输出精度。请调整尺寸。')
  return mm
}

export interface Target {
  part: Part
  size: number
  span: number
  lines: number[]
}

export function recognize(model:Model,setup:Setup):Target {
  if(!setup.unit)throw Error('先确认原图单位。')
  if(model.kind!=='drawing')throw Error('STL / STEP 当前仅用于几何检查。请导入对应的二维加工线。')
  if(!Number.isFinite(setup.zeroX)||!Number.isFinite(setup.zeroY))throw Error('请填写有效的原点坐标。')
  const {part}=setup
  const entities=placed(model.entities,setup)
  const box=bounds(entities)
  const turn=part==='L01'
  const [xMin,xMax,yMin,yMax]=turn?[-80,0,0,20] as const:[-40,40,-30,30] as const
  if(box.minX<xMin-1e-8||box.maxX>xMax+1e-8||box.minY<yMin-1e-8||box.maxY>yMax+1e-8)
    throw Error('模型超出毛坯。请核对单位、方向及原点。')
  const lines=entities.map(e=>e.line)
  const segments=entities.map(e=>{
    if(e.kind!=='line')throw Error('第 '+String(e.line)+' 行含圆或弧。当前模板仅接受独立直线轮廓。')
    const [a,b,c,d]=[exact(e.x1),exact(e.y1),exact(e.x2),exact(e.y2)] as const
    if(a!==c&&b!==d)throw Error('第 '+String(e.line)+' 行为斜线。请选择正交轮廓。')
    return [Math.min(a,c),Math.min(b,d),Math.max(a,c),Math.max(b,d)]
  })
  const includes=(...row:number[])=>segments.some(seg=>row.every((n,i)=>n===seg[i]))
  if(turn) {
    const size=exact(box.minY*2)
    const span=-(segments.find(s=>s[0]===s[2])?.[0]??0)
    if(segments.length!==3||!includes(-span,size/2,0,size/2)||!includes(-span,size/2,-span,20)||!includes(-80,20,-span,20))
      throw Error('需要三段相接的阶梯轴上母线。右端为 Z0，纵坐标为半径。')
    if(size<20||size>38||span<15||span>45)throw Error('本模板支持直径 20～38、台阶长度 15～45 mm。')
    return {part,size,span,lines}
  }
  const half=exact(box.maxX)
  if(segments.length!==2||!includes(-half,-30,-half,30)||!includes(half,-30,half,30))
    throw Error('请选取关于 X0 对称、两端贯通 Y±30 的两条槽边。开口槽不可按型腔加工。')
  const span=exact(half*2), size=exact(setup.depth)
  if(size<1||size>8)throw Error('教学槽深范围为 1～8 mm。')
  return {part,size,span,lines}
}
