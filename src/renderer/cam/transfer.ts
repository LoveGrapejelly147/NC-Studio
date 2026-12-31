import {simulate,workZero} from '@core/index'
import {createHeightfield,cutHeightfield} from '@core/removal'
import {simulationInput} from '../simulationInput'
import {post,teachingJob} from './post'
import {checkRecipe,samePlate,type FirstSide} from './process'
import {preflight,reread,type Preview,type Review} from './verify'
import {depthsAt,type Grid,type Surface} from './surface'
import {packDepths,unpackDepths} from './gridRuns'
import {inMaterial} from './fixture'
import {wallMap} from './walls'
import {wallStats} from './wallStats'

const clean=(n:number)=>Number(n.toFixed(6))
type Cut=Preview['calculated']

// The sampling origin is always the lower left in the *active* G54. If Y
// has a fractional end strip the mirrored first face needs a different
// sampling origin. Re-cut that lattice from NC instead of rounding row IDs.
function priorDepths(plan:Preview,review:Review){
  const s=review.actual.surface,g=s.grid
  const offset=g.length-(g.ny-1)*g.cell
  if(Math.abs(offset)<1e-8)return {offset:0,depth:depthsAt(s,s.stages.length-1)}
  const job=teachingJob('M01',plan.setup.fixture)
  const {machine,control,alarms,setup}=job
  if(!setup.stock)throw Error('缺少板料。')
  const h=createHeightfield(setup.stock,workZero(setup.workOffsets,setup.stock.workOffset??'G54',false))
  h.y0+=offset
  const result=simulate(simulationInput(review.text,machine,control,alarms,setup))
  if(result.diagnostics.length||!result.finished)throw Error('首面重采样未完成。')
  for(const m of result.moves){
    if(m.kind!=='feed')continue
    if(![2,4,7].includes(m.state.tool))throw Error('首面刀具不在教学范围。')
    cutHeightfield(h,m,false)
  }
  const depth=Float64Array.from({length:g.nx*g.ny},(_,k)=>
    clean(h.top-(h.heights[Math.floor(k/g.nx)*h.nx+k%g.nx]??NaN)))
  return {offset,depth}
}

export interface Carry {first:FirstSide;plan:Preview;review:Review;depth:Float64Array;offset:number}
export function bindFirst(first:FirstSide,plan:Preview,review:Review):Carry{
  if(plan.target.part!=='M01'||review.actual.surface.grid.axes!=='XY'||review.actual.issue)
    throw Error('首面必须是已回读且无干涉的 M01 板件。')
  if(plan.hash!==first.planHash||review.hash!==first.ncHash)
    throw Error('首面 NC 摘要不一致。请重选原始回读文件。')
  const {depth,offset}=priorDepths(plan,review)
  const thick=plan.setup.fixture.thick
  for(let i=0;i<depth.length;i++){
    const d=depth[i]??NaN
    if(d>thick&&d<=thick+0.000003)depth[i]=thick
  }
  return {first,plan,review,depth,offset}
}

export async function restoreFirst(first:FirstSide,file:File):Promise<Carry>{
  const job=checkRecipe(first.recipe)
  const p=await preflight(post(job.model,job.setup,job.revision))
  if(p.hash!==first.planHash)throw Error('首面工艺复算与保存的程序不符。')
  const r=await reread(p,file)
  return bindFirst(first,p,r)
}

function atGrid(g:Grid,depth:Float64Array,thick:number,initial:Float64Array){
  // A Float32 height stored exactly at the material floor can overrun it
  // by a few millionths of a millimetre. Clip only that representation error.
  for(let k=0;k<depth.length;k++){
    const v=depth[k]??NaN
    if(v>thick&&v<=thick+0.000003)depth[k]=thick
  }
  const map=wallMap(g.nx,g.ny,thick,initial,depth)
  const stats=wallStats(g.nx,g.ny,g.cell,g.width,g.length,thick,map.prior,map.wall,map.added,map.overlap)
  return {map,stats}
}

function analyse(carry:Carry,s:Surface,thick:number){
  const g=s.grid,a=carry.review.actual.surface.grid
  if(g.axes!=='XY'||g.nx!==a.nx||g.ny!==a.ny||g.cell!==a.cell||g.width!==a.width||g.length!==a.length)
    throw Error('翻面前后的网格不匹配。')
  const depth=new Float64Array(g.nx*g.ny)
  const stages=s.stages.map(({operation,firstLine,lastLine,increment})=>{
    const delta=unpackDepths(increment)
    for(let k=0;k<depth.length;k++)depth[k]=clean((depth[k]??0)+(delta[k]??0))
    const {map,stats}=atGrid(g,depth,thick,carry.depth)
    const {through,touch,shared,minWall,weakest,firstThrough}=map
    return {operation,firstLine,lastLine,through,touch,shared,minWall,weakest,firstThrough,...stats}
  })
  const first=stages.findIndex(s=>s.through>0)
  return {stages,first:first<0?null:first}
}

function drillWalls(plan:Preview,cut:Cut,map:ReturnType<typeof wallMap>){
  const g=cut.surface.grid
  return cut.holes.map(h=>{
    let points=0,through=0,min=Infinity,max=-Infinity,peak=0
    for(let j=0;j<g.ny;j++){
      const dy=g.y0+j*g.cell-h.y
      if(Math.abs(dy)>4.250001)continue
      for(let i=0;i<g.nx;i++){
        const dx=g.x0+i*g.cell-h.x
        if(dx*dx+dy*dy>4.25**2+1e-9)continue
        const k=j*g.nx+i,t=map.wall[k]??NaN
        if(!t)through++
        points++
        min=Math.min(min,t)
        max=Math.max(max,t)
        peak=Math.max(peak,map.overlap[k]??0)
      }
    }
    const xyz=inMaterial(plan.setup.fixture,h.x,h.y,0)
    return {id:h.id,line:h.line,x:h.x,y:h.y,materialX:clean(xyz.x),materialY:clean(xyz.y),points,through,
      min:points?min:null,max:points?max:null,overlap:peak,
      state:!points?'超出板料':!through?'未贯通':through===points?'全部贯通':'部分贯通'}
  })
}

export function materialAt(carry:Carry,second:Preview,cut:Cut,index:number):{
  grid:Grid;depth:Float64Array;map:ReturnType<typeof wallMap>;stats:ReturnType<typeof wallStats>;thick:number
}{
  samePlate(carry.first,second.setup)
  const g=cut.surface.grid
  const depth=depthsAt(cut.surface,index)
  const thick=second.setup.fixture.thick
  const {map,stats}=atGrid(g,depth,thick,carry.depth)
  return {grid:g,depth,map,stats,thick}
}

export function transfer(carry:Carry,p:Preview,cut:Cut){
  samePlate(carry.first,p.setup)
  const g=cut.surface.grid
  const thick=p.setup.fixture.thick
  const {first,stages}=analyse(carry,cut.surface,thick)
  const {map}=materialAt(carry,p,cut,stages.length-1)
  const holes=drillWalls(p,cut,map)
  return {first,stages,holes,grid:g,thickness:thick}
}
export type Transfer=ReturnType<typeof transfer>

export function firstInfo(carry:Carry){
  const {first,plan,review,offset}=carry
  return {model:plan.model,revision:plan.revision,fixture:plan.setup.fixture,unit:plan.unit,g54:plan.g54,
    name:first.name,selected:review.name,sha256:review.hash,planHash:plan.hash,consistent:review.consistent,
    changes:review.changes,issue:review.actual.issue,grid:review.actual.surface.grid,offsetY:offset,
    binding:plan.binding}
}

export function transferReport(carry:Carry,plan:Preview,review:Review){
  const preview=transfer(carry,plan,plan.calculated),actual=transfer(carry,plan,review.actual)
  const {map}=materialAt(carry,plan,review.actual,actual.stages.length-1)
  return {format:'NC-Studio-CAM-Two-Sides',version:1,first:firstInfo(carry),
    second:{name:review.name,sha256:review.hash,planHash:plan.hash,consistent:review.consistent,issue:review.actual.issue},
    consistent:carry.review.consistent&&review.consistent,
    frame:'第二面 G54，绕 X 翻转。首面实测已映射。prior 为首面去量，wall 为最终壁厚。两者单位均为百万分之一毫米，按个数和值交替存储。',
    prior:packDepths(map.prior),wall:packDepths(map.wall),preview,actual}
}
