import {readdirSync,writeFileSync} from 'node:fs'
import {machineConfig,controlConfig} from '../tests/helpers/configs'
import {scope,capability} from '../src/core/compat/scope'
import {profile,machineBinding,problem,targets,rule} from '../src/core/compat/profiles'
import {templates} from '../src/core/compat/templates'
const list=(name:string)=>readdirSync('configs/'+name).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5))
const machines=list('machines').map(machineConfig)
const controls=list('controls').map(controlConfig)
const rows:string[][]=[['品牌与型号','控制器 ID','用途','软件或教学配置','代码体系','规则版本','配置摘要','机床 ID','机床摘要','选件','功能','状态','证据编号','适用参数与例程','限制或原因']]
for(const m of machines){
 const mb=machineBinding(m)
 const option=[mb.axes.map(a=>a.name).join('/'),mb.units,mb.holder,mb.capacity,mb.reference].join(' · ')
 for(const c of controls){
  if(problem(m,c))continue
  const p=profile(c)
  for(const f of scope){
   const a=capability(m.id,c.id,f)
   const sample=a.evidence==='HOLE-06'?'O2001 · R2/R5，初始 Z50':a.evidence==='O1002'?'O1002 · T05':a.evidence.startsWith('SYS')?(m.type==='lathe'?'L01 · Ø40 · Z0':'M01 · 80×60×20 · G54 Z−320'):'未核定'
   rows.push([p.model,p.id,p.purpose,p.software,p.codeSystem,p.rule,p.controlDigest,m.id,mb.machineDigest,option,f,a.status,a.evidence,sample,a.reason])
  }
 }
 for(const t of targets){
  if(m.id!==(t.group==='GM'?'nc-m01':'nc-training-lathe'))continue
  for(const f of scope){
   const a=capability(m.id,t.id,f)
   rows.push([t.label,t.id,t.purpose,'待核实','待核实','未注册','无',m.id,mb.machineDigest,option+' · 候选',f,a.status,a.evidence,'无审定例程',a.reason+'，'+t.exclude])
  }
 }
}
for(const t of templates)rows.push(['候选机床','未绑定',t.purpose,'待核实','待核实',rule,'无',t.id,'无',String(t.capacity)+' 位','模板','待核实','规划 1.2','仅核对刀位上限',t.needs])
const csv=rows.map(row=>row.map(s=>'"'+s.replaceAll('"','""')+'"').join(',')).join('\r\n')
writeFileSync('docs/V0.6-兼容矩阵.csv','\ufeff'+csv+'\r\n')
process.stdout.write(JSON.stringify({machines:machines.length,controls:controls.length,rows:rows.length-1,targets:targets.length})+'\n')
