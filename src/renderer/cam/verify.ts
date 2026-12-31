import { simulate, workZero } from '@core/index'
import { checkLathe, latheProfile, sampleDiameter, shoulder } from '@core/training/lathe'
import { centreSlot, studyMill, surfacePoint } from '@core/training/millStudy'
import { simulationInput } from '../simulationInput'
import { teachingJob, type Plan } from './post'
import {holeRecords} from '@core/training/millCycles'
import {measureFace} from './turning'
import {pointAt} from './trace'
import {frame,inMaterial} from './fixture'

const clean=(x:number)=>Number(x.toFixed(6))

export async function digest(data:ArrayBuffer) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
}

// Compare the interpolator's vertices against the analytic DXF separately
// for every pass, including rough cuts that a later pass may overwrite.
function checkTrace(plan:Plan,feeds:{line:number;path:number[][]}[]) {
  const edges=plan.target.trace
  if(!edges?.length)throw Error('缺少刀心线。')
  let sections=0,vertices=0,maxChordError=0
  for(const {line,path} of feeds){
    const dxfLine=plan.sourceMap[line-1]?.dxfLine
    if(dxfLine===undefined)continue
    const e=edges[sections%edges.length]
    const n=path.length-1
    const error=()=>Error('L'+String(line)+' · 与 DXF 第 '+String(dxfLine)+' 行刀心线不符。')
    if(!e||e.line!==dxfLine||n<(e.center?4:1))throw error()
    path.forEach(([x,y],i)=>{
      const expected=pointAt(e,i/n)
      if(x===undefined||y===undefined||!(Math.hypot(x-expected.x,y-expected.y)<1e-6))throw error()
      const prev=path[i-1]
      if(!prev||!e.center)return
      const mid=pointAt(e,(i-0.5)/n)
      const sag=Math.hypot((x+(prev[0]??NaN))/2-mid.x,(y+(prev[1]??NaN))/2-mid.y)
      // For radius <= 50 mm, a 3-degree chord has sagitta < 0.018 mm.
      if(!(sag<0.018))throw error()
      maxChordError=Math.max(sag,maxChordError)
    })
    vertices+=path.length
    sections++
  }
  if(sections!==edges.length*plan.levels.length)throw Error('刀心线层数或段数不符。')
  return {sections,vertices,maxChordError:clean(maxChordError)}
}

// The replay process reconstructs the bundled setup and stock from scratch.
// No cached CAM path or previous height field is an input.
function replay(text:string,plan:Plan) {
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
    const profile=latheProfile(stock,zero,moves,moves.length-1)
    if(target.feature==='facing'){
      const faceDepth=measureFace(profile.radii,profile.cell)
      const finish=moves.findIndex(m=>m.state.tool===2&&m.kind==='feed')
      if(finish<1)throw Error('缺少端面精车段。')
      const rough=latheProfile(stock,zero,moves,finish-1)
      const roughDepth=measureFace(rough.radii,rough.cell)
      const sloped=feeds.some(feed=>feed.path.some(([z])=>Math.abs((z??feed.z)-feed.z)>1e-6))
      return {faceDepth,roughDepth,sloped,size:faceDepth,span:0,resolution:profile.cell,issue,feeds,
        samples:[faceDepth],holes:[],allowance:clean(target.size-roughDepth)}
    }
    const probe=sampleDiameter(profile,12.5)
    const span=shoulder(profile,target.span)
    if(!probe||span===null)throw Error('回读无法在目标附近测得轴肩或直径。')
    return {size:probe.value,span,resolution:profile.cell,issue,feeds,samples:[probe.value],holes:[],allowance:null}
  }
  const mill={machine,...setup,stock}
  const {h,hits,travel,incomplete}=studyMill(mill,moves)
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
  if(target.feature==='holes')return {size:0,span:0,resolution:h.cell,issue,feeds,samples:[],holes,allowance:null}
  if(target.trace){
    const traceCheck=checkTrace(plan,feeds)
    const finish=moves.findIndex(m=>m.kind==='feed'&&plan.sourceMap[m.line]?.operation.includes('精铣'))
    if(finish<1)throw Error('未找到沿线精铣工序。')
    const rough=studyMill(mill,moves,{last:finish-1})
    if(rough.incomplete)throw Error('沿线粗铣模拟不完整。')
    const points=target.trace.flatMap(e=>[0,0.25,0.5,0.75,1].map(t=>pointAt(e,t)))
    const measure=(field:typeof h)=>points.map(({x,y})=>{
      const sample=surfacePoint(field,x,y)
      if(!sample)throw Error('沿线测点超出毛坯。')
      return clean(field.top-sample[2])
    })
    const samples=measure(h),roughSamples=measure(rough.h)
    const allowances=roughSamples.map(z=>clean(target.size-z))
    const allowance=allowances.find(a=>a!==fixture.allowance)??allowances[0]??null
    return {size:samples[0]??0,span:0,resolution:h.cell,issue,feeds,samples,holes,allowance,roughSamples,traceCheck}
  }
  if(target.rectangle){
    const rect=target.rectangle
    const centre:[number,number]=[cx+(rect.minX+rect.maxX)/2,cy+(rect.minY+rect.maxY)/2]
    const x0=cx+rect.minX+4,x1=cx+rect.maxX-4,y0=cy+rect.minY+4,y1=cy+rect.maxY-4
    const points:[number,number][]=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]
    const contour=target.feature==='contour'
    if(!contour)points.unshift(centre)
    if(target.feature!=='face')points.push([centre[0],y0],[centre[0],y1],[x0,centre[1]],[x1,centre[1]])
    const measure=(field:typeof h,[x,y]:[number,number])=>{
      const sample=surfacePoint(field,x,y)
      if(!sample)throw Error('矩形测点超出毛坯。')
      return clean(field.top-sample[2])
    }
    const samples=points.map(p=>measure(h,p))
    const size=samples[0]??0
    let roughSamples=samples
    if(target.feature!=='face'){
      const finish=moves.findIndex(m=>m.kind==='feed'&&plan.sourceMap[m.line]?.operation.includes('精铣'))
      if(finish<=0)throw Error('缺少矩形精铣工序。')
      const rough=studyMill(mill,moves,{last:finish-1})
      if(rough.incomplete)throw Error('无法验证矩形粗铣余量。')
      roughSamples=points.map(p=>measure(rough.h,p))
    }
    const allowances=roughSamples.map(z=>clean(target.size-z))
    const allowance=allowances.find(a=>a!==fixture.allowance)??allowances[0]??null
    const centreDepth=measure(h,centre)
    // Only classify an uncut core when it is wider than two sampling cells.
    const protectCentre=contour&&Math.min(x1-x0,y1-y0)>8+2*h.cell
    return {size,span:0,resolution:h.cell,issue,feeds,samples,holes,allowance,roughSamples,centreDepth,protectCentre}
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
  return {size:clean(slot.depth),span:clean(slot.width),resolution:h.cell,issue,feeds,samples,holes,allowance}
}

function conforms({target,setup}:Plan,actual:ReturnType<typeof replay>) {
  if(target.feature==='facing')return !actual.issue&&!actual.sloped&&actual.faceDepth===target.size&&actual.allowance===0.2
  if(target.trace)return !actual.issue&&actual.samples.length===5*target.trace.length&&
    actual.samples.every(v=>Math.abs(v-target.size)<0.0001)&&actual.allowance===setup.fixture.allowance
  if(target.rectangle){
    const expected=target.feature==='face'?target.size-setup.fixture.allowance:target.size
    return !actual.issue&&actual.samples.length===(target.feature==='face'?5:target.feature==='contour'?8:9)&&
      actual.samples.every(v=>Math.abs(v-expected)<0.0001)&&actual.allowance===setup.fixture.allowance&&
      (!actual.protectCentre||actual.centreDepth===0)
  }
  return !actual.issue&&Math.abs(actual.span-target.span)<=actual.resolution*2+1e-6&&
    actual.samples.every(v=>Math.abs(v-target.size)<0.0001)&&
    (actual.allowance===null||Math.abs(actual.allowance-setup.fixture.allowance)<0.0001)&&
    target.holes.length===actual.holes.length&&target.holes.every((goal,i)=>{
      const h=actual.holes[i]
      return h&&goal.id===h.id&&h.tool===4&&h.code==='G83'&&goal.x===h.x&&goal.y===h.y&&
        goal.depth!==null&&h.depth!==null&&Math.abs(h.depth-goal.depth)<0.0001&&h.z!==undefined&&Math.abs(h.z+goal.depth)<0.0001
    })
}

export async function preflight(plan:Plan) {
  const calculated=replay(plan.text,plan)
  if(!conforms(plan,calculated))throw Error(calculated.issue||'模拟去料与目标不符，已停止输出。')
  return {...plan,calculated,hash:await digest(new TextEncoder().encode(plan.text).buffer)}
}
export type Preview=Awaited<ReturnType<typeof preflight>>

// Imported NC is untrusted. Limit replay to the post's own line structure
// and numeric cutting coordinates. Macros, new commands and reordering are
// reported without attempting execution or reusing a previous result.
function changedBlocks(plan:Plan,text:string) {
  const lines=text.replace(/\r\n?/g,'\n').split('\n')
  const changes=[]
  for(const {line,block,operation} of plan.sourceMap) {
    const value=lines[line-1]
    if(block===value)continue
    const cut=plan.target.feature==='facing'&&block.startsWith('G01 X0.000 ')?
      /^G01 X0\.000 Z-[0-3]\.[0-9]00 F0\.1;$/:
      plan.target.trace&&block.startsWith('G01 Z')?/^G01 Z-[0-8]\.\d{3} F420\.000$/:
      operation.startsWith('T4 钻孔 H')&&block.startsWith('G0 X')?
      /^G0 X-?\d{1,3}\.\d{0,3} Y-?\d{1,3}\.\d{0,3}$/:
      operation.startsWith('T4 钻孔 H')&&block.startsWith('G99 G83 ')?
      /^G99 G83 Z-\d{1,2}\.\d{0,3} R2\. Q5\. F220\.$/:
      plan.target.rectangle&&block.startsWith('G01 Z')?/^G01 Z-\d{1,2}\.\d{0,3} F420\.000$/:
      plan.target.rectangle&&block.startsWith('G01 X')?
        block.includes(' F')?/^G01 X-?\d{1,3}\.\d{0,3} Y-?\d{1,3}\.\d{0,3} F420\.000$/:
          /^G01 X-?\d{1,3}\.\d{0,3} Y-?\d{1,3}\.\d{0,3}$/:
      plan.target.part==='M01'?/^G1 Z-(\d{1,2}(?:\.\d{0,3})?) F180\.$/:
      block.startsWith('N10 ')?/^N10 G00 X(\d{1,2}(?:\.\d{0,3})?);$/:/^G01 Z-(\d{1,2}(?:\.\d{0,3})?) F0\.1;$/
    const z=Number(value?.split('Z-')[1]?.split(' ')[0])
    if(value===undefined||!cut.test(block)||!cut.test(value)||
        (plan.target.feature==='facing'&&!(z>0&&z<=3))||
        (plan.target.trace&&!(z>0&&z<=8)))
      throw Error('L'+String(line)+' · '+operation+' 超出可回读模板，已拒绝。')
    changes.push({line,operation,before:block,after:value})
  }
  if(lines.length!==plan.sourceMap.length)throw Error('文件存在额外程序段。')
  return changes
}

export async function reread(plan:Preview,file:File) {
  if(!/\.nc$/i.test(file.name)||!file.size||file.size>65536)throw Error('请重新选择不超过 64 KiB 的最终 NC 文件。')
  const data=await file.arrayBuffer()
  const text=new TextDecoder('utf-8',{fatal:true}).decode(data)
  const hash=await digest(data)
  const changes=changedBlocks(plan,text)
  const actual=replay(text,plan)
  // Sparse probes alone can miss a shortened edge or a rough cut later overwritten.
  const pathChanged=(!!plan.target.rectangle||!!plan.target.trace||plan.target.feature==='facing')&&changes.some(({before,after})=>{
    const coords=(s:string)=>s.split(' ').slice(1).map(word=>Number(word.slice(1).replace(/;$/,'')))
    const values=coords(after)
    return coords(before).some((v,i)=>v!==values[i])
  })
  const matches=conforms(plan,actual)&&!pathChanged
  return {name:file.name,text,hash,actual,changes,matches,pathChanged,consistent:matches&&plan.hash===hash}
}
export type Review=Awaited<ReturnType<typeof reread>>
