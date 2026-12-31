import type {Move} from '@core/types'
import {createProfile,cutProfile,type Heightfield,type TurnProfile} from '@core/removal'
import {frame} from './fixture'
import {envelope} from './envelope'
import type {Plan} from './post'
import type {RingCut} from './regions'
import {edgeDistance} from './trace'
import {compareDepths} from './deviation'
import {packDepths,unpackDepths,type Runs} from './gridRuns'

type Difference=ReturnType<typeof compareDepths>
type Checkpoint={operation:string; firstLine:number; lastLine:number; ringId?:string; tool:number}
type Stage=Checkpoint & {
  increment:Runs
  vsModel:Difference
  vsProcess:ReturnType<ReturnType<typeof envelope>['check']>
  changed:number
  minStock:number|null
  maxStock:number|null
  volumeMm3:number
}
export type Grid={
  // XY grows toward the upper right. On Z, column i is face - i * cell.
  axes:'XY'|'Z'
  nx:number
  ny:number
  cell:number
  x0:number
  y0:number
  width:number
  length:number
  radius:number
}
export interface Surface {
  grid:Grid
  goal:Runs
  tolerance:number
  stages:Stage[]
}

const mm=(n:number)=>Math.round(n*1e6)/1e6

// Close a checkpoint at the last feed of each operation or layer. A cycle
// may report many moves on one source line, including its pecks or contour.
function checkpoints(plan:Plan,moves:readonly Move[]) {
  const points=new Map<number,Checkpoint>()
  let active:Checkpoint|undefined, last=-1, pass=0
  for(const [i,m] of moves.entries()){
    if(m.kind!=='feed')continue
    const row=plan.sourceMap[m.line]
    if(!row)throw Error('切削段无法对应 NC 来源。')
    const tool=m.state.tool
    let operation=row.operation.split(' · DXF L')[0]??row.operation
    if(plan.target.part==='L01'){
      operation='T'+String(tool)+' '+(operation.includes('端面')?'端面':'外圆')+(tool===1?'粗车':'精车')
      if(operation==='T1 端面粗车')operation+=' · 第 '+String(++pass)+' 刀'
    }else if(plan.target.feature==='slot'&&tool===7){
      if(row.block.startsWith('G1 Z'))pass++
      operation+=' · 第 '+String(pass)+' 层'
    }
    if(!active||operation!==active.operation||tool!==active.tool){
      if(active)points.set(last,active)
      active={operation,firstLine:row.line,lastLine:row.line,tool,ringId:row.ringId}
    }
    active.lastLine=row.line
    last=i
  }
  if(active)points.set(last,active)
  if(!points.size||points.size>80)throw Error('没有切削阶段或阶段过多。')
  return points
}

// The nominal geometry is evaluated from the selected drawing, fixture and
// process dimensions, independently of both the post and NC interpolator.
// Pockets retain their ideal square corners so a round cutter's residual is visible.
function nominalMill(plan:Plan,g:Grid) {
  const {target}=plan
  const {cx,cy}=frame(plan.setup.fixture)
  const regions:Pick<RingCut,'feature'|'rectangle'|'trace'|'size'>[]=
    target.rings??(target.rectangle||target.trace?[{
      feature:target.feature==='contour'?'contour':target.trace?'trace':'pocket',
      rectangle:target.rectangle,trace:target.trace,size:target.size
    }]:[])
  const goal=new Float64Array(g.nx*g.ny)
  for(let k=0;k<goal.length;k++){
    const x=g.x0+k%g.nx*g.cell,y=g.y0+Math.floor(k/g.nx)*g.cell
    let depth=target.feature==='slot'&&Math.abs(x-cx)<=target.span/2+1e-8?target.size:0
    for(const r of regions){
      const box=r.rectangle
      if(box){
        const wall=Math.min(x-cx-box.minX,box.maxX-x+cx,y-cy-box.minY,box.maxY-y+cy)
        if(wall>=-1e-8&&(r.feature!=='contour'||wall<=8+1e-8))depth=r.size
      }else if(r.trace?.some(e=>edgeDistance(e,{x,y})<=4+1e-8))depth=r.size
    }
    for(const h of target.holes){
      if((x-h.x)**2+(y-h.y)**2<=(h.diameter/2)**2+1e-8)depth=h.depth??0
    }
    goal[k]=depth
  }
  return goal
}

function nominalTurn(plan:Plan,p:TurnProfile) {
  const t=plan.target
  const face=t.feature==='facing'?t.size:t.faceDepth??0
  const faceEnd=face?Math.round(face/p.cell):-1
  const shoulder=t.feature==='facing'?-1:Math.round((face+t.span)/p.cell)
  return Float64Array.from(p.radii,(_,i)=>i<=faceEnd?p.radius:i<=shoulder?p.radius-t.size/2:0)
}

// Midpoint integration, clipped to the physical stock, with outer cells
// covering the partial strip up to the edge. Volume is a grid estimate.
function weight(i:number,n:number,extent:number,cell:number){
  return (i===n-1?extent:(i+0.5)*cell)-Math.max(0,(i-0.5)*cell)
}
function measure(g:Grid,i:number,d:number){
  const dx=weight(i%g.nx,g.nx,g.width,g.cell)
  return g.axes==='Z'?dx*Math.PI*d*(2*g.radius-d):
    d*dx*weight(Math.floor(i/g.nx),g.ny,g.length,g.cell)
}

function recorder(plan:Plan,grid:Grid,goal:Float64Array) {
  const tolerance=plan.unit==='inch'?0.0002:0.00001
  const surface:Surface={grid,tolerance,goal:packDepths(goal),stages:[]}
  const bounds=envelope(plan,grid,tolerance)
  const previous=new Float64Array(goal.length)
  const capture=(point:Checkpoint,depth:(index:number)=>number)=>{
    const current=new Float64Array(goal.length)
    let min=Infinity,max=-Infinity,changed=0,volume=0
    for(let k=0;k<current.length;k++){
      const d=mm(depth(k))
      current[k]=d
      const delta=mm(d-(previous[k]??0))
      if(delta<0)throw Error('同一毛坯的累计去量倒退。')
      previous[k]=delta
      if(delta>0){
        const stock=mm((goal[k]??0)-d)
        min=Math.min(min,stock)
        max=Math.max(max,stock)
        changed++
      }
      if(d>0)volume+=measure(grid,k,d)
    }
    const increment=packDepths(previous)
    previous.set(current)
    const vsProcess=bounds.check(surface.stages.length,point,current)
    surface.stages.push({...point,increment,vsModel:compareDepths(goal,current,tolerance),vsProcess,changed,
      minStock:changed?min:null,maxStock:changed?max:null,volumeMm3:mm(volume)})
  }
  return {surface,capture,count:bounds.count}
}

export function turnSurface(plan:Plan,moves:readonly Move[],...stock:Parameters<typeof createProfile>){
  const stops=checkpoints(plan,moves)
  const p=createProfile(...stock)
  const grid:Grid={axes:'Z',nx:p.radii.length,ny:1,x0:p.face,y0:0,cell:p.cell,
    radius:p.radius,width:(p.radii.length-1)*p.cell,length:0}
  const {surface,capture,count}=recorder(plan,grid,nominalTurn(plan,p))
  moves.forEach((m,i)=>{
    cutProfile(p,m)
    const point=stops.get(i)
    if(point)capture(point,k=>p.radius-(p.radii[k]??NaN))
  })
  if(count!==surface.stages.length)throw Error('车削工序阶段不完整。')
  return {surface,profile:p}
}

export function millRecorder(plan:Plan,moves:readonly Move[]){
  const stops=checkpoints(plan,moves)
  const {width,length}=frame(plan.setup.fixture)
  let log:ReturnType<typeof recorder>|undefined
  function afterFeed(index:number,h:Heightfield){
    const point=stops.get(index)
    if(!point)return
    // The renderer allocates a final guard node outside the workpiece when
    // an extent is not a multiple of the cell pitch. Exclude only those nodes.
    const nx=Math.min(h.nx,Math.floor(width/h.cell+1e-8)+1)
    const ny=Math.min(h.ny,Math.floor(length/h.cell+1e-8)+1)
    if(!log){
      const grid:Grid={axes:'XY',nx,ny,x0:h.x0,y0:h.y0,cell:h.cell,width,length,radius:0}
      log=recorder(plan,grid,nominalMill(plan,grid))
    }
    log.capture(point,k=>h.top-(h.heights[Math.floor(k/nx)*h.nx+k%nx]??NaN))
  }
  function complete(){
    if(!log||log.surface.stages.length!==stops.size||log.count!==stops.size)throw Error('未取得完整的分层去料记录。')
    return log.surface
  }
  return {afterFeed,complete}
}

function addStep(values:Float64Array,step:Runs){
  const delta=unpackDepths(step)
  if(values.length!==delta.length)throw Error('阶段网格不匹配。')
  for(let i=0;i<values.length;i++)values[i]=mm((values[i]??0)+(delta[i]??0))
}
export function depthsAt(surface:Surface,index:number) {
  if(!surface.stages[index])throw Error('缺少去料阶段。')
  const values=new Float64Array(surface.goal.length)
  for(const step of surface.stages.slice(0,index+1))addStep(values,step.increment)
  return values
}

export function compareSurfaces(planned:Surface,actual:Surface) {
  if(JSON.stringify(planned.grid)!==JSON.stringify(actual.grid)||planned.stages.length!==actual.stages.length)
    throw Error('回读与计划的初始毛坯或阶段数不同。')
  const a=new Float64Array(planned.goal.length),b=new Float64Array(actual.goal.length)
  const stages=planned.stages.map((stage,i)=>{
    const found=actual.stages[i]
    if(!found||stage.operation!==found.operation||stage.tool!==found.tool||
      stage.firstLine!==found.firstLine||stage.lastLine!==found.lastLine)throw Error('回读与计划的工序顺序不同。')
    addStep(a,stage.increment)
    addStep(b,found.increment)
    return {...compareDepths(a,b,0),operation:stage.operation,volumeDeltaMm3:mm(found.volumeMm3-stage.volumeMm3)}
  })
  const first=stages.findIndex(s=>s.first!==null)
  return {stages,first:first<0?null:first,identical:first<0}
}
