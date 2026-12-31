// Independent integer check of all cumulative depth arrays in exported evidence.
// Runs in Node from PowerShell 7 and does not import application code.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
assert.equal(process.argv.length,3,'Supply a directory containing 教学样件')
const base=path.resolve(process.argv[2])
const label='delivered'
const dir=path.join(base,'教学样件')
const sum=bytes=>createHash('sha256').update(bytes).digest('hex')
const read=f=>fs.readFileSync(path.join(dir,f))
const json=f=>JSON.parse(read(f).toString('utf8').replace(/^\uFEFF/,''))
const scale=1e6
const rounding=v=>Math.round(v*scale)/scale
const report={label,reports:[],manifests:[],pairs:0,stages:0,points:0,goalChecks:0,changes:0,contact:[],pathOnly:[]}

function array(record,n){
  assert.equal(record.length,n)
  const a=new Uint32Array(n)
  let pos=0
  assert.equal(record.data.length%2,0)
  for(let k=0;k<record.data.length;k+=2){
    const count=record.data[k],value=record.data[k+1]
    assert.ok(Number.isSafeInteger(count)&&count>0&&pos+count<=n)
    assert.ok(Number.isSafeInteger(value)&&value>=0&&value<=100*scale)
    assert.notEqual(value,record.data[k-1])
    a.fill(value,pos,pos+count)
    pos+=count
  }
  assert.equal(pos,n)
  return a
}

function stats(ref,a,eps,expected){
  let over=0,under=0,pos=0,neg=0,max=0,min=0,first=null,worst=null
  for(let k=0;k<a.length;k++){
    const d=a[k]-ref[k]
    if(Math.abs(d)<=eps)continue
    if(first===null)first=k
    if(Math.abs(d)>Math.max(max,-min))worst=k
    if(d>0){over++;pos+=d;max=Math.max(max,d)}
    if(d<0){under++;neg-=d;min=Math.min(min,d)}
  }
  const observed={total:a.length,over,under,first,worst,sumOver:pos/scale,sumUnder:neg/scale,maxOver:max/scale,maxUnder:Math.abs(min)/scale}
  for(const key of Object.keys(observed))assert.equal(observed[key],expected[key],key)
  return first
}
function weights(n,extent,pitch) {
  const edges=Array.from({length:n+1},(_,i)=>i===0?0:i===n?extent:pitch*(i-.5))
  const w=edges.slice(1).map((v,i)=>v-edges[i])
  assert.ok(w.every(v=>v>0)&&Math.abs(w.reduce((x,y)=>x+y)-extent)<1e-7)
  return w
}
function verifyStage(s,k,goal,current,wx,wy){
  const g=s.grid,stage=s.stages[k]
  const add=array(stage.increment,current.length)
  let min=Infinity,max=-Infinity,pts=0,volume=0
  for(let i=0;i<current.length;i++){
    if(add[i]){
      current[i]+=add[i]
      pts++
      const diff=(goal[i]-current[i])/scale
      min=Math.min(min,diff);max=Math.max(max,diff)
    }
    const d=current[i]/scale
    if(g.axes==='Z'){
      assert.ok(d<=g.radius)
      volume+=Math.PI*(g.radius**2-(g.radius-d)**2)*wx[i]
    }else volume+=wx[i%g.nx]*wy[Math.floor(i/g.nx)]*d
  }
  assert.equal(stage.changed,pts)
  assert.equal(stage.minStock,pts===0?null:min)
  assert.equal(stage.maxStock,pts===0?null:max)
  assert.ok(Math.abs(volume-stage.volumeMm3)<.0000011)
  stats(goal,current,s.tolerance*scale,stage.vsModel)
  report.goalChecks+=current.length
}
for(const name of fs.readdirSync(dir).filter(s=>s.endsWith('.txt')).sort()){
  const d=json(name)
  if(d.format==='NC-Studio-CAM-Manifest'){
    assert.equal(d.version,1)
    assert.equal(path.basename(d.name),d.name)
    const raw=read(d.name)
    assert.equal(sum(raw),d.sha256)
    assert.equal(raw.length,d.bytes)
    assert.equal(d.sourceMap.map(r=>r.block).join('\n'),raw.toString('utf8'))
    assert.equal(d.binding.postVersion,'0.7.0-p6')
    assert.ok(d.stages.every(s=>s.vsProcess.first===null))
    report.manifests.push({name,unit:d.unit,bytes:raw.length,stages:d.stages.length})
    continue
  }
  const {plan:p,review:r}=d
  assert.ok(r&&p,name)
  assert.equal(path.basename(r.name),r.name)
  assert.equal(sum(read(r.name)),r.hash)
  assert.equal(sum(r.text),r.hash)
  assert.equal(sum(p.text),p.hash)
  assert.equal(p.sourceMap.map(e=>e.block).join('\n'),p.text)
  const a=p.calculated.surface,b=r.actual.surface
  assert.deepEqual(a.grid,b.grid);assert.deepEqual(a.goal,b.goal)
  assert.equal(a.tolerance,b.tolerance)
  assert.equal(a.tolerance,p.unit==='inch'?.0002:.00001)
  const n=a.grid.nx*a.grid.ny,goal=array(a.goal,n)
  const A=new Uint32Array(n),B=new Uint32Array(n)
  const g=a.grid,wx=weights(g.nx,g.width,g.cell),wy=g.axes==='XY'?weights(g.ny,g.length,g.cell):null
  assert.equal(a.stages.length,b.stages.length)
  assert.equal(a.stages.length,r.comparison.stages.length)
  let first=null
  for(let k=0;k<a.stages.length;k++){
    const x=a.stages[k],y=b.stages[k],info=r.comparison.stages[k]
    assert.equal(x.operation,info.operation)
    assert.equal(x.vsProcess.first,null)
    for(const key of ['operation','firstLine','lastLine','tool','ringId'])assert.equal(x[key],y[key])
    assert.ok(x.firstLine<=x.lastLine&&x.lastLine<=p.sourceMap.length)
    verifyStage(a,k,goal,A,wx,wy);verifyStage(b,k,goal,B,wx,wy)
    const start=stats(A,B,0,info)
    assert.equal(rounding(y.volumeMm3-x.volumeMm3),info.volumeDeltaMm3)
    if(first===null&&start!==null)first=k
    report.stages++;report.points+=n
  }
  assert.equal(first,r.comparison.first)
  assert.equal(first===null,r.comparison.identical)
  if(r.consistent){
    assert.equal(p.hash,r.hash)
    assert.deepEqual(p.calculated,r.actual)
    assert.equal(first,null);assert.equal(r.actual.issue,'')
    assert.equal(r.pathChanged,false);assert.equal(r.feedDifferences.length,0)
  }else{
    assert.notEqual(p.hash,r.hash);report.changes++
    assert.equal(r.matches,false);assert.equal(r.pathChanged,true)
    if(r.comparison.identical){
      assert.ok(r.feedDifferences.length>0)
      report.pathOnly.push(name)
    }
    for(const c of r.changes){
      assert.equal(p.sourceMap[c.line-1].block,c.before)
      assert.equal(r.text.split(/\r?\n/)[c.line-1],c.after)
      assert.equal(p.sourceMap[c.line-1].operation,c.operation)
    }
  }
  if(r.actual.issue)report.contact.push({name,issue:r.actual.issue})
  report.reports.push({name,nc:r.name,unit:p.unit,stages:a.stages.length,n,first,sha256:r.hash})
  report.pairs++
}
assert.ok(report.pairs>0)
assert.ok(report.contact.length>0&&report.pathOnly.length>0)
const out=path.join(base,'grid.json')
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
process.stdout.write(JSON.stringify({...report,reports:report.pairs,manifests:report.manifests.length})+'\n')
