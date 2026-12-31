import { simulate, workZero } from '@core/index'
import { checkLathe, latheProfile, sampleDiameter, shoulder } from '@core/training/lathe'
import { centreSlot, studyMill, surfacePoint } from '@core/training/millStudy'
import { simulationInput } from '../simulationInput'
import { teachingJob, type Plan } from './post'
import {holeRecords} from '@core/training/millCycles'
import {measureFace} from './turning'
import {pointAt} from './trace'
import {compareSurfaces,depthsAt,millRecorder,turnSurface,type Surface} from './surface'
import {inchAsMm} from '@core/training/inch'
import {millLayers} from './layers'
import type {RingCut} from './regions'
import type {Target} from './model'
import {frame,inMaterial} from './fixture'

const clean=(x:number)=>Number(x.toFixed(6))

export async function digest(data:ArrayBuffer) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
}

// Compare the interpolator's vertices against the analytic DXF separately
// for every pass, including rough cuts that a later pass may overwrite.
function checkTrace(plan:Plan,feeds:{line:number;path:number[][]}[],item:Target|RingCut) {
  const edges=item.trace
  const tolerance=plan.unit==='inch'?0.001:1e-6
  if(!edges?.length)throw Error('缺少刀心线。')
  let sections=0,vertices=0,maxChordError=0,maxVertexError=0,maxRadiusMismatch=0
  for(const {line,path} of feeds){
    const row=plan.sourceMap[line-1]
    if('id' in item&&row?.ringId!==item.id)continue
    const dxfLine=row?.dxfLine
    if(dxfLine===undefined)continue
    const e=edges[sections%edges.length]
    const n=path.length-1
    const error=()=>Error('L'+String(line)+' · 与 DXF 第 '+String(dxfLine)+' 行刀心线不符。')
    if(!e||e.line!==dxfLine||n<(e.center?4:1))throw error()
    if(e.center&&plan.unit==='inch'){
      // The interpolator can draw a spiral between inconsistent arc radii.
      // Independently check the posted I/J centre against both endpoints.
      const coord=(a:string)=>inchAsMm(row?.block.split(' ').find(w=>w.startsWith(a))?.slice(1)??'')
      const u=coord('I'),v=coord('J')
      const cx=(path[0]?.[0]??NaN)+u,cy=(path[0]?.[1]??NaN)+v
      const mismatch=Math.abs(Math.hypot(u,v)-Math.hypot(coord('X')-cx,coord('Y')-cy))
      if(!(mismatch<=0.0005))throw Error('L'+String(line)+' · 英制圆弧首尾半径差超过 0.0005 mm。')
      maxRadiusMismatch=Math.max(maxRadiusMismatch,mismatch)
    }
    path.forEach(([x,y],i)=>{
      const expected=pointAt(e,i/n)
      if(x===undefined||y===undefined||!(Math.hypot(x-expected.x,y-expected.y)<tolerance))throw error()
      maxVertexError=Math.max(maxVertexError,Math.hypot(x-expected.x,y-expected.y))
      const prev=path[i-1]
      if(!prev||!e.center)return
      const mid=pointAt(e,(i-0.5)/n)
      const sag=Math.hypot((x+(prev[0]??NaN))/2-mid.x,(y+(prev[1]??NaN))/2-mid.y)
      // For radius <= 50 mm, a 3-degree chord has sagitta < 0.018 mm.
      if(!(sag<0.018+tolerance))throw error()
      maxChordError=Math.max(sag,maxChordError)
    })
    vertices+=path.length
    sections++
  }
  if(sections!==edges.length*millLayers('contour',item.size,plan.setup.fixture.allowance).length)throw Error('刀心线层数或段数不符。')
  return {sections,vertices,maxChordError:clean(maxChordError),
    ...(plan.unit==='inch'?{maxVertexError:clean(maxVertexError),maxRadiusMismatch:clean(maxRadiusMismatch)}:{})}
}

type Feed={line:number;path:number[][]}
type Measurement={
  id?:string
  size:number
  samples:number[]
  allowance:number|null
  roughSamples:number[]
  centreDepth?:number
  protectCentre?:boolean
  traceCheck?:ReturnType<typeof checkTrace>
}

function measureRegion(plan:Plan,feeds:Feed[],surface:Surface,item:Target|RingCut,final:Float64Array):Measurement {
  const {fixture}=plan.setup
  const {cx,cy}=frame(fixture)
  const id='id' in item?item.id:undefined
  const g=surface.grid
  const finish=surface.stages.findIndex(s=>s.ringId===id&&s.operation.includes('精铣'))
  const face=item.feature==='face'
  if(!face&&finish<1)throw Error('缺少粗铣或精铣阶段。')
  const rough=face?final:depthsAt(surface,finish-1)
  const sample=(field:Float64Array,x:number,y:number)=>{
    const i=Math.round((x-g.x0)/g.cell),j=Math.round((y-g.y0)/g.cell)
    const d=field[i+j*g.nx]
    if(i<0||i>=g.nx||j<0||j>=g.ny||d===undefined)throw Error('加工测点超出毛坯。')
    return d
  }
  let centreDepth:number|undefined,protectCentre=false,traceCheck:Measurement['traceCheck']
  const points:{x:number;y:number}[]=[]
  if(item.trace){
    traceCheck=checkTrace(plan,feeds,item)
    for(const e of item.trace)for(const t of [0,0.25,0.5,0.75,1])points.push(pointAt(e,t))
  }else if(item.rectangle){
    const r=item.rectangle
    const x=cx+(r.minX+r.maxX)/2,y=cy+(r.minY+r.maxY)/2
    const x0=cx+r.minX+4,x1=cx+r.maxX-4,y0=cy+r.minY+4,y1=cy+r.maxY-4
    const contour=item.feature==='contour'
    if(!contour)points.push({x,y})
    points.push({x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1})
    if(!face)points.push({x,y:y0},{x,y:y1},{x:x0,y},{x:x1,y})
    centreDepth=sample(final,x,y)
    protectCentre=contour&&Math.min(x1-x0,y1-y0)>8+2*g.cell
  }else throw Error('缺少可测量的平面或刀心线。')
  const samples=points.map(p=>sample(final,p.x,p.y))
  const roughSamples=points.map(p=>sample(rough,p.x,p.y))
  const allowances=roughSamples.map(z=>clean(item.size-z))
  const allowance=allowances.find(a=>Math.abs(a-fixture.allowance)>surface.tolerance)??allowances[0]??null
  return {id,size:samples[0]??0,samples,roughSamples,allowance,centreDepth,protectCentre,traceCheck}
}

// The replay process reconstructs the bundled setup and stock from scratch.
// No cached CAM path or previous height field is an input.
interface Replay extends Partial<Measurement> {
  surface:Surface
  rings:Measurement[]
  issue:string
  size:number
  span:number
  samples:number[]
  resolution:number
  allowance:number|null
  faceDepth?:number
  roughDepth?:number
  faceAllowance?:number
  shoulderZ?:number
  radialAllowance?:number
  sloped?:boolean
  feeds:(Feed & {finish:boolean;tool:number;x:number;y:number;z:number})[]
  holes:{line:number;id?:string;x:number;y:number;tool?:number;code:string;passes:number;
    z?:number;depth:number|null;entry:ReturnType<typeof inMaterial>;bottom:ReturnType<typeof inMaterial>|null}[]
}
function replay(text:string,plan:Plan):Replay {
  const {target,setup:{fixture}}=plan
  const {part}=target
  const job=teachingJob(part,fixture)
  const {machine,control,setup,alarms}=job
  const {stock,workOffsets}=setup
  if(!stock)throw Error('缺少初始毛坯。')
  const result=simulate(simulationInput(text,machine,control,alarms,setup))
  const {moves,diagnostics,finished}=result
  if(diagnostics.length||!finished||!moves.length)throw Error('程序未完整执行或有诊断，无法验证。')
  const feeds=moves.filter(m=>m.kind==='feed').map(m=>({
    line:m.line+1,finish: m.state.tool===2||!!plan.sourceMap[m.line]?.operation.includes('精铣'),tool:m.state.tool,x:m.position.X,y:m.position.Y,z:m.position.Z,
    path:(m.toolCenter??m.points).map(([x,y,z])=>part==='M01'?[x,y]:[z,x])
  }))
  if(part==='L01') {
    const zero=workZero(workOffsets,stock.workOffset??'G54',true)
    const issue=checkLathe(machine,setup,moves,zero,text.split(/\r?\n/))
    const {profile,surface}=turnSurface(plan,moves,stock,zero)
    const base={surface,resolution:profile.cell,issue,feeds,holes:[],rings:[]}
    const face=target.feature==='facing'||target.feature==='faceShaft'
    const faceDepth=face?measureFace(profile.radii,profile.cell):0
    let roughDepth:number|undefined,faceAllowance:number|undefined,sloped=false
    if(face){
      const finish=moves.findIndex(m=>m.state.tool===2&&m.kind==='feed')
      if(finish<1)throw Error('缺少端面精车段。')
      const rough=latheProfile(stock,zero,moves,finish-1)
      roughDepth=measureFace(rough.radii,rough.cell)
      faceAllowance=clean((target.faceDepth??target.size)-roughDepth)
      sloped=feeds.some(feed=>plan.sourceMap[feed.line-1]?.operation.includes('端面')&&
        feed.path.some(([z])=>Math.abs((z??feed.z)-feed.z)>1e-6))
      if(target.feature==='facing')return {...base,faceDepth,roughDepth,sloped,size:faceDepth,span:0,
        samples:[faceDepth],allowance:faceAllowance,faceAllowance}
    }
    const probe=sampleDiameter(profile,faceDepth+12.5)
    const shoulderZ=shoulder(profile,target.span+faceDepth)
    if(!probe||shoulderZ===null)throw Error('回读无法在目标附近测得轴肩或直径。')
    const roughIndex=surface.stages.findIndex(s=>s.operation==='T1 外圆粗车')
    if(roughIndex<0)throw Error('缺少外圆粗车阶段。')
    const rough=depthsAt(surface,roughIndex)[Math.round(probe.distance/profile.cell)]
    if(rough===undefined)throw Error('粗车测点超出毛坯。')
    const radialAllowance=clean(profile.radius-target.size/2-rough)
    return {...base,size:probe.value,span:clean(shoulderZ-faceDepth),samples:[probe.value],allowance:null,
      radialAllowance,shoulderZ,faceDepth,roughDepth,sloped,faceAllowance}
  }
  const mill={machine,...setup,stock}
  const log=millRecorder(plan,moves)
  const {h,hits,travel,incomplete}=studyMill(mill,moves,{afterFeed:log.afterFeed})
  const surface=log.complete()
  if(incomplete)throw Error('干涉扫描不完整，无法验证。')
  const hit=hits[0]
  const issue=travel||(hit?'L'+String(hit.line+1)+' '+hit.part+'与'+hit.target+'干涉':'')
  const {cx,cy,length}=frame(fixture)
  const holes=holeRecords(moves).map(({x,y,feeds:passes,line,cycle,move})=>{
    const sample=surfacePoint(h,x,y)
    const operation=plan.sourceMap[line]?.operation??''
    const depth=sample?clean(h.top-sample[2]):null
    return {line:line+1,id:operation.split(' ').at(-1),x:clean(x),y:clean(y),tool:moves[move]?.state.tool,
      code:cycle.code,passes:passes.length,z:passes.at(-1)?.z,depth,
      entry:inMaterial(fixture,x,y,0),bottom:depth===null?null:inMaterial(fixture,x,y,-depth)}
  })
  const base={surface,resolution:h.cell,issue,feeds,holes}
  if(target.feature==='holes')return {...base,size:0,span:0,samples:[],allowance:null,rings:[]}
  if(target.rings||target.trace||target.rectangle){
    const final=depthsAt(surface,surface.stages.length-1)
    if(target.rings){
      const rings=target.rings.map(r=>measureRegion(plan,feeds,surface,r,final))
      const samples=rings.flatMap(r=>r.samples)
      const allowance=rings.find(r=>r.allowance===null||Math.abs(r.allowance-fixture.allowance)>surface.tolerance)?.allowance??rings[0]?.allowance??null
      return {...base,rings,size:Math.max(...samples),span:0,samples,allowance}
    }
    return {...base,...measureRegion(plan,feeds,surface,target,final),span:0,rings:[]}
  }
  const slot=centreSlot({...h,x0:h.x0-cx},cy)
  if(!slot)throw Error('回读无法识别槽底。')
  const finish=moves.findIndex(m=>m.state.tool===2&&m.kind==='feed')
  const rough=studyMill(mill,moves,{last:finish-1})
  const floor=surfacePoint(rough.h,cx,cy)
  if(finish<=0||!floor||rough.incomplete)throw Error('无法验证粗铣余量。')
  const allowance=clean(target.size-(rough.h.top-floor[2]))
  const samples=[-0.4,0,0.4].flatMap(k=>[-1,0,1].map(sign=>{
    const sample=surfacePoint(h,cx+sign*(target.span/2-1),cy+k*length)
    if(!sample)throw Error('槽底测点超出毛坯。')
    return clean(h.top-sample[2])
  }))
  return {...base,size:clean(slot.depth),span:clean(slot.width),samples,allowance,rings:[]}
}

function conforms({target,setup}:Plan,actual:ReturnType<typeof replay>) {
  if(actual.issue||actual.surface.stages.some(s=>s.vsProcess.first!==null))return false
  const epsilon=actual.surface.tolerance
  const near=(v:number|null|undefined,n:number)=>v!==undefined&&v!==null&&Math.abs(v-n)<=epsilon
  const validRegion=(t:Target|RingCut,a:Pick<Measurement,'samples'|'allowance'|'centreDepth'|'protectCentre'>)=>{
    const expected=t.feature==='face'?t.size-setup.fixture.allowance:t.size
    const count=t.trace?5*t.trace.length:t.feature==='face'?5:t.feature==='contour'?8:9
    return a.samples.length===count&&a.samples.every(v=>near(v,expected))&&near(a.allowance,setup.fixture.allowance)&&
      (!a.protectCentre||a.centreDepth===0)
  }
  if((target.feature==='faceShaft'||target.feature==='shaft')&&
    (actual.radialAllowance===undefined||Math.abs(actual.radialAllowance-0.2)>epsilon))return false
  if(target.feature==='facing'||target.feature==='faceShaft'){
    if(actual.sloped||!near(actual.faceDepth,target.faceDepth??target.size)||!near(actual.faceAllowance,0.2))return false
    if(target.feature==='facing')return true
  }
  if(target.holes.length!==actual.holes.length||!target.holes.every((goal,i)=>{
    const h=actual.holes[i]
    return h&&goal.id===h.id&&h.tool===4&&h.code==='G83'&&near(h.x,goal.x)&&near(h.y,goal.y)&&
      goal.depth!==null&&near(h.depth,goal.depth)&&near(h.z,-goal.depth)
  }))return false
  if(target.rings)return target.rings.length===actual.rings.length&&target.rings.every((t,i)=>{
    const a=actual.rings[i]
    return a&&t.id===a.id&&validRegion(t,a)
  })
  if(target.rectangle||target.trace)return validRegion(target,actual)
  return Math.abs(actual.span-target.span)<=actual.resolution*2+1e-6&&
    actual.samples.every(v=>near(v,target.size))&&
    (actual.allowance===null||near(actual.allowance,setup.fixture.allowance))
}

export async function preflight(plan:Plan) {
  const calculated=replay(plan.text,plan)
  const out=calculated.surface.stages.find(s=>s.vsProcess.first!==null)
  if(out&&!calculated.issue)throw Error('L'+String(out.firstLine)+' · '+out.operation+' · 扫掠范围不符，过切 '+
    String(out.vsProcess.over)+' 点，欠切 '+String(out.vsProcess.under)+' 点。')
  if(!conforms(plan,calculated))throw Error(calculated.issue||'模拟去料与目标不符，已停止输出。')
  const listed=plan.sourceMap.map(row=>row.block).join('\n')
  if(listed!==plan.text)throw Error('工序行号与待输出的程序不匹配。')
  return {...plan,calculated,hash:await digest(new TextEncoder().encode(plan.text).buffer)}
}
export type Preview=Awaited<ReturnType<typeof preflight>>

// The manifest describes the bytes handed to the writer. Only a separate
// file selection may establish whether the disk still holds these bytes.
export function exportManifest(p:Preview,name:string){
  return {
    format:'NC-Studio-CAM-Manifest',version:1,
    scope:'仅限离线教学，禁止实机使用。摘要对应导出内容，请另行重选磁盘文件回读。',
    name,sha256:p.hash,bytes:new TextEncoder().encode(p.text).length,
    post:p.post,machine:p.machine,control:p.control,binding:p.binding,
    unit:p.unit,precision:p.precision,conversion:p.conversion,model:p.model,revision:p.revision,
    setup:p.setup,target:p.target,dimensions:'模型、参数和去量均为 mm。程序段按 unit。',sourceMap:p.sourceMap,
    stages:p.calculated.surface.stages.map(s=>({operation:s.operation,firstLine:s.firstLine,lastLine:s.lastLine,
      tool:s.tool,ringId:s.ringId,vsProcess:s.vsProcess}))
  }
}

// Match individual numeric coordinates, leaving all other words (including
// G71 P/Q, G83 Q, F, H and arc offsets) bit-for-bit fixed. Never execute
// arbitrary edits in a CAM review.
function editable(plan:Plan,block:string,operation:string,value:string){
  const before=block.split(' '),after=value.split(' ')
  if(before.length!==after.length||block.endsWith(';')!==value.endsWith(';'))return false
  const face=operation.includes('端面')&&block.startsWith('G01 X0.')
  const turn=plan.target.part==='L01'
  const drill=operation.startsWith('T4 钻孔 H')
  const trace=operation.includes('沿线')||!!plan.target.trace
  const letter=turn?(face||block.startsWith('G01 Z-')?'Z':block.startsWith('N10 G00 X')?'X':''):
    drill?(block.startsWith('G99 G83 Z')?'Z':block.startsWith('G0 X')?'XY':''):
    /^G0?1 Z-/.test(block)?'Z':!trace&&block.startsWith('G01 X')&&block.includes(' Y')?'XY':''
  if(!letter)return false
  return before.every((word,i)=>{
    const next=after[i],addr=word.charAt(0)
    if(word===next)return true
    if(!next||!letter.includes(addr)||next.charAt(0)!==addr||next.endsWith(';')!==word.endsWith(';'))return false
    const token=next.slice(1).replace(/;$/,'')
    if(!/^-?\d{1,3}(?:\.\d{0,5})?$/.test(token))return false
    let n:number
    if(plan.unit==='inch'){
      try{n=inchAsMm(token)}catch{return false}
    }else{
      if(!/^-?\d{1,3}(?:\.\d{0,3})?$/.test(token))return false
      if(trace&&!drill&&!/^-\d\.\d{3}$/.test(token))return false
      if(face&&!/^-\d\.\d00$/.test(token))return false
      n=Number(token)
    }
    const eps=plan.unit==='inch'?0.0001270001:1e-9
    if(addr==='Z'){
      const limit=face?3:turn?80:drill?40:8
      if(n>=0||-n>limit+eps)return false
      return !face||Math.abs(n-Math.round(n*10)/10)<=eps
    }
    return turn?n>0&&n<=50+eps:Math.abs(n)<=200+eps
  })
}

// Imported NC is untrusted. Limit replay to the post's own line structure
// and numeric cutting coordinates. Macros, new commands and reordering are
// reported without attempting execution or reusing a previous result.
function changedBlocks(plan:Plan,text:string) {
  const lines=text.replace(/\r\n?/g,'\n').split('\n')
  const changes=[]
  for(const {line,block,operation} of plan.sourceMap) {
    const value=lines[line-1]
    if(block===value)continue
    if(value===undefined||!editable(plan,block,operation,value))
      throw Error('L'+String(line)+' · '+operation+' 超出可回读模板，已拒绝。')
    changes.push({line,operation,before:block,after:value})
  }
  if(lines.length!==plan.sourceMap.length)throw Error('文件存在额外程序段。')
  return changes
}

// A second raster strip, a repair pass or a finish profile can hide an
// earlier path change before the current checkpoint. Keep source-local
// feed evidence even when every cumulative map is identical.
function changedFeeds(plan:Preview,actual:Replay){
  const group=(feeds:Replay['feeds'])=>{
    const rows=new Map<number,Replay['feeds']>()
    for(const f of feeds){
      const list=rows.get(f.line)??[]
      list.push(f)
      rows.set(f.line,list)
    }
    return rows
  }
  const before=group(plan.calculated.feeds),after=group(actual.feeds)
  const differences=[]
  for(const {line,operation} of plan.sourceMap){
    const a=before.get(line)??[],b=after.get(line)??[]
    if(!a.length&&!b.length)continue
    if(a.length===b.length&&a.every((f,i)=>{
      const q=b[i]
      return q&&q.tool===f.tool&&q.x===f.x&&q.y===f.y&&q.z===f.z&&
        q.path.length===f.path.length&&f.path.every((vertex,j)=>vertex.every((v,k)=>q.path[j]?.[k]===v))
    }))continue
    differences.push({line,operation,plannedFeeds:a.length,actualFeeds:b.length})
  }
  return differences
}

export async function reread(plan:Preview,file:File) {
  if(!/\.nc$/i.test(file.name)||!file.size||file.size>65536)throw Error('请重新选择不超过 64 KiB 的最终 NC 文件。')
  const data=await file.arrayBuffer()
  const text=new TextDecoder('utf-8',{fatal:true}).decode(data)
  const hash=await digest(data)
  const changes=changedBlocks(plan,text)
  const actual=replay(text,plan)
  const comparison=compareSurfaces(plan.calculated.surface,actual.surface)
  // Structural edits were already rejected. Numeric changes stay visible even
  // when they lie within a grid cell or are removed by a later finish pass.
  const feedDifferences=changedFeeds(plan,actual)
  const pathChanged=feedDifferences.length>0||changes.some(({before,after})=>{
    const coords=(s:string)=>s.split(' ').filter(w=>/^[XYZ]/.test(w)).map(w=>Number(w.slice(1).replace(/;$/,'')))
    const values=coords(after)
    return coords(before).some((v,i)=>v!==values[i])
  })
  const matches=conforms(plan,actual)&&comparison.identical&&!pathChanged
  return {name:file.name,text,hash,actual,changes,matches,pathChanged,comparison,feedDifferences,consistent:matches&&plan.hash===hash}
}
export type Review=Awaited<ReturnType<typeof reread>>
