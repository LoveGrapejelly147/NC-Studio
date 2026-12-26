import {identify,executed} from './locate'
import {events} from '../../core/compat/Trace'
import {scan} from '../../core/compat/scan'
import type {Binding} from '../../core/config/project'
export {identify}
import { workZero, type Machine, type Move } from '@core/index'
import { latheProfile, sampleDiameter } from '@core/training/lathe'
import { centreSlot, plateOf, shiftZero, studyMill } from '@core/training/millStudy'
import type { Setup } from '../project'
import type { Part } from './grading'

export interface Snapshot {
  text: string
  setup: Setup
  machine: string
  control: string
  skip: boolean
  binding?:Binding
  file?:string
  runId?:string
  inputRevision?:string
}

/** Modify only a teaching copy. The common X displacement is projected onto
 * both paths in diameter mode. It is never written to a real tool table. */
export function variation(part: Part, machine: Machine, snapshot: Snapshot, program?: number, offset?: number): Snapshot {
  const next = structuredClone(snapshot)
  const { setup }=next
  if(program!==undefined) {
    if(!Number.isFinite(program) || (part==='L01' ? program<=0||program>40 : program>=0||program < -20))throw Error('程序值超出教学毛坯范围。')
    const {cuts}=identify(snapshot.text,part)
    for(const word of [...cuts].reverse()){
      const start=word.start+(word.raw.match(/^[a-z]\s*/i)?.[0].length??1)
      next.text=next.text.slice(0,start)+String(program)+(Number.isInteger(program)?'.':'')+next.text.slice(word.end)
    }
    if(identify(next.text,part).value!==program)throw Error('无法替换目标程序行。')
  }
  if(offset!==undefined){
    if(!Number.isFinite(offset)||Math.abs(offset)>5)throw Error('教学对照偏移量限于 ±5 mm。')
    if(part==='L01'){
      for(const key of ['1','2'])setup.toolOffsets[key]={...setup.toolOffsets[key],lessonDiameterShift:offset}
    }else{
      const {stock,workOffsets}=setup
      if(!stock)throw Error('缺少板料。')
      const g=workOffsets['G54']
      Object.assign(setup,shiftZero({machine,...setup,stock},'G54',[g?.X??0,g?.Y??0,-320+offset]))
    }
  }
  return next
}

export function measureGeometry(part: Part, machine: Machine, snapshot: Snapshot, moves: readonly Move[]) {
  const {setup}=snapshot
  const {stock,workOffsets,toolOffsets}=setup
  if (!stock || !moves.length) throw Error('没有可供测量的毛坯或刀路。')
  const isLathe=part==='L01'
  const g=workOffsets['G54']
  if(isLathe){
    if(stock.shape!=='cylinder')throw Error('需要圆棒毛坯。')
    const profile=latheProfile(stock,workZero(workOffsets,stock.workOffset??'G54',true),moves,moves.length-1)
    const probe=sampleDiameter(profile,12.5)
    if(!probe)throw Error('测点不在工件上。')
    const displacement=(slot:string)=>{
      const entry=toolOffsets[slot]
      if(!entry||entry.xWear===undefined||entry.xWear!==0)return undefined
      return entry.lessonDiameterShift??0
    }
    const a=displacement('1'), b=displacement('2')
    const offset=a!==undefined&&a===b?b:null
    const fixture='圆棒 Ø'+String(stock.diameter)+' × '+String(stock.length)+' mm，夹持 '+String(stock.grip??0)+' mm'
    return {measured:probe.value,offset,fixture,method:'右端向左 12.5 mm 处的回转剖面直径',station:'T1 / T2 · G71 粗车与 G70 精车'}
  }
  if(stock.shape!=='block')throw Error('需要方形板料。')
  const job={machine,...setup,stock}
  const result=studyMill(job,moves)
  const slot=centreSlot(result.h,0)
  if(result.incomplete || !slot)throw Error('槽底或侧壁无法可靠识别，请检查毛坯和切削范围。')
  const plate=plateOf(job)
  const offset=g?.Z===undefined?null:g.Z+320
  const fixture='板料 '+[plate.width,plate.length,plate.thick].join(' × ')+' mm，钳座 Z '+String(plate.seat)+' mm'
  return {measured:Number(slot.depth.toFixed(6)),offset,fixture,method:'Y0 截面相对板料顶面的槽深',station:'T7 / T2 · G54 Z '+String(g?.Z??'未知')+' mm'}
}
export function inspect(part:Part,machine:Machine,snapshot:Snapshot,moves:readonly Move[]){
  const geometry=measureGeometry(part,machine,snapshot,moves)
  const {text}=snapshot
  const source=identify(text,part)
  const toolList = [...new Set(moves.map(m=>m.state.tool).filter(t=>t>0))].map(t=>'T'+String(t))
  const indexes=executed(part,source,moves)
  const steps=moves.flatMap((m,i)=>indexes.includes(i)
    ? [{line:m.line+1,move:i+1,iteration:m.iteration??1,tool:m.state.tool,offset:m.state.offset,X:m.position.X,Z:m.position.Z}] : [])
  const trace=events(moves,scan(text),indexes.map(i=>i+1),snapshot.file??part+'.nc','V05/'+snapshot.control,snapshot.runId??'preview')
  return {...geometry,source,toolList,steps,trace}
}
export type Inspection = ReturnType<typeof inspect>
