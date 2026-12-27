import { EXAMPLES,loadBundled } from '../bundled'
import { setupFromProject } from '../project'
import { recognize, type Model, type Part, type Setup, type Target } from './model'

export function teachingJob(part:Part) {
  const id=part==='M01'?'M01_SLOT.cncsim':'L01_阶梯轴.cncsim'
  const ex=EXAMPLES.find(e=>e.id===id)
  const cfg=loadBundled('zh-CN')
  const machine=cfg.machines.find(m=>m.id===ex?.project.machine)
  const control=cfg.controls.find(c=>c.id===ex?.project.control)
  const [m,c]=part==='M01'?['nc-m01','fanuc-0i-mf-romi-d']:['nc-training-lathe','fanuc-0i-tf-system-b']
  if(!ex||!machine||!control||machine.id!==m||control.id!==c)throw Error('缺少匹配的教学机与控制器。')
  const setup=setupFromProject(structuredClone(ex.project),machine,cfg.libraries)
  return {ex,machine,control,setup,alarms:cfg.alarmCatalogs}
}

// This post specializes the bundled classroom programs only. Every changed
// instruction must match its original block. Never guess a missing word.
function edit(text:string,original:string,replacement:string) {
  if(text.split(original).length!==2)throw Error('内置程序已变化。请复核后处理模板。')
  return text.replace(original,replacement)
}

function word(n:number) {
  return n.toFixed(3).replace(/0+$/,'')
}

function slot(base:string,target:Target,tool:number) {
  const {setup}=teachingJob('M01')
  const get=(id:number)=>setup.tools?.tools.find(t=>t.number===id&&t.type==='flat-endmill')?.diameter
  const d=get(tool)
  if(!d||get(7)!==8)throw Error('需要教学刀库中的平底立铣刀。')
  if(d>target.span)throw Error('T'+String(tool)+' 刀径 '+String(d)+' mm 超过槽宽 '+String(target.span)+' mm。')
  if(tool!==2||d!==12)throw Error('暂无这把精铣刀的已核模板。')
  if(target.span<16||target.span>24)throw Error('双侧精铣覆盖范围为槽宽 16～24 mm。')
  const half=(target.span-d)/2
  // T7 centre roughing with positive remaining axial allowance. Repeat the
  // existing entry/exit pattern, moving back at the template clearance.
  const bottom=Number((target.size-0.2).toFixed(3))
  const levels:number[]=[]
  for(let z=2;z<bottom;z+=2)levels.push(z)
  levels.push(bottom)
  const rough=levels.map(z=>'G0 Z2.\nG1 Z-'+word(z)+' F180.\nG1 Y36. F420.\nG0 Z20.').join('\nG0 Y-36.\n')
  const [a,b,...rest]=base.split('(T2 DIA 12 - LEFT AND RIGHT PASSES)')
  if(!a||!b||rest.length)throw Error('未找到双侧精铣工序。')
  const head=edit(a,'G0 Z2.\nG1 Z-5. F180.\nG1 Y36. F420.\nG0 Z20.',rough)
  let tail=edit(b,'G1 Z-5. F180.','G1 Z-'+word(target.size)+' F180.')
  tail=edit(tail,'X-6.','X-'+word(half))
  tail=edit(tail,'G1 X6.','G1 X'+word(half))
  return {text:head+'(T2 DIA 12 - LEFT AND RIGHT PASSES)'+tail,levels}
}

function shaft(base:string,{size,span}:Target) {
  const head=edit(base,'N10 G00 X30.;','N10 G00 X'+word(size)+';')
  return {text:edit(head,'G01 Z-25. F0.1;','G01 Z-'+word(span)+' F0.1;'),levels:[]}
}

export function post(model:Model,setup:Setup,revision:number) {
  if(setup.post!=='teaching')throw Error('无已核教学模板。禁止导出。')
  const target=recognize(model,setup)
  const {part}=target
  const {ex,control,machine}=teachingJob(part)
  const base=ex.programText.replace(/\r\n?/g,'\n')
  const {text,levels}=part==='M01'?slot(base,target,setup.tool):shaft(base,target)
  const blocks=text.split('\n')
  const start=blocks.indexOf(part==='M01'?'T7 M6':'T0101;')
  const finish=blocks.indexOf(part==='M01'?'T2 M6':'T0202;')
  if(start<0||finish<=start)throw Error('缺少粗精工序分界。')
  const sourceMap=blocks.map((block,i)=>{
    let operation='准备'
    if(i>=start)operation=part==='M01'?'T7 轴向分层粗铣':'T1 外圆粗车'
    if(i>=finish)operation=part==='M01'?'T2 双侧精铣':'T2 外圆精车'
    if(part==='L01' && /^(N10 |G01 Z|N20 )/.test(block))operation='T1 粗车与 T2 精车共用轮廓'
    return {line:i+1,block,operation}
  })
  return {target,revision,model:model.name,setup:{...setup},machine:machine.id,control:control.id,
    post:'NC-Studio / '+part+' / 0.7.0-p1',precision:'公制 0.001 mm，超差拒绝',
    text,levels,sourceMap}
}
export type Plan=ReturnType<typeof post>
