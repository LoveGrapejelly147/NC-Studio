import {useEffect,useMemo,useRef,useState} from 'react'
import type {Preview,Review} from './verify'
import {inMaterial} from './fixture'
import {materialAt,transfer,type Carry} from './transfer'

const fmt=(n:number)=>String(Number(n.toFixed(6)))
const number=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:3})

interface Props {carry:Carry;plan:Preview;review:Review|null;locate:(line:number)=>void}

export function TransferView({carry,plan,review,locate}:Props){
  const [preview,setPreview]=useState(false)
  const cut=preview?plan.calculated:review?.actual??plan.calculated
  const summary=useMemo(()=>transfer(carry,plan,cut),[carry,plan,cut])
  const [index,setIndex]=useState(summary.stages.length-1)
  const [cursor,setCursor]=useState<number|null>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const {grid:g,depth,map,stats,thick}=useMemo(()=>materialAt(carry,plan,cut,index),[carry,plan,cut,index])
  const row=summary.stages[index]
  const k=cursor??map.weakest??map.firstThrough??Math.floor(map.wall.length/2)
  const i=k%g.nx,j=Math.floor(k/g.nx)
  const x=g.x0+i*g.cell,y=g.y0+j*g.cell
  const src=inMaterial(plan.setup.fixture,x,y,0)
  const current=map.wall[k]??0
  const overlapCount=map.overlap.reduce((n,d)=>n+Number(d>0),0)
  const single=map.through-map.touch-overlapCount
  const previous=map.prior[k]??0
  const now=depth[k]??0
  useEffect(()=>{
    const ctx=canvas.current?.getContext('2d')
    if(!ctx)return
    const pixels=ctx.createImageData(g.nx,g.ny)
    for(let k=0;k<map.wall.length;k++){
      const t=map.wall[k]??0
      const color=t===0?(map.overlap[k]?[250,112,91]:[253,203,95]):
        map.prior[k]&&depth[k]?(t<1?[254,150,77]:[69,206,184]):map.prior[k]?[88,142,212]:depth[k]?[170,187,201]:[32,58,75]
      const at=4*((g.ny-1-Math.floor(k/g.nx))*g.nx+k%g.nx)
      pixels.data.set(color,at)
      pixels.data[at+3]=255
    }
    ctx.putImageData(pixels,0,0)
  },[g,map,depth])
  if(!row)return null
  function jump(n:number){
    setIndex(n);setCursor(null)
    const step=summary.stages[n]
    if(step)locate(step.firstLine)
  }
  function probe(x:number,y:number){
    setCursor(Math.max(0,Math.min(g.ny-1,y))*g.nx+Math.max(0,Math.min(g.nx-1,x)))
  }
  return <section className="cam-surface cam-walls" data-testid="cam-walls">
    <div className="cam-wall-title"><b>双面剩余壁厚</b>
      <span>{carry.plan.setup.fixture.face==='front'?'正面 → 背面':'背面 → 正面'} · 板厚 {thick} mm</span>
    </div>
    {!carry.review.consistent&&<p className="cam-warn">首面文件有变化，以下使用首面实际回读去量。</p>}
    {!!review&&!review.consistent&&<p className="cam-warn">{review.actual.issue||'第二面回读有变化，请对照计划。'}</p>}
    <div className="cam-surface-controls">
      <label>第二面累计至<select aria-label="双面阶段" value={index} onChange={e=>jump(Number(e.target.value))}>
        {summary.stages.map((s,n)=><option value={n} key={n}>{n+1} · {s.operation}{s.through?' · 已贯通':''}</option>)}
      </select></label>
      <label>首面实测叠加<select aria-label="第二面结果" value={review&&!preview?'actual':'plan'} onChange={e=>{setPreview(e.target.value==='plan');setCursor(null)}}>
        <option value="plan">第二面计划</option><option disabled={!review} value="actual">第二面回读</option>
      </select></label>
    </div>
    <div className="cam-map">
      <div className="cam-field" style={{aspectRatio:String(g.nx)+' / '+String(g.ny)}}>
        <canvas width={g.nx} height={g.ny} ref={canvas} tabIndex={0} aria-label="剩余壁厚图，单击或用方向键选择测点"
          onClick={e=>{
            const r=e.currentTarget.getBoundingClientRect()
            probe(Math.floor((e.clientX-r.left)/r.width*g.nx),Math.floor((r.bottom-e.clientY)/r.height*g.ny))
          }}
          onKeyDown={e=>{
            const dx=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0
            const dy=e.key==='ArrowUp'?1:e.key==='ArrowDown'?-1:0
            if(dx||dy){e.preventDefault();probe(i+dx,j+dy)}
          }}/>
        <i style={{left:String((i+.5)*100/g.nx)+'%',top:String(100-(j+.5)*100/g.ny)+'%'}}/>
      </div>
      <div className="cam-map-stat">
        <span className="under">恰好接通 {map.touch} 点</span>
        <span className="over">重叠贯通 {overlapCount} 点</span>
        {single>0&&<div>单面贯通 {single} 点</div>}
        <span className="equal">双侧有余壁 {map.shared-map.touch-overlapCount} 点</span>
        <div>最薄正壁厚 {map.minWall===null?'—':fmt(map.minWall)+' mm'}</div>
        <div className="cam-wall-legend">蓝 · 仅首面 灰 · 仅次面<br/>橙 · 双侧余壁不足 1 mm</div>
        <button className="btn tiny" disabled={map.weakest===null} onClick={()=>setCursor(map.weakest)}>定位最薄壁</button>
      </div>
    </div>
    <div className="cam-probe" data-testid="wall-probe">
      <b>G54 X {fmt(x)} Y {fmt(y)}</b> 原料中心系 X {fmt(src.x)} Y {fmt(src.y)}
      <div>首面 {fmt(previous)} ＋ 次面 {fmt(now)} · 余壁 <b>{fmt(current)} mm</b> · 重叠 {fmt(map.overlap[k]??0)} mm</div>
      <div className="cam-wall-strip" aria-hidden="true">
        {[previous,current,map.added[k]??0].map((v,n)=><i key={n} style={{width:String(v/thick*100)+'%'}}/>)}
      </div>
    </div>
    <p data-testid="wall-volume">估算体积 / mm³ 首面 {number(stats.priorMm3)} 次面新增 {number(stats.addedMm3)} 剩余 {number(stats.remainingMm3)}
      <br/>重叠 {number(stats.overlapMm3)} mm³ 不重复扣除 · 贯通面积 {number(stats.throughMm2)} mm²</p>
    <div className="cam-tree">
      <button className="btn tiny" onClick={()=>locate(row.firstLine)}>查看 L{row.firstLine}</button>
      {summary.first!==null&&<button className="btn tiny" onClick={()=>{
        if(summary.first!==null){jump(summary.first);setCursor(summary.stages[summary.first]?.firstThrough??null)}
      }}>首次贯通 · 第 {summary.first+1} 阶段</button>}
      <button className="btn tiny" onClick={()=>jump(summary.stages.length-1)}>双面最终结果</button>
    </div>
    {!!summary.holes.length&&<>
      <p>第二面全部工序结束后的孔区 · 点孔号查看孔心附近测点</p>
      <table className="cam-results" data-testid="wall-holes"><thead><tr><th>孔号</th><th>孔区</th><th>贯通点 / 总点</th><th>最薄 / mm</th><th>重叠 / mm</th></tr></thead>
        <tbody>{summary.holes.map(h=><tr key={h.line}>
          <td><button className="btn tiny" onClick={()=>{
            setIndex(summary.stages.length-1);locate(h.line)
            probe(Math.round((h.x-g.x0)/g.cell),Math.round((h.y-g.y0)/g.cell))
          }}>{h.id}</button></td>
          <td>{h.state}</td><td>{h.through} / {h.points}</td>
          <td>{h.min===null?'—':fmt(h.min)}</td><td>{fmt(h.overlap)}</td>
        </tr>)}</tbody></table>
    </>}
    <p>按第二面坐标叠加两面去量，间距 {fmt(g.cell)} mm。最薄正壁厚只统计两面都加工且未贯通的点。贯通按网格判断，未验证真实钻尖与装夹稳定性。</p>
  </section>
}
