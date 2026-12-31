import {type Fixture} from './fixture'
import {candidates,type Model,type Setup} from './model'
import {groupHoles,type Hole} from './holes'
import {fmt} from './Drawing'
import type {Preview,Review} from './verify'

type Edit={value:Fixture;update:(patch:Partial<Fixture>)=>void}

export function Workholding({value:f,update,linked=false}:Edit&{linked?:boolean}) {
  const dim=(k:'width'|'length'|'thick'|'clearance'|'allowance',label:string)=>
    <label>{label}<input type="number" step="0.001" aria-label={label} disabled={linked&&['width','length','thick'].includes(k)} value={Number.isFinite(f[k])?f[k]:''}
      onChange={e=>update({[k]:e.target.valueAsNumber})}/></label>
  return <>
    <div className="cam-pair">
      <label>加工面<select aria-label="加工面" disabled={linked} value={f.face} onChange={e=>update({face:e.target.value==='back'?'back':'front',drill:null})}>
        <option value="front">正面</option><option value="back">翻面 · X</option>
      </select></label>
      <label>G54 基准<select aria-label="G54 基准" value={f.datum} onChange={e=>update({datum:e.target.value==='corner'?'corner':'center'})}>
        <option value="center">顶面中心</option><option value="corner">顶面左下</option>
      </select></label>
    </div>
    <details className="cam-setting"><summary>毛坯与夹具 · mm</summary>
      <label>平口钳<select aria-label="平口钳" value={f.vise} onChange={e=>update({vise:e.target.value==='raised'?'raised':'standard'})}>
        <option value="standard">标准 · 座高 95</option><option value="raised">加高 · 座高 115</option>
      </select></label>
      <div className="cam-pair">{dim('width','板宽 X')}{dim('length','板长 Y')}{dim('thick','板厚 Z')}
        {dim('clearance','安全平面 Z')}{dim('allowance','粗铣底余量')}</div>
    </details>
    <p>{f.vise==='standard'?'标准':'加高'}平口钳 · {[f.width,f.length,f.thick].map(v=>Number.isFinite(v)?v:'—').join(' × ')} mm
      <br/>安全平面 {Number.isFinite(f.clearance)?f.clearance:'—'} · 底余量 {Number.isFinite(f.allowance)?f.allowance:'—'} mm</p>
    {linked?<div>沿用首面实际去量，加工面与板料尺寸已锁定。</div>:f.face==='back'&&<div className="cam-warn">绕 X 轴翻转 180°，背面向上。孔槽从新顶面切入，按整块毛坯重算。</div>}
  </>
}

type HoleProps=Edit&{model:Model;setup:Setup;active:string;focus:(id:string)=>void;plan:Preview|null;review:Review|null}

export function HoleEditor({model,setup,value:f,active,focus,update,plan,review}:HoleProps) {
  if(model.kind!=='drawing'||setup.part!=='M01'||!setup.unit)return null
  let holes:Hole[]
  try{holes=candidates(model,setup)}
  catch(e){return <p className="cam-warn">{e instanceof Error?e.message:'请检查孔坐标。'}</p>}
  if(!holes.length)return null
  const current=holes.find(h=>h.id===active)??holes[0]
  if(!current)return null
  const groups=groupHoles(holes.map(h=>({...h,depth:h.depth!==null&&h.depth>0?h.depth:null})))
  const setDepth=(depth:number|null)=>{
    update({depths:{...f.depths,[current.id]:depth}})
  }
  const restore=()=>{
    const depths=Object.fromEntries(Object.entries(f.depths).filter(([id])=>id!==current.id))
    update({depths})
  }
  const idx=holes.indexOf(current)
  const measured=review?.actual.holes[idx]
  return <section className="cam-holes" aria-label="孔组与工序">
    <div className="cam-hole-head"><b>盲孔 · {holes.length} 孔 / {groups.length} 组</b>
      <select aria-label="确认钻头" value={f.drill??''} onChange={e=>update({drill:e.target.value==='4'?4:null})}>
        <option value="">确认孔深并选钻头</option><option value="4">T4 · Ø8.5 钻头</option>
      </select></div>
    <div className="cam-group-list">{groups.map(g=><div key={String(g.diameter)+'-'+String(g.depth)} className="cam-group">
      <span>Ø{fmt(g.diameter)} × {g.depth===null?'待确认':fmt(g.depth)}</span>
      {g.holes.map(h=><button key={h.id} className="btn tiny" aria-pressed={h.id===current.id} onClick={()=>focus(h.id)}>{h.id}</button>)}
    </div>)}</div>
    <div className="cam-hole-edit">
      <span>{current.id} · X{fmt(current.x)} Y{fmt(current.y)}</span>
      <label>孔深 mm<input type="number" step="0.001" min="0.001" aria-label="孔深 mm" value={current.depth??''}
        onChange={e=>setDepth(e.target.value===''?null:e.target.valueAsNumber)}/></label>
      <button className="btn tiny" disabled={f.depths[current.id]===undefined} onClick={restore}>按原图</button>
    </div>
    {plan?<p>计划深度 {plan.calculated.holes[idx]?.depth} mm · 回读 {measured?
      'X'+fmt(measured.x)+' Y'+fmt(measured.y)+' 深 '+(measured.depth===null?'越界':fmt(measured.depth))+' mm':'—'}</p>:
      <p>点选圆或孔号修正孔深。图层 DRILL_D6 表示原图深 6，未标注时须补填。单面计划须留 1 mm 孔底、孔间及边缘余量。翻面后请另查双面壁厚。</p>}
  </section>
}
