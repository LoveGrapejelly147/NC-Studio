import { triangulate } from './faces'
import { MeshBuilder } from './stl'

export interface Face { solid:number; id:number; start:number; end:number }
const numberPattern=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/
function error(id:number,why:string):never {
  throw Error('STEP '+(id?'#'+String(id)+' ':'')+why)
}

// Keep quoted text and comments opaque. The semicolon in the typical
// FILE_DESCRIPTION implementation level '2;1' does not end a statement.
function records(text:string) {
  if(text.length>2**21)error(0,'文件超过 2 MiB。')
  const rows:string[]=[]
  let row=''
  for(let i=0;i<text.length;i++){
    const c=text.charAt(i)
    if(c==="'"){
      const end=text.indexOf("'",i+1)
      if(end<0)error(0,'字符串没有结束。')
      i=end
      row+="''"
    }else if(c==='/'&&text[i+1]==='*'){
      const end=text.indexOf('*/',i+2)
      if(end<0)error(0,'注释没有结束。')
      i=end+1
    }else if(c===';'){
      if(rows.length>=30000)error(0,'记录超过 30000 条。')
      rows.push(row.toUpperCase())
      row=''
    }else if(/\s/.test(c)){
      if(/[\d.]/.test(text.charAt(i-1))&&/[\d.]/.test(text.charAt(i+1)))error(0,'数字中含空白。')
    }else{
      if(row.length>=65536)error(0,'单条记录过长。')
      row+=c
    }
  }
  const data=rows.indexOf('DATA')
  if(row||rows[0]!=='ISO-10303-21'||rows[1]!=='HEADER'||!rows[2]?.startsWith('FILE_DESCRIPTION(')||
    !rows[3]?.startsWith('FILE_NAME(')||!rows[4]?.startsWith('FILE_SCHEMA(')||data<6||
    rows[data-1]!=='ENDSEC'||rows.at(-2)!=='ENDSEC'||rows.at(-1)!=='END-ISO-10303-21')
    error(0,'文件头、数据段或结尾不完整。')
  const db=new Map<number,string>()
  for(const record of rows.slice(data+1,-2)){
    const m=/^#([1-9]\d{0,8})=(.+\))$/.exec(record)
    if(!m?.[2])error(0,'数据记录格式无效。')
    const id=Number(m[1]),value=m[2]
    if(db.has(id))error(id,'标识重复。')
    if(/(?:ADVANCED_FACE|MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS|OPEN_SHELL|MAPPED_ITEM|REPRESENTATION_RELATIONSHIP|CONTEXT_DEPENDENT_SHAPE_REPRESENTATION)\(/.test(value))
      error(id,'当前仅支持直边平面 FACETED_BREP，不支持曲面、空腔或装配变换。')
    db.set(id,value)
  }
  for(const [id,value] of db){
    for(const ref of value.matchAll(/#(\d+)/g)){
      if(!db.has(Number(ref[1])))error(id,'引用缺失 '+ref[0])
    }
  }
  return db
}

type Point=readonly [number,number,number]
function refs(id:number,list:string,limit:number){
  const ids=list.split(',').map(raw=>{
    if(!/^#[1-9]\d{0,8}$/.test(raw))error(id,'引用格式无效。')
    return Number(raw.slice(1))
  })
  if(ids.length>limit||new Set(ids).size!==ids.length)error(id,'引用重复或数量超限。')
  return ids
}

function coordinate(id:number,value:string|undefined) {
  if(!value||value.length>64||!numberPattern.test(value)||Math.abs(Number(value))>1e6)error(id,'坐标超限或无效。')
  return Number(value)
}

// Only direct faceted solids are interpreted. No approximations of
// ADVANCED_FACE, nested holes, local assemblies or conversion-based units.
export function parseStep(text:string) {
  const db=records(text)
  const read=(id:number)=>db.get(id)??error(id,'引用缺失。')
  const select=(type:string)=>Array.from(db.keys()).filter(id=>read(id).startsWith(type+'('))
  const representations=select('FACETED_BREP_SHAPE_REPRESENTATION')
  const solids=select('FACETED_BREP')
  const rep=representations[0]
  if(!rep||representations.length!==1||!solids.length)error(0,'请选择含单个平面实体表示的文件。')
  const description=/^FACETED_BREP_SHAPE_REPRESENTATION\('',\(([^()]+)\),#(\d+)\)$/.exec(read(rep))
  if(!description?.[1])error(rep,'不支持该表示。')
  const items=refs(rep,description[1],64)
  if(items.length!==solids.length||!solids.every(id=>items.includes(id)))error(rep,'只可引用直接平面实体。')
  const context=read(Number(description[2]))
  if(!context.includes('GEOMETRIC_REPRESENTATION_CONTEXT(3)'))error(rep,'需要三维上下文。')
  const units=/GLOBAL_UNIT_ASSIGNED_CONTEXT\(\(([^()]+)\)\)/.exec(context)?.[1]
  const lengths=units?refs(rep,units,16).map(read).filter(u=>u.includes('LENGTH_UNIT()')):[]
  if(units&&(lengths.length!==1||!lengths[0]?.includes('SI_UNIT(.MILLI.,.METRE.)')))error(rep,'仅支持毫米长度单位。')
  const unit=units?'mm' as const:null
  const faces:Face[]=[]
  const used=new Set<number>()
  const point=(id:number):Point=>{
    const xyz=/^CARTESIAN_POINT\('',\(([^()]+)\)\)$/.exec(read(id))?.[1]?.split(',')
    if(xyz?.length!==3)error(id,'需要三维点。')
    return [coordinate(id,xyz[0]),coordinate(id,xyz[1]),coordinate(id,xyz[2])]
  }
  const result=new MeshBuilder(64)
  let budget=0
  for(const solid of items) {
    const shell=Number(/^FACETED_BREP\('',#(\d+)\)$/.exec(read(solid))?.[1])
    if(!shell)error(solid,'实体没有外壳。')
    const list=/^CLOSED_SHELL\('',\(([^()]+)\)\)$/.exec(read(shell))?.[1]
    if(!list)error(shell,'需要封闭外壳。')
    const body=new MeshBuilder(64)
    const ids=refs(shell,list,4096)
    const adjacent=new Map<number,number[]>()
    const edges=new Map<string,number>()
    for(const id of ids){
      if(used.has(id))error(id,'实体共用了面。')
      used.add(id)
      const bound=Number(/^FACE\('',\(#(\d+)\)\)$/.exec(read(id))?.[1])
      if(!bound)error(id,'仅支持单一外边界的平面。')
      const outer=/^FACE_OUTER_BOUND\('',#(\d+),\.([TF])\.\)$/.exec(read(bound))
      if(!outer)error(bound,'需要显式外边界。')
      const polygon=Number(outer[1])
      const vertices=/^POLY_LOOP\('',\(([^()]+)\)\)$/.exec(read(polygon))?.[1]
      if(!vertices)error(polygon,'需要直边多边形。')
      const loop=refs(polygon,vertices,128)
      if(outer[2]==='F')loop.reverse()
      // Candidate ears are compared against the remaining vertices on each pass.
      budget+=loop.length**3
      if(budget>4_000_000||result.count+body.count+loop.length-2>20000)error(id,'面片复杂度超限。')
      const neighbours:number[]=[]
      adjacent.set(id,neighbours)
      for(const [i,a] of loop.entries()){
        const b=loop[(i+1)%loop.length]??a
        const key=[Math.min(a,b),Math.max(a,b)].join('/')
        const previous=edges.get(key)
        if(previous){adjacent.get(previous)?.push(id);neighbours.push(previous);edges.delete(key)}
        else edges.set(key,id)
      }
      const start=(result.count+body.count)*9
      for(const v of loop)if(!read(v).startsWith('CARTESIAN_POINT('))error(v,'需要顶点。')
      body.append(triangulate(loop.map(point),id))
      faces.push({solid,id,start,end:(result.count+body.count)*9})
    }
    if(edges.size)error(shell,'存在开边。请修补外壳。')
    const queue=ids.slice(0,1),seen=new Set<number>()
    for(const id of queue){
      if(seen.has(id))continue
      seen.add(id)
      queue.push(...(adjacent.get(id)??[]))
    }
    if(seen.size!==ids.length)error(shell,'外壳存在不连通的面。')
    result.append(body.finish())
  }
  if(select('FACE').length!==used.size)error(rep,'存在未引用面。')
  return {unit,triangles:result.finish(),faces}
}
