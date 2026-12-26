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
}

export function identify(text: string, part: Part) {
  const lines = text.split(/\r\n?|\n/)
  const pattern = part === 'L01'
    ? /^\s*N10\s*G0*0\s*X\s*([+-]?(?:\d+\.?\d*|\.\d+))(?=\s|;|$)/i
    : /^\s*G0*1\s*Z\s*([+-]?(?:\d+\.?\d*|\.\d+))(?=[\sF;]|$)/i
  const cuts = lines.flatMap((raw,i) => {
    const m = pattern.exec(raw.replace(/\([^()]*\)/g,'').split(';')[0] ?? '')
    return m ? [{line:i+1,raw,value:Number(m[1])}] : []
  })
  const first = cuts[0]
  if(!first || !Number.isFinite(first.value) || cuts.length !== (part==='L01'?1:2)
    || cuts.some(x=>x.value!==first.value)) throw Error(part==='L01'
      ? '仅支持 L01 的 N10 G00 X 轮廓。请检查源程序。'
      : '仅支持 M01 两处深度一致的 G1 Z 下刀段。请核对两把刀的程序。')
  return { ...first, lines:cuts.map(c=>c.line) }
}

/** Modify only a teaching copy. The common X displacement is projected onto
 * both paths in diameter mode. It is never written to a real tool table. */
export function variation(part: Part, machine: Machine, snapshot: Snapshot, program?: number, offset?: number): Snapshot {
  const next = structuredClone(snapshot)
  const { setup }=next
  if(program!==undefined) {
    if(!Number.isFinite(program) || (part==='L01' ? program<=0||program>40 : program>=0||program < -20))throw Error('程序值超出教学毛坯范围。')
    const {lines}=identify(snapshot.text,part)
    let row=0
    const axis=part==='L01'?'X':'Z'
    const code=new RegExp('('+axis+'\\s*)[+-]?(?:\\d+\\.?\\d*|\\.\\d+)','i')
    next.text=next.text.replace(/[^\r\n]*(?:\r\n|\r|\n|$)/g,line=>{
      if(!lines.includes(++row))return line
      return line.replace(/\([^()]*\)|[^()]+/g,segment=>segment.startsWith('(')?segment:segment.replace(code,(_,prefix:string)=>prefix+String(program)+(Number.isInteger(program)?'.':'')))
    })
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

export function inspect(part: Part, machine: Machine, snapshot: Snapshot, moves: readonly Move[]) {
  const {setup,text}=snapshot
  const {stock,workOffsets,toolOffsets}=setup
  if (!stock || !moves.length) throw Error('没有可供测量的毛坯或刀路。')
  const isLathe=part==='L01'
  const source=identify(text,part)
  const toolList = [...new Set(moves.map(m=>m.state.tool).filter(t=>t>0))].map(t=>'T'+String(t))
  const steps = moves.flatMap((m,i)=>source.lines.includes(m.line+1)|| (isLathe && m.line===source.line)
    ? [{line:m.line+1,move:i+1,iteration:m.iteration??1,tool:m.state.tool,offset:m.state.offset,X:m.position.X,Z:m.position.Z}] : [])
  if(!steps.length)throw Error('目标程序行未执行，无法据此评分。')
  const g=workOffsets['G54']
  const base={source,toolList,steps}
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
    return {...base,measured:probe.value,offset,fixture,method:'右端向左 12.5 mm 处的回转剖面直径',station:'T1 / T2 · G71 粗车与 G70 精车'}
  }
  if(stock.shape!=='block')throw Error('需要方形板料。')
  const job={machine,...setup,stock}
  const result=studyMill(job,moves)
  const slot=centreSlot(result.h,0)
  if(result.incomplete || !slot)throw Error('槽底或侧壁无法可靠识别，请检查毛坯和切削范围。')
  const plate=plateOf(job)
  const offset=g?.Z===undefined?null:g.Z+320
  const fixture='板料 '+[plate.width,plate.length,plate.thick].join(' × ')+' mm，钳座 Z '+String(plate.seat)+' mm'
  return {...base,measured:Number(slot.depth.toFixed(6)),offset,fixture,method:'Y0 截面相对板料顶面的槽深',station:'T7 / T2 · G54 Z '+String(g?.Z??'未知')+' mm'}
}
export type Inspection = ReturnType<typeof inspect>
