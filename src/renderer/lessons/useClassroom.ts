import { useState } from 'react'
import type { Lesson } from './Author'
import type { Attempt, EventRow, Mode } from './book'
import type { Snapshot } from './process'

export function useClassroom(show:boolean,move:number) {
  const [open,setOpen]=useState(show)
  const [active,setActive]=useState<Attempt|null>(null)
  const [choice,setChoice]=useState<string>()
  const [reflection,setReflection]=useState('')
  const [note,setNote]=useState('')
  function row(event:string,detail:string):EventRow {
    return {event,detail,at:new Date().toISOString(),move:move+1}
  }
  function begin(lesson:Lesson,mode:Mode,snapshot:Snapshot) {
    const initial=structuredClone(snapshot)
    const start=new Date().toISOString()
    setReflection('')
    setNote('')
    setActive({id:crypto.randomUUID(),initial,start,mode,lesson:structuredClone(lesson),aligned:false,
      alignedAtStart:false,ran:'',blocked:false,log:[row('开始',mode+' · '+lesson.title)]})
  }
  function record(event:string,detail:string,patch:Partial<Attempt>={}) {
    if(!active)return
    const r=row(event,detail)
    setActive(prev=>prev?{...prev,...patch,log:[...prev.log.slice(-199),r]}:null)
  }
  function run(ok:boolean,why:string,fromStart:boolean,s:Snapshot){
    if(!active)return
    if(!ok)record('联锁拒绝',why,{blocked:true})
    else if(fromStart)record('启动','从起点运行',{ran:JSON.stringify(s),alignedAtStart:active.aligned})
    else record('继续','当前段继续')
  }
  function setupChanged(s:Snapshot,aligned=false){
    if(!active)return
    const g=s.setup.workOffsets['G54']
    const offsets=Object.entries(s.setup.toolOffsets).filter(([k])=>['1','2','7'].includes(k)).map(([k,v])=>
      'T'+k+(v.length!==undefined?' H'+String(v.length)+' D'+String(v.radius??0):' X'+String(v.x??0)+' 磨损 '+String(v.xWear??0)+' 等效直径偏置 '+String(v.lessonDiameterShift??0)))
    record(aligned?'对刀':'变更设置','G54 Z '+String(g?.Z??'—')+' · '+offsets.join('，')+' · '+JSON.stringify(s.setup.stock),
      {aligned:aligned||active.aligned,ran:''})
  }
  return {open,setOpen,choice,setChoice,active,setActive,begin,run,record,setupChanged,reflection,setReflection,note,setNote}
}
export type ClassroomState=ReturnType<typeof useClassroom>
