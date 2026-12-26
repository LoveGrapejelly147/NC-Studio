import { z } from 'zod'
import {legacyIdentify} from './legacy'
import {BindingSchema} from '../../core/config/project'
import {checkPair} from '../../core/compat/profiles'
import { loadProject, type SimulationResult } from '@core/index'
import type { BundledConfigs } from '../types'
import { simulationInput } from '../simulationInput'
import { projectData } from '../project'
import { archive } from './archive'
import { feedback, type Observation } from './feedback'
import { grade, analyze, type Group, type Part, type Analysis } from './grading'
import type { Lesson } from './Author'
import { inspect, variation, type Snapshot, type Inspection } from './process'
import type { Summary } from './Review'
import course from './course.json'

export const modes=['演示','分步练习','独立考核'] as const
export type Mode=typeof modes[number]
export const groupNames={operation:'操作与装夹',process:'程序与补偿',dimension:'尺寸',review:'复盘解释'}
export const ruleVersion='NC 06.1'
const legacy='NC 05.1'
const positive=z.number().int().min(0).max(100)
const partId=z.enum(['L01','M01'])
const text=z.string().trim().min(1).max(400)
export const lessonSchema=z.strictObject({
  id:z.string().regex(/^[\w-]{1,64}$/),part:partId,version:z.number().int().min(1).max(100000),
  title:text.max(48),drawing:text,stock:text,datum:text,operations:text,tools:text.regex(/^T[1-9]\d*(,T[1-9]\d*)*$/),
  steps:z.array(text).length(4),hint:text,reflection:text,solution:text,
  weights:z.strictObject({operation:positive,process:positive,dimension:positive,review:positive}),
  target:z.number().positive(),tolerance:z.number().min(0)
}).refine(d=>d.target<=(d.part==='L01'?40:20)&&d.tolerance<d.target
  && Object.values(d.weights).reduce((a,b)=>a+b,0)===100
  && new Set(d.tools.split(',')).size===d.tools.split(',').length)
export function starter(part:Part):Lesson {
  return {id:part,part,version:1,...structuredClone(course[part]),target:part==='L01'?30:5,tolerance:0.1,
    weights:{operation:25,process:25,dimension:35,review:15}}
}
export function parsePack(s:string,part:Part,snapshot?:Snapshot):Lesson{
  const parsed=z.union([
    z.strictObject({schema:z.literal('nc.lesson.1'),rules:z.literal(legacy),lesson:lessonSchema}),
    z.strictObject({schema:z.literal('nc.lesson.2'),rules:z.literal(ruleVersion),lesson:lessonSchema,control:z.string(),machine:z.string(),binding:BindingSchema.optional()})
  ]).safeParse(JSON.parse(s))
  if(!parsed.success||parsed.data.lesson.part!==part)throw Error('练习包无效或与当前机型不匹配。')
  if(snapshot&&parsed.data.schema==='nc.lesson.2'){
    const {machine,control,binding:a}=parsed.data
    const b=snapshot.binding
    if(!a||!b||control!==snapshot.control||machine!==snapshot.machine||a.control!==control||a.machine!==machine||
      a.controlDigest!==b.controlDigest||a.machineDigest!==b.machineDigest||a.rule!==b.rule||
      a.software!==b.software||a.codeSystem!==b.codeSystem)throw Error('练习包绑定的机床或控制器不同。')
  }
  return parsed.data.lesson
}
export function pack(lesson:Lesson,s?:Snapshot){return JSON.stringify({schema:'nc.lesson.2',rules:ruleVersion,lesson,control:s?.control??'',machine:s?.machine??'',binding:s?.binding},null,2)}
const versionSchema=z.object({id:z.string(),lesson:lessonSchema})
const savedLessons=(key='nc06.lessons')=>archive(localStorage,key,(x):x is {id:string;lesson:Lesson}=>versionSchema.safeParse(x).success)
export function shelf(part:Part){
  const items=[...savedLessons().list().map(x=>x.lesson),...savedLessons('nc05.lessons').list().map(x=>x.lesson),starter(part)]
  return items.filter((l,i)=>l.part===part&&items.findIndex(v=>v.id===l.id)===i)
}
export function saveLesson(l:Lesson,copy:boolean){
  const prev=shelf(l.part).find(x=>x.id===l.id)
  if(!copy&&prev?.version!==l.version)throw Error('其他窗口已更新题目，请另存为新题。')
  const next=lessonSchema.parse({...l,id:copy?crypto.randomUUID():l.id,version:copy?1:l.version+1})
  savedLessons().append({id:next.id+'@'+String(next.version),lesson:next})
  return next
}

export interface EventRow { at:string; event:string; detail:string; move:number }
export interface Attempt {
  id:string; lesson:Lesson; mode:Mode; initial:Snapshot; start:string
  log:EventRow[]; aligned:boolean; blocked:boolean; ran:string; alignedAtStart:boolean
}
export interface Answer {
  id:string; attempt:Attempt; final:Snapshot; digest:string; initialDigest:string
  inspection:Inspection; analysis:Analysis; observation:Observation; summary:Summary; rig:string[]
}
function validSnapshot(x:unknown):x is Snapshot {
  if(!x || typeof x!=='object' || !('text' in x) || typeof x.text!=='string')return false
  const r=x as Snapshot
  return typeof r.skip==='boolean'&&typeof r.control==='string'&&typeof r.machine==='string'
    &&r.text.length<=100000&&loadProject({...projectData(r.machine,r.control,r.setup,r.binding),program:'课堂.nc'}).ok
}
const summaryShape=z.object({title:text,revision:z.number(),part:partId,mode:text,time:text,rule:text,value:z.number(),target:z.number(),tolerance:z.number(),uncertainty:z.number(),delta:z.number(),side:z.number().nullable(),cause:text,verdict:text,program:z.number(),offset:z.number().nullable(),line:z.number(),raw:z.string(),datum:text,total:z.number(),critical:z.boolean(),pending:z.boolean(),
  groups:z.array(z.object({name:text,earned:z.number(),max:z.number()})).length(4),
  deductions:z.array(z.object({id:text,cost:z.number(),label:text,fix:text})),solution:text,reflection:text})
const answerShape=z.object({
  id:z.string(),attempt:z.object({lesson:lessonSchema,id:z.string(),mode:z.enum(modes),initial:z.custom<Snapshot>(validSnapshot),log:z.array(z.object({event:text,detail:z.string(),move:z.number(),at:text}))}),
  initialDigest:z.string().length(64),digest:z.string().length(64),final:z.custom<Snapshot>(validSnapshot),summary:summaryShape,
  rig:z.array(z.string()),inspection:z.object({toolList:z.array(text),fixture:text,method:text,station:text,steps:z.array(z.object({line:z.number(),move:z.number(),tool:z.number(),iteration:z.number()})),source:z.object({lines:z.array(z.number())})}),
  analysis:z.object({traceable:z.boolean(),verdict:z.enum(['合格','超差','待复核']),programIssue:z.boolean(),offsetIssue:z.boolean().nullable()}),
  observation:z.object({finished:z.boolean(),aligned:z.boolean(),part:partId,blocked:z.boolean(),wrongTool:z.boolean(),traceable:z.boolean(),reflectionCorrect:z.boolean(),verdict:text,programIssue:z.boolean(),offsetIssue:z.boolean().nullable()})
})
const store=(key:string)=>archive(localStorage,key,(x):x is Answer=>answerShape.safeParse(x).success)
export const answers=()=>({
  list:()=>[...store('nc06.answers').list(),...store('nc05.answers').list()],
  append:(a:Answer)=>store('nc06.answers').append(a)
})
export async function readAnswer(json:string,part:Part){
  const a=JSON.parse(json) as Answer
  if(!answerShape.safeParse(a).success||a.summary.part!==part||a.attempt.lesson.part!==part||
    a.digest!==await fingerprint(a.final)||a.initialDigest!==await fingerprint(a.attempt.initial))throw Error('答卷格式、机型或摘要不匹配。')
  return a
}
export function replayIssue(a:Answer,cfg:BundledConfigs){
  if(![legacy,ruleVersion].includes(a.summary.rule))return '缺少原评分规则'
  const s=a.final,i=a.attempt.initial
  if(s.control!==i.control||s.machine!==i.machine||a.summary.part!==a.attempt.lesson.part)return '初始机型与提交记录不一致'
  if(a.summary.rule===ruleVersion&&(!s.binding||!i.binding||s.binding.projectId!==i.binding.projectId))return '缺少同一工程的版本记录'
  if(a.summary.rule===legacy && (s.binding||i.binding))return '历史答卷版本冲突'
  return checkPair(cfg,s.machine,s.control,s.binding)??checkPair(cfg,i.machine,i.control,i.binding)
}
export function options(part:Part){
  return ['基准正确','程序值错误',part==='L01'?'等效直径偏置错误':'工件零点错误','两处偏差抵消','两处偏差叠加','证据不足，待复核']
}
export function evaluate(lesson:Lesson,v:Inspection){
  return analyze({part:lesson.part,program:v.source.value,offset:v.offset,target:lesson.target,
    tolerance:lesson.tolerance,uncertainty:0.02,measured:v.measured})
}
export function scoreLesson(l:Lesson,o:Observation){
  const max={operation:25,process:25,dimension:35,review:15}
  const findings=feedback(o).map(e=>({...e,cost:Math.round(e.cost*l.weights[e.group]/max[e.group])}))
  const res=grade(l.weights,findings)
  const balance={...l.weights}
  const deductions=res.items.map(e=>{
    const cost=Math.min(e.cost,balance[e.group])
    balance[e.group]-=cost
    return {...e,cost}
  })
  const groups=(Object.keys(groupNames) as Group[]).map(g=>({name:groupNames[g],earned:res.points[g],max:l.weights[g]}))
  return {groups,deductions,total:res.total,critical:res.critical,pending:!o.traceable||o.verdict==='待复核'||!o.finished}
}
export async function fingerprint(s:Snapshot){
  const bytes=new TextEncoder().encode(JSON.stringify(s))
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
}
export async function submit(attempt:Attempt,final:Snapshot,v:Inspection,finished:boolean,reflection:string,rig:string[]):Promise<Answer>{
  const {lesson:l,mode}=attempt
  const a=evaluate(l,v)
  const observation:Observation={part:l.part,finished,aligned:attempt.alignedAtStart,blocked:attempt.blocked,
    wrongTool:v.toolList.some(t=>!l.tools.split(',').includes(t)),programIssue:a.programIssue,offsetIssue:a.offsetIssue,traceable:a.traceable,
    verdict:a.verdict,reflectionCorrect:reflection===(a.traceable?a.cause:'证据不足，待复核')}
  const summary:Summary={...scoreLesson(l,observation),title:l.title,revision:l.version,part:l.part,mode,time:new Date().toLocaleString('zh-CN',{hour12:false}),rule:ruleVersion,
    value:a.value,target:l.target,tolerance:l.tolerance,uncertainty:0.02,delta:a.delta,side:a.side,cause:a.cause,verdict:a.verdict,
    program:v.source.value,offset:v.offset,line:v.source.line,raw:v.source.raw,datum:l.datum,solution:l.solution,reflection:reflection||'未选择'}
  const record=structuredClone({id:attempt.id,attempt,final,inspection:v,analysis:a,observation,summary,rig})
  return {...record,digest:await fingerprint(record.final),initialDigest:await fingerprint(record.attempt.initial)}
}

/** Re-run the exact submitted text in a disposable simulation worker.
 * A time limit in the UI prevents an imported macro from blocking the screen. */
export function compareInput(answer:Answer,cfg:BundledConfigs,factor:'program'|'offset'|'both'){
  const issue=replayIssue(answer,cfg)
  if(issue)throw Error(issue+'，仅保留原始答卷。')
  const {part,target,offset}=answer.summary
  if(answer.summary.rule===legacy)legacyIdentify(answer.final.text,part)
  if(offset===null)throw Error('偏置记录不完整，须先复核原始刀补或零点。')
  const machine=cfg.machines.find(m=>m.id===answer.final.machine)
  const control=cfg.controls.find(c=>c.id===answer.final.control)
  if(!machine||!control)throw Error('缺少原机型或控制器，无法重算。')
  const snapshot=variation(part,machine,answer.final,factor==='offset'?undefined:part==='L01'?target:-target,factor==='program'?undefined:0)
  const input=simulationInput(snapshot.text,machine,control,cfg.alarmCatalogs,snapshot.setup,snapshot.skip)
  return {input,finish:(r:SimulationResult)=>{
    if(!r.finished||r.stoppedBy)throw Error('副本仿真未完成，无法给出对照值。')
    return inspect(part,machine,snapshot,r.moves)
  }}
}
