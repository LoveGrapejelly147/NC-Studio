import {emitUnits} from './outputUnits'
import {checkPair,machineBinding,profile} from '@core/compat/profiles'
import {faceLevels} from './turning'
import {traceBlock} from './trace'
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
  const unverified=checkPair(cfg,m,c)
  if(unverified)throw Error(unverified)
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

// Both turning operations retain the original stock G54 and tool changes.
function facing(base:string,target:Target) {
  const levels=faceLevels(target.size)
  const pass=(z:number)=>{
    const depth='Z-'+z.toFixed(3)
    return ['G00 X42.000;', 'G00 '+depth+';', 'G01 X0.000 '+depth+' F0.1;', 'G00 Z2.000;'].join('\n')
  }
  const rough=['G71 U1.5 R0.5;','G71 P10 Q20 U0.4 W0.1 F0.18;','N10 G00 X30.;','G01 Z-25. F0.1;','N20 X42.;'].join('\n')
  const text=edit(edit(base,rough,levels.slice(0,-1).map(pass).join('\n')),'G70 P10 Q20;',pass(target.size))
  return {text:edit(text,'L01 阶梯轴','L01 右端面'),levels}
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
function traceProgram(base:string,target:Target,setup:Setup,job:ReturnType<typeof teachingJob>){
  const edges=target.trace
  const start=edges?.[0]?.a
  if(!edges||!start)throw Error('缺少刀心轨迹。')
  const cutter=job.setup.tools?.tools.find(t=>t.number===7&&t.type==='flat-endmill')
  if(cutter?.diameter!==8)throw Error('沿线铣需要 T7 Ø8 平底立铣刀。')
  const f=setup.fixture
  const layers=millLayers('contour',target.size,f.allowance)
  const xy='X'+start.x.toFixed(3)+' Y'+start.y.toFixed(3)
  const safe='Z'+f.clearance.toFixed(3)
  const body=layers.flatMap((layer,i)=>[
    '('+(layer.finish?'FINISH':'ROUGH')+' LAYER '+String(i+1)+' Z-'+layer.depth.toFixed(3)+')',
    'G00 '+safe,'G00 '+xy,'G01 Z-'+layer.depth.toFixed(3)+' F420.000',
    ...edges.map(traceBlock),'G00 '+safe
  ])
  const info='(STOCK '+[f.width,f.length,f.thick].join(' X ')+' - G54 TOP '+f.datum.toUpperCase()+' - '+f.face.toUpperCase()+')'
  const source=edit(base,'(STOCK 80 X 60 X 20 - G54 TOP CENTRE)',info)
  const at=source.indexOf('(T7 DIA 8 - CENTRE PASS)')
  if(at<0)throw Error('M01 模板已变化。')
  const section=['(T7 DIA 8 - DXF CENTERLINE)','T7 M6','G90 G54 G0 '+xy+' S5000 M3',
    'G43 '+safe+' H7',...body,'M5','G91 G28 Z0.','G49','G90','M30','%']
  return {text:source.slice(0,at)+section.join('\n'),levels:layers.map(l=>l.depth),drills:[]}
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

function faceAndTurn(base:string,target:Target){
  const depth=target.faceDepth
  if(!depth)throw Error('缺少前置端面去量。')
  const first=facing(base,{...target,size:depth})
  // Dimension the shoulder from the finished right face, without moving G54.
  const second=shaft(base,{...target,span:target.span+depth})
  const start=second.text.indexOf('T0101;')
  const end=first.text.indexOf('M30;')
  if(end<0||start<0)throw Error('无法定位端面与外圆工序。')
  const text=first.text.slice(0,end)+'(SHAFT AFTER FACING);\n'+second.text.slice(start)
  return {text:edit(text,'L01 右端面','L01 端面后车外圆'),levels:first.levels,drills:[]}
}

function multiple(base:string,target:Target,setup:Setup,job:ReturnType<typeof teachingJob>){
  if(!target.rings?.length)throw Error('缺少选定的闭环。')
  const levels:number[]=[],body:string[]=[]
  let head=''
  for(const ring of target.rings){
    const single:Target={...ring,part:'M01',span:0,holes:[]}
    const sub=ring.feature==='trace'?traceProgram(base,single,setup,job):
      rectangleProgram(base,single,setup,ring.feature)
    const start=sub.text.indexOf('(ROUGH LAYER '),end=sub.text.indexOf('\nM5\n',start)
    if(start<0||end<0)throw Error('缺少连续铣削工序起止标记。')
    if(!head)head=sub.text.slice(0,start).replace(/\(T7 DIA 8 - .+\)/,'(T7 DIA 8 - MULTIPLE CONTOURS)')
    body.push('(RING '+ring.id+' '+ring.feature.toUpperCase()+')',sub.text.slice(start,end))
    levels.push(...sub.levels)
  }
  const tail=['M5','G91 G28 Z0.','G49','G90']
  const drill=target.holes.length?millProgram(base,{...target,feature:'holes',size:0,rings:undefined},setup,job):null
  if(drill){
    const start=drill.text.indexOf('(T4 DIA')
    if(start<0)throw Error('缺少连续钻孔工序。')
    tail.push(drill.text.slice(start))
  }else tail.push('M30','%')
  return {text:head+[...body,...tail].join('\n'),levels,drills:drill?.drills??[]}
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
  const {text:metric,levels,drills}=kind==='faceShaft'?faceAndTurn(base,target)
    :kind==='multi'?multiple(base,target,setup,job)
    :kind==='facing'?{...facing(base,target),drills:[]}
    :kind==='trace'?traceProgram(base,target,setup,job)
    :rectangle
    ?{...rectangleProgram(base,target,setup,kind),drills:[]}
    :part==='M01'?millProgram(base,target,setup,job):{...shaft(base,target),drills:[]}
  const {text,unit,conversion,precision}=emitUnits(metric,setup)
  if(new TextEncoder().encode(text).length>65536)throw Error('程序超过 64 KiB 回读限制，请减少工序或加工层数。')
  const blocks=text.split('\n')
  const start=blocks.indexOf(part==='M01'?'T7 M6':'T0101;')
  const finish=blocks.indexOf(part==='M01'?'T2 M6':'T0202;')
  if(((kind==='slot'||kind==='shaft'||kind==='facing'||kind==='faceShaft')&&(start<0||finish<=start))||
    ((rectangle||kind==='trace'||kind==='multi')&&start<0)||!text.includes('M30'))throw Error('缺少教学工序分界。')
  const drilling=blocks.indexOf('T4 M6')
  let hole='',stage=''
  let edgeIndex=0
  let ring:NonNullable<Target['rings']>[number]|undefined
  const shaftAt=blocks.indexOf('(SHAFT AFTER FACING);')
  const shaftFinish=shaftAt>=0?blocks.indexOf('T0202;',shaftAt):-1
  if(kind==='faceShaft'&&(shaftAt<finish||shaftFinish<=shaftAt))throw Error('外圆换刀分界无效。')
  const firstOperation={faceShaft:'T1 端面粗车',multi:'T7 多轮廓',facing:'T1 端面粗车',trace:'T7 自由轮廓',face:'T7 平面栅格铣',contour:'T7 矩形轮廓',pocket:'T7 矩形型腔',
    slot:'T7 轴向分层粗铣',shaft:'T1 外圆粗车',holes:'准备'}[kind]
  const sourceMap=blocks.map((block,i)=>{
    let operation='准备'
    const region=/^\(RING (C\d+) /.exec(block)
    if(region){
      ring=target.rings?.find(r=>r.id===region[1])
      stage=''
      if(!ring)throw Error('无法定位多轮廓来源。')
    }
    if(rectangle||kind==='trace'||ring){
      const marker=/^\((ROUGH|FINISH) LAYER (\d+) Z-/.exec(block)
      if(marker)edgeIndex=0
      if(marker)stage=(marker[1]==='FINISH'?' 精铣':' 粗铣')+' · 第 '+String(marker[2])+' 层'
    }
    if(start>=0&&i>=start)operation=firstOperation+stage
    if(ring)operation=ring.id+' · T7 '+({trace:'沿线',face:'平面',pocket:'型腔',contour:'内轮廓'})[ring.feature]+stage
    if(finish>=0&&i>=finish)operation=part==='M01'?'T2 双侧精铣':kind==='facing'||kind==='faceShaft'?'T2 端面精车':'T2 外圆精车'
    if(shaftAt>=0&&i>=shaftAt)operation=i>=shaftFinish?'T2 外圆精车':'T1 外圆粗车'
    if((kind==='shaft'||kind==='faceShaft'&&i>shaftAt) && /^(N10 |G01 Z|N20 )/.test(block))operation='T1 粗车与 T2 精车共用轮廓'
    if(drilling>0&&i>=drilling-1){
      ring=undefined
      if(/^\(H\d+\)$/.test(block))hole=block.slice(1,-1)
      operation='T4 钻孔 '+hole
      if(block==='M9')hole=''
    }
    const trace=ring?.trace??target.trace
    const row={line:i+1,block,operation,ringId:ring?.id,dxfLine:undefined}
    if(trace&&/^G0[123] X/.test(block)){
      const edge=trace[edgeIndex++]
      if(!edge)throw Error('轮廓段缺少 DXF 来源。')
      return {...row,operation:operation+' · DXF L'+String(edge.line),dxfLine:edge.line}
    }
    return row
  })
  const outputDrills=drills.map(op=>{
    const at=blocks.indexOf('('+op.id+')')
    if(at<0)throw Error('无法定位钻孔输出段。')
    return {...op,blocks:blocks.slice(at+1,at+1+op.blocks.length)}
  })
  const {controlDigest,codeSystem,software,rule,model:controllerName}=profile(control)
  const {machineDigest,revision:machineRevision}=machineBinding(machine)
  const binding={controllerName,software,codeSystem,rule,controlDigest,machineDigest,machineRevision,
    increments:unit==='inch'?'IS-C · 0.00001 in':'0.001 mm',postVersion:'0.7.0-p6',
    references:['B-64602EN/01',part==='L01'?'B-64604EN-1/01':'B-64604EN-2/01','B-64610EN/01']}
  return {target,revision,model:model.name,binding,setup:structuredClone(setup),drills:outputDrills,machine:machine.id,control:control.id,
    stock:job.setup.stock,g54:job.setup.workOffsets.G54,
    post:'NC-Studio / '+part+' / 0.7.0-p6',precision,unit,conversion,
    text,levels,sourceMap}
}
export type Plan=ReturnType<typeof post>
