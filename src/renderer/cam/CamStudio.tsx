import { useEffect, useRef, useState } from 'react'
import type { DocInit } from '../documentStart'
import { usePlatform } from '../platform'
import { download } from '../platform/dom'
import { Drawing,fmt } from './Drawing'
import {RingEditor} from './RingEditor'
import {SurfaceView} from './SurfaceView'
import {methodNames,type RingChoice} from './regions'
import { Workholding,HoleEditor } from './SetupEditor'
import { changedFields,openProcess,saveProcess,captureFirst,type FirstSide,type Change } from './process'
import {bindFirst,restoreFirst,firstInfo,transfer,transferReport,type Carry} from './transfer'
import {TransferView} from './TransferView'
import { defaults,drillExample,planeExample,traceExample,multiExample,selectableRegions,example,featureOptions,importModel,type Model,type Part,type Setup } from './model'
import { post,teachingJob } from './post'
import { preflight,reread,exportManifest,type Preview,type Review } from './verify'
import './cam.css'

const explain=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请核对文件。'
function depthRange(values:number[]){
  if(!values.length)return '—'
  const min=Math.min(...values), max=Math.max(...values)
  return min===max?fmt(min):fmt(min)+'～'+fmt(max)
}

function Metrics({plan,review}:{plan:Preview;review:Review|null}) {
  const {target,calculated}=plan
  const mill=target.part==='M01'
  const actual=review?.actual
  return <>
    <table className="cam-results"><thead><tr><th>尺寸 · mm</th><th>目标</th><th>计划去料</th><th>文件回读</th></tr></thead>
      <tbody>{target.feature==='facing'&&<tr><td>端面中心去量</td><td>{fmt(target.size)}</td><td>{fmt(calculated.size)}</td><td>{actual?fmt(actual.size):'—'}</td></tr>}
      {target.feature==='faceShaft'&&<>
        <tr><td>端面中心去量</td><td>{target.faceDepth}</td><td>{calculated.faceDepth}</td><td>{actual?.faceDepth??'—'}</td></tr>
        <tr><td>粗车端面余量</td><td>0.2</td><td>{calculated.faceAllowance}</td><td>{actual?.faceAllowance??'—'}</td></tr>
      </>}
      {target.rings?.map((r,i)=><tr key={r.id}><td>{r.id} · {methodNames[r.feature]}</td><td>{fmt(r.size)}</td>
        <td>{depthRange(calculated.rings[i]?.samples??[])}</td>
        <td>{actual?depthRange(actual.rings[i]?.samples??[]):'—'}</td></tr>)}
      {(target.rectangle||target.trace)&&<tr><td>{target.trace?'沿线深度':target.feature==='face'?'平面深度':target.feature==='contour'?'轮廓深度':'型腔深度'}</td><td>{fmt(target.size)}</td><td>{depthRange(calculated.samples)}</td><td>{actual?depthRange(actual.samples):'—'}</td></tr>}
      {(target.feature==='shaft'||target.feature==='faceShaft'||target.feature==='slot')&&(['size','span'] as const).map((k,i)=><tr key={k}>
        <td>{(mill?['槽深','槽宽']:['直径',target.feature==='faceShaft'?'台阶长':'肩位'])[i]}</td><td>{fmt(target[k])}</td>
        <td>{fmt(calculated[k])}</td><td>{actual?fmt(actual[k]):'—'}</td></tr>)}
        {calculated.radialAllowance!==undefined&&<tr><td>粗车径向余量</td><td>0.2</td>
          <td>{calculated.radialAllowance}</td><td>{actual?.radialAllowance??'—'}</td></tr>}
        {calculated.allowance!==null&&<tr><td>{mill?'粗铣底余量':'粗车端面余量'}</td><td>{fmt(mill?plan.setup.fixture.allowance:0.2)}</td>
          <td>{fmt(calculated.allowance)}</td><td>{actual?.allowance??'—'}</td></tr>}
        {target.holes.map((h,i)=><tr key={h.id}><td>{h.id} 孔深</td><td>{h.depth}</td>
          <td>{calculated.holes[i]?.depth}</td><td>{actual?actual.holes[i]?.depth??'越界':'—'}</td></tr>)}
      </tbody>
    </table>
    <p>采样间距 {fmt(calculated.resolution)} mm · {target.rings?'分区检查每层去料与底余量':target.trace?'每段 5 点，共 '+String(calculated.samples.length)+' 点（含共用端点）':target.feature==='facing'?'取中心线连续去料深度':target.rectangle?
      target.feature==='face'?'平面中心及四角':target.feature==='contour'?'轮廓四角及四边中点':'型腔中心、四角及四边中点':
      mill?target.span?'板料中央截面及槽底 9 点':'逐孔检查孔心与孔底':'直径取距右端 12.5 mm 截面'}</p>
    {calculated.traceCheck&&<p>逐层核对 {calculated.traceCheck.sections} 段、{calculated.traceCheck.vertices} 个插补点 · 模拟最大弦高 {calculated.traceCheck.maxChordError} mm</p>}
    {calculated.traceCheck?.maxRadiusMismatch!==undefined&&<p>英制最大顶点误差 {calculated.traceCheck.maxVertexError} mm · 首尾半径差 {calculated.traceCheck.maxRadiusMismatch} mm</p>}
    {actual?.sloped&&<p className="cam-warn">端面进给时 Z 发生变化，中心去量不能代表整个平面。</p>}
    {(target.rectangle||target.trace)&&actual&&Math.min(...actual.samples)!==Math.max(...actual.samples)&&
      <p className="cam-warn">深度不一致 · {actual.samples.filter(v=>Math.abs(v-calculated.size)>0.0001).length} / {actual.samples.length} 个测点偏离计划</p>}
    {calculated.protectCentre&&<p>轮廓中心保留原料 · 中心去料 {fmt(actual?.centreDepth??calculated.centreDepth??0)} mm</p>}
    {review&&<section className={review.consistent?'cam-match':'cam-diff'} data-testid="cam-result">
      <b>{review.consistent?'文件与教学计划一致':'回读发现差异'}</b> · {review.name}
      <div>{review.actual.issue||'本次扫描未检出干涉'} · {review.matches?'测点在容差内，分阶段去料一致':review.pathChanged?'切削坐标变化，请复核刀路和去料':'检查去料或干涉'}</div>
      {review.actual.surface.stages.some(s=>s.vsProcess.first!==null)&&<div>实际去料超出工艺范围，请展开全域去料检查。</div>}
      {review.comparison.first!==null&&<div>首次去料差异 · {review.comparison.stages[review.comparison.first]?.operation}</div>}
      {review.feedDifferences.length>0&&<div>进给轨迹改变 · {review.feedDifferences.length} 行{review.comparison.identical?' · 各阶段结束后去料相同':''}</div>}
      {review.changes.map(c=><div key={c.line}><b>L{c.line} · {c.operation}</b> {c.before} → {c.after}</div>)}
      {!review.consistent&&!review.changes.length&&<div>文件字节摘要变化，请核对换行及编码。</div>}
      <div>SHA-256 {review.hash.slice(0,16)}…</div>
    </section>}
  </>
}

export function CamStudio({onOpen}:{onOpen:(doc:DocInit)=>void}) {
  const modal=useRef<HTMLDialogElement>(null)
  const pick=useRef<HTMLInputElement>(null),read=useRef<HTMLInputElement>(null)
  const recipe=useRef<HTMLInputElement>(null)
  const priorFile=useRef<HTMLInputElement>(null),secondFile=useRef<HTMLInputElement>(null)
  const [first,setFirst]=useState<FirstSide|null>(null)
  const [carry,setCarry]=useState<Carry|null>(null)
  const [history,setHistory]=useState<Change[]>([])
  const [active,focus]=useState('')
  const platform=usePlatform()
  const [model,setModel]=useState<Model|null>(null)
  const [setup,setSetup]=useState(()=>defaults('M01'))
  const [rev,setRev]=useState(0)
  const [plan,setPlan]=useState<Preview|null>(null)
  const [saved,setSaved]=useState('')
  const [review,setReview]=useState<Review|null>(null)
  const [notice,say]=useState('')
  const [failure,fail]=useState('')
  const [busy,setBusy]=useState(false)
  const code=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const pane=code.current
    if(!pane)return
    const changed=pane.querySelector('.changed')
    if(changed)changed.scrollIntoView({block:'center',inline:'nearest'})
    else pane.scrollTo(0,0)
  },[plan,review])
  const mill=setup.part==='M01'
  const unit=model?.unit
  const circles=mill&&model?.kind==='drawing'?model.entities.filter(e=>e.kind==='circle'):[]
  const regions=model?selectableRegions(model,setup):[]
  const choices=model?featureOptions(model,setup,regions):[]
  const multi=regions.length>0
  const contours=setup.contours??[]
  function updateList(next:RingChoice[]){
    if(!busy)change({...setup,contours:next,feature:'multi'})
  }
  function toggle(id:string,pocket=false){
    const region=regions.find(r=>r.id===id)
    if(!region||busy)return
    if(contours.some(r=>r.id===id))updateList(contours.filter(c=>c.id!==id))
    else updateList([...contours,{id,kind:region.rectangle?pocket?'pocket':'contour':'trace',depth:setup.depth}])
  }
  function locate(line:number){
    const rows=code.current?.children
    if(!rows)return
    for(const row of rows)row.classList.remove('located')
    const at=rows[line-1]
    at?.classList.add('located')
    at?.scrollIntoView({block:'center',inline:'nearest'})
  }
  const selected=active||(circles[0]?'H'+String(circles[0].line):'')
  const isRectangle=choices.some(o=>o.value==='contour')
  const trace=choices.some(o=>o.value==='trace')
  const combined=!mill&&setup.feature==='faceShaft'
  const facing=!mill&&(setup.feature==='facing'||combined)
  const unconfirmed=multi?setup.feature!=='multi'||!contours.length:(isRectangle||trace)&&(setup.feature==='auto'||!choices.some(o=>o.value===setup.feature))
  const slot=choices.some(o=>o.value==='slot')
  const title=multi?'多轮廓'+(circles.length?'与钻孔':''):combined?'端面与外圆':facing?'车削右端面':!mill?'阶梯轴':trace?unconfirmed?'刀心线待确认':'自由轮廓沿线铣':unconfirmed?'矩形待确认':isRectangle?
    choices.find(o=>o.value===setup.feature)?.label??'请重选特征':
    slot?circles.length?'通槽与钻孔':'开口槽':circles.length?'钻孔':'待识别'
  const pickFeature=(feature:Setup['feature'])=>{
    if(!busy&&choices.some(o=>o.value===feature))change({...setup,feature,...(multi&&feature==='auto'?{contours:[]}:{})})
  }
  function change(next:Setup,reset=false) {
    const fields=reset?['model']:changedFields(setup,next)
    if(!fields.length)return
    if(reset){
      focus('')
      setFirst(null)
      setCarry(null)
    }
    setHistory([...(reset?[]:history),{revision:rev+1,fields}].slice(-80))
    setSetup(next)
    setRev(rev+1)
    setPlan(null)
    setSaved('')
    setReview(null)
    fail('')
    say(plan?'原刀路已失效，'+(fields.length===1&&fields[0]?.startsWith('H')?'仅 '+fields[0]+' 孔深变化，':'')+'请重新生成。':'')
  }
  const edit={value:setup.fixture,update:(patch:Partial<Setup['fixture']>)=>change({...setup,fixture:{...setup.fixture,...patch}})}
  function choose(part:Part,drills=false,plane=false) {
    change(defaults(part),true)
    setModel(plane?planeExample():drills?drillExample():example(part))
  }
  function flip(){
    if(!model||!plan||!review||first||!mill||review.actual.issue)return
    try{
      const record=captureFirst(model,setup,rev,history,plan.hash,review.name,review.hash)
      const prior=bindFirst(record,plan,review)
      change({...setup,fixture:{...setup.fixture,face:setup.fixture.face==='front'?'back':'front',drill:null,depths:{}}})
      setFirst(record)
      setCarry(prior)
      focus('')
      say('已保留首面实际去量并翻面。请核对第二面的图纸、加工深度和刀具。')
    }catch(e){fail(explain(e))}
  }
  function loadFirst(file:File){
    if(!first)return
    setCarry(null);setPlan(null);setReview(null);setSaved('')
    void run(async()=>{
      setCarry(await restoreFirst(first,file))
      say('首面文件核验完成。请重新生成第二面。')
    })
  }
  function changeDrawing(file:File){
    if(!first)return
    setPlan(null);setReview(null);setSaved('')
    void run(async()=>{
      const next=await importModel(file)
      if(next.kind!=='drawing')throw Error('第二面需要二维 DXF。')
      const fixture={...setup.fixture,drill:null,depths:{}}
      setModel(next)
      setSetup({...defaults('M01'),fixture,output:setup.output??'mm'})
      setRev(rev+1)
      setHistory([{revision:rev+1,fields:['model','second']}])
      focus('')
      say('已更换第二面图纸，首面实测保持不变。请确认原图单位。')
    })
  }
  function disconnect(){
    setFirst(null);setCarry(null);setPlan(null);setReview(null);setSaved('')
    setRev(rev+1)
    setHistory([...history,{revision:rev+1,fields:['unlink']}].slice(-80))
    fail('')
    say('已解除接续。单面工程从完整毛坯开始。')
  }
  function saveRecipe(){
    if(!model)return
    void run(async()=>{
      const data=await saveProcess(model,setup,rev,history,first??undefined)
      if(window.api){
        let ok
        try{ok=await window.api.exportLesson('cam',data)}
        catch{throw Error('工程未保存。请选取新文件名并保留 .nccam。')}
        if(!ok){say('已取消保存。');return}
      }else download(setup.part+'.nccam',data,'application/json')
      say(first?'已保存工艺工程。重开时请重选首面 NC，再生成第二面。':'已保存工艺工程。重开后请重新生成并模拟。')
    })
  }
  function openRecipe(file:File){
    setPlan(null)
    setReview(null)
    setSaved('')
    void run(async()=>{
      const data=await openProcess(file)
      setFirst(data.first??null)
      setCarry(null)
      setModel(data.model)
      setRev(data.revision)
      setSetup(data.setup)
      setHistory(data.history)
      focus('')
      say(data.first?'已恢复工艺工程。请先重选首面 NC 并核对摘要。':'已恢复工艺工程。请复核加工面和参数，重新生成并模拟。')
    })
  }
  async function run(task:()=>Promise<void>) {
    setBusy(true)
    fail('')
    say('')
    try{await task()}catch(e){fail(explain(e))}finally{setBusy(false)}
  }
  function load(file:File) {
    change(defaults(setup.part),true)
    setModel(null)
    void run(async()=>{
      setModel(await importModel(file))
      say('已读取，确认单位后继续。')
    })
  }
  function generate() {
    if(!model)return
    setReview(null)
    setSaved('')
    setPlan(null)
    void run(async()=>{
      const next=await preflight(post(model,setup,rev))
      if(first&&!carry)throw Error('请先重选首面 NC。')
      if(carry)transfer(carry,next,next.calculated)
      setPlan(next)
      say(carry?'已按首面实测结果模拟第二面，请核对双面壁厚。':'已从初始毛坯模拟，导出后请重选磁盘文件验证。')
    })
  }
  function save() {
    if(!plan)return
    void run(async()=>{
      const name=plan.target.part+'-CAM-'+String(plan.revision)+'.nc'
      let out
      try{out=await platform.saveProgram({name,path:'',text:plan.text,createNew:true},true)}
      catch{throw Error('导出未完成，请选取可写位置和全新的 NC 文件名。')}
      if(!out){say('已取消导出。');return}
      setSaved(out.name)
      setReview(null)
      say('请重新选择已保存的 '+out.name+'。')
    })
  }
  function verify(file:File) {
    if(!plan||!saved)return
    setReview(null)
    void run(async()=>{
      const next=await reread(plan,file)
      const id=next.changes[0]?.operation.match(/H\d+$/)?.[0]
      if(id)focus(id)
      if(carry)transfer(carry,plan,next.actual)
      setReview(next)
    })
  }
  function manifest(){
    if(!plan||!saved)return
    void run(async()=>{
      const data=JSON.stringify({...exportManifest(plan,saved),firstSide:carry?firstInfo(carry):undefined},null,2)
      if(window.api){
        const ok=await window.api.exportLesson('report',data)
        say(ok?'已导出 NC 清单。请另行回读磁盘文件。':'已取消导出。')
      }else download(saved+'.txt',data,'text/plain')
    })
  }
  function report() {
    if(!plan||!review)return
    void run(async()=>{
      const data=JSON.stringify({scope:'NC-Studio 离线教学仿真，禁止实机使用',history,plan,exported:saved,review,
        twoSides:carry?transferReport(carry,plan,review):undefined,
        gridFormat:'G54 毫米。XY 逐行向右再向上，Z 从右端向卡盘。goal 为模型目标，increment 为阶段增量。data 交替记录个数与百万分之一毫米。体积为网格估计值。'})
      if(new TextEncoder().encode(data).length>4000000)throw Error('报告超过 4 MB。请减少工序后重新生成、导出和回读。')
      if(window.api){
        const ok=await window.api.exportLesson('report',data)
        say(ok?'已导出工序、摘要与独立回读记录。':'已取消导出。')
      }else download('CAM-'+setup.part+'.txt',data,'text/plain')
    })
  }
  function open() {
    if(!review||!plan||review.actual.issue||first)return
    const {ex}=teachingJob(plan.target.part,plan.setup.fixture)
    modal.current?.close()
    onOpen({kind:'project',program:{name:'CAM-'+review.name,path:'',text:review.text},
      project:structuredClone(ex.project),projectPath:'',copy:{source:review.name,projectSource:ex.id}})
  }
  const numeric=(key:'zeroX'|'zeroY'|'depth'|'faceDepth',label:string)=><label>{label}
    <input type="number" step={key==='faceDepth'?'0.1':'0.001'} value={Number.isFinite(setup[key]??1)?setup[key]??1:''}
      onChange={e=>change({...setup,[key]:e.target.valueAsNumber})}/></label>
  return <>
    <button className="btn tiny cam-launch" onClick={()=>{
      if(!model&&!failure)choose('M01')
      modal.current?.showModal()
    }}>CAD / CAM</button>
    <dialog className="cam" ref={modal} aria-label="CAD / CAM 教学工坊" onCancel={e=>{if(busy)e.preventDefault()}}>
      <div className="cam-head"><strong>CAD / CAM 教学工坊</strong><span>V0.7 P7 · 仅限离线教学，禁止实机使用</span>
        <button className="btn" disabled={busy} onClick={()=>modal.current?.close()}>返回工作台</button></div>
      <fieldset disabled={busy} className="cam-body">
        <div className="cam-bar">
          <b>01 选择模型</b>
          <button className="btn" onClick={()=>pick.current?.click()}>导入 DXF / STL / STEP</button>
          <input hidden ref={pick} data-testid="cam-import" type="file" accept=".dxf,.stl,.stp,.step" onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';if(file)load(file)
          }}/>
          <button className="btn" onClick={()=>choose('M01')}>M01 通槽样图</button>
          <button className="btn" onClick={()=>choose('M01',true)}>M01 孔槽板</button>
          <button className="btn" onClick={()=>choose('M01',false,true)}>M01 平面样图</button>
          <button className="btn" onClick={()=>{change(defaults('M01'),true);setModel(traceExample())}}>M01 自由轮廓样图</button>
          <button className="btn" onClick={()=>{change(defaults('M01'),true);setModel(multiExample())}}>M01 多轮廓样图</button>
          <button className="btn" onClick={()=>choose('L01')}>L01 阶梯轴样图</button>
          <button className="btn" onClick={()=>recipe.current?.click()}>打开工程</button>
          <button className="btn" disabled={model?.kind!=='drawing'} onClick={saveRecipe}>保存工程</button>
          <input hidden type="file" data-testid="cam-recipe" accept=".nccam" ref={recipe} onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';if(file)openRecipe(file)
          }}/>
          <span>装夹版本 {rev}</span>
        </div>
        {first&&<div className="cam-transfer" data-testid="cam-transfer">
          <span><b>双面接续</b> · 首面 {first.name} · {first.ncHash.slice(0,12)}… · <strong className={!carry||!carry.review.consistent?'cam-warn':''}>
            {!carry?'待重选首面文件':carry.review.consistent?'首面已核验':'首面有改动 · 使用实测值'}</strong></span>
          <button className="btn tiny" onClick={()=>priorFile.current?.click()}>重选首面 NC</button>
          <button className="btn tiny" onClick={()=>secondFile.current?.click()}>更换第二面 DXF</button>
          <button className="btn tiny" onClick={disconnect}>解除接续</button>
          <input hidden type="file" data-testid="cam-first-nc" accept=".nc" ref={priorFile} onChange={e=>{
            const f=e.target.files?.[0];e.target.value='';if(f)loadFirst(f)
          }}/>
          <input hidden type="file" data-testid="cam-second-dxf" accept=".dxf" ref={secondFile} onChange={e=>{
            const f=e.target.files?.[0];e.target.value='';if(f)changeDrawing(f)
          }}/>
        </div>}
        <div className="cam-grid">
          <div className="cam-inputs">
            <b>02 装夹与工艺</b>
            <label>原图单位<select aria-label="原图单位" value={setup.unit??''} onChange={e=>change({...setup,fixture:{...setup.fixture,depths:{},drill:null},unit:e.target.value==='mm'?'mm':e.target.value==='inch'?'inch':null})}>
              <option value="">{unit?'图纸标注 '+unit+'，请确认':'未确认'}</option><option value="mm">毫米 · mm</option><option value="inch">英寸 · in</option>
            </select></label>
            {model?.kind==='mesh'?<p>{model.faces.length?'点击网格或下拉选择面。STEP 保留实体和面的编号。':'STL 未指定单位，请根据图纸确认。'} 旋转视图检查尺寸。当前刀路从 DXF 加工线生成。</p>:<>
            <label>教学模板<select aria-label="教学模板" disabled={!!first} value={setup.part} onChange={e=>change({...defaults(e.target.value==='M01'?'M01':'L01'),unit:setup.unit})}>
              <option value="M01">M01 · 板件铣削与钻孔</option><option value="L01">L01 · 阶梯轴</option>
            </select></label>
            {choices.length>0&&<label>加工特征<select aria-label="加工特征" value={setup.feature} onChange={e=>pickFeature(e.target.value as Setup['feature'])}>
              {choices.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
            </select></label>}
            {mill?<Workholding {...edit} linked={!!first}/>:<p>卡盘 Ø40 × 80 mm 棒料，夹持 15 mm。G54 右端中心。三段上母线，横轴 Z、纵轴半径。</p>}
            <div className="cam-pair">{numeric('zeroX','原点 '+(mill?'X':'Z')+' / mm')}{numeric('zeroY','原点 '+(mill?'Y':'R')+' / mm')}</div>
            <label className="cam-flip"><input type="checkbox" checked={setup.mirror} onChange={e=>change({...setup,mirror:e.target.checked})}/>水平镜像</label>
            {facing&&<>{numeric('faceDepth','端面去量 / mm')}<p>0.3～3 mm，步长 0.1 mm。粗车留 0.2 mm。{combined?'保持 G54，台阶长度从新端面量起。':'从棒料右端粗车后精车。'}</p></>}
            {trace&&<p>图线是 T7 刀心轨迹，无刀具半径补偿。距板边至少 4 mm。</p>}
            {(isRectangle||trace)&&<div className="cam-pair">
              {numeric('depth','加工深度 / mm')}<label>平底立铣刀<input value="T7 · Ø8" readOnly/></label>
            </div>}
            {slot&&<div className="cam-pair">{numeric('depth','槽深 / mm')}<label>精铣刀<select aria-label="精铣刀" value={setup.tool} onChange={e=>change({...setup,tool:Number(e.target.value)})}>
              <option value="2">T2 · Ø12</option><option value="1">T1 · Ø50</option></select></label></div>}
            <label>后处理<select aria-label="后处理" value={setup.post} onChange={e=>change({...setup,post:e.target.value==='teaching'?'teaching':'unavailable'})}>
              <option value="teaching">{mill?'0i-MF Romi D':'0i-TF System B'} · 教学</option><option value="unavailable">其他配置 · 暂无模板</option>
            </select></label>
            <label>NC 输出单位<select aria-label="NC 输出单位" value={setup.output??'mm'}
              onChange={e=>change({...setup,output:e.target.value==='inch'?'inch':'mm'})}>
              <option value="mm">公制 · G21</option><option value="inch">英制 · G20 · IS-C</option>
            </select></label>
            {setup.output==='inch'&&<p>程序按 0.00001 in 输出。工艺参数、注释与测量保持毫米。</p>}
            </>}
            <button className="btn primary" disabled={!setup.unit||model?.kind!=='drawing'||unconfirmed||!!first&&!carry} onClick={generate}>生成并模拟</button>
          </div>
          <div className="cam-center">
            {carry&&plan&&<TransferView key={carry.review.hash+plan.hash+(review?.hash??'')} carry={carry} plan={plan} review={review} locate={locate}/>}
            {carry&&plan&&<b>第二面单独加工 · 图纸与切入深度</b>}
            {(isRectangle||trace||(!mill&&choices.length>0))&&<div className="cam-tree cam-pick">
              {choices.slice(1).map(option=><button key={option.value} className="btn tiny" aria-pressed={option.value===setup.feature}
                onClick={()=>pickFeature(option.value)}>{option.label}</button>)}
              <span>{trace?'点直线或圆弧确认刀心线':mill?'点边选轮廓，点内部选型腔':'点上母线选截面，点毛坯右边选端面'}</span>
            </div>}
            {model?<Drawing pickFeature={pickFeature} regions={regions} toggle={toggle} region={multi?'multi':!mill?'turn':trace?'trace':isRectangle?'rectangle':slot?'slot':null} key={model.name} model={model} active={selected} focus={focus} setup={setup} cut={review?.actual??plan?.calculated}/>:<p>请选择模型或样图。</p>}
            {multi&&<RingEditor regions={regions} selected={contours} toggle={toggle} update={updateList}/>}
            {model&&<HoleEditor {...edit} active={selected} focus={focus} setup={setup} model={model} plan={plan} review={review}/>}
            {model?.kind==='mesh'?<p>三维导入仅供几何检查，尚未启用自动加工。</p>:
              plan?<><SurfaceView key={plan.hash+(review?.hash??'')} plan={plan} review={review} locate={locate}/>
                <Metrics plan={plan} review={review}/></>:<p>确认单位后显示毛坯与图元的相对位置。调整装夹或更换模型会使原刀路失效。</p>}
          </div>
          <div className="cam-output">
            <b>03 {model?.kind==='mesh'?'三维模型检查':title+' · '+(review?'磁盘回读':'刀路计划')}</b>
            {plan?<><div>{plan.target.rings?[...plan.target.rings.map(r=>r.id+' '+methodNames[r.feature]),...(plan.drills.length?['T4 钻孔']:[])].join(' → '):
              combined?'T1 / T2 端面粗精车 → T1 / T2 外圆粗精车':facing?'T1 端面粗车 → T2 端面精车':plan.target.trace?'T7 沿线分层粗铣 → 精铣':plan.target.rectangle?
              plan.target.feature==='face'?'T7 平面栅格粗铣':plan.target.feature==='contour'?'T7 轮廓分层粗铣 → 精铣':'T7 型腔分层清底 → 修边精铣':
              mill?[...(plan.levels.length?['T7 分层粗铣','T2 双侧精铣']:[]),...(plan.drills.length?['T4 钻孔']:[])].join(' → '):'T1 外圆粗车 → T2 外圆精车'}</div>
              <p>{plan.target.rings?'T7 Ø8 · 同一毛坯连续加工，工序间退至安全平面':
                combined?'G54 保持原位，轴肩 Z−'+fmt(plan.calculated.shoulderZ??0)+' mm':facing?'端面去量 '+plan.levels.join(' / ')+' mm，沿半径进给至中心':plan.target.trace?
                String(plan.target.trace.length)+' 段刀心线，含 '+String(plan.target.trace.filter(e=>e.center).length)+' 段圆弧，深度 '+plan.levels.join(' / ')+' mm':
                mill?plan.target.feature==='face'?'平面栅格深度 '+plan.levels.join(' / ')+' mm，边界内缩 4 mm':plan.target.feature==='contour'?'矩形轮廓深度 '+plan.levels.join(' / ')+' mm，刀心内缩 4 mm，沿四边闭合':plan.target.feature==='pocket'?'矩形型腔深度 '+plan.levels.join(' / ')+' mm，每层栅格清底后沿四边修整':plan.levels.length?'粗铣深度 '+plan.levels.join(' / ')+' mm，底余量 '+fmt(setup.fixture.allowance)+' mm':'按图元顺序逐孔钻削':'G71 粗车、G70 精车，共用 N10～N20 轮廓'}</p>
              {plan.target.rings&&<div className="cam-tree">{plan.target.rings.map(r=><button key={r.id} className="btn tiny" onClick={()=>{
                const start=plan.sourceMap.find(row=>row.ringId===r.id)
                if(start)locate(start.line)
              }}>{r.id} · {fmt(r.size)} mm</button>)}</div>}
              {plan.drills.length>0&&<div className="cam-tree">{plan.target.holes.map((h,i)=>
                <button key={h.id} className="btn tiny" aria-pressed={h.id===selected} onClick={()=>{
                  focus(h.id)
                  const line=plan.sourceMap.find(row=>row.block==='('+h.id+')')
                  if(line)code.current?.children[line.line-1]?.scrollIntoView({block:'nearest'})
                }}>{h.id} · {h.depth} mm{review?' → '+String(review.actual.holes[i]?.depth??'越界'):''}</button>)}</div>}
              <div ref={code} className="cam-code" tabIndex={0}>{(review?.text??plan.text).split(/\r?\n/).map((line,i)=>
                <div key={i} title={plan.sourceMap[i]?.operation} className={review?.changes.some(c=>c.line===i+1)?'changed':''}><span>{i+1}</span>{line}</div>)}</div>
              <p title={plan.binding.software+' · '+plan.binding.rule+' · '+plan.binding.controlDigest}>{plan.post} · {plan.precision}<br/>
                {plan.unit==='inch'&&<>换算 {plan.conversion.words} 字 · 最大误差 {plan.conversion.maxErrorMm} mm<br/></>}原始 SHA-256 {plan.hash.slice(0,16)}…</p>
            </>:model?.kind==='mesh'?<p>已检查三角面退化、边连接和方向。未验证整个模型的自相交。</p>:multi?<p>在图中选择闭环，再调整顺序、工序和深度。所选区域的刀具包围盒须彼此分离。{circles.length?'全部孔组排在铣削后。':''}</p>:
              combined?<p>先加工端面，再按图示台阶长度车外圆。两道工序共用一根棒料。</p>:trace?<p className="cam-warn">沿原图线分层铣削。{unconfirmed?'请点选图线或选择加工特征，确认使用刀心轨迹。':'生成前请复核装夹和深度。'}</p>:facing?<p>单独加工毛坯右端面。切换截面工序后将重新从初始毛坯模拟。</p>:unconfirmed?<p className="cam-warn">同一矩形可以加工成平面、内轮廓或型腔。请点选图形或选择加工特征后再生成。</p>:<p>从图元提取{mill?(isRectangle?'封闭矩形特征':'开口槽和孔组'):'直径和肩位'}，再用既有教学机、刀库和毛坯模拟。无模板或刀具不匹配时停止输出。</p>}
            <div className="cam-actions">
              <button className="btn" disabled={!plan} onClick={save}>导出 NC</button>
              <button className="btn" disabled={!saved} onClick={()=>read.current?.click()}>回读 NC</button>
              <input hidden type="file" data-testid="cam-reread" ref={read} accept=".nc" onChange={e=>{
                const file=e.target.files?.[0];e.target.value='';if(file)verify(file)
              }}/>
              <button className="btn cam-manifest" disabled={!saved} onClick={manifest}>导出 NC 清单</button>
              <button className="btn" disabled={!review} onClick={report}>导出报告</button>
              <button className="btn" disabled={!!first||!review||!!review.actual.issue} onClick={open}>仿真副本</button>
              {mill&&!first&&review&&<button className="btn cam-pair-action" disabled={!!review.actual.issue} onClick={flip}>保留实测并翻面</button>}
              {first&&<p className="cam-pair-action">NC 只含第二面工序，双面结果见报告。工作台副本无法传递双面毛坯。</p>}
            </div>
          </div>
        </div>
      </fieldset>
      <div role="status" className={failure||review&&!review.consistent||carry&&!carry.review.consistent?'cam-note bad':'cam-note'}>
        {busy?'处理中…':failure||<>
          {review&&<b>{carry?'第二面 · ':''}{review.consistent?'文件与教学计划一致':review.changes[0]?
            '回读发现差异 · L'+String(review.changes[0].line)+' · '+review.changes[0].operation:'回读发现差异'}</b>}
          {notice||(review?review.actual.issue||'完整测量记录见图纸下方。':'当前支持平面 DXF、闭合 STL 与直边平面 STEP。')}
        </>}
      </div>
    </dialog>
  </>
}
