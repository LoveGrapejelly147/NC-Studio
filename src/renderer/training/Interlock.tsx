import {training} from '../../core/compat/profiles'
import { useState } from 'react'
import type { Vec3 } from '@core/index'
import './rig.css'

export const teachingMachine = (id:string) => !!training(id)

function initial(id: string) {
  return { id, power: !teachingMachine(id), homed: !teachingMachine(id), doorOpen: false, clamped: true, estop: false,
    manualTool: undefined as number | undefined, manualTip: null as Vec3 | null, message: '', history: [] as string[] }
}
export function useInterlock(id:string, pause:()=>void, index:number) {
  const [state,setState]=useState(()=>initial(id))
  const [block,setBlock]=useState('')
  if (state.id !== id) { setState(initial(id)); setBlock('') }
  const {power,homed,doorOpen,clamped,estop}=state
  const teaching=teachingMachine(id)
  function change(message:string,patch:Partial<typeof state>={}){
    pause()
    const stamp=new Date().toLocaleTimeString('zh-CN',{hour12:false})+' · #'+String(index+1)+' '
    setState(prev=>({...prev,...patch,message,history:[stamp+message,...prev.history].slice(0,80)}))
  }
  const blocked=!power?'未上电':estop?'急停锁定，请复位':doorOpen?'防护门已打开':!homed?'未回参考点':!clamped?'工件未夹紧':block
  const clear={manualTool:undefined,manualTip:null}
  function auto(){
    if(!teaching)return true
    if(blocked){change('禁止启动 · '+blocked);return false}
    change('自动运行',clear)
    return true
  }
  function clearManual(){
    if(state.manualTip || state.manualTool!==undefined)setState(s=>({...s,...clear}))
  }
  const props={power,homed,doorOpen,clamped,estop,setBlock,manualTip:state.manualTip,manualTool:state.manualTool,
    setManualTip:(manualTip:Vec3|null)=>setState(s=>({...s,manualTip})),
    setManualTool:(manualTool:number)=>setState(s=>({...s,manualTool}))}
  return {teaching,auto,props,blocked,clearManual,state,
    power:()=>change(power?'已断电':'已上电，等待回参考点',{power:!power,homed:false,...clear}),
    home:()=>change('已回参考点，等待启动',{homed:true,...clear}),
    door:()=>change(doorOpen?'防护门已关闭':'防护门已打开，运动保持',{doorOpen:!doorOpen}),
    clamp:()=>change(clamped?'工件已松开，运动保持':'工件已夹紧',{clamped:!clamped}),
    emergency:()=>change('急停锁定，运动停止',{estop:true,homed:false}),
    reset:()=>change('已复位，请重新回参考点并手动启动',{estop:false,homed:false,...clear})}
}

type Rig=ReturnType<typeof useInterlock>
export function StopKey({rig}:{rig:Rig}){
  return <button className="rig-stop" type="button" onClick={rig.emergency} aria-pressed={rig.state.estop}>急停</button>
}
export function Interlock({rig,playing}:{rig:Rig;playing:boolean}){
  const {power,homed,doorOpen,clamped,estop,message,history}=rig.state
  return <section className="rig" aria-label="教学机床联锁">
    <div className={'rig-lamp '+(rig.blocked?'warn':'ok')}>{playing?'运行中':rig.blocked || '联锁就绪'} · {homed?'已回零':'未回零'} · {clamped?'已夹紧':'未夹紧'}</div>
    <div className="rig-keys">
      <button onClick={rig.power}>{power?'断电':'上电'}</button>
      <button onClick={rig.home} disabled={!power||estop||doorOpen||playing}>回参考点</button>
      <button onClick={rig.reset}>复位</button>
      <button onClick={rig.door}>{doorOpen?'关门':'开门'}</button>
      <button onClick={rig.clamp}>{clamped?'松开工件':'夹紧工件'}</button>
      <StopKey rig={rig}/>
    </div>
    {message && <output>{message}</output>}
    <details><summary>操作记录 · {history.length}</summary><p>自动运行须上电、关门、回零并夹紧。时间轴仅供离线查看。急停后复位、回零，再手动启动。</p>
      {history.map((line,i)=><div key={i}>{line}</div>)}
    </details>
  </section>
}
