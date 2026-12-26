import {it,expect} from 'vitest'
import {loadProject,simulate} from '../src/core'
import {load,read,controlConfig,machineConfig,toolConfig,alarmConfig} from './helpers/configs'
import {setupFromProject} from '../src/renderer/project'
import {simulationInput} from '../src/renderer/simulationInput'
import {documentStart,templateTexts} from '../src/renderer/documentStart'
import {inspect} from '../src/renderer/lessons/process'

for(const part of ['L01','M01'] as const){
 const lathe=part==='L01'
 const p=load(loadProject(read('examples/'+(lathe?'L01_阶梯轴':'M01_SLOT')+'.cncsim')))
 const machine=machineConfig(p.machine),library=toolConfig(lathe?'lathe-turning':'machining-center')
 const setup=setupFromProject(p,machine,[library])
 const original=read('examples/'+p.program)
 const controls=[p.control,...(lathe?['mitsubishi-m80-lathe-list2','mitsubishi-m80-lathe-list3']:['fanuc-0i-mf','mitsubishi-m80-mc'])].map(controlConfig)
 it('SYS-01 '+part+' missing version',()=>{
   const doc=documentStart({kind:'project',project:{...p,control:'missing-id'},projectPath:'sample.cncsim',program:{name:'sample.nc',path:'sample.nc',text:original}},{machines:[machine],controls,libraries:[library],library,alarmCatalogs:[],issues:[]},[],templateTexts(k=>k))
   console.warn(JSON.stringify({part,missing:doc.controlId,mode:doc.mode}))
   expect(doc.controlId).toBe('missing-id')
   expect(doc.mode).toBe('edit')
 })
 for(const c of controls){
  const run=(text:string)=>simulate(simulationInput(text,machine,c,c.alarms?[alarmConfig(c.alarms)]:[],setup))
  const measure=(text:string,moves:ReturnType<typeof run>['moves'])=>inspect(part,machine,{text,machine:p.machine,control:c.id,setup,skip:false},moves).measured
  it('SYS-04 '+part+' '+c.id,()=>{
   const r=run(original)
   const measured=r.finished?measure(original,r.moves):null
   console.warn(JSON.stringify({part,id:c.id,finished:r.finished,moves:r.moves.length,measured,errors:r.diagnostics.map(d=>[d.code,d.line+1])}))
   if(c.id.endsWith('list2')){
    expect(r.finished).toBe(false)
    expect(r.moves).toHaveLength(0)
    expect(r.diagnostics[0]).toMatchObject({code:'unknown-g-code',line:3})
   }else{
    expect(r.finished).toBe(true)
    expect(r.moves).toHaveLength(lathe?25:22)
    expect(measured).toBe(lathe?30:5)
   }
  })
  if(!lathe)it('SYS-11 N110 '+c.id,()=>{
   const text=original.replace('G1 Z-5.', 'N110 G1 Z-5.')
   const r=run(text)
   expect(r.moves).toHaveLength(22)
   expect(r.moves).toEqual(run(original).moves)
   expect(measure(text,r.moves)).toBe(5)
  })
 }
}
