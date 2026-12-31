import type {Grid} from './surface'
import type {Plan} from './post'
import {edgeDistance} from './trace'
import {frame} from './fixture'

type Boundary=(x:number,y:number)=>number
type Pass={tool:number;ringId?:string;depth:number;boundary:Boundary;band:number;id?:string}

// This second calculation is independent of both emitted coordinates and
// simulated moves. A positive distance is outside the required sweep.
function expectedPasses(plan:Plan,g:Grid) {
  const {target:t,setup:{fixture:f}}=plan
  const {cx,cy}=frame(f)
  const inch=plan.unit==='inch'
  const band=inch?0.0002:1e-8
  const work:Pass[]=[]
  function rough(size:number,boundary:Boundary,ringId?:string,margin=band){
    const stop=Math.round((size-f.allowance)*1000)
    for(let z=2000;z<stop;z+=2000)work.push({depth:z/1000,tool:7,boundary,ringId,band:margin})
    work.push({depth:stop/1000,tool:7,boundary,ringId,band:margin})
  }
  if(g.axes==='Z'){
    // The tip clears all stations up to and including the rounded face or
    // shoulder station. Only inch output may cross a half-cell rounding tie.
    const face=t.feature==='facing'?t.size:t.faceDepth??0
    const bar=(tool:number,depth:number,end:number)=>{
      work.push({tool,depth,boundary:z=>z-end-g.cell/2,band:inch?0.00026:1e-8})
    }
    if(face){
      const stop=Math.round(face*10)-2
      for(let k=10;k<stop;k+=10)bar(1,g.radius,k/10)
      bar(1,g.radius,stop/10)
      bar(2,g.radius,face)
    }
    if(t.feature!=='facing'){
      const step=g.radius-t.size/2
      bar(1,step-0.2,face+t.span-0.1)
      bar(2,step,face+t.span)
    }
    return work
  }
  if(t.feature==='slot'){
    rough(t.size,x=>Math.abs(x-cx)-4)
    const shift=(t.span-12)/2
    work.push({tool:2,depth:t.size,band,boundary:x=>Math.abs(Math.abs(x-cx)-shift)-6})
  }
  for(const item of t.rings??[t]){
    const ringId='id' in item?item.id:undefined
    const {rectangle:r,trace,size,feature}=item
    if(trace){
      const margin=trace.some(e=>e.center)?0.019:band
      const boundary:Boundary=(x,y)=>{
        let d=Infinity
        for(const edge of trace)d=Math.min(d,edgeDistance(edge,{x,y}))
        return d-4
      }
      rough(size,boundary,ringId,margin)
      work.push({tool:7,depth:size,band:margin,boundary,ringId})
    }else if(r){
      const left=cx+r.minX+4,right=cx+r.maxX-4,bottom=cy+r.minY+4,top=cy+r.maxY-4
      const boundary:Boundary=(x,y)=>{
        const dx=Math.max(left-x,x-right),dy=Math.max(bottom-y,y-top)
        if(feature==='face'){
          // The nearest centre of the 80%-diameter raster or the final
          // closing pass on the right. Include each circular end cap.
          const pass=left+6.4*Math.max(0,Math.min(Math.floor((right-left)/6.4),Math.round((x-left)/6.4)))
          return Math.hypot(Math.min(Math.abs(x-pass),Math.abs(x-right)),Math.max(dy,0))-4
        }
        if(feature==='contour'&&Math.max(dx,dy)<0)return -Math.max(dx,dy)-4
        return Math.hypot(Math.max(0,dx),Math.max(0,dy))-4
      }
      if(feature==='face')work.push({tool:7,depth:size-f.allowance,boundary,ringId,band})
      else{
        rough(size,boundary,ringId)
        work.push({tool:7,depth:size,boundary,ringId,band})
      }
    }
  }
  for(const h of t.holes){
    work.push({tool:4,depth:h.depth??0,id:h.id,band,boundary:(x,y)=>Math.hypot(x-h.x,y-h.y)-h.diameter/2})
  }
  return work
}

export function envelope(plan:Plan,g:Grid,tolerance:number){
  const passes=expectedPasses(plan,g)
  const min=new Float64Array(g.nx*g.ny),max=new Float64Array(min.length)
  let boundary:Boundary|undefined
  const distance=new Float64Array(min.length)
  function check(index:number,stage:{operation:string;tool:number;ringId?:string},values:Float64Array){
    const pass=passes[index]
    if(!pass||pass.tool!==stage.tool||pass.ringId!==stage.ringId||pass.id&&!stage.operation.endsWith(' '+pass.id))
      throw Error('工序、刀号或阶段数与工艺工程不一致。')
    if(boundary!==pass.boundary){
      boundary=pass.boundary
      for(let i=0;i<distance.length;i++)distance[i]=g.axes==='Z'?boundary(i*g.cell,0):
        boundary(g.x0+i%g.nx*g.cell,g.y0+Math.floor(i/g.nx)*g.cell)
    }
    let over=0,under=0,uncertain=0,maxOver=0,maxUnder=0
    let first:number|null=null
    for(let i=0;i<min.length;i++){
      const d=distance[i]??Infinity
      if(d < -pass.band)min[i]=Math.max(min[i]??0,pass.depth)
      if(d <= pass.band)max[i]=Math.max(max[i]??0,pass.depth)
      const low=min[i]??0,high=max[i]??0,z=values[i]??NaN
      if(low!==high)uncertain++
      if(z>high+tolerance+1e-9){
        over++
        maxOver=Math.max(z-high,maxOver)
      }else if(z<low-tolerance-1e-9){
        under++
        maxUnder=Math.max(low-z,maxUnder)
      }else continue
      first??=i
    }
    return {over,under,first,uncertain,maxOver:Number(maxOver.toFixed(6)),maxUnder:Number(maxUnder.toFixed(6)),
      boundaryMm:pass.band,expectedDepth: +pass.depth.toFixed(6)}
  }
  return {count:passes.length,check}
}
