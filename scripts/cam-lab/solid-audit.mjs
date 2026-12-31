// Independent analytic QA for these 42 fixed teaching examples only.
// No application imports, UI caches or recorded feed coordinates for computing
// removal. This reads the NC text, never runs it, and rejects other templates.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
assert.equal(process.argv.length,3,'Supply a directory containing 教学样件')
const base=path.resolve(process.argv[2])
const samples=path.join(base,'教学样件')
const run='geometry01'
const out=path.join(base,'geometry.json')
assert.ok(!fs.existsSync(out))
const read=name=>{
 assert.equal(name,path.basename(name))
 return fs.readFileSync(path.join(samples,name))
}
const hash=b=>createHash('sha256').update(b).digest('hex')
const result={run,complete:false,pairs:0,stages:0,points:0,mm:0,inch:0,turn:0,mill:0,arcBlocks:0,drillingCycles:0,segments:0,errors:[],maxError:0,reports:[]}
const save=()=>fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'})
const close=(x,y,where,eps=1e-8)=>assert.ok(Math.abs(x-y)<=eps,where+' expected '+x+' got '+y)
const R={2:6,4:4.25,7:4}
const words=s=>{
 const raw=s.replace(/\([^)]*\)/g,'').replace(/[%;]/g,'').trim()
 if(!raw)return {}
 const w={G:[]}
 for(const token of raw.split(/\s+/)){
  const m=token.match(/^([A-Z])([+-]?\d+(?:\.\d*)?)$/)
  assert.ok(m,'Unknown token '+token)
  const [,letter,v]=m
  if(letter==='G')w.G.push(Number(v))
  else {assert.ok(!(letter in w),'Duplicate '+letter);w[letter]=Number(v)}
 }
 return w
}
function checkGrid(g,turn,nc){
 if(turn){
   assert.match(nc,/O0301 /)
   assert.deepEqual([g.axes,g.width,g.nx,g.ny,g.x0,g.cell,g.radius],['Z',80,801,1,0,.1,20])
 }else{
   assert.match(nc,/O0401 /)
   assert.deepEqual([g.axes,g.width,g.length,g.nx,g.ny,g.cell],['XY',80,60,261,196,80/260])
   const corner=nc.includes('TOP CORNER')
   assert.ok(corner||nc.includes('TOP CENTER'))
   assert.deepEqual([g.x0,g.y0],corner?[0,0]:[-40,-30])
 }
}
// Straight translations and plunges in the supplied M01 specimens. Test every
// grid node against the two end disks and the interior perpendicular strip.
function pass(depth,g,ax,ay,bx,by,r,z){
 assert.ok(Number.isFinite(ax+ay+bx+by+r+z)&&z<0)
 const x=bx-ax,y=by-ay,rr=r*r+1e-9,q=x*x+y*y,cut=Math.min(20,-z)
 result.segments++
 for(let j=0,k=0;j<g.ny;j++){
  const v=g.y0+j*g.cell-ay
  for(let i=0;i<g.nx;i++,k++){
   if(depth[k]>=cut)continue
   const u=g.x0+i*g.cell-ax,dot=u*x+v*y
   let inside
   if(dot<=0)inside=u*u+v*v<=rr
   else if(dot>=q)inside=(u-x)**2+(v-y)**2<=rr
   else inside=(u*y-v*x)**2<=rr*q
   if(inside)depth[k]=cut
  }
 }
}
function mill(text,blocks,mm,g,apply){
 let x,y,z,tool,absolute=false
 for(const [idx,w] of blocks.entries()){
  const gc=w.G??[]
  if(gc.includes(90))absolute=true
  if(gc.includes(91))absolute=false
  if(w.T!==undefined){assert.ok(R[w.T]);tool=w.T}
  if(gc.includes(28)){assert.ok(!absolute&&w.Z===0);z=undefined;continue}
  const px=x,py=y,pz=z
  if(w.X!==undefined)x=mm(w.X)
  if(w.Y!==undefined)y=mm(w.Y)
  if(w.Z!==undefined)z=mm(w.Z)
  const move=gc.find(v=>[1,2,3,83].includes(v))
  if(move===undefined){
   assert.ok((w.X===undefined&&w.Y===undefined&&w.Z===undefined)||gc.includes(0)||gc.includes(43),'Unknown motion L'+(idx+1))
   continue
  }
  const line=idx+1
  assert.ok(absolute&&R[tool]&&Number.isFinite(x+y+z))
  if(move===83){
   assert.equal(tool,4)
   const r=mm(w.R),q=mm(w.Q)
   assert.ok(r>0&&q>0&&z<0&&gc.includes(99))
   const cnt=Math.ceil((r-z)/q-1e-10)
   const pecks=Array.from({length:cnt},(_,i)=>Math.max(z,r-(i+1)*q))
   result.drillingCycles++
   apply({line,tool,pecks,x,y,z},a=>pass(a,g,x,y,x,y,R[tool],z))
   z=r
  }else if(move===1){
   assert.ok((x===px&&y===py&&pz>0&&z<0)||z===pz,'Unexpected ramp')
   apply({line,tool,x,y,z},a=>pass(a,g,px,py,x,y,R[tool],z))
  }else{
   // Derive signed rotation from the cross and dot products of the radius
   // vectors, independently of the app's absolute angles. The lesson uses
   // at least four chords, each no more than three degrees.
   assert.ok(z===pz&&w.I!==undefined&&w.J!==undefined)
   const u=-mm(w.I),v=-mm(w.J),cx=px-u,cy=py-v
   const bx=x-cx,by=y-cy
   close(Math.hypot(u,v),Math.hypot(bx,by),'teaching samples use concentric endpoints')
   let angle=Math.atan2(u*by-v*bx,u*bx+v*by)
   if(move===2&&angle>=0)angle-=Math.PI*2
   if(move===3&&angle<=0)angle+=Math.PI*2
   const count=Math.max(4,Math.ceil(Math.abs(angle)*60/Math.PI-1e-11))
   const chords=Array.from({length:count+1},(_,k)=>{
    const a=k*angle/count
    return [cx+u*Math.cos(a)-v*Math.sin(a),cy+v*Math.cos(a)+u*Math.sin(a)]
   })
   result.arcBlocks++
   apply({line,tool,x,y,z,chords},a=>{
    for(let k=1;k<chords.length;k++)pass(a,g,...chords[k-1],...chords[k],R[tool],z)
   })
  }
 }
}
// For the L01 single-shoulder teaching contour, a complete G71 block leaves
// U on diameter and W on the end of the shoulder. G70 follows P10..Q20.
// A facing pass ending at X0 clears the sampled bar through the endpoint.
function turn(blocks,mm,apply){
 let tool
 const start=blocks.findIndex(w=>w.N===10),end=blocks.findIndex(w=>w.N===20)
 if(start!==-1)assert.equal(end,start+2)
 const sweep=(a,z,dia)=>{
  assert.ok(z<0&&dia>=0&&dia<40)
  const last=Math.floor(-z*10+.5)
  for(let i=0;i<=last;i++)a[i]=Math.max(a[i],20-dia/2)
 }
 let rough=false,finish=false
 for(const [k,w] of blocks.entries()){
  if(start>=0&&k>=start&&k<=end)continue
  if(w.T!==undefined)tool=w.T/101
  const line=k+1,gs=w.G??[]
  if(gs.includes(1)){
   assert.ok(tool===1||tool===2)
   assert.equal(w.X,0)
   apply({line,tool,face:true,z:mm(w.Z)},a=>sweep(a,mm(w.Z),0))
  }else if((gs.includes(71)&&w.P!==undefined)||gs.includes(70)){
   assert.equal(w.P,10);assert.equal(w.Q,20);assert.ok(start>0)
   const isRough=gs.includes(71)
   const dia=mm(blocks[start].X)+(isRough?mm(w.U):0)
   const z=mm(blocks[start+1].Z)+(isRough?mm(w.W):0)
   assert.ok(mm(blocks[end].X)>=40)
   if(isRough){assert.equal(tool,1);rough=true}
   else{assert.ok(rough);assert.equal(tool,2);finish=true}
   const lo=isRough?line:start+2,hi=isRough?line:end+1
   apply({line:lo,last:hi,tool,dia,z},a=>sweep(a,z,dia))
  }
 }
 assert.equal(finish,start>=0)
}
function geometry(nc,log,name){
 const blocks=nc.split(/\r?\n/).map(words)
 const units=blocks.flatMap(b=>(b.G??[]).filter(v=>v===20||v===21))
 assert.equal(units.length,1)
 const inch=units[0]===20
 assert.equal(inch,nc.includes('(NC-STUDIO CAM INCH IS-C)'))
 const mm=v=>inch?v*25.4:v
 const {grid:g,stages}=log.surface
 const lathe=nc.includes('O0301 ')
 checkGrid(g,lathe,nc)
 const depth=new Float64Array(g.nx*g.ny),observed=new Float64Array(g.nx*g.ny)
 const feeds=new Set(log.feeds)
 const changes=[]
 let index=0,first=true,lines=0,worst=0
 function apply(op,run){
  const s=stages[index],lo=op.line,hi=op.last??lo
  assert.ok(s&&s.tool===op.tool&&lo>=s.firstLine&&hi<=s.lastLine,name+' L'+lo+' stage '+index)
  if(first)assert.equal(lo,s.firstLine)
  first=false
  const list=[...feeds].filter(v=>v.line>=lo&&v.line<=hi)
  assert.ok(list.length>0)
  for(const a of list){assert.equal(a.tool,op.tool);feeds.delete(a)}
  if(!lathe){
   assert.equal(list.length,op.pecks?.length??1)
   for(const [j,a] of list.entries()){
    close(op.x,a.x,name+' x');close(op.y,a.y,name+' y');close(op.pecks?.[j]??op.z,a.z,name+' z')
    if(op.chords){
     assert.equal(a.path.length,op.chords.length)
     for(const [n,p] of op.chords.entries()){
      close(p[0],a.path[n][0],name+' arc x');close(p[1],a.path[n][1],name+' arc y')
     }
    }
   }
  }else{
   close(op.z,Math.min(...list.map(a=>a.z)),name+' lathe z')
   close(op.dia??0,Math.min(...list.map(a=>a.x)),name+' lathe diameter')
  }
  lines++
  run(depth)
  if(hi!==s.lastLine)return
  let offset=0
  for(let i=0;i<s.increment.data.length;i+=2){
   const count=s.increment.data[i],v=s.increment.data[i+1]
   for(let j=0;j<count;j++)observed[offset++]+=v
  }
  assert.equal(offset,depth.length)
  let bad=0,peak=0,point
  for(let i=0;i<depth.length;i++){
   const delta=Math.abs(observed[i]/1e6-depth[i])
   if(delta>peak){peak=delta;point=i}
   // Check against unrounded physical distances as well as the exact 32-bit
   // stored values. The limit covers a Float32 ULP and 0.000001 mm packing.
   const raw=lathe?20-Math.fround(20-depth[i]):Math.fround(depth[i])
   if(Math.round(raw*1e6)!==observed[i]||delta>0.000002)bad++
  }
  if(bad)throw Error(name+' stage '+(index+1)+' mismatches='+bad+' peak='+peak+' at='+point+' measured='+observed[point]/1e6+' NC='+depth[point])
  changes.push({firstLine:s.firstLine,lastLine:s.lastLine,points:depth.length,maxError:peak})
  result.points+=depth.length
  result.stages++
  result.maxError=Math.max(result.maxError,peak)
  worst=Math.max(worst,peak)
  first=true; index++
 }
 if(lathe)turn(blocks,mm,apply)
 else mill(nc,blocks,mm,g,apply)
 assert.equal(index,stages.length)
 assert.equal(feeds.size,0)
 result[lathe?'turn':'mill']++
 result[inch?'inch':'mm']++
 return {ncSha256:hash(nc),lathe,inch,lines,stages:index,points:index*depth.length,maxError:worst,changes}
}
try{
 for(const file of fs.readdirSync(samples).sort()){
  if(!file.endsWith('.txt')||file.endsWith('-manifest.txt'))continue
  const raw=read(file)
  const {plan,review}=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''))
  const nc=read(review.name)
  assert.equal(hash(nc),review.hash);assert.equal(hash(plan.text),plan.hash)
  const a=geometry(plan.text,plan.calculated,file+' plan')
  const b=geometry(nc.toString('utf8'),review.actual,file+' disk')
  result.reports.push({report:file,sha256:hash(raw),nc:review.name,plan:a,disk:b})
  result.pairs++
 }
 assert.equal(result.pairs,42);assert.equal(result.stages,458);assert.equal(result.points,21314538)
 result.complete=true
 process.stdout.write(JSON.stringify({...result,reports:result.reports.length})+'\n')
} catch(e) {
 result.errors.push(e.stack)
 throw e
}finally{save()}
