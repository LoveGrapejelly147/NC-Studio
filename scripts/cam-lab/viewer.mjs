// Creates a self-contained, read-only companion for the delivered validation records.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
assert.equal(process.argv.length,3,'Supply a directory containing 教学样件')
const base=path.resolve(process.argv[2])
const samples=path.join(base,'教学样件')
const read=name=>fs.readFileSync(path.join(samples,name))
const hash=buf=>createHash('sha256').update(buf).digest('hex')
const labels={
 'multi-rough-edited':'三环首层少切，后续补齐',
 'pocket-hidden-edited':'型腔补切掩盖进给轨迹变化',
 'faceShaft-edited':'端面后车外圆，直径改小',
 'inch-plate-edited':'翻面孔槽板，末孔改浅',
 'loops-drill-contact-edited':'铣后钻孔，刀具碰钳座',
 '孔位差异':'翻面孔槽板，末孔移位',
 '末孔差异':'翻面孔槽板，末孔改浅',
 'pocket-edited':'型腔末层改深',
 'trace-edited':'线弧轮廓末层改深',
 'contour-edited':'矩形内轮廓末层改深',
 'slot-edited':'通槽精铣改深',
 'facing-edited':'右端面终点改动',
 'audit-edited':'基础通槽改码',
 multi:'三环混合加工','multi-mm':'三环混合加工',faceShaft:'端面后车外圆',
 'loops-drill':'三环铣后钻孔','inch-plate':'翻面孔槽板',一致:'翻面孔槽板',
 'arc-inch':'线弧闭环','arc-boundary-mm':'舍入边界圆弧',arc:'单条开放弧',
 mirror:'镜像线弧轮廓',trace:'线弧闭环',polygon:'五边形刀心线',
 plane:'平面留底',contour:'矩形内轮廓',pocket:'矩形型腔',slot:'通槽粗精铣',
 shaft:'阶梯轴',facing:'端面去量 1 mm',facing17:'端面去量 1.7 mm',L01:'基础阶梯轴',
 first:'双面 · 首面原文','first-edited':'双面 · 首面末孔改浅',second:'双面 · 第二面原文',
 'second-moved':'双面 · 第二面末孔移位','second-restored':'双面 · 重开复算第二面','second-rebased':'双面 · 改动首面后复算第二面',
 p2:'P2 工艺工程复算','p5-facing':'P5 端面复算','p5-trace':'P5 线弧复算'
}
const files=fs.readdirSync(samples).filter(n=>n.endsWith('.txt')&&!n.endsWith('-manifest.txt'))
assert.deepEqual(files.sort(),Object.keys(labels).map(n=>n+'.txt').sort())
const entries=Object.entries(labels).map(([id,label])=>{
 const file=id+'.txt'
 const raw=read(file)
 const {plan:p,review:r}=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''))
 assert.equal(path.basename(r.name),r.name)
 assert.equal(hash(read(r.name)),r.hash)
 assert.equal(hash(p.text),p.hash)
 assert.ok([p.unit==='inch',p.unit==='mm'].includes(true))
 const a=p.calculated.surface,b=r.actual.surface
 assert.deepEqual(a.grid,b.grid)
 assert.deepEqual(a.goal,b.goal)
 assert.equal(a.stages.length,b.stages.length)
 const stages=a.stages.map((x,i)=>({plan:x,disk:b.stages[i],diff:r.comparison.stages[i]}))
 assert.ok(stages.length>0)
 return {id,label,file,reportHash:hash(raw),nc:r.name,hash:r.hash,planHash:p.hash,unit:p.unit,
  machine:p.machine,post:p.binding?.postVersion,grid:a.grid,goal:a.goal,tol:a.tolerance,stages,
  ok:r.consistent,issue:r.actual.issue,first:r.comparison.first,
  feeds:r.feedDifferences.map(v=>v.line),changes:r.changes}
})
const template=fs.readFileSync(path.join(import.meta.dirname,'viewer.html'),'utf8')
assert.equal(template.split('@@PAYLOAD@@').length,2)
const data=JSON.stringify(entries).replaceAll('<','\\u003c').replaceAll('&','\\u0026')
const text=template.replace('@@PAYLOAD@@',()=>data)
fs.writeFileSync(path.join(base,'去料对照.html'),text,{flag:'wx'})
process.stdout.write(JSON.stringify({reports:entries.length,stages:entries.reduce((a,b)=>a+b.stages.length,0),bytes:Buffer.byteLength(text),sha256:hash(text)})+'\n')
