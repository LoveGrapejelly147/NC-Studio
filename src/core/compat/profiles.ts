import type { Machine, Control } from '../config/schema'
import type { Binding } from '../config/project'
import baseline from './baseline.json'
import targets from './targets.json'
import {digest} from './digest'

export {targets}
export const rule='NC06.1 / 537230d'
const pins:Readonly<Record<string,string>>=baseline
const teaching:Readonly<Record<string,'turn'|'mill'>>={'nc-training-lathe':'turn','nc-m01':'mill'}
export function training(id:string){return Object.hasOwn(teaching,id)?teaching[id]:undefined}
export function profile(c:Control){
  const codeSystem=c.id.endsWith('list2')?'List 2':c.id.endsWith('list3')?'List 3':c.dialect.gCodeSystem
  return {id:c.id,brand:c.family,model:c.name,purpose:c.machineType,software:'V0.5 教学配置 · 固件未锁定',
    codeSystem,rule,evidence:'V05/'+c.id,controlDigest:digest(c),dialect:c.dialect}
}
export function machineBinding(m:Machine){
  return {id:m.id,revision:'537230d',axes:m.axes,units:'mm',capacity:m.turret?.positions,
    holder:m.turret?.type,tools:m.defaultTools,reference:training(m.id)?'教学回参联锁':'仅仿真',
    options:training(m.id),plc:'无实机 PLC',machineDigest:digest(m)}
}
export type ControllerProfile=ReturnType<typeof profile>
export type MachineBinding=ReturnType<typeof machineBinding>
export function bind(m:Machine,c:Control,skip=false,projectId=crypto.randomUUID() as string):Binding {
  const {controlDigest,codeSystem,software}=profile(c)
  return {projectId,revision:1,rule,software,codeSystem,control:c.id,machine:m.id,controlDigest,machineDigest:digest(m),skip}
}
export function problem(m:Machine|undefined,c:Control|undefined,b?:Binding){
  if(!m||!c)return !m?'找不到原机床配置':'找不到原控制器配置'
  const lathe=m.type==='lathe'||m.type==='mill-turn'
  if((c.machineType==='lathe')!==lathe || !(lathe?['X','Z']:['X','Y','Z']).every(a=>m.axes.some(axis=>axis.name===a)))return '机床用途或轴系不匹配'
  const {machineDigest,controlDigest,software,codeSystem}=bind(m,c,false,'check')
  if(pins['machines/'+m.id]!==machineDigest || pins['controls/'+c.id]!==controlDigest)return '配置摘要与 V0.5 基线不符，或该型号尚未核实'
  if(b && (b.machine!==m.id||b.control!==c.id||b.controlDigest!==controlDigest||b.machineDigest!==machineDigest||
    b.rule!==rule||b.codeSystem!==codeSystem||b.software!==software))return '工程记录的配置摘要、代码体系或修订与当前版本不一致'
  return null
}
export function checkPair(cfg:{machines:Machine[];controls:Control[]},machine:string,control:string,b?:Binding){
  const ms=cfg.machines.filter(m=>m.id===machine),cs=cfg.controls.filter(c=>c.id===control)
  if(ms.length>1||cs.length>1)return '配置 ID 重复，无法唯一绑定'
  const pending=targets.find(t=>t.id===control)
  return pending?pending.label+' 待核实 · '+pending.group+'-E1 '+(pending.missing[0]??''):problem(ms[0],cs[0],b)
}
