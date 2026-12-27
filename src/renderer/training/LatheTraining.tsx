import { useEffect, useMemo, useState } from 'react'
import { chuckGeometry, stockOrigin, stockSize, type Stock, type ToolOffset, type Vec3 } from '@core/index'
import {
  TEACHING_LATHE, changeProblem, checkLathe, groove, latheHome, latheProfile, manualProblem, parseMdi,
  radial, roundMm, sampleDiameter, setByTrial, shoulder, shownX, stockProblem, threadRows, toolProblem,
  trialCut, type LatheMode
} from '@core/training/lathe'
import type { TrainingProps } from './types'
import { pointAlong } from '../playback'
import './lathe.css'

const fixed = (v: number) => v.toFixed(3)
const nameOf = (slot: number) => 'T' + String(slot).padStart(2,'0')
const inputNumber = (n: number) => Number.isFinite(n) ? n : ''
type MountedProps = TrainingProps & { stock: Stock }

function Num({ label, value, onChange, step=0.1 }: { label: string; value: number; onChange: (v:number)=>void; step?:number }) {
  return <label><span>{label}</span><input aria-label={label} type="number" step={step} value={inputNumber(value)} onChange={e=>onChange(e.currentTarget.valueAsNumber)} /></label>
}

function LatheStock({ stock, setup, stockZero, machine, playing, apply, setManualTip }: MountedProps) {
  const size = stockSize(stock)
  const c = chuckGeometry(stock, stockZero, machine.chuck)
  const [values,setValues] = useState({ diameter:size.diameter, stick:size.length - (stock.grip ?? c.grip), grip:stock.grip ?? c.grip })
  const {diameter,stick,grip}=values
  const issue=stockProblem(machine,diameter,stick,grip)
  const changed=diameter!==size.diameter || grip!==stock.grip || roundMm(stick+grip)!==size.length
  const mount=()=>{
    if (issue || playing || !changed) return
    apply({...setup,stock:{...stock,diameter,length:roundMm(stick+grip),grip}})
    setManualTip(null)
  }
  return <details data-lathe="stock" open>
    <summary>装夹 · Ø{size.diameter} × {size.length} mm</summary>
    <div className="lt-pad">
      <div className="lt-grid">
        <Num label="棒料直径" value={diameter} onChange={v=>setValues({...values,diameter:v})} />
        <Num label="伸出长度" value={stick} onChange={v=>setValues({...values,stick:v})} />
        <Num label="夹持长度" value={grip} onChange={v=>setValues({...values,grip:v})} />
      </div>
      <p>卡爪区间 Z {roundMm(c.face)} ～ {roundMm(c.face+c.grip)} mm</p>
      <p>轴向夹持 5 ～ {machine.chuck?.jawLength ?? 25} mm，换刀检查按 12 mm 刀座扫掠包络。</p>
      {issue && <p role="alert">{issue}</p>}
      <button className="btn tiny" disabled={playing || !changed || !!issue} onClick={mount}>应用装夹参数</button>
    </div>
  </details>
}

function LatheManual(p:MountedProps) {
  const {machine,setup,stock,stockZero,index,moves,fraction,manualTip,playing,setManualTip,apply}=p
  const [mode,setMode]=useState<LatheMode>('diameter')
  const [slot,setSlot]=useState(1)
  const [step,setStep]=useState(0.1)
  const [axis,setAxis]=useState<'X'|'Z'>('X')
  const [mdi,setMdi]=useState('G00 X60 Z10')
  const [notice,setNotice]=useState('')
  const [chip,setChip]=useState(0.5)
  const [trial,setTrial]=useState<{slot:number; axis:'x'|'z'; reading:number; indicated:number}|null>(null)
  const move=moves[index]
  const active=p.manualTool || move?.state.tool || 1
  const tool=setup.tools?.tools.find(t=>t.number===active)
  const slotKey=String(tool?.offset ?? active)
  const table=setup.toolOffsets[slotKey] ?? {}
  const ref=latheHome(machine,setup.workOffsets)
  const home:Vec3=[ref[0]-(table.x??0)/2,0,ref[2]-(table.z??0)]
  const at=manualTip ?? (move ? pointAlong(move,fraction) : home)
  const ready = p.power && p.homed && !p.estop && !p.doorOpen && p.clamped && !playing
  const targetIssue=toolProblem(setup,slot)
  const currentIssue=toolProblem(setup,active)
  const select=()=>{
    const issue=targetIssue || changeProblem(stock,stockZero,machine,at)
    if(issue || !ready){setNotice(issue || '联锁未就绪。');return}
    p.setManualTool?.(slot)
    setManualTip(at)
    setTrial(null)
    setNotice('已选 '+nameOf(slot)+'，请核对本刀刀补。')
  }
  function input(to:Vec3,rapid=true) {
    if (!ready) return
    const issue=manualProblem(machine,setup,stockZero,at,to,active,rapid)
    if(issue){ setNotice(issue); return }
    setManualTip(to)
    setTrial(null)
    setNotice(rapid ? '虚拟定位已完成。' : '进给定位已完成，仅预演刀尖位置。')
  }
  function jog(which:'X'|'Z',sign:number) {
    const delta=sign*step
    input([roundMm(at[0]+(which==='X'? radial(delta,mode):0)),0,roundMm(at[2]+(which==='Z'? delta:0))])
  }
  function runMdi() {
    const action=parseMdi(mdi,at,mode)
    if(!action){setNotice('仅支持单段 G00、G01 和 X/Z/U/V，G01 须给出正 F。');return}
    input(action.to,action.rapid)
  }
  function touch(which:'x'|'z') {
    if (!ready || currentIssue) return
    if(tool?.type!=='turning-insert' || tool.side==='internal') { setNotice('试切件需要外圆车刀。');return }
    try {
      const data=trialCut(stock,stockZero,which,chip,table)
      const issue=manualProblem(machine,setup,stockZero,at,data.tip,active,false)
      if (issue) { setNotice(issue);return }
      setManualTip(data.tip)
      setTrial({axis:which,reading:data.reading,indicated:data.indicated,slot:active})
      setNotice('虚拟试切完成。读数来自独立试切件，工程毛坯保持不变。')
    } catch(e) {setNotice(e instanceof Error ? e.message : '试切参数无效。')}
  }
  function update(entry:ToolOffset) {
    if (!ready || Object.values(entry).some(n=>!Number.isFinite(n))) return
    const problem=toolProblem(setup,active,entry)
    if(problem){setNotice(problem);return}
    apply({...setup,toolOffsets:{...setup.toolOffsets,[slotKey]:entry}},true)
    setTrial(null)
    setNotice(nameOf(active)+' 刀补已回填。保存工程可保留本次改动。')
  }
  const factor=trial?.axis==='x' && mode==='radius' ? 2 : 1
  return <details data-lathe="touch">
    <summary>手动对刀 · {nameOf(active)}</summary>
    <div className="lt-pad">
      {!ready && <p>请确认上电、回零、门闭、已夹紧且自动运行停止。</p>}
      <div className="lt-row">
        <label>目标刀位<select aria-label="目标刀位" value={slot} onChange={e=>setSlot(Number(e.currentTarget.value))}>
          {Array.from({length:machine.turret?.positions ?? 8},(_,k)=><option key={k} value={k+1}>{nameOf(k+1)}</option>)}
        </select></label>
        <button className="btn tiny" disabled={!ready} onClick={select}>执行换刀</button>
        <button className="btn tiny" disabled={!ready} onClick={()=>input(home)}>退至参考点</button>
      </div>
      {targetIssue && <p role="alert">{targetIssue}</p>}
      <div className="lt-row">
        <label>手动 X 方式<select aria-label="手动 X 方式" value={mode} onChange={e=>setMode(e.currentTarget.value as LatheMode)}>
          <option value="diameter">直径</option><option value="radius">半径</option>
        </select></label>
        <label>步距 / mm<select aria-label="步距" value={step} onChange={e=>setStep(Number(e.currentTarget.value))}>
          {[0.001,0.01,0.1,1,2,5].map(n=><option key={n}>{n}</option>)}
        </select></label>
      </div>
      <output className="lt-dro">X{mode==='diameter'?'Ø':'R'} {fixed(shownX(at[0],mode))} Z {fixed(at[2])}<br/>径向 {fixed(at[0])} mm</output>
      <p>手动 X 模式仅改变点动、手轮和 MDI。程序与刀补表始终以直径表示 X。</p>
      <div className="lt-row">
        {(['X','Z'] as const).map(a=>([-1,1] as const).map(d=><button key={a+String(d)} className="btn tiny" disabled={!ready} onClick={()=>jog(a,d)}>点动 {a}{d<0?'−':'+'}</button>))}
      </div>
      <div className="lt-row">
        <select aria-label="手轮轴" value={axis} onChange={e=>setAxis(e.currentTarget.value as 'X'|'Z')}><option>X</option><option>Z</option></select>
        <button className="btn tiny" disabled={!ready} onClick={()=>jog(axis,-1)}>手轮 −1 格</button>
        <button className="btn tiny" disabled={!ready} onClick={()=>jog(axis,1)}>手轮 +1 格</button>
      </div>
      <div className="lt-row">
        <input aria-label="MDI 单段" value={mdi} onChange={e=>setMdi(e.currentTarget.value)} />
        <button className="btn tiny" disabled={!ready} onClick={runMdi}>MDI 定位</button>
      </div>
      <p>MDI 支持 G00 / G01 单段虚拟定位。U 为 X 增量，V 为 Z 增量。该操作不去料。</p>
      <div className="lt-row">
        <Num label="试切量" value={chip} onChange={setChip}/>
        <button className="btn tiny" disabled={!ready || !!currentIssue} onClick={()=>touch('x')}>外圆试切</button>
        <button className="btn tiny" disabled={!ready || !!currentIssue} onClick={()=>touch('z')}>端面试切</button>
      </div>
      {trial && active===trial.slot && <>
        <p>试切指示值 {fixed(trial.indicated/factor)} mm。几何补偿增加指示值与实测值之差，磨损独立保留。</p>
        <div className="lt-row">
          <Num label={trial.axis==='x' ? (mode==='diameter'?'实测直径':'实测半径'):'端面实测 Z'} value={trial.reading/factor} step={0.001} onChange={v=>setTrial({...trial,reading:v*factor})} />
          <button className="btn tiny" disabled={!ready || !Number.isFinite(trial.reading) || (trial.axis==='x' && trial.reading<=0)}
            onClick={()=>update(setByTrial(table,trial.axis,trial.indicated/factor,trial.reading/factor,mode))}>回填几何</button>
        </div>
      </>}
      <OffsetFields key={slotKey+'-'+JSON.stringify(table)} slot={slotKey} entry={table} onApply={update} ready={ready}/>
      {!!notice && <p role="status">{notice}</p>}
    </div>
  </details>
}

function OffsetFields({slot,entry,onApply,ready}:{slot:string;entry:ToolOffset;onApply:(v:ToolOffset)=>void;ready:boolean}) {
  const [draft,setDraft]=useState(entry)
  return <>
    <strong>刀补 {slot} · mm</strong>
    <div className="lt-grid">
      {([['x','几何 X'],['z','几何 Z'],['tip','刀尖方向'],['xWear','磨损 X'],['zWear','磨损 Z'],['nose','刀尖 R']] as const)
        .map(([key,label])=><Num key={key} label={label} value={draft[key]??0} step={key==='tip'?1:0.001} onChange={v=>setDraft({...draft,[key]:v})}/>)}
    </div>
    <button className="btn tiny" disabled={!ready || Object.values(draft).some(n=>!Number.isFinite(n))} onClick={()=>onApply(draft)}>应用本刀刀补</button>
  </>
}

const defaultProbe={small:10,large:40,step:25,groove:23.5,d1:30,d2:40,length:25,width:3,tolerance:0.05}
type Probe=typeof defaultProbe
const probeNames=[['small','小径'],['large','大径'],['step','肩面'],['groove','槽底']] as const

function Inspection({stock,stockZero,moves,index,setup,apply,playing}:MountedProps) {
  const [marks,setMarks]=useState<Probe>(stock.latheProbe ?? defaultProbe)
  const [pick,setPick]=useState<typeof probeNames[number][0]>('small')
  const [record,setRecord]=useState('')
  const p=useMemo(()=>playing? null : latheProfile(stock,stockZero,moves,index),[stock,stockZero,moves,index,playing])
  if (!p) return <p className="lt-pad">暂停后可在当前剖面取点。</p>
  const size=stockSize(stock)
  const x=(n:number)=>10+260*(1-n/size.length)
  const y=(r:number)=>82-66*r/p.radius
  const curve=Array.from(p.radii,(r,i)=>String(x(i*p.cell))+','+String(y(r))).join(' ')
  const selected=marks[pick]
  const slot=groove(p,marks.groove)
  const step=shoulder(p,marks.step)
  const first=sampleDiameter(p,marks.small)
  const second=sampleDiameter(p,marks.large)
  const rows=[
    {label:'小径',value:first?.value,target:marks.d1,z:first?.distance},
    {label:'大径',value:second?.value,target:marks.d2,z:second?.distance},
    {label:'台阶长',value:step,target:marks.length,z:step},
    {label:'槽宽',value:slot?.width,target:marks.width,z:slot?.start}
  ]
  const valid=Object.values(marks).every(Number.isFinite)&&marks.tolerance>=0&&probeNames.every(([k])=>marks[k]>=0&&marks[k]<=size.length)&&[marks.d1,marks.d2,marks.length,marks.width].every(v=>v>0)
  const update=(change:Partial<Probe>)=>{setMarks({...marks,...change});setRecord('')}
  return <div className="lt-pad">
    <p>右端面 Z {roundMm(p.face)} 为基准，向左取正距离。点选剖面或输入数值。下表使用当前回放位置，预设目标为 L01 和 3 mm 槽。</p>
    <svg className="lt-profile" aria-label="工件外圆半剖面" viewBox="0 0 280 103" onClick={e=>{
      const rect=e.currentTarget.getBoundingClientRect()
      const viewX=(e.clientX-rect.left)*280/rect.width
      update({[pick]:roundMm(Math.max(0,Math.min(1,(270-viewX)/260))*size.length)})
    }}>
      <polygon fill="#295b74" points={'10,82 270,82 '+curve}/>
      <polyline fill="none" stroke="#7bc4ef" strokeWidth="1.5" points={curve}/>
      {probeNames.map(([k])=>Number.isFinite(marks[k]) && <line key={k} x1={x(marks[k])} x2={x(marks[k])} y1={8} y2={85} stroke={k===pick?'#ffc44b':'#86a9b5'} strokeDasharray={k===pick?'':'2 3'}/>)}
      <text x="10" y="98" fill="#a6bac8" fontSize={11}>← 卡盘</text>
      <text x="270" y="98" textAnchor="end" fill="#a6bac8" fontSize={11}>右端面</text>
    </svg>
    <div className="lt-row">
      <select value={pick} aria-label="选点类型" onChange={e=>setPick(e.currentTarget.value as typeof pick)}>
        {probeNames.map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
      <Num label="距端面" value={selected} onChange={v=>update({[pick]:v})}/>
      <Num label="阈值 ±" value={marks.tolerance} step={0.01} onChange={v=>update({tolerance:v})}/>
    </div>
    <div className="lt-grid">
      {([['d1','目标小径'],['d2','目标大径'],['length','目标台阶长'],['width','目标槽宽']] as const).map(([k,label])=><Num key={k} label={label} value={marks[k]} onChange={v=>update({[k]:v})}/>)}
    </div>
    <table className="lt-values"><thead><tr><th>项目</th><th>取点 Z</th><th>实测</th><th>偏差</th></tr></thead>
      <tbody>{rows.map(row=>{
        const error=row.value===null || row.value===undefined ? null : roundMm(row.value-row.target)
        const fail=error!==null&&Math.abs(error)>marks.tolerance
        return <tr key={row.label} className={fail?'lt-out':''}><th>{row.label}</th><td>{row.z===null || row.z===undefined?'—':roundMm(p.face-row.z)}</td><td>{row.value??'—'}</td><td>{error===null?'未检出':(fail?'超 ':'')+String(error)}</td></tr>
      })}</tbody>
    </table>
    <p>外圆按剖面半径 × 2，肩面取邻近突变，槽宽按等深槽底两端间距。轴向采样距 {roundMm(p.cell)} mm，测值仅供教学。{slot && '槽边距基准 '+String(slot.start)+' ～ '+String(slot.end)+' mm。'}</p>
    <button className="btn tiny" disabled={!valid} onClick={()=>{apply({...setup,stock:{...stock,latheProbe:marks}});setRecord('测点与目标已写入当前设置，请保存工程。')}}>记录测点</button>
    {!valid && <p role="alert">请检查测点范围和目标值。</p>}
    {record && <p role="status">{record}</p>}
  </div>
}

function ThreadReport(p:MountedProps) {
  const front=stockOrigin(p.stock,p.stockZero)[2]
  const back=front-stockSize(p.stock).length
  const rows=useMemo(()=>threadRows(p.moves,p.lines,front,back),[p.moves,p.lines,front,back])
  if (!rows.length) return null
  return <details data-lathe="threads" open><summary>螺纹刀路 · {rows.length} 刀</summary>
    <div className="lt-pad">
      <p>选择刀次查看轨迹。三维外螺纹为教学示意，剖面量取外径包络。有效长取进给与棒料轴向范围的交集。超出网格预算或螺纹重叠时仅显示包络。</p>
      <div className="lt-thread-list">
        {rows.map(r=><button className={p.index===r.index?'active':''} key={r.index} onClick={()=>p.seekMove(r.index)}>
          <b>第 {r.pass} 刀 · L{r.line+1} Ø{r.diameter}</b>
          <span>径向进深 {r.increment??'未知'} 导程 {r.lead} mm</span>
          <span>Z {r.from} → {r.to} 有效长 {r.length} mm</span>
        </button>)}
      </div>
    </div>
  </details>
}

export function LatheTraining(p:TrainingProps) {
  const {machine,setup,stockZero,moves,lines,setBlock}=p
  const stock=setup.stock
  const teaching=machine.id===TEACHING_LATHE
  const issue=useMemo(()=>teaching?checkLathe(machine,setup,moves,stockZero,lines):'',[machine,setup,moves,stockZero,lines,teaching])
  useEffect(()=>{setBlock(issue)},[issue,setBlock])
  if(stock?.shape!=='cylinder') return <p>未配置车削圆棒。</p>
  const props={...p,stock}
  return <section className="lt-lab" aria-label="车削实训">
    <header>{teaching?'二轴教学车床 · 直径编程':'车削分析 · 直径编程'}</header>
    {teaching && <p className="lt-note">教学配置，非实机参数。有效行程 X −2 ～ 140，Z −200 ～ 100 mm，均为初始工件坐标。</p>}
    {issue && <p className="lt-note" role="alert">{issue}</p>}
    {teaching && <LatheStock key={[stock.diameter,stock.length,stock.grip].join('/')} {...props}/>}
    {teaching && <LatheManual {...props}/>}
    <details data-lathe="inspect"><summary>剖面测量 · 尺寸偏差</summary><Inspection {...props}/></details>
    <ThreadReport {...props}/>
  </section>
}
