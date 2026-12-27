import { simulate, workZero } from '@core/index'
import { checkLathe, latheProfile, sampleDiameter, shoulder } from '@core/training/lathe'
import { centreSlot, studyMill, surfacePoint } from '@core/training/millStudy'
import { simulationInput } from '../simulationInput'
import { teachingJob, type Plan } from './post'
import type { Target } from './model'

const clean=(x:number)=>Number(x.toFixed(6))

export async function digest(data:ArrayBuffer) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
}

// The replay process reconstructs the bundled setup and stock from scratch.
// No cached CAM path or previous height field is an input.
function replay(text:string,target:Target) {
  const {part}=target
  const job=teachingJob(part)
  const {machine,control,setup,alarms}=job
  const {stock,workOffsets}=setup
  if(!stock)throw Error('缺少初始毛坯。')
  const result=simulate(simulationInput(text,machine,control,alarms,setup))
  const {moves,diagnostics,finished}=result
  if(diagnostics.length||!finished||!moves.length)throw Error('程序未完整执行或有诊断，无法验证。')
  const feeds=moves.filter(m=>m.kind==='feed').map(m=>({
    line:m.line+1,tool:m.state.tool,x:m.position.X,y:m.position.Y,z:m.position.Z,
    path:(m.toolCenter??m.points).map(([x,y,z])=>part==='M01'?[x,y]:[z,x])
  }))
  if(part==='L01') {
    const zero=workZero(workOffsets,stock.workOffset??'G54',true)
    const issue=checkLathe(machine,setup,moves,zero,text.split(/\r?\n/))
    const profile=latheProfile(stock,zero,moves,moves.length-1)
    const probe=sampleDiameter(profile,12.5)
    const span=shoulder(profile,target.span)
    if(!probe||span===null)throw Error('回读无法在目标附近测得轴肩或直径。')
    return {size:probe.value,span,resolution:profile.cell,issue,feeds,samples:[probe.value]}
  }
  const {h,hits,travel,incomplete}=studyMill({machine,...setup,stock},moves)
  const slot=centreSlot(h,0)
  if(!slot||incomplete)throw Error('回读无法识别槽底，或干涉扫描不完整。')
  const hit=hits[0]
  const issue=travel||(hit?'L'+String(hit.line+1)+' '+hit.part+'与'+hit.target+'干涉':'')
  const samples=[-24,0,24].flatMap(y=>[-1,0,1].map(sign=>{
    const sample=surfacePoint(h,sign*(target.span/2-1),y)
    if(!sample)throw Error('槽底测点超出毛坯。')
    return clean(h.top-sample[2])
  }))
  return {size:clean(slot.depth),span:clean(slot.width),resolution:h.cell,issue,feeds,samples}
}

function conforms(target:Target,actual:ReturnType<typeof replay>) {
  return !actual.issue&&Math.abs(actual.span-target.span)<=actual.resolution*2+1e-6&&
    actual.samples.every(v=>Math.abs(v-target.size)<0.0001)
}

export async function preflight(plan:Plan) {
  const calculated=replay(plan.text,plan.target)
  if(!conforms(plan.target,calculated))throw Error(calculated.issue||'模拟去料与目标不符，已停止输出。')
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
    const cut=plan.target.part==='M01'?/^G1 Z-(\d{1,2}(?:\.\d{0,3})?) F180\.$/:
      block.startsWith('N10 ')?/^N10 G00 X(\d{1,2}(?:\.\d{0,3})?);$/:/^G01 Z-(\d{1,2}(?:\.\d{0,3})?) F0\.1;$/
    if(value===undefined||!cut.test(block)||!cut.test(value))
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
  const actual=replay(text,plan.target)
  const matches=conforms(plan.target,actual)
  return {name:file.name,text,hash,actual,changes,matches,consistent:matches&&plan.hash===hash}
}
export type Review=Awaited<ReturnType<typeof reread>>
