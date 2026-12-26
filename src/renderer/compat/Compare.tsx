import {useEffect,useMemo,useRef,useState} from 'react'
import type {Machine,Control,SimulationResult} from '../../core'
import {profile,targets,checkPair,machineBinding} from '../../core/compat/profiles'
import {scope,capability} from '../../core/compat/scope'
import {motionDiff} from '../../core/compat/Dynamic'
import type {Program,BundledConfigs} from '../types'
import {createSimulator} from '../simulation'
import {simulationInput} from '../simulationInput'
import type {DocInit,DocStart} from '../documentStart'
import {defaultSetup,type Setup} from '../project'
import {differences,copyFor} from './preflight'
import {DiffTable} from './DiffTable'
import './compat.css'

export function title(m:Machine,c:Control){
 const b=machineBinding(m),p=profile(c)
 return [m.name,(b.holder==='changer'?'刀库 ':'刀架 ')+String(b.capacity??'待核实'),c.name,p.codeSystem,p.software,p.rule].join(' · ')
}
function status(r:SimulationResult){
 const d=r.diagnostics.find(d=>d.severity!=='info')
 return (r.finished&&!r.stoppedBy?'到达结束条件':'未完成')+' · '+String(r.moves.length)+' 段'+(d?' · 第 '+String(d.line+1)+' 行 '+d.code:'')
}
export interface Request {program:Program; machine:Machine; control:Control; setup:Setup}
interface Props {cfg:BundledConfigs;src:Request;dest:Request;skip:boolean;path:string|null;onCopy:(init:DocInit)=>void;close:()=>void;jump:(line:number,column:number)=>void}
export function Compare({cfg,src,dest,skip,path,onCopy,close,jump}:Props){
 const ref=useRef<HTMLDialogElement>(null)
 const [target,setTarget]=useState(dest.control.id)
 const [result,setResult]=useState<{id:string;left:string;right:string;delta:string}>()
 const {machine,setup}=dest
 const c=cfg.controls.find(c=>c.id===target)
 const pending=targets.find(t=>t.id===target)
 const reason=checkPair(cfg,machine.id,target)
 const rows=useMemo(()=>differences(src.program.text,src.control,c??src.control,target),[src,c,target])
 useEffect(()=>{const d=ref.current;d?.showModal();return ()=>d?.close()},[])
 useEffect(()=>{
  if(reason||!c)return
  let live=true
  const jobs=[createSimulator(),createSimulator()] as const
  const run=(q:Request,side:0|1)=>jobs[side].run(simulationInput(src.program.text,q.machine,q.control,cfg.alarmCatalogs,q.setup,skip))
  const stop=()=>{live=false;for(const j of jobs)j.dispose()}
  const fail=()=>{if(live)setResult({id:target,left:'未取得结果',right:'未取得结果',delta:'预览中断或超时，请检查程序。'});stop()}
  const timer=setTimeout(fail,15000)
  void Promise.all([run(src,0),run({...dest,control:c},1)]).then(([a,b])=>{
    clearTimeout(timer)
    if(!live)return
    const d=motionDiff(a.moves,b.moves)
    setResult({id:target,left:status(a),right:status(b),delta:d?'首个差异 · 运动 '+String(d.sequence)+' · '+d.left+' → '+d.right:'已展开的运动未发现位置与刀号差异'})
    stop()
  }).catch(fail)
  return ()=>{clearTimeout(timer);stop()}
 },[src,dest,target,c,reason,skip,cfg])
 const r=result?.id===target?result:null
 return <dialog ref={ref} className="ncd" onCancel={e=>{e.preventDefault();close()}} aria-label="比较控制器">
  <header><h2>比较控制器</h2><span>当前编辑内容 · 独立预览</span><button onClick={close}>取消</button></header>
  <div className="ncd-pair">
   <div><b>原配置</b><p>{title(src.machine,src.control)}</p><strong>{r?.left??(reason?'未展开':'正在计算…')}</strong></div>
   <div><label>目标配置 <select aria-label="目标配置" value={target} onChange={e=>{setTarget(e.target.value);setResult(undefined)}}>
     {cfg.controls.filter(x=>x.machineType===dest.control.machineType).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
     {targets.filter(t=>t.purpose===machine.type||(machine.type==='mill-turn'&&t.purpose==='lathe')).map(t=><option key={t.id} value={t.id}>{t.label} · 待核实</option>)}
   </select></label>
   <p>{c?title(machine,c):pending?.exclude}</p><strong>{reason??r?.right??'正在计算…'}</strong></div>
  </div>
  <p className="ncd-result">{pending?pending.missing.join(' · '):r?.delta} 结论仅覆盖实际到达的路径。宏、分支及机床选件须单独核实。</p>
  <details className="ncd-scope"><summary>目标配置的能力与依据 · 仅限教学样例</summary>
   <table className="ncd-table"><thead><tr><th>功能</th><th>状态</th><th>范围与限制</th><th>依据</th></tr></thead>
    <tbody>{scope.map(f=>{const info=capability(machine.id,target,f)
      return <tr key={f}><td>{f}</td><td>{info.status}</td><td>{info.reason}</td><td>{info.evidence}</td></tr>})}</tbody>
   </table>
  </details>
  <DiffTable rows={rows} onJump={jump}/>
  <footer><span>{src.machine.id===machine.id?'保留毛坯和装夹。':'机床变更，使用目标默认装夹。'}请重新确认刀号、偏置和参考点。副本不继承成绩或计时。</span>
  <button className="ncd-ok" disabled={!c||!!reason||!r} onClick={()=>{if(c&&!reason){onCopy(copyFor(src.program,path,machine,c,setup,skip));close()}}}>建立副本</button></footer>
 </dialog>
}

export function ReadOnly({cfg,start,onCopy,active}:{cfg:BundledConfigs;start:DocStart;onCopy:Props['onCopy'];active:boolean}){
 const [selected,setSelected]=useState('')
 const [control,setControl]=useState('')
 const m=cfg.machines.find(x=>x.id===selected),c=cfg.controls.find(x=>x.id===control)
 const reason=checkPair(cfg,selected,control)
 return <section className="ncd-read" hidden={!active}>
  <h2>只读 · {start.program.name}</h2>
  <p role="alert">{start.problem}。已禁止仿真、保存和评分。</p>
  <p>原机床 {start.machineId} 原控制器 {start.controlId}</p>
  <select aria-label="重新选择机床" value={selected} onChange={e=>{setSelected(e.target.value);setControl('')}}><option value="">选择机床</option>
    {cfg.machines.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
  <select aria-label="重新绑定控制器" value={control} onChange={e=>setControl(e.target.value)}><option value="">选择控制器</option>
    {cfg.controls.filter(x=>m&&!checkPair(cfg,m.id,x.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
  <button disabled={!!reason} onClick={()=>{if(m&&c&&!reason)onCopy(copyFor(start.program,start.projectPath,m,c,m.id===start.machineId?start.setup:defaultSetup(m,cfg.libraries),false))}}>重新绑定并建立副本</button>
  <pre>{start.program.text}</pre>
 </section>
}
