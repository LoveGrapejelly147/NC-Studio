import {methodNames,type Region,type RingChoice,type RingKind} from './regions'

type Props={
  regions:Region[]
  selected:RingChoice[]
  toggle:(id:string,pocket?:boolean)=>void
  update:(list:RingChoice[])=>void
}
const methods:RingKind[]=['contour','pocket','face','trace']
export function RingEditor({regions,selected,toggle,update}:Props) {
  const edit=(i:number,patch:Partial<RingChoice>)=>update(selected.map((old,k)=>i===k?{...old,...patch}:old))
  const move=(i:number,step:number)=>{
    const list=[...selected]
    const row=list.splice(i,1)[0]
    if(row)list.splice(i+step,0,row)
    update(list)
  }
  return <section className="cam-rings" aria-label="轮廓工序">
    <div className="cam-tree">
      <b>加工顺序</b>
      {regions.map(r=><button className="btn tiny" key={r.id} aria-pressed={selected.some(c=>c.id===r.id)}
        onClick={()=>toggle(r.id)} title={'DXF L'+r.lines.join(' / L')}>{r.id} · {r.rectangle?'矩形':'刀心线'}</button>)}
    </div>
    {!selected.length&&<p>点边选择内轮廓或刀心线，点矩形内部选择型腔。再次点选可移除。</p>}
    {selected.map(({id,kind,depth},i)=>{
      const rectangle=regions.find(r=>r.id===id)?.rectangle
      return <div className="cam-ring-row" key={id} data-operation={id}>
        <strong>{i+1} · {id}</strong>
        <select aria-label={id+' 工序'} value={kind} onChange={e=>edit(i,{kind:e.target.value as RingKind})}>
          {methods.filter(m=>rectangle||m==='trace').map(m=><option key={m} value={m}>{methodNames[m]}</option>)}
        </select>
        <label><input aria-label={id+' 深度'} type="number" min="1" max="8" step="0.001"
          value={Number.isFinite(depth)?depth:''} onChange={e=>edit(i,{depth:e.target.valueAsNumber})}/> mm</label>
        <span>
          <button className="btn tiny" aria-label={id+' 上移'} disabled={i===0} onClick={()=>move(i,-1)}>↑</button>
          <button className="btn tiny" aria-label={id+' 下移'} disabled={i===selected.length-1} onClick={()=>move(i,1)}>↓</button>
          <button className="btn tiny" aria-label={id+' 移除'} onClick={()=>toggle(id)}>移除</button>
        </span>
      </div>
    })}
    <p>T7 Ø8 · 每条轮廓单独设深度。沿刀心线无半径补偿。平面粗铣保留底余量。</p>
  </section>
}
