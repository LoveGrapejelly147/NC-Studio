import { z } from 'zod'
import { fixtureSchema } from './fixture'
import { drawing,selectableRegions,type Model,type Setup } from './model'
import { digest } from './verify'

const revision=z.int().min(0).max(1e9)
const offset=z.number().min(-1e6).max(1e6)
const change=z.strictObject({revision,fields:z.array(z.string().max(64)).min(1).max(48)})
export type Change=z.infer<typeof change>
const content=z.strictObject({
  format:z.literal('NC-Studio-CAM'),version:z.literal(1),
  source:z.strictObject({name:z.string().min(1).max(255).regex(/^[^/\\:*?"<>|]+\.dxf$/i).refine(name=>Array.from(name).every(c=>c.charCodeAt(0)>=32)),
    text:z.string().min(1).max(2*1024**2)}),
  setup:z.strictObject({
    part:z.enum(['M01','L01']),unit:z.enum(['mm','inch']).nullable(),
    zeroX:offset,zeroY:offset,mirror:z.boolean(),depth:offset,
    tool:z.union([z.literal(1),z.literal(2)]),post:z.enum(['teaching','unavailable']),
    feature:z.enum(['auto','slot','holes','face','contour','pocket','shaft','facing','trace','multi','faceShaft']).optional(),
    faceDepth:offset.optional(),
    output:z.enum(['mm','inch']).optional(),
    contours:z.array(z.strictObject({id:z.string().regex(/^C[1-9]\d{0,5}$/),
      kind:z.enum(['trace','face','contour','pocket']),depth:offset})).max(8).optional(),
    fixture:fixtureSchema
  }),revision,history:z.array(change).max(80)
})
const fingerprint=z.string().regex(/^[a-f0-9]{64}$/)
const firstSide=z.strictObject({
  recipe:content,planHash:fingerprint,ncHash:fingerprint,
  name:z.string().min(1).max(255).regex(/^[^/\\:*?"<>|]+\.nc$/i).refine(n=>Array.from(n).every(c=>c.charCodeAt(0)>=32))
})
export type FirstSide=z.infer<typeof firstSide>
const paired=z.strictObject({
  format:z.literal('NC-Studio-CAM'),version:z.literal(2),first:firstSide,second:content
})
const projectSchema=z.discriminatedUnion('version',[content,paired])
const envelope=z.strictObject({project:projectSchema,sha256:fingerprint})
const encode=(s:string)=>new TextEncoder().encode(s)
const hash=(body:z.infer<typeof projectSchema>)=>digest(encode(JSON.stringify(body)).buffer)

export function changedFields(old:Setup,next:Setup) {
  const changed=(a:object,b:object)=>Object.entries(b).filter(([k,v])=>JSON.stringify(Reflect.get(a,k))!==JSON.stringify(v)).map(([k])=>k)
  const {fixture:f,...a}=old,{fixture:g,...b}=next
  const {depths:d,...u}=f,{depths:e,...v}=g
  const ids=Object.keys({...d,...e}).filter(k=>d[k]!==e[k])
  return [...changed(a,b),...changed(u,v),...ids]
}

export function checkRecipe(project:z.infer<typeof content>) {
  const {source,setup,history,revision}=project
  if(encode(source.text).length>2*1024**2)throw Error('DXF 超过 2 MiB。')
  const model=drawing(source.name,source.text)
  const ids=new Set(model.entities.filter(e=>e.kind==='circle').map(e=>'H'+String(e.line)))
  if(Object.keys(setup.fixture.depths).some(k=>!ids.has(k)))throw Error('工程含有无法对应到原图的孔。')
  if(setup.contours?.length){
    const ids=new Set(selectableRegions(model,{...setup,feature:'multi'}).map(r=>r.id))
    if(setup.part!=='M01'||setup.feature!=='multi'||new Set(setup.contours.map(c=>c.id)).size!==setup.contours.length||
      setup.contours.some(c=>!ids.has(c.id)))throw Error('工程轮廓编号不存在或重复。')
  }
  if(history.some((c,i)=>c.revision>revision||c.revision<=(history[i-1]?.revision??-1)))throw Error('工程的变更版本无效。')
  // An older v1 file has no feature field. Only add it after checking its original digest.
  const restored:Setup={...setup,feature:setup.feature??'auto'}
  return {model,setup:restored,revision,history}
}

// Persist the recipe only. Neither NC nor an existing acceptance result is
// trusted or restored. The digest detects accidental changes, not authorship.
function recipe(model:Model,setup:Setup,revision:number,history:Change[]) {
  if(model.kind!=='drawing')throw Error('工艺工程需要二维 DXF 加工线。')
  const result=content.safeParse({format:'NC-Studio-CAM',version:1,source:{name:model.name,text:model.text},setup,revision,history})
  if(!result.success)throw Error('请检查文件名和工艺参数是否完整。')
  checkRecipe(result.data)
  return result.data
}

export function captureFirst(model:Model,setup:Setup,revision:number,history:Change[],planHash:string,name:string,ncHash:string):FirstSide {
  const data=firstSide.safeParse({recipe:recipe(model,setup,revision,history),planHash,name,ncHash})
  if(!data.success||setup.part!=='M01')throw Error('请核对首面工程、文件名及摘要。')
  return data.data
}

export function samePlate(first:FirstSide,next:Setup){
  const {setup}=first.recipe
  if(next.part!=='M01'||setup.part!=='M01'||next.fixture.face===setup.fixture.face)
    throw Error('双面工程需要同一块 M01 板料的两个相反加工面。')
  for(const field of ['width','length','thick'] as const){
    if(next.fixture[field]!==setup.fixture[field])throw Error('两次装夹的毛坯尺寸不一致。')
  }
}

export async function saveProcess(model:Model,setup:Setup,revision:number,history:Change[],first?:FirstSide) {
  const current=recipe(model,setup,revision,history)
  if(first)samePlate(first,setup)
  const project=first?paired.parse({format:'NC-Studio-CAM',version:2,first,second:current}):current
  const data=JSON.stringify({project,sha256:await hash(project)})
  if(encode(data).length>4_000_000)throw Error('工程超过 4 MB，请精简图纸。')
  return data
}

export async function openProcess(file:File) {
  if(!/\.nccam$/i.test(file.name)||!file.size||file.size>4_000_000)throw Error('请选择 4 MB 以内的 .nccam 工艺工程。')
  let parsed:unknown
  try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()))}
  catch{throw Error('工艺工程损坏或编码错误。')}
  const result=envelope.safeParse(parsed)
  if(!result.success)throw Error('工程格式、参数或版本不支持。')
  const {project,sha256}=result.data
  if(await hash(project)!==sha256)throw Error('工程摘要不匹配。请核对原文件。')
  if(project.version===1)return {...checkRecipe(project),first:undefined}
  const current=checkRecipe(project.second)
  checkRecipe(project.first.recipe)
  samePlate(project.first,current.setup)
  return {...current,first:project.first}
}
