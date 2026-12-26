import {gradable} from '../../core/compat/scope'
import { useEffect, useRef, useState } from 'react'
import type { Machine, Move } from '@core/index'
import type { BundledConfigs } from '../types'
import { createSimulator } from '../simulation'
import { download } from '../platform/dom'
import { type Lesson, Author } from './Author'
import { Review } from './Review'
import { Diagram } from './Diagram'
import type { ClassroomState } from './useClassroom'
import type { Part } from './grading'
import { measureGeometry,inspect, identify, variation, type Snapshot } from './process'
import { readAnswer,replayIssue,answers, compareInput, fingerprint, groupNames, modes, options, parsePack, pack, saveLesson, scoreLesson, shelf, starter, submit, type Answer, type Mode } from './book'
import { explain } from './tutor'
import { formatReport } from './report'

interface Props {
  c:ClassroomState
  part:Part
  cfg:BundledConfigs
  machine:Machine
  snapshot:Snapshot
  moves:readonly Move[]
  ended:boolean
  ready:boolean
  rig:string[]
  jump:(line:number)=>void
  apply:(s:Snapshot)=>void
  practice:()=>void
}
const message=(e:unknown)=>e instanceof Error?e.message:'操作未完成。'
function readShelf(part:Part) {
  try{return {rows:shelf(part),error:''}}
  catch(e){return {rows:[starter(part)],error:message(e)}}
}

function LessonCard({l}:{l:Lesson}){
  return <section className="lc-card">
    <div className="lc-figure"><Diagram part={l.part} target={l.target}/></div>
    <div><span className="lc-label">{l.part}  / 题目版本 {l.version}</span>
    <h2>{l.title}</h2>
    <p className="lc-dim">{l.part==='L01'?'小径 Ø':'槽深 '}{l.target} ± {l.tolerance} mm</p>
    <p>{l.drawing}</p>
    <div className="lc-facts"><span>毛坯</span><b>{l.stock}</b><span>基准</span><b>{l.datum}</b><span>工序</span><b>{l.operations}</b><span>限用刀具</span><b>{l.tools}</b></div></div>
  </section>
}

function Rubric({l}:{l:Lesson}){
  return <details className="lc-rules"><summary>评分规则 满分 100</summary>
    <div className="lc-rules-grid">{(Object.keys(groupNames) as (keyof typeof groupNames)[]).map(g=>
      <span key={g}>{groupNames[g]} <b>{l.weights[g]} 分</b></span>)}</div>
    <p>未对刀扣操作项的 40%，未完整运行扣 60%。违规启动触发联锁，操作项归零且总评未通过。程序值、偏置与限用刀具错误，分别扣程序及补偿项的 60%、40%、40%。</p>
    <p>尺寸超差或原因判断错误扣除对应分项。扣分四舍五入，同一依据只计一次，各项最低 0 分。教学读数采用 ±0.02 mm 的判定区间，跨越公差边界或证据不足时由教师复核。只评定指定截面的目标尺寸。</p>
  </details>
}

function Replay({answer,cfg}:{answer:Answer;cfg:BundledConfigs}){
  const [results,setResults]=useState<Record<string,string>>({})
  const [busy,setBusy]=useState(false)
  const [alert,setAlert]=useState('')
  const v=answer.inspection
  async function replay(factor:'program'|'offset'|'both'){
    if(busy)return
    const simulator=createSimulator()
    let timer: ReturnType<typeof setTimeout>|undefined
    setBusy(true);setAlert('')
    try{
      if(await fingerprint(answer.final)!==answer.digest)throw Error('原始答卷摘要不符，已阻止重算。')
      const run=compareInput(answer,cfg,factor)
      const expiry=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('副本计算超时。')),10000)})
      const r=await Promise.race([simulator.run(run.input),expiry])
      const value=run.finish(r).measured
      setResults(old=>({...old,[factor]:String(value)+' mm'}))
    }catch(e){setAlert(message(e))}finally{clearTimeout(timer);simulator.dispose();setBusy(false)}
  }
  return <div className="lc-replay">
    <h2>对照重算</h2><p>原答卷实测 <b>{v.measured} mm</b>。每次从原始答卷复制程序、刀具和装夹，重新仿真并测量。原工程与分数保持不变。</p>
    <div className="lc-grid">{([['offset','只还原偏置'],['program','只还原程序'],['both','两项都还原']] as const).map(([k,label])=>
      <section key={k}><button disabled={busy||!!replayIssue(answer,cfg)} onClick={()=>void replay(k)}>{label}</button>
      <output data-factor={k}>{results[k]??'等待重算'}</output></section>)}</div>
    {alert&&<p role="alert">{alert}</p>}
    <h3>原始证据</h3>
    {replayIssue(answer,cfg)&&<p role="alert">{replayIssue(answer,cfg)} · 只读保留原记录</p>}
    <p>{v.method} · {v.fixture}<br/>{v.station} · 实际使用 {v.toolList.join('、')}</p>
    <p className="lc-code">{answer.summary.raw}</p>
    <table><thead><tr>{['运动段','源行','执行次序','刀号','X','Z'].map(t=><th key={t}>{t}</th>)}</tr></thead>
    <tbody>{v.steps.map(s=><tr key={s.move}><td>#{s.move}</td><td>L{s.line}</td><td>{s.iteration}</td><td>T{s.tool}</td><td>{s.X}</td><td>{s.Z}</td></tr>)}</tbody></table>
    <details open><summary>操作、装夹与刀补记录</summary>
      {answer.attempt.log.map((row,i)=><p className="lc-line" key={i}>{new Date(row.at).toLocaleTimeString('zh-CN')} #{row.move} {row.event} {row.detail}</p>)}
      {answer.rig.map((line,i)=><p key={i}>{line}</p>)}
    </details>
    <p className="lc-label">答卷 {answer.id}<br/>初始 SHA-256 {answer.initialDigest}<br/>提交 SHA-256 {answer.digest}</p>
  </div>
}

function LabInput({p,onError}:{p:Props;onError:(s:string)=>void}){
 const {part,snapshot,machine}=p
 const [value,setValue]=useState(()=>{try{return String(identify(snapshot.text,part).value)}catch{return ''}})
 const [offset,setOffset]=useState(()=>String(part==='L01'?snapshot.setup.toolOffsets['2']?.lessonDiameterShift??0:(snapshot.setup.workOffsets['G54']?.Z??-320)+320))
 return <details className="lc-rules"><summary>调整教学参数</summary>
   <p>更改当前练习的程序和偏置，不保存到原文件。可在工作台查看改动，再从头运行。{part==='L01'?'用两把刀的相同直径方向位移模拟等效偏置，不能把它直接当作实机磨损值。':'保持毛坯不动，偏移以 G54 Z −320 mm 为基准。'}</p>
   <div className="lc-actions">
    <label>程序 {part==='L01'?'X':'Z'} (mm)<input type="number" step="any" value={value} onChange={e=>setValue(e.target.value)}/></label>
    <label>{part==='L01'?'等效直径偏置':'G54 Z 偏移'} (mm)<input type="number" step="any" value={offset} onChange={e=>setOffset(e.target.value)}/></label>
    <button disabled={!value||!offset||!p.ready} onClick={()=>{
      try{p.apply(variation(part,machine,snapshot,Number(value),Number(offset)))}catch(e){onError(message(e))}
    }}>应用到当前练习</button>
   </div>
 </details>
}

export function Classroom(p:Props){
  const {c,part,snapshot,machine}=p
  const active=c.active
  const exam=active?.mode==='独立考核'
  const [panel,setPanel]=useState<'main'|'edit'|'history'|'review'|'compare'>('main')
  const [library,setLibrary]=useState(()=>readShelf(part))
  const {choice,setChoice}=c
  const [history,setHistory]=useState<Answer[]>([])
  const [answer,setAnswer]=useState<Answer|null>(null)
  const [notice,setNotice]=useState(library.error)
  const [enabled,setEnabled]=useState(false)
  const [advice,setAdvice]=useState('')
  const [saving,setSaving]=useState(false)
  const [hint,setHint]=useState(false)
  const [recorded,setRecorded]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const body=useRef<HTMLDivElement>(null)
  const picker=useRef<HTMLInputElement>(null)
  const l=active?.lesson??library.rows.find(v=>v.id===choice)??library.rows[0]??starter(part)
  const done=!!active&&p.ended&&p.ready&&active.ran===JSON.stringify(snapshot)
  const close=()=>{if(!saving)c.setOpen(false)}
  useEffect(()=>{
    const d=dialog.current
    d?.showModal()
    return ()=>d?.close()
  },[])
  useEffect(()=>{body.current?.scrollTo(0,0)},[panel,active?.id])
  function save(draft:Lesson,copy:boolean){
    try{
      const next=saveLesson(draft,copy)
      setLibrary(readShelf(part));setChoice(next.id);setPanel('main');setNotice('已保存 '+next.title+' · 第 '+String(next.version)+' 版。')
    }catch(e){setNotice(message(e))}
  }
  async function output(kind:'report'|'answer'|'lesson',data:string){
    try{
      if(window.api){
        const saved=await window.api.exportLesson(kind,data)
        setNotice(saved?'文件已导出。':'已取消导出。')
      }else{
        download(kind==='report'?'实训复盘报告.txt':kind+'.json',data,'text/plain')
        setNotice('已请求下载。')
      }
    }catch{setNotice('导出未完成。请用新的文件名，确认目录可写。')}
  }
  function start(mode:Mode){
    try{
      if(!p.ready)throw Error('请在 MEM 模式完成重算后再开始。')
      if(snapshot.text.length>100000)throw Error('本课堂只支持 10 万字符以内的教学程序。')
      if(!gradable(snapshot.machine,snapshot.control))throw Error('此配置未完成本课评分验证，仅可仿真。')
      try{inspect(part,machine,snapshot,p.moves)}catch(e){
        const g=measureGeometry(part,machine,snapshot,p.moves)
        throw Error(g.method+' '+String(g.measured)+' mm · '+message(e),{cause:e})
      }
      c.begin(l,mode,snapshot);setRecorded(false);setHint(mode==='演示');setNotice('')
    }catch(e){setNotice(message(e))}
  }
  async function handIn(){
    if(!active||saving)return
    setSaving(true)
    try{
      if(!done)throw Error('请在本次练习中从起点运行至终点，再测量交卷。')
      const v=inspect(part,machine,snapshot,p.moves)
      if(!snapshot.binding||snapshot.binding.projectId!==active.initial.binding?.projectId)throw Error('工程或版本变更，须开始新的练习。')
      const a=await submit(active,snapshot,v,done,c.reflection,p.rig)
      answers().append(a)
      setAnswer(a);c.setActive(null);setPanel('review');setNotice('已交卷，成绩与初始快照已保存在本机。')
    }catch(e){setNotice(message(e))}finally{setSaving(false)}
  }
  function showHistory(){
    try{
      setHistory(answers().list().filter(v=>v.summary.part===part))
      setPanel('history');setNotice('')
    }catch(e){setNotice(message(e))}
  }
  function main(){
    setPanel('main');setLibrary(readShelf(part));setNotice('');setAdvice('');setEnabled(false)
  }
  function jump(a:Answer){
    if(a.final.text!==snapshot.text||!p.ready||a.final.machine!==snapshot.machine||a.final.control!==snapshot.control||replayIssue(a,p.cfg)){setNotice('当前程序与答卷不同或尚未重算。请在对照重算页查看原始程序行。');return}
    p.jump(a.summary.line-1)
  }
  return <dialog ref={dialog} className="lc-dialog" aria-label="实训课堂" onCancel={e=>{e.preventDefault();close()}}>
    <header className="lc-head">
      <b>实训课堂</b><span>{part} / {active?.mode??(panel==='review'?'成绩复盘':panel==='compare'?'对照重算':panel==='edit'?'教师出题':panel==='history'?'历史答卷':'课程中心')}</span>
      <div className="lc-flex"/>
      {panel!=='main'&&<button disabled={saving} onClick={()=>panel==='compare'?setPanel('review'):main()}>{panel==='compare'?'返回成绩':'返回课堂'}</button>}
      {!active&&panel==='main'&&<button onClick={showHistory}>历史答卷</button>}
      <button disabled={saving} aria-label="关闭课堂" onClick={close}>关闭 ×</button>
    </header>
    {notice&&<div role="status" className="lc-notice">{notice}</div>}
    <div className="lc-body" ref={body}>
      {panel==='main'&&!active&&<>
        <div className="lc-actions lc-tools">
          <select value={l.id} aria-label="选择练习" onChange={e=>{setChoice(e.target.value);setNotice('')}}>{library.rows.map(x=>
            <option key={x.id} value={x.id}>{x.title} v{x.version}</option>)}</select>
          <button onClick={()=>{setNotice('');setPanel('edit')}}>教师出题</button>
          <button onClick={()=>void output('lesson',pack(l,snapshot))}>导出练习包</button>
          <button onClick={()=>picker.current?.click()}>导入练习包</button>
          <input ref={picker} type="file" hidden accept=".json" onChange={e=>{
            const file=e.target.files?.[0]; e.currentTarget.value=''
            if(!file)return
            if(file.size>65536){setNotice('题包超过 64 KB。');return}
            void file.text().then(t=>save(parsePack(t,part,snapshot),true)).catch(()=>setNotice('题包版本、格式或机型不匹配，未导入。'))
          }}/>
        </div>
        <LessonCard l={l}/>
        <div className="lc-grid lc-start">{modes.map((m,i)=>
          <button key={m} onClick={()=>start(m)} disabled={!p.ready}>
            <small>0{i+1} ↗</small><strong>{m}</strong>
            <span>{['查看步骤与参考方案','按步骤实操，随时提示','独立操作，交卷后复盘'][i]}</span>
          </button>)}</div>
        {!p.ready&&<p>等待 MEM 模式重算完成。</p>}
        <Rubric l={l}/>
      </>}
      {panel==='main'&&active&&<>
        <LessonCard l={l}/>
        {!exam&&<>
          <div className="lc-steps">{l.steps.map((s,i)=><div key={i}><b>{i+1}</b>{s}</div>)}</div>
          <p className="lc-tip">{!active.aligned?'尚未对刀。请先上电、回参考点并在实训栏完成对刀。':!active.alignedAtStart&&active.ran?'本轮启动前未对刀，请从头重跑。':!done?'请从起点运行至终点。':'加工已完成，请测量并选择原因。'}</p>
          <div className="lc-actions"><button onClick={()=>setHint(!hint)}>{hint?'收起提示':'查看提示'}</button>
          {hint&&<span>{l.hint}</span>}</div>
          {active.mode==='演示'&&<p className="lc-solution">{l.solution}</p>}
          <LabInput p={p} onError={setNotice}/>
        </>}
        {exam&&<p>独立考核期间仅记录实操，交卷后可查看完整复盘。</p>}
        <Rubric l={l}/>
        <div className="lc-question">
          <label>{l.reflection}<select aria-label="偏差原因" value={c.reflection} onChange={e=>c.setReflection(e.target.value)}>
          <option value="">请选择原因</option>{options(part).map(v=><option key={v}>{v}</option>)}</select></label>
          <div className="lc-actions"><button onClick={()=>{
            try{const v=inspect(part,machine,snapshot,p.moves);setRecorded(true);c.setNote(v.method+' '+String(v.measured)+' mm');c.record('测量',String(v.measured)+' mm')}
            catch(e){setNotice(message(e));try{const g=measureGeometry(part,machine,snapshot,p.moves);c.setNote(g.method+' '+String(g.measured)+' mm · 待复核')}catch{c.setNote('')}}
          }} disabled={!done}>测量并记录</button>
          {done&&c.note&&<b>{c.note}</b>}</div>
        </div>
        <footer className="lc-actions">
          <button className="lc-primary" onClick={p.practice}>进入实操</button>
          <button onClick={()=>void handIn()} disabled={!done||saving}>{saving?'保存中…':'交卷并复盘'}</button>
          {!done&&<span>本轮从起点运行至终点后可交卷</span>}
          {!exam&&<button onClick={()=>{if(window.confirm('放弃本次未交卷记录，重新开始选题？原工程不变。')){c.setActive(null);main()}}}>重新选题</button>}
        </footer>
        {recorded&&<small>本次交卷时将重新读取当前加工结果。</small>}
      </>}
      {!active&&panel==='edit'&&<Author lesson={l} onSave={save} onCancel={main}/>}
      {!active&&panel==='history'&&<section className="lc-history"><h2>历史答卷</h2>
        <label>只读打开答卷 <input type="file" accept=".json" onChange={e=>{
          const file=e.target.files?.[0]
          if(!file)return
          if(file.size>8000000){setNotice('答卷超过 8 MB。');return}
          void file.text().then(s=>readAnswer(s,part)).then(a=>{setAnswer(a);setPanel('review');setEnabled(false);setAdvice('');setNotice('只读查看，未写入历史记录。')}).catch(()=>setNotice('答卷格式或摘要无效。'))
        }}/></label>
        {!history.length&&<p>当前机型还没有提交的答卷。</p>}
        {history.map(a=><button key={a.id} onClick={()=>{setAnswer(a);setPanel('review');setEnabled(false);setAdvice('')}}>
          <strong>{a.summary.title} v{a.summary.revision}</strong><span>{a.summary.time} {a.summary.mode}</span>
          <b>{a.summary.total} 分 {a.summary.critical?'联锁违规':a.summary.pending?'待复核':a.summary.verdict}</b></button>)}
      </section>}
      {!active&&answer&&panel==='review'&&<>
        <p>{answer.final.machine} · {answer.final.control} · {answer.final.binding?.rule??'V0.5 冻结记录'} {replayIssue(answer,p.cfg)}</p>
        <div className="lc-actions lc-tools">
          <button className="lc-primary" onClick={()=>setPanel('compare')}>对照重算</button>
          <button onClick={()=>void output('report',answer.final.machine+' · '+answer.final.control+' · '+(answer.final.binding?.rule??'V0.5')+'\r\n'+formatReport(answer.summary)+'\r\n答卷编号 '+answer.id+'\r\n初始摘要 '+answer.initialDigest+'\r\n提交摘要 '+answer.digest+'\r\n'+answer.inspection.method+'\r\n'+answer.inspection.fixture+'\r\n'+answer.inspection.station+'\r\n')}>导出中文报告</button>
          <button onClick={()=>void output('answer',JSON.stringify(answer,null,2))}>导出答卷</button>
          <button disabled={!!replayIssue(answer,p.cfg)} onClick={()=>{const again=scoreLesson(answer.attempt.lesson,answer.observation)
            setNotice(again.total===answer.summary.total&&JSON.stringify(again.deductions)===JSON.stringify(answer.summary.deductions)?'复算一致，共 '+String(again.total)+' 分。':'复算不一致，需人工复核。')}}>复算得分</button>
        </div>
        <Review data={answer.summary} jump={()=>jump(answer)} compare={()=>setPanel('compare')}/>
        <details className="lc-rules"><summary>本机 Qwen 讲解 · 可选</summary>
          <p>预留只读适配接口，默认关闭。当前未绑定本机服务。讲解不参与评分或修改工程。</p>
          <label><input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);setAdvice('')}}/> 本次启用只读建议</label>
          <button onClick={()=>void explain(enabled,answer.observation).then(setAdvice)}>请求讲解</button>
          <output>{advice}</output>
        </details>
      </>}
      {!active&&answer&&panel==='compare'&&<Replay answer={answer} cfg={p.cfg}/>}
    </div>
  </dialog>
}
