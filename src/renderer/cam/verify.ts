import { simulate, workZero } from '@core/index'
import { checkLathe, latheProfile, sampleDiameter, shoulder } from '@core/training/lathe'
import { centreSlot, studyMill, surfacePoint } from '@core/training/millStudy'
import { simulationInput } from '../simulationInput'
import { teachingJob, type Plan } from './post'
import {holeRecords} from '@core/training/millCycles'
import {frame,inMaterial} from './fixture'

const clean=(x:number)=>Number(x.toFixed(6))

export async function digest(data:ArrayBuffer) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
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
  if(target.feature==='face'||target.feature==='pocket'){
    const rect=target.rectangle
    if(!rect)throw Error('回读缺少平面边界。')
    const inset=4.5
    const points:[number,number][]=[[cx,cy],[cx+rect.minX+inset,cy+rect.minY+inset],[cx+rect.maxX-inset,cy+rect.minY+inset],[cx+rect.maxX-inset,cy+rect.maxY-inset],[cx+rect.minX+inset,cy+rect.maxY-inset]]
    const samples=points.map(([x,y])=>{const sample=surfacePoint(h,x,y);if(!sample)throw Error('平面测点超出毛坯。');return clean(h.top-sample[2])})
    const size=samples[0]??0
    return {size,span:0,resolution:h.cell,issue,feeds,samples,holes,allowance:clean(target.size-size)}
  }
  if(target.feature==='contour'){
    const rect=target.rectangle
    if(!rect)throw Error('回读缺少轮廓边界。')
    const inset=4.5
    const points:[number,number][]=[[cx+rect.minX+inset,cy+rect.minY+inset],[cx+rect.maxX-inset,cy+rect.minY+inset],[cx+rect.maxX-inset,cy+rect.maxY-inset],[cx+rect.minX+inset,cy+rect.maxY-inset]]
    const samples=points.map(([x,y])=>{const sample=surfacePoint(h,x,y);if(!sample)throw Error('轮廓测点超出毛坯。');return clean(h.top-sample[2])})
    const size=samples[0]??0
    return {size,span:0,resolution:h.cell,issue,feeds,samples,holes,allowance:clean(target.size-size)}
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
  if(target.feature==='face'||target.feature==='pocket'){
    const expected=target.size-setup.fixture.allowance
    return !actual.issue&&actual.samples.length===5&&actual.samples.every(v=>Math.abs(v-expected)<0.0001)
  }
  if(target.feature==='contour'){
    const expected=target.size-setup.fixture.allowance
    return !actual.issue&&actual.samples.length===4&&actual.samples.every(v=>Math.abs(v-expected)<0.0001)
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
    const cut=operation.startsWith('T4 钻孔 H')&&block.startsWith('G0 X')?
      /^G0 X-?\d{1,3}\.\d{0,3} Y-?\d{1,3}\.\d{0,3}$/:
      operation.startsWith('T4 钻孔 H')&&block.startsWith('G99 G83 ')?
      /^G99 G83 Z-\d{1,2}\.\d{0,3} R2\. Q5\. F220\.$/:
      ['face','contour','pocket'].includes(plan.target.feature)&&block.startsWith('G01 Z')?/^G01 Z-\d{1,2}\.\d{0,3} F\d{1,4}\.\d{0,3}$/:
      ['face','contour','pocket'].includes(plan.target.feature)&&block.startsWith('G01 X')?/^G01 X-?\d{1,3}\.\d{0,3} Y-?\d{1,3}\.\d{0,3} F\d{1,4}\.\d{0,3}$/:
      plan.target.part==='M01'?/^G1 Z-(\d{1,2}(?:\.\d{0,3})?) F180\.$/:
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
  const actual=replay(text,plan)
  const matches=conforms(plan,actual)
  return {name:file.name,text,hash,actual,changes,matches,consistent:matches&&plan.hash===hash}
}
export type Review=Awaited<ReturnType<typeof reread>>
