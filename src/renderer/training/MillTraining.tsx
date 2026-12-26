import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { gaugeLength, holderOf, stockOrigin, type Heightfield, type Vec3 } from '@core/index'
import { auditHoles } from '@core/training/holeAudit'
import { auditMagazine } from '@core/training/magazineAudit'
import { holeRecords, type MillExchange } from '@core/training/millCycles'
import { centreSlot, occupancy, plateOf, replacePlate, sectionAt, shiftZero, studyMill, surfacePoint, travelMessage, workToMachine, type MillJob } from '@core/training/millStudy'
import { pointAlong } from '../playback'
import type { TrainingProps } from './types'
import './mill.css'

const xyz = ['X','Y','Z'] as const
const phase: Record<MillExchange['phase'],string> = {release:'松刀',transfer:'传递',lock:'锁紧'}
const fmt = (n:number) => Number(n.toFixed(3)).toString()
const coord = (p:Vec3) => p.map((v,i)=>(xyz[i]??'')+fmt(v)).join('  ')
const mm = (n:number) => Math.round(n*1000)/1000
const limit = (value:number, min:number, max:number) => Math.min(max,Math.max(min,value))
const asValue = (form:FormData, key:string) => {
  const v = form.get(key)
  return typeof v === 'string' && v.trim() ? Number(v) : NaN
}

/** The document owns setup, playback and interlocks. This pane holds only
 * temporary instrument selections and a per-document operation log. */
export function MillTraining(p:TrainingProps) {
  const {stock,tools,workOffsets} = p.setup
  const job = useMemo<MillJob|null>(()=> stock?.shape==='block' ? {machine:p.machine,stock,tools,workOffsets} : null,
    [p.machine,stock,tools,workOffsets])
  if(!job)return <p className="muted">请选择方块毛坯以使用三轴实训。</p>
  return <MillPane key={p.machine.id} {...p} job={job}/>
}

function MillPane(p:TrainingProps & { job:MillJob }) {
  const {job,setup,moves,index,playing,machine,power,homed,doorOpen,estop,clamped,setBlock} = p
  const {stock,tools,workOffsets}=job
  const [log,setLog]=useState<string[]>([])
  const [notice,setNotice]=useState('')
  const [zero,setZero]=useState('G54')
  const [wheel,setWheel]=useState(1)
  const [register,setRegister]=useState(tools?.tools[0]?.number ?? 1)
  const [test,setTest]=useState<'normal'|'short'|'jaw'>('normal')
  const plate = plateOf(job)
  const origin=stockOrigin(stock,p.stockZero)
  const m=moves[index]
  const assembly=occupancy(m,tools)
  const spindle=p.manualTool ?? assembly.spindle
  const tool=tools?.tools.find(t=>t.number===spindle)
  const holder=tool ? holderOf(tool,tools,false) : undefined
  const gauge=tool ? gaugeLength(tool,holder) : 0
  const offset=workOffsets[zero] ?? {}
  const entry=setup.toolOffsets[register] ?? {}
  const active = p.manualTip ?? (m ? pointAlong(m,p.fraction) : null)
  const tip:Vec3=active ?? [0,0,origin[2]+10]
  const machineTip=workToMachine(tip,workOffsets,0)
  const absolute=workToMachine(tip,workOffsets,gauge)
  const local:Vec3=[machineTip[0]-(offset.X??0),machineTip[1]-(offset.Y??0),machineTip[2]-(offset.Z??0)]
  const holes=useMemo(()=>{
    const audit = new Map(auditHoles(moves).map(row=>[row.move,row]))
    return holeRecords(moves).map(h=>({...h,audit:audit.get(h.move)}))
  },[moves])
  const result=useMemo(()=>studyMill(job,moves),[job,moves])
  const preferred = useMemo(()=>test==='normal' ? result : studyMill(job,moves,test==='short'?{short:3}:{jawRise:10}),
    [job,moves,result,test])
  const diagram=preferred.h
  const first=preferred.hits[0]
  const transfer=useMemo(()=>moves.flatMap((move,i)=>move.millExchange ? [{i,move,change:move.millExchange}] : []),[moves])
  const ownershipIssue=useMemo(()=>auditMagazine(
    transfer.map(({i,move,change})=>({index:i,...change,...occupancy(move,tools),duration:move.durationS})),
    tools?.tools.map(t=>t.number) ?? []
  ),[transfer,tools])
  const missing=p.stoppedBy?.code==='tool-radius-unknown' ? 'L'+String(p.stoppedBy.line+1)+' 换刀中止，T'+String(p.stoppedBy.params?.tool ?? '?')+' 刀位为空或超出刀库。' : ''
  const blocked=machine.id==='nc-m01' ? missing || ownershipIssue?.reason || result.travel || (result.incomplete ? '检测不完整，请核对刀库和路径长度。' : '') : ''
  useEffect(()=>{
    setBlock(blocked)
    return ()=>setBlock('')
  },[setBlock,blocked])
  function record(value:string) {
    setNotice('')
    setLog(previous=>[new Date().toLocaleTimeString('zh-CN')+' '+value,...previous].slice(0,60))
  }
  function update(op:()=>void) {
    try { op() } catch (error) { setNotice(error instanceof Error ? error.message : '输入无效。') }
  }
  function jog(i:number,dir:number) {
    if(playing || !power || !homed || estop || doorOpen){setNotice('请先上电、回参考点、关门并暂停再使用手轮。');return}
    const point:[number,number,number]=[...tip]
    point[i]=(point[i]??0)+wheel*dir
    const error=travelMessage(machine,workToMachine(point,workOffsets,gauge))
    if(error){setNotice(error);return}
    p.setManualTip(point)
    setNotice('手轮定位，仅移动刀尖，不执行去料。')
  }
  function touch() {
    const at=surfacePoint(result.h,tip[0],tip[1])
    if(!at){setNotice('刀尖投影在板料之外。');return}
    record('完工表面测高 '+coord(at)+'，刀尖至表面 ΔZ '+fmt(tip[2]-at[2])+' mm')
  }
  return <section className="mill-training">
    <header><b>三轴 · 铣削实训</b><span>{clamped?'已夹紧':'已松夹'}</span></header>
    {machine.id==='nc-m01' && <small>教学配置 · 刀库与机械手为换刀阶段示意，传递位置不参与切削和干涉判定。</small>}
    <div className="mill-readout">
      <span>机床</span><code>{coord(absolute)}</code>
      <span>{zero}</span><code>{coord(local)}</code>
      <span>主轴</span><code>{spindle?'T'+String(spindle):'空'} H{m?.millOffset?.h??'—'} D{m?.millOffset?.d??'—'}</code>
    </div>
    <small>机床 Z 以主轴量规线为准，{zero} 显示刀尖。H 选刀长寄存器，D 选半径补偿。{active?'':'当前为手轮预置点。'}{p.manualTip?'手动定位。':''}</small>
    {(blocked||notice)&&<p className="mill-alert" role="status">{blocked||notice}</p>}
    {log.length>0&&<details><summary>操作记录 · {log.length}</summary>{log.map((s,i)=><p key={i}>{s}</p>)}</details>}
    <details>
      <summary>装夹与毛坯</summary>
      <small>单位 mm。请先松夹再更换毛坯。只改变板厚时，钳座和 G54 保持固定，重夹前请检查顶面。</small>
      <form key={JSON.stringify(plate)} onSubmit={e=>{
        e.preventDefault()
        const form=new FormData(e.currentTarget)
        update(()=>{
          if(clamped||playing) throw Error('请暂停并松夹后再更换板料。')
          const next={...plate}
          for(const key of Object.keys(plate) as (keyof typeof plate)[]) next[key]=asValue(form,key)
          const stock=replacePlate(job,next)
          p.apply({...setup,stock})
          record('更换毛坯 '+fmt(next.width)+' × '+fmt(next.length)+' × '+fmt(next.thick)+'，中心 X'+fmt(next.x)+' Y'+fmt(next.y)+'，顶面机床 Z'+fmt(next.seat+next.thick))
        })
      }}>
        <div className="mill-grid">{(['width','length','thick','x','y','seat'] as const).map((k,i)=>
          <label key={k}>{['板宽 X','板长 Y','板厚 Z','中心 X','中心 Y','钳座 Z'][i]}
            <input required disabled={clamped||playing} name={k} type="number" step="any" defaultValue={mm(plate[k])}/>
          </label>)}</div>
        <button type="submit" disabled={clamped||playing}>应用毛坯</button>
      </form>
      <div>顶面机床 Z {fmt(plate.seat+plate.thick)} G54 Z {fmt(workOffsets.G54?.Z??0)}</div>
    </details>
    <details>
      <summary>坐标、手轮与刀补</summary>
      <label>工件坐标
        <select value={zero} onChange={e=>setZero(e.target.value)}>{['G54','G55','G56','G57','G58','G59'].map(key=><option key={key}>{key}</option>)}</select>
      </label>
      <form key={zero+JSON.stringify(offset)} onSubmit={e=>{
        e.preventDefault()
        const data=new FormData(e.currentTarget)
        update(()=>{
          const point:Vec3=[asValue(data,'X'),asValue(data,'Y'),asValue(data,'Z')]
          p.apply({...setup,...shiftZero(job,zero,point)})
          p.setManualTip(null)
          record('设置 '+zero+' '+coord(point)+'，板料机床位置保持不变')
        })
      }}>
        <div className="mill-grid">{xyz.map(k=><label key={k}>{zero} {k}
          <input name={k} required type="number" step="any" defaultValue={offset[k]??0}/>
        </label>)}</div>
        <button disabled={playing} type="submit">应用坐标</button>
      </form>
      <small>选择坐标用于读数和修改零点，自动运行由 NC 代码选用坐标系。</small>
      <label>手轮步距
        <select value={wheel} onChange={e=>setWheel(Number(e.target.value))}>{[.01,.1,1,10,100].map(v=><option value={v} key={v}>{v} mm</option>)}</select>
      </label>
      <div className="mill-wheel">{xyz.map((k,i)=><div key={k}><button onClick={()=>jog(i,-1)}>{k}−</button><button onClick={()=>jog(i,1)}>{k}+</button></div>)}</div>
      <div className="mill-row"><button onClick={touch}>测量完工表面</button><button onClick={()=>{p.setManualTip(null);setNotice('')}}>退出手轮</button></div>
      <label>补偿寄存器 <select value={register} onChange={e=>setRegister(Number(e.target.value))}>{tools?.tools.map(t=><option key={t.number} value={t.number}>H{t.number} / D{t.number}</option>)}</select></label>
      <form key={String(register)+JSON.stringify(entry)} onSubmit={e=>{
        e.preventDefault()
        const form=new FormData(e.currentTarget)
        update(()=>{
          const length=asValue(form,'H'), radius=asValue(form,'D')
          if(!Number.isFinite(length)||!Number.isFinite(radius)||length<0||radius<0)throw Error('H、D 必须是非负数。')
          const next={...entry,length,radius}
          p.apply({...setup,toolOffsets:{...setup.toolOffsets,[register]:next}},true)
          record('刀补 H'+String(register)+' 长度 '+fmt(length)+'，D'+String(register)+' 半径 '+fmt(radius))
        })
      }}>
        <div className="mill-grid two">
          <label>刀长 H<input name="H" type="number" min="0" step="any" defaultValue={entry.length??0} required/></label>
          <label>半径 D<input name="D" type="number" min="0" step="any" defaultValue={entry.radius??0} required/></label>
        </div>
        <button disabled={playing} type="submit">应用刀补</button>
      </form>
    </details>
    <details>
      <summary>刀库与换刀</summary>
      <small>松刀、传递和锁紧时，跟踪每把刀具在主轴、机械手或刀库中的位置。缺刀时请检查刀位分配。</small>
      {ownershipIssue ? <button className="mill-alert" onClick={()=>p.seekMove(ownershipIssue.index)}>第 {ownershipIssue.index+1} 段 · {ownershipIssue.reason}</button> :
        transfer.length>0 && <small className="mill-audit">换刀记录 · {transfer.length/3} 次 · 阶段顺序和刀位占用一致</small>}
      <p>{tool?'T'+String(spindle)+' · 刃径 Ø'+fmt(tool.diameter)+' · 伸出 '+fmt(tool.length)+' mm · '+(holder?.id??'无刀柄'):'主轴空位'}{assembly.hand?' · 机械手 T'+String(assembly.hand):''}</p>
      <div className="mill-slots">{Array.from({length:Math.min(100,machine.turret?.positions??12)},(_,i)=>{
        const n=i+1
        return <span key={n} className={n===spindle?'on':''}>T{n} {n===spindle?'主轴':n===assembly.hand?'机械手':assembly.occupied.includes(n)?'在库':'空'}</span>
      })}</div>
      {transfer.length>0?<div className="mill-events">{transfer.map(({i,move,change})=>
        <button key={i} className={index===i?'on':''} onClick={()=>p.seekMove(i)}>
          L{move.line+1} T{change.from||'—'} → T{change.to} {phase[change.phase]}
        </button>)}</div>:<small>分阶段换刀仅用于 NC-M01 教学机型。</small>}
    </details>
    <details>
      <summary>孔循环轨迹 · {holes.length}</summary>
      <small>G98 退至初始平面，G99 退至 R 平面。在本教学模型中，G83 每次啄钻之间都退至 R 平面。G84 只显示进给和反向退回动作。主轴同步、螺距和螺纹质量均未验证。</small>
      {!holes.length && <p>该程序未执行 G81、G83 或 G84。</p>}
      {holes.map(h=><div key={h.move} className="mill-hole">
        <b>L{h.line+1} · {h.cycle.code} · X{fmt(h.x)} Y{fmt(h.y)}</b>
        <div>R{fmt(h.cycle.r)} → Z{fmt(h.cycle.depth)} · {h.cycle.plane} 退至 {fmt(h.cycle.returnZ)}</div>
        {h.audit && (h.audit.issue ? <button className="mill-alert" onClick={()=>p.seekMove(h.move)}>{h.audit.issue}</button> :
          <small className="hole-audit">轨迹核对 · 进给 {h.audit.pecks} 次 · 实际终点 Z{fmt(h.audit.endZ)}</small>)}
        <div className="mill-row">{h.feeds.map(({index:i,z},k)=><button key={i} className={index===i?'on':''} onClick={()=>p.seekMove(i)}>{k+1} · Z{fmt(z)}</button>)}</div>
      </div>)}
    </details>
    <details>
      <summary>去料与干涉 · {preferred.hits.length}</summary>
      <div>当前段 {preferred.kinds[index]??'等待运行'}</div>
      <label>对照模型
        <select value={test} onChange={e=>{p.pause();setTest(e.target.value as typeof test)}}>
          <option value="normal">当前装夹</option><option value="short">刀具伸出缩为 3 mm</option><option value="jaw">钳口加高 10 mm</option>
        </select>
      </label>
      <small>对照仅更改检测包络，保持原刀尖轨迹。每 0.5 mm 采样，检查刃部、刀柄、现存工件、钳口、钳座和台面。</small>
      {preferred.incomplete&&<p className="mill-alert">路径过长或缺少刀具，干涉检查不完整。</p>}
      {first?<button className="mill-alert first-contact" onClick={()=>p.seekMove(first.index)}>
        首碰 L{first.line+1} · T{first.tool} {first.part} / {first.target}<br/>刀尖 {coord(first.point)}
      </button> : !preferred.incomplete && moves.length>0 && <p>已建模区域内未检出干涉。</p>}
      <div className="mill-events">{preferred.hits.slice(1,21).map(hit=><button key={hit.index} onClick={()=>p.seekMove(hit.index)}>L{hit.line+1} {hit.part} / {hit.target}</button>)}</div>
    </details>
    <details>
      <summary>俯视、剖切与测量</summary>
      <MillMeasure key={JSON.stringify([stock,setup.toolOffsets,plate])} h={diagram} slot={machine.id==='nc-m01'}/>
    </details>
    <small>高度网格只测量顶面高度，无法验证倒扣、斜面精度、通孔以及真实加工安全。</small>
  </section>
}

/** Topography of the simulated finished workpiece in the drawing frame. */
function MillMeasure({h,slot}:{h:Heightfield;slot:boolean}){
  const [y,setY]=useState(()=>limit(0,h.y0,h.y0+(h.ny-1)*h.cell))
  const [picks,setPicks]=useState<Vec3[]>([])
  const [version,setVersion]=useState(h)
  if(version!==h){setVersion(h);setPicks([])}
  const row=sectionAt(h,y), span=centreSlot(h,y)
  const ymin=h.y0,ymax=h.y0+(h.ny-1)*h.cell
  const zspan=Math.max(.01,h.top-h.bottom)
  const wy=(z:number)=>8+(h.top-z)/zspan*90
  const topMap=useMemo(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=h.nx;canvas.height=h.ny
    const c=canvas.getContext('2d')
    if(!c)return ''
    const bitmap=c.createImageData(h.nx,h.ny)
    for(let j=0;j<h.ny;j++)for(let i=0;i<h.nx;i++){
      const depth=(h.top-(h.heights[j*h.nx+i]??h.top))/zspan
      const intensity=depth===0?0:.25+.75*depth
      const offset=((h.ny-1-j)*h.nx+i)*4
      bitmap.data.set([196-184*intensity,225-153*intensity,236-119*intensity,255],offset)
    }
    c.putImageData(bitmap,0,0)
    return canvas.toDataURL()
  },[h,zspan])
  function pick(e:MouseEvent<SVGSVGElement>,top:boolean) {
    const rect=e.currentTarget.getBoundingClientRect()
    const i=limit(Math.round((e.clientX-rect.left)/rect.width*(h.nx-1)),0,h.nx-1)
    const yy=top?ymax-limit((e.clientY-rect.top)/rect.height,0,1)*(ymax-ymin):y
    const point=surfacePoint(h,h.x0+i*h.cell,yy)
    if(!point)return
    setY(point[1])
    setPicks(prev=>prev.length<2?[...prev,point]:[point])
  }
  const [a,b]=picks
  const d=a&&b ? [b[0]-a[0],b[1]-a[1],b[2]-a[2]] as const : null
  return <div className="mill-measure">
    <small>完工俯视 · G54，点击两点测距，第三点重新开始。分辨率 {fmt(h.cell)} mm。</small>
    <svg aria-label="完工俯视图" viewBox={[0,0,h.nx,h.ny].join(' ')} preserveAspectRatio="none" onClick={e=>pick(e,true)}>
      <image width={h.nx} height={h.ny} href={topMap}/>
      <line x1={0} x2={h.nx} y1={(ymax-y)/h.cell} y2={(ymax-y)/h.cell} stroke="#e76a23" strokeWidth="1.5"/>
      {picks.map((p,i)=><circle key={i} cx={(p[0]-h.x0)/h.cell} cy={(ymax-p[1])/h.cell} r="3" fill="#c73037"/>)}
    </svg>
    <label>剖切 Y {fmt(y)}<input type="range" min={ymin} max={ymax} step={h.cell} value={y} onChange={e=>setY(Number(e.target.value))}/></label>
    <svg aria-label="X Z 截面" viewBox={[0,0,h.nx-1,106].join(' ')} preserveAspectRatio="none" onClick={e=>pick(e,false)}>
      <polygon fill="#337f9d" points={'0,98 '+row.map((v,i)=>[i,wy(v[2])].join(',')).join(' ')+' '+String(h.nx-1)+',98'}/>
      <polyline fill="none" stroke="#e88334" strokeWidth={1.5} points={row.map((v,i)=>[i,wy(v[2])].join(',')).join(' ')}/>
    </svg>
    {slot&&(span?<div className="mill-slot">槽宽 {fmt(span.width)} · 深 {fmt(span.depth)} mm<br/>左缘 {fmt(span.left)} · 右缘 {fmt(span.right)}<br/>Δ宽 {fmt(span.width-24)} · Δ深 {fmt(span.depth-5)}</div>:<p>当前截面未识别到完整的中心通槽。</p>)}
    {picks.map((point,i)=><div key={i}>{i?'B':'A'} {coord(point)}</div>)}
    {d&&<div>两点距离 {fmt(Math.hypot(...d))} mm<br/>ΔX {fmt(d[0])} ΔY {fmt(d[1])} ΔZ {fmt(d[2])}</div>}
  </div>
}

/** The tool rack is fixed relative to machine space. Occupancy is derived
 * from a timed move, never incremented by a frame callback. */
export function MillExtras({ machine, moves,index,setup,clamped,manualTool,manualTip,fraction }:TrainingProps) {
  if(machine.id!=='nc-m01')return null
  const state=occupancy(moves[index],setup.tools)
  const location=setup.workOffsets.G54
  const x=-(location?.X??0)-115,y=-(location?.Y??0)+65,z=-(location?.Z??0)-250
  const hand=setup.tools?.tools.find(t=>t.number===state.hand)
  const phase=Math.max(0,Math.min(1,fraction))
  const lift=12*Math.sin(Math.PI*phase)
  return <group>
    {manualTip&&!state.spindle && <mesh position={manualTip}><sphereGeometry args={[3,20,16]}/><meshBasicMaterial color="#f9b242"/></mesh>}
    {hand && <group position={[(x+((state.hand-1)%2-.5)*26)*(1-phase), (y+(Math.floor((state.hand-1)/2)-2.5)*22)*(1-phase), z+lift+phase*38]}>
      <mesh><boxGeometry args={[25,9,8]}/><meshStandardMaterial color="#318096"/></mesh>
      <mesh position={[0,0,-6]} rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[8,6,10,24]}/><meshStandardMaterial color="#99b3c6"/></mesh>
      <mesh position={[0,0,-17]} rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[hand.diameter/2,hand.diameter/2,14,24]}/><meshStandardMaterial color="#ffba57"/></mesh>
    </group>}
    <group position={[x,y,z]}>
      <mesh position={[0,0,4]}><boxGeometry args={[55,140,9]}/><meshStandardMaterial color="#34566b" metalness={.42}/></mesh>
      {Array.from({length:12},(_,i)=>{
        const n=i+1
        const tool=setup.tools?.tools.find(t=>t.number===n)
        const occupied=state.occupied.includes(n)&&n!==manualTool
        return <group key={n} position={[(i%2-.5)*26,(Math.floor(i/2)-2.5)*22,0]}>
          <mesh rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[9,9,3,24]}/><meshStandardMaterial color="#131c22"/></mesh>
          {tool&&occupied&&<group>
            <mesh position={[0,0,-5]} rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[8,6,10,24]}/><meshStandardMaterial color="#9aadb9" metalness={.6}/></mesh>
            <mesh position={[0,0,-16]} rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[Math.min(tool.diameter/2,5),Math.min(tool.diameter/2,5),14,20]}/><meshStandardMaterial color="#f1b755" metalness={.42}/></mesh>
          </group>}
        </group>
      })}
      <mesh position={[0,0,12]}><boxGeometry args={[42,5,4]}/><meshStandardMaterial color={clamped?'#21a87a':'#e88e19'}/></mesh>
    </group>
  </group>
}
