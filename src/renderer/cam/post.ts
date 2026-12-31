import { drillOps } from './operations'
import { frame,mounted,type Fixture } from './fixture'
import { EXAMPLES,loadBundled } from '../bundled'
import { setupFromProject } from '../project'
import { recognize, type Model, type Part, type Setup, type Target } from './model'
import {rasterPasses} from './contour'
import {profilePasses} from './features'
import {millLayers,type Layer} from './layers'

export function teachingJob(part:Part,fixture?:Fixture) {
  const id=part==='M01'?'M01_SLOT.cncsim':'L01_阶梯轴.cncsim'
  const ex=EXAMPLES.find(e=>e.id===id)
  const cfg=loadBundled('zh-CN')
  const machine=cfg.machines.find(m=>m.id===ex?.project.machine)
  const control=cfg.controls.find(c=>c.id===ex?.project.control)
  const [m,c]=part==='M01'?['nc-m01','fanuc-0i-mf-romi-d']:['nc-training-lathe','fanuc-0i-tf-system-b']
  if(!ex||!machine||!control||machine.id!==m||control.id!==c)throw Error('缺少匹配的教学机与控制器。')
  const project=structuredClone(ex.project)
  const setup=setupFromProject(project,machine,cfg.libraries)
  if(part==='M01'&&fixture) {
    if(!setup.stock)throw Error('缺少板料。')
    const next=mounted({machine,...setup,stock:setup.stock},fixture)
    Object.assign(setup,next)
    Object.assign(project,next)
    delete project.description
  }
  return {ex:{...ex,project},machine,control,setup,alarms:cfg.alarmCatalogs}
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

function slot(base:string,target:Target,tool:number,f:Fixture) {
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
  const {cx,cy,length}=frame(f)
  const enter=word(cy-length/2-6),exit=word(cy+length/2+6)
  const bottom=Number((target.size-f.allowance).toFixed(3))
  const levels:number[]=[]
  for(let z=2;z<bottom;z+=2)levels.push(z)
  levels.push(bottom)
  const rough=levels.map(z=>'G0 Z2.\nG1 Z-'+word(z)+' F180.\nG1 Y'+exit+' F420.\nG0 Z'+word(f.clearance)).join('\nG0 Y'+enter+'\n')
  const [a,b,...rest]=base.split('(T2 DIA 12 - LEFT AND RIGHT PASSES)')
  if(!a||!b||rest.length)throw Error('未找到双侧精铣工序。')
  let head=edit(a,'G0 Z2.\nG1 Z-5. F180.\nG1 Y36. F420.\nG0 Z20.',rough)
  let tail=edit(b,'G1 Z-5. F180.','G1 Z-'+word(target.size)+' F180.')
  head=edit(head,'X0. Y-36.','X'+word(cx)+' Y'+enter)
  tail=edit(tail,'X-6. Y-36.','X'+word(cx-half)+' Y'+enter)
  tail=edit(tail,'G1 X6.','G1 X'+word(cx+half))
  tail=edit(tail,'G1 Y36.','G1 Y'+exit)
  tail=edit(tail,'G1 Y-36.','G1 Y'+enter)
  tail=edit(tail,'G0 Z20.','G0 Z'+word(f.clearance))
  head=edit(head,'G43 Z15.','G43 Z'+word(f.clearance))
  tail=edit(tail,'G43 Z15.','G43 Z'+word(f.clearance))
  return {text:head+'(T2 DIA 12 - LEFT AND RIGHT PASSES)'+tail,levels}
}

function shaft(base:string,{size,span}:Target) {
  const head=edit(base,'N10 G00 X30.;','N10 G00 X'+word(size)+';')
  return {text:edit(head,'G01 Z-25. F0.1;','G01 Z-'+word(span)+' F0.1;'),levels:[]}
}

function rectangleProgram(base:string,target:Target,setup:Setup,kind:'face'|'contour'|'pocket') {
  const rectangle=target.rectangle
  if(!rectangle)throw Error('缺少封闭平面边界。')
  const f=setup.fixture
  const {cx,cy}=frame(f)
  const work={...rectangle,minX:rectangle.minX+cx,maxX:rectangle.maxX+cx,minY:rectangle.minY+cy,maxY:rectangle.maxY+cy}
  const {setup:jobSetup}=teachingJob('M01')
  const tool=jobSetup.tools?.tools.find(t=>t.number===7&&t.type==='flat-endmill')
  if(!tool||tool.diameter!==8)throw Error('需要教学刀库中的 T7 Ø8 平底立铣刀。')
  const layers:Layer[]=kind==='face'
    ?[{depth:Number((target.size-f.allowance).toFixed(3)),finish:false,paths:['raster']}]
    :millLayers(kind,target.size,f.allowance)
  const words=layers.flatMap((layer,index)=>{
    const label='('+(layer.finish?'FINISH':'ROUGH')+' LAYER '+String(index+1)+' Z-'+layer.depth.toFixed(3)+')'
    const passes=layer.paths.flatMap(path=>path==='profile'
      ?profilePasses({...work,kind:'contour'},tool.diameter,layer.depth,0,f.clearance,420)
      :rasterPasses(work,tool.diameter,layer.depth,0,f.clearance,420))
    return [label,...passes.map(row=>row.join(' '))]
  }).join('\n')
  const source=edit(base,'(STOCK 80 X 60 X 20 - G54 TOP CENTRE)', '(STOCK '+[f.width,f.length,f.thick].join(' X ')+' - G54 TOP '+f.datum.toUpperCase()+' - '+f.face.toUpperCase()+')')
  const marker='(T7 DIA 8 - CENTRE PASS)'
  const at=source.indexOf(marker)
  if(at<0)throw Error('通用平面模板已变化。')
  const head=source.slice(0,at)
  const label=kind==='face'?'RECTANGULAR PLANE':kind==='contour'?'RECTANGULAR CONTOUR':'RECTANGULAR POCKET'
  const section=['(T7 DIA 8 - '+label+')','T7 M6','G90 G54 G0 X'+work.minX.toFixed(3)+' Y'+work.minY.toFixed(3)+' S5000 M3','G43 Z'+f.clearance.toFixed(3)+' H7',words,'M5','G91 G28 Z0.','G49','G90','M30','%'].join('\n')
  return {text:head+section,levels:layers.map(layer=>layer.depth)}
}
function millProgram(base:string,target:Target,{fixture:f,tool}:Setup,job:ReturnType<typeof teachingJob>) {
  const plate=frame(f)
  const {width,length,thick,clearance}=plate
  const info='(STOCK '+[width,length,thick].join(' X ')+' - G54 TOP '+f.datum.toUpperCase()+' - '+f.face.toUpperCase()+')'
  const source=edit(base,'(STOCK 80 X 60 X 20 - G54 TOP CENTRE)',info)
  const end='G90\nM30\n%'
  if(!source.includes('(T7 DIA 8 - CENTRE PASS)')||!source.includes(end))throw Error('通槽程序版本变化。')
  const result=target.span?slot(source,target,tool,f):
    {text:source.slice(0,source.indexOf('(T7 DIA 8'))+end+'\n',levels:[]}
  if(!target.holes.length)return {...result,drills:[]}
  const drill=job.setup.tools?.tools.find(t=>t.number===f.drill&&t.type==='drill')
  if(!drill||drill.number!==4||!drill.fluteLength)throw Error('请核对加工面和孔深并选用 T4 钻头。')
  const drills=drillOps(target.holes,{...plate,slotWidth:target.span},{diameter:drill.diameter,flute:drill.fluteLength})
  // Reuse the verified O2001 teaching cycle and cancel it after each hole.
  const example=EXAMPLES.find(e=>e.project.program==='O2001_PLACA_D600.nc')?.programText.replace(/\r\n?/g,'\n')
  if(!example?.includes('T4 M6\nG90 G54 G0 X15. Y15. S2200 M3\nG43 Z50. H4 M8\nG99 G83 Z-29. R2. Q5. F220.'))
    throw Error('T4 教学循环已变化，需复核。')
  const first=target.holes[0]
  if(!first)throw Error('缺少钻孔位置。')
  const section=['(T4 DIA 8.5 - BLIND HOLES)','T4 M6','G90 G54 G0 X'+word(first.x)+' Y'+word(first.y)+' S2200 M3',
    'G43 Z'+word(clearance)+' H4 M8',...drills.flatMap(op=>['('+op.id+')',...op.blocks]),
    'M9','M5','G91 G28 Z0.','G49',end]
  return {...result,text:edit(result.text,end,section.join('\n')),drills}
}

export function post(model:Model,setup:Setup,revision:number) {
  if(setup.post!=='teaching')throw Error('无已核教学模板。禁止导出。')
  const target=recognize(model,setup)
  const {part}=target
  const job=teachingJob(part,setup.fixture)
  const {ex,control,machine}=job
  const base=ex.programText.replace(/\r\n?/g,'\n')
  const kind=target.feature
  const rectangle=kind==='face'||kind==='contour'||kind==='pocket'
  const {text,levels,drills}=rectangle
    ?{...rectangleProgram(base,target,setup,kind),drills:[]}
    :part==='M01'?millProgram(base,target,setup,job):{...shaft(base,target),drills:[]}
  const blocks=text.split('\n')
  const start=blocks.indexOf(part==='M01'?'T7 M6':'T0101;')
  const finish=blocks.indexOf(part==='M01'?'T2 M6':'T0202;')
  if(((kind==='slot'||kind==='shaft')&&(start<0||finish<=start))||
    (rectangle&&start<0)||!text.includes('M30'))throw Error('缺少教学工序分界。')
  const drilling=blocks.indexOf('T4 M6')
  let hole='',stage=''
  const firstOperation={face:'T7 平面栅格铣',contour:'T7 矩形轮廓',pocket:'T7 矩形型腔',
    slot:'T7 轴向分层粗铣',shaft:'T1 外圆粗车',holes:'准备'}[kind]
  const sourceMap=blocks.map((block,i)=>{
    let operation='准备'
    if(rectangle){
      const marker=/^\((ROUGH|FINISH) LAYER (\d+) Z-/.exec(block)
      if(marker)stage=(marker[1]==='FINISH'?' 精铣':' 粗铣')+' · 第 '+String(marker[2])+' 层'
    }
    if(start>=0&&i>=start)operation=firstOperation+stage
    if(finish>=0&&i>=finish)operation=part==='M01'?'T2 双侧精铣':'T2 外圆精车'
    if(part==='L01' && /^(N10 |G01 Z|N20 )/.test(block))operation='T1 粗车与 T2 精车共用轮廓'
    if(drilling>0&&i>=drilling-1){
      if(/^\(H\d+\)$/.test(block))hole=block.slice(1,-1)
      operation='T4 钻孔 '+hole
      if(block==='M9')hole=''
    }
    return {line:i+1,block,operation}
  })
  return {target,revision,model:model.name,setup:structuredClone(setup),drills,machine:machine.id,control:control.id,
    stock:job.setup.stock,g54:job.setup.workOffsets.G54,
    post:'NC-Studio / '+part+' / 0.7.0-p4',precision:'公制 0.001 mm，超差拒绝',
    text,levels,sourceMap}
}
export type Plan=ReturnType<typeof post>
