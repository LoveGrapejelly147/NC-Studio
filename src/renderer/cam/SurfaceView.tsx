import {useEffect,useMemo,useRef,useState} from 'react'
import {depthsAt} from './surface'
import {unpackDepths} from './gridRuns'
import type {Preview,Review} from './verify'

type Mode='planned'|'actual'|'difference'
const number=(v:number)=>String(Number(v.toFixed(6)))
const colors={
  blank:[26,42,56],cut:[65,194,188],over:[246,103,83],under:[255,196,79]
}
type ViewProps={plan:Preview;review:Review|null;locate:(line:number)=>void}
export function SurfaceView({plan,review,locate}:ViewProps){
  const log=plan.calculated.surface
  const {grid:g,stages}=log
  const first=review?.comparison.first??null
  const feed=review?.feedDifferences[0]
  const [index,setIndex]=useState(first??stages.length-1)
  const [mode,setMode]=useState<Mode>(first!==null?'difference':review?'actual':'planned')
  const [probe,setProbe]=useState<number|null>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const step=stages[index],disk=review?.actual.surface.stages[index]
  const shown=mode==='planned'?step:disk
  const stats=mode==='difference'?review?.comparison.stages[index]:shown?.vsModel
  const eps=mode==='difference'?0:log.tolerance
  const turn=g.axes==='Z'
  const rows=turn?160:g.ny
  const goal=useMemo(()=>unpackDepths(log.goal),[log])
  const planned=useMemo(()=>depthsAt(log,index),[log,index])
  const actual=useMemo(()=>review?depthsAt(review.actual.surface,index):null,[review,index])
  const reference=mode==='difference'?planned:goal
  const measured=mode==='planned'?planned:actual
  const point=probe??stats?.worst??measured?.findIndex(v=>v>0)??0
  const at=point<0?0:point
  const col=at%g.nx,row=Math.floor(at/g.nx)
  const x=turn?g.x0-col*g.cell:g.x0+col*g.cell
  const y=g.y0+row*g.cell
  const delta=(measured?.[at]??0)-(reference[at]??0)
  useEffect(()=>{
    const ctx=canvas.current?.getContext('2d')
    if(!ctx||!measured)return
    const pixels=ctx.createImageData(g.nx,rows)
    for(let j=0;j<rows;j++)for(let i=0;i<g.nx;i++){
      const k=turn?g.nx-1-i:(rows-1-j)*g.nx+i
      const a=reference[k]??0,b=measured[k]??0
      let color=b-a>eps+1e-9?colors.over:a-b>eps+1e-9?colors.under:b?colors.cut:colors.blank
      if(turn){
        const r=Math.abs((j+0.5)*2/rows-1)*g.radius
        if(r<g.radius-Math.max(a,b))color=colors.blank
        else if(r>g.radius-Math.min(a,b))color=colors.cut
      }
      pixels.data.set(color,(j*g.nx+i)*4)
      pixels.data[(j*g.nx+i)*4+3]=255
    }
    ctx.putImageData(pixels,0,0)
  },[g,measured,reference,rows,turn,eps])
  if(!step||!stats||!shown)return null
  const stock=shown.minStock===null?'本阶段无新增去料':shown.minStock===shown.maxStock?number(shown.minStock):
    number(shown.minStock)+'～'+number(shown.maxStock??0)
  const position=(v:number)=>String((v+0.5)*100/g.nx)+'%'
  function jump(i:number){
    setIndex(i)
    setProbe(null)
    const target=stages[i]
    if(target)locate(target.firstLine)
  }
  return <details className="cam-surface" data-testid="cam-surface">
    <summary>全域去料与余量 · {g.nx}{turn?'':' × '+String(g.ny)} 点 · {stages.length} 阶段
      {review&&<strong className={first!==null||review.pathChanged?'cam-warn':''}>{first!==null?'第 '+String(first+1)+' 阶段起有差异':
        review.pathChanged?'各阶段去量相同，刀路有变化':'各阶段去量与计划相同'}</strong>}
    </summary>
    <div className="cam-surface-controls">
      <label>累计加工至<select aria-label="去料阶段" value={index} onChange={e=>jump(Number(e.target.value))}>
        {stages.map((s,i)=><option key={i} value={i}>{i+1} · {s.operation}{(review?.comparison.stages[i]?.first??null)!==null?' · 有差异':''}</option>)}
      </select></label>
      <label>比较基准<select aria-label="去料比较" value={mode} onChange={e=>{setProbe(null);setMode(e.target.value as Mode)}}>
        <option value="planned">模型 → 计划</option>
        <option value="actual" disabled={!review}>模型 → 回读</option>
        <option value="difference" disabled={!review}>计划 → 回读</option>
      </select></label>
    </div>
    <div className="cam-map">
      <div className="cam-field" style={{aspectRatio:String(g.nx)+' / '+String(rows)}}>
        <canvas ref={canvas} width={g.nx} height={rows} tabIndex={0} aria-label="去料偏差图，单击或用方向键选择测点"
          onClick={e=>{
            const r=e.currentTarget.getBoundingClientRect()
            const i=Math.min(g.nx-1,Math.max(0,Math.floor((e.clientX-r.left)/r.width*g.nx)))
            const j=Math.min(g.ny-1,Math.max(0,Math.floor((r.bottom-e.clientY)/r.height*g.ny)))
            setProbe(turn?g.nx-1-i:j*g.nx+i)
          }}
          onKeyDown={e=>{
            const shift=turn?-1:1
            const dx=e.key==='ArrowLeft'?-shift:e.key==='ArrowRight'?shift:0
            const dy=e.key==='ArrowUp'?1:e.key==='ArrowDown'?-1:0
            if(!dx&&!dy)return
            e.preventDefault()
            setProbe(Math.max(0,Math.min(g.ny-1,row+dy))*g.nx+Math.max(0,Math.min(g.nx-1,col+dx)))
          }}/>
        <i className={turn?'axial':''} style={{left:position(turn?g.nx-1-col:col),top:turn?'0':String(100-(row+0.5)*100/g.ny)+'%'}}/>
      </div>
      <div className="cam-map-stat">
        <div>比较 {stats.total} 点</div>
        <span className="over">过切 {stats.over} 点</span><div>最大 {number(stats.maxOver)} mm</div>
        <span className="under">余料 {stats.under} 点</span><div>最大 {number(stats.maxUnder)} mm</div>
        <span className="equal">去料相同</span><div>深色为原料</div>
        <button className="btn tiny" disabled={stats.worst===null} onClick={()=>setProbe(stats.worst)}>定位最大偏差</button>
      </div>
    </div>
    <div className="cam-probe" data-testid="cam-probe">
      <b>{turn?'Z '+number(x):'X '+number(x)+' · Y '+number(y)}</b> · {turn?'径向':'轴向'}去量 / mm
      <div>模型 {number(goal[at]??0)} · 计划 {number(planned[at]??0)} · 回读 {actual?number(actual[at]??0):'—'} · 差 {delta>0?'+':''}{number(delta)}</div>
    </div>
    <p>本阶段改变 {shown.changed} 点 · {turn?'径向':'轴向'}余量范围 {stock}{shown.changed?' mm':''}{!disk&&<> · 累计去料约 {shown.volumeMm3.toFixed(1)} mm³</>}</p>
    {disk&&<p data-testid="cam-volumes">估算体积 / mm³ · 计划 {step.volumeMm3.toFixed(3)} · 回读 {disk.volumeMm3.toFixed(3)} · 回读减计划 {number(review.comparison.stages[index]?.volumeDeltaMm3??0)}</p>}
    <p className={shown.vsProcess.first!==null?'cam-warn':''} data-testid="process-bounds">
      按本阶段刀具范围核对 · 超出 {shown.vsProcess.over} 点 · 未切到 {shown.vsProcess.under} 点 · 边界敏感 {shown.vsProcess.uncertain} 点
    </p>
    <p>G54 · {turn?'Z 向右，沿轴向取样':'X 向右，Y 向上'} · 间距 {number(g.cell)} mm · 深度容差 {number(eps)} mm。体积由网格估算。模型按理想边界计算，粗加工留量、刀具圆角与离散边界均会产生差异。边界敏感点保留原差值。计划与回读逐点比较。</p>
    <div className="cam-tree"><button className="btn tiny" onClick={()=>locate(step.firstLine)}>查看起始段 L{step.firstLine}</button>
      {first!==null&&<button className="btn tiny" onClick={()=>{jump(first);setMode('difference')}}>首个差异</button>}
      {feed&&<button className="btn tiny" onClick={()=>locate(feed.line)}>首处进给变化 L{feed.line}</button>}
      <button className="btn tiny" onClick={()=>jump(stages.length-1)}>最终去料</button>
    </div>
  </details>
}
