import {useEffect, useRef, useState} from 'react'
import {frame} from './fixture'
import {bounds} from './bounds'
import type {Entity} from './dxf'
import {placed,scale,type Model,type Setup} from './model'
import type {Preview} from './verify'

export const fmt=(n:number)=>String(Number(n.toFixed(3)))
const radians=(n:number)=>n*Math.PI/180
function arc(e:Extract<Entity,{kind:'arc'}>) {
  const pt=(angle:number)=>[e.x+e.r*Math.cos(radians(angle)), e.y+e.r*Math.sin(radians(angle))].join(' ')
  const sweep=((e.end-e.start)%360+360)%360
  return ['M',pt(e.start),'A',e.r,e.r,0,sweep>180?1:0,1,pt(e.end)].join(' ')
}

function Mesh({model}:{model: Extract<Model,{kind:'mesh'}>}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const [angle,rotate]=useState(32)
  const [selected,select]=useState(0)
  const surface=model.faces[selected]
  useEffect(()=>{
    const canvas=ref.current,ctx=canvas?.getContext('2d')
    if(!ctx||!canvas)return
    const {min,max,triangles:t}=model
    const center=min.map((n,i)=>(n+(max[i]??0))/2)
    const s=canvas.height*0.9/Math.hypot(...min.map((v,i)=>(max[i]??0)-v))
    const a=radians(angle),sn=Math.sin(a),cs=Math.cos(a)
    const project=(i:number)=>{
      const x=(t[i]??0)-(center[0]??0),y=(t[i+1]??0)-(center[1]??0),z=(t[i+2]??0)-(center[2]??0)
      const u=cs*x-sn*y,v=sn*x+cs*y
      return {x:canvas.width/2+s*u,y:canvas.height/2-s*(0.6*v+0.8*z),depth:0.6*z-0.8*v}
    }
    ctx.clearRect(0,0,canvas.width,canvas.height)
    ctx.lineWidth=1.3
    ctx.strokeStyle='#7ecde1'
    const paths=Array.from({length:t.length/9},(_,index)=>{
      const i=index*9
      return {i,p:project(i),q:project(i+3),r:project(i+6)}
    })
    const draw=(i:number,highlight:boolean)=>{
      const row=paths[i]
      if(!row)return
      const {p,q,r}=row
      ctx.beginPath()
      ctx.moveTo(p.x,p.y)
      ctx.lineTo(q.x,q.y)
      ctx.lineTo(r.x,r.y)
      ctx.closePath()
      if(highlight){ctx.fillStyle='#f7bb4577';ctx.fill()}
      ctx.strokeStyle=highlight?'#ffd167':'#7ecde1'
      ctx.stroke()
    }
    paths.forEach((_,i)=>draw(i,false))
    if(!model.faces.length)return
    if(surface)for(let i=surface.start;i<surface.end;i+=9)draw(i/9,true)
    const pick=(event:MouseEvent)=>{
      const rect=canvas.getBoundingClientRect()
      const ratio=Math.min(rect.width/canvas.width,rect.height/canvas.height)
      const x=(event.clientX-rect.left-rect.width/2)/ratio+canvas.width/2
      const y=(event.clientY-rect.top-rect.height/2)/ratio+canvas.height/2
      let nearest=-Infinity
      for(const {i,p,q,r} of paths){
        const det=(q.y-r.y)*(p.x-r.x)+(r.x-q.x)*(p.y-r.y)
        if(Math.abs(det)<1e-8)continue
        const a=((q.y-r.y)*(x-r.x)+(r.x-q.x)*(y-r.y))/det
        const b=((r.y-p.y)*(x-r.x)+(p.x-r.x)*(y-r.y))/det
        const c=1-a-b
        if(Math.min(a,b,c)<-1e-8)continue
        const z=p.depth*a+q.depth*b+r.depth*c
        if(z>nearest){
          nearest=z
          select(model.faces.findIndex(f=>f.start<=i&&f.end>i))
        }
      }
    }
    canvas.addEventListener('click',pick)
    return ()=>canvas.removeEventListener('click',pick)
  },[model,angle,surface])
  return <><canvas ref={ref} width={900} height={480} aria-label={model.faces.length?'STEP 实体选面':'STL 三角网格'}/>
    {model.faces.length>0&&<select className="cam-faces" aria-label="实体与面" value={selected} onChange={e=>select(Number(e.target.value))}>
      {model.faces.map(({solid,id},i)=><option key={id} value={i}>实体 #{solid} · 面 #{id}</option>)}
    </select>}
    <label className="cam-rotate">旋转 <input aria-label="旋转网格" type="range" min={-180} max={180} value={angle} onChange={e=>rotate(Number(e.target.value))}/>{angle}°</label></>
}

type Selection={
  active:string;focus:(id:string)=>void
  region:'slot'|'rectangle'|'turn'|'trace'|null;pickFeature:(feature:Setup['feature'])=>void
}
function Draft({model,setup,cut,active,focus,region,pickFeature}:{model:Extract<Model,{kind:'drawing'}>;setup:Setup;cut?:Preview['calculated']}&Selection) {
  const turn=setup.part==='L01'
  const showStock=setup.unit!==null
  const safe=(n:number,d:number)=>Number.isFinite(n)&&Math.abs(n)<=1e6?n:d
  const f=setup.fixture
  const fixture={...f,width:Math.max(1,safe(f.width,80)),length:Math.max(1,safe(f.length,60))}
  const {width,length,cx,cy}=frame(fixture)
  const paths=placed(model.entities,{...setup,fixture,zeroX:safe(setup.zeroX,0),zeroY:safe(setup.zeroY,0)})
  const b=bounds(paths)
  const boundary=region==='rectangle'||region==='slot'?bounds(paths.filter(e=>e.kind==='line')):null
  const inside=region==='slot'?'slot':'pocket'
  const edge=region==='turn'?'shaft':region==='trace'?'trace':region==='slot'?'slot':'contour'
  const filled=setup.feature===inside||setup.feature==='face'
  const left=turn?-80:cx-width/2,top=turn?20:cy+length/2,bottom=turn?0:cy-length/2
  const right=turn?0:cx+width/2
  const x=showStock?Math.min(b.minX,left):b.minX,y=showStock?Math.max(b.maxY,top):b.maxY
  const w=(showStock?Math.max(b.maxX,right):b.maxX)-x
  const h=y-(showStock?Math.min(b.minY,bottom):b.minY)
  const step=Math.max(w,h,0.001)/35
  const view=[x-step*3,-y-step*4,w+step*6,h+step*8].join(' ')
  return <svg viewBox={view} role="img" aria-label="工件轮廓与进给刀路">
    <g transform="scale(1 -1)" fill="none">
      {showStock&&<>
        <rect x={left} y={bottom} width={right-left} height={top-bottom} fill="#273b4a" stroke="#82a1b8" strokeWidth={step*0.12}/>
        <path d={'M'+String(left-step)+' 0 H'+String(right+step)+' M0 '+String(bottom-step)+' V'+String(top+step)}
          strokeDasharray={String(step*0.6)} stroke="#81a6b9" strokeWidth={step*0.068}/>
        <circle r={step*0.4} fill="#fff"/>
      </>}
      {boundary&&<rect data-feature={inside} className="cam-region"
        x={boundary.minX} y={boundary.minY} width={boundary.maxX-boundary.minX} height={boundary.maxY-boundary.minY}
        fill={filled?setup.feature==='face'?'#69e0ee35':'#ffc95b36':'transparent'}
        onClick={()=>pickFeature(inside)}><title>{inside==='slot'?'选择开口槽':'选择矩形型腔'}</title></rect>}
      <g stroke="#69e0ee" strokeWidth={step*0.24}>
        {paths.map(e=>e.kind==='line'?<line key={e.line} x1={e.x1} stroke={region&&setup.feature===edge?'#ffc95b':undefined} y1={e.y1} x2={e.x2} y2={e.y2}/>:
          e.kind==='arc'?<path key={e.line} d={arc(e)} stroke={setup.feature==='trace'?'#ffc95b':undefined}/>:<circle key={e.line} cx={e.x} cy={e.y} r={e.r}
            className={turn||!showStock?'':'cam-ring'} data-hole={'H'+String(e.line)}
            fill={!turn&&active==='H'+String(e.line)?'#f6c45080':'transparent'}
            onClick={()=>{if(!turn&&showStock)focus('H'+String(e.line))}}><title>H{e.line} · Ø{fmt(2*e.r)}</title></circle>)}
      </g>
      {region==='turn'&&showStock&&<>
        <line x1={0} x2={0} y1={0} y2={20} stroke={setup.feature==='facing'?'#ffc95b':'#a6dbff'} strokeWidth={step*0.26}/>
        <line data-feature="facing" className="cam-edge" x1={0} x2={0} y1={0} y2={20}
          stroke="transparent" strokeWidth={step*1.2} onClick={()=>pickFeature('facing')}><title>选择毛坯右端面</title></line>
      </>}
      {region==='trace'&&paths.map(e=>e.kind==='arc'&&<path key={e.line} data-feature="trace" className="cam-edge"
        d={arc(e)} stroke="transparent" strokeWidth={step*1.2}
        onClick={()=>pickFeature('trace')}><title>DXF L{e.line} · 圆弧刀心线</title></path>)}
      {region&&paths.map(e=>e.kind==='line'&&<line key={e.line} data-feature={edge} className="cam-edge"
        x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="transparent" strokeWidth={step*1.2}
        onClick={()=>pickFeature(edge)}><title>DXF L{e.line} · {turn?'车削截面':region==='trace'?'自由轮廓刀心线':region==='slot'?'开口槽':'矩形轮廓'}</title></line>)}
      {cut?.feeds.map((f,i)=><polyline key={i} points={f.path.map(p=>p.join(',')).join(' ')} strokeWidth={step*0.15}
        strokeDasharray={f.finish?undefined:String(step*0.55)} stroke={f.finish?'#ffac72':'#ffdb61'}>
        <title>L{f.line} · T{f.tool} · Z{f.z}</title></polyline>)}
      {cut?.holes.map(h=><circle key={h.line} cx={h.x} cy={h.y} r={step*0.48} fill="#fbb843" pointerEvents="none"/>)}
    </g>
    {showStock&&<g fill="#c5dbea" fontSize={step*1.5}>
      <text x={right+step*1.3} y={step*0.5}>{turn?'Z':'X'}</text>
      <text x={step*0.4} y={-top-step*1.5}>{turn?'R':'Y'}</text>
    </g>}
  </svg>
}

export function Drawing({model,setup,cut,active,focus,region,pickFeature}:{model:Model;setup:Setup;cut?:Preview['calculated']}&Selection) {
  const sizes=model.kind==='mesh'?model.min.map((n,i)=>(model.max[i]??0)-n):[model.box.maxX-model.box.minX,model.box.maxY-model.box.minY]
  return <div className="cam-drawing">
    <div className="cam-caption"><strong>{model.name}</strong>
      <span>{model.kind==='mesh'?model.faces.length?String(new Set(model.faces.map(f=>f.solid)).size)+' 个实体 · '+String(model.faces.length)+' 个面':String(model.triangles.length/9)+' 个三角面':String(model.entities.length)+' 个图元'}</span></div>
    <div className="cam-view">{model.kind==='mesh'?<Mesh model={model}/>:<Draft model={model} region={region} pickFeature={pickFeature} active={active} focus={focus} setup={setup} cut={cut}/>}</div>
    <div className="cam-caption"><span>包围盒 {sizes.map(x=>fmt(x*scale(setup.unit))).join(' × ')} {setup.unit?'mm':'原图单位'}</span>
      {model.kind==='drawing'&&<span>{setup.part==='M01'&&<>{setup.fixture.face==='back'?'背面':'正面'} · G54 {setup.fixture.datum==='center'?'中心':'左下'} · </>}<i>图元</i> {cut&&<><i>粗加工</i> {cut.feeds.some(f=>f.finish)&&<i>精加工</i>}</>}</span>}</div>
  </div>
}
