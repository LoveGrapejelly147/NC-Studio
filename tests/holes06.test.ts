import {expect,it} from 'vitest'
import {loadProject,simulate} from '../src/core'
import {load,read,controlConfig,machineConfig,toolConfig,alarmConfig} from './helpers/configs'
import {setupFromProject} from '../src/renderer/project'
import {simulationInput} from '../src/renderer/simulationInput'
import {holeRecords} from '../src/core/training/millCycles'

const p=load(loadProject(read('examples/O2001_PLACA_D600.cncsim')))
const machine=machineConfig(p.machine),text=read('examples/'+p.program)
const setup=setupFromProject(p,machine,[toolConfig('machining-center')])
for(const id of ['fanuc-0i-mf-romi-d','fanuc-0i-mf','mitsubishi-m80-mc'])it('O2001 explicit return plane + peck limits '+id,()=>{
 const c=controlConfig(id)
 const run=(s:string)=>simulate(simulationInput(s,machine,c,c.alarms?[alarmConfig(c.alarms)]:[],setup))
 for(const alt of [false,true]){
  const r=run(alt?text.replace('G99 G83','G98 G83'):text)
  const holes=holeRecords(r.moves)
  console.warn(JSON.stringify({id,alt,machine:machine.id,finished:r.finished,count:r.moves.length,errors:r.diagnostics.slice(0,4).map(d=>[d.line+1,d.code]),holes:holes.length}))
  expect(r.finished).toBe(true)
  for(const code of ['G81','G83','G84']){
   const group=holes.filter(h=>h.cycle.code===code)
   const r=code==='G84'?5:alt&&code==='G83'?50:2
   expect(group.map(h=>h.cycle.returnZ)).toEqual([r,r,r,50])
   if(code==='G83')for(const h of group)expect(h.feeds.map(x=>x.z)).toEqual([-3,-8,-13,-18,-23,-28,-29])
  }
 }
})
