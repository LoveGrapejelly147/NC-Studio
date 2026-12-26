import {templates,checkStation} from '../src/core/compat/templates'
import {scope,capability,gradable} from '../src/core/compat/scope'
import {it,expect} from 'vitest'
import {loadProject,simulate} from '../src/core'
import {load,read,controlConfig,machineConfig,toolConfig,alarmConfig} from './helpers/configs'
import {setupFromProject} from '../src/renderer/project'
import {simulationInput} from '../src/renderer/simulationInput'
import {checkPair,bind,problem,targets} from '../src/core/compat/profiles'
import {motionDiff} from '../src/core/compat/Dynamic'
import {differences,copyFor} from '../src/renderer/compat/preflight'
import {measureGeometry,inspect,variation} from '../src/renderer/lessons/process'
import {documentStart,templateTexts} from '../src/renderer/documentStart'
import specs from './diff06.json'

const proj=load(loadProject(read('examples/M01_SLOT.cncsim')))
const machine=machineConfig(proj.machine),mill=controlConfig(proj.control)
const library=toolConfig('machining-center'),setup=setupFromProject(proj,machine,[library])
const text=read('examples/'+proj.program)
const lathe=machineConfig('nc-training-lathe'),list2=controlConfig('mitsubishi-m80-lathe-list2'),list3=controlConfig('mitsubishi-m80-lathe-list3')
const cfg={machines:[machine,lathe],controls:[mill,list2,list3],library,libraries:[library],issues:[],alarmCatalogs:[]}
const src={name:'job.nc',path:'job.nc',text}
const base={machine:machine.id,control:mill.id,text,skip:false,setup}
const run=(s:typeof base)=>simulate(simulationInput(s.text,machine,mill,mill.alarms?[alarmConfig(mill.alarms)]:[],s.setup,s.skip))
const b=bind(machine,mill)
it('SYS-02 drift under the same ID and ambiguous aliases stop execution',()=>{
 expect(problem(machine,{...mill,name:mill.name+'+'})).toMatch(/摘要/)
 expect(problem({...machine,axes:machine.axes.slice(0,2)},mill)).toMatch(/轴系/)
 expect(checkPair({...cfg,controls:[...cfg.controls,mill]},machine.id,mill.id)).toMatch(/重复/)
 for(const field of ['controlDigest','machineDigest','software','rule','codeSystem','machine','control']){
  expect(problem(machine,mill,{...b,[field]:'old'})).toMatch(/修订/)
 }
})
it('SYS-03 blocks machine pairing from projects, restored content, NC and new program',()=>{
 const bad={machineId:machine.id,controlId:list3.id}
 const doc={kind:'project' as const,program:src,project:{...proj,control:list3.id},projectPath:'p.cncsim'}
 for(const init of [doc,{...doc,copy:{source:'x',projectSource:'y',draftId:'z'}},{kind:'program' as const,program:src,library,...bad},{kind:'new' as const,programKind:'plain' as const,number:2,...bad}]){
  expect(documentStart(init,cfg,[],templateTexts(k=>k)).problem).toMatch(/用途/)
 }
})
for(const item of specs)it('SYS-05 List 2 vs 3 · '+item.text,()=>{
 expect(differences(item.text,list2,list3).map(w=>[w.line,w.column,w.raw,w.from,w.to])).toEqual(item.expected)
})
it('SYS-04/07 separate unsupported, partial, unknown and computed codes',()=>{
 expect(differences('G21 G18 G40 G95',list3,list2)).toContainEqual(expect.objectContaining({column:13,raw:'G95',kind:'未支持'}))
 const d=differences('G84 G7777 G#2',mill,mill)
 expect(d.map(r=>r.kind)).toEqual(['待核实','待核实','待核实'])
 expect(d[0]?.impact).toContain('未验证主轴同步')
})
it('SYS-08/09 ordinary v1 file and independent v2 copy roundtrip, no path reuse',()=>{
 const prev=JSON.stringify({setup,proj,src})
 const copy=copyFor(src,'p.cncsim',machine,mill,setup,true)
 if(copy.kind!=='project')throw Error('bad kind')
 expect(copy.program.path).toBe('')
 expect(copy.projectPath).toBe('')
 expect(copy.project.binding?.projectId).not.toEqual(b.projectId)
 expect(copy.project.stock).not.toBe(setup.stock)
 expect(copy.project.binding?.skip).toBe(true)
 expect(load(loadProject(JSON.stringify(copy.project)))).toEqual(copy.project)
 expect(documentStart(copy,cfg,[],templateTexts(k=>k)).problem).toBeFalsy()
 expect(JSON.stringify({setup,proj,src})).toBe(prev)
 expect(loadProject({...proj,version:2}).ok).toBe(false)
 expect(loadProject({...proj,version:3}).ok).toBe(false)
 expect(loadProject({...proj,binding:b}).ok).toBe(false)
 expect(loadProject({...proj,version:2,binding:{...b,extra:true}}).ok).toBe(false)
})
it('SYS-11 real geometry survives duplicate plunges but scoring and variations are blocked',()=>{
 const ambiguous={...base,text:text.replace('G1 Z-5. F180.','G1 Z-4. F180.\nG1 Z-5. F180.')}
 const a=run(ambiguous)
 expect(a.finished).toBe(true)
 expect(measureGeometry('M01',machine,ambiguous,a.moves).measured).toBe(5)
 expect(()=>inspect('M01',machine,ambiguous,a.moves)).toThrow(/待复核/)
 expect(()=>variation('M01',machine,ambiguous,-3)).toThrow(/待复核/)
 const s={...base,text:text.replaceAll('G1 Z-5.', 'N110 G1 (Z-99.) Z-5.'),file:'dirty.nc',runId:'123'}
 const r=run(s)
 // Each exchange has release/transfer/lock moves. The second approach also includes G43 and Z2.
 expect(r.moves.slice(10,17).map(m=>m.line+1)).toEqual([19,19,19,20,21,22,23])
 const v=inspect('M01',machine,s,r.moves)
 expect(v.trace.map(e=>[e.tool,e.sequence,e.line,e.runId,e.file])).toEqual([[7,7,11,'123','dirty.nc'],[2,17,23,'123','dirty.nc']])
 expect(variation('M01',machine,s,-4).text.match(/\(Z-99\.\) Z-4\./g)).toHaveLength(2)
 expect(motionDiff(r.moves,a.moves)?.sequence).toBe(7)
 expect(motionDiff(r.moves,r.moves)).toBeNull()
})
it('SYS-12 offsets move stock measurement independently of Z input',()=>{
 const v=variation('M01',machine,base,undefined,2)
 expect(inspect('M01',machine,v,run(v).moves)).toMatchObject({measured:3,offset:2,source:{value:-5}})
 expect(v.text).toEqual(text)
})
for(const t of targets)it(t.group+'-E1 blocks execution including guessed model aliases',()=>{
 const m=t.group==='GM'?machine:lathe
 expect(checkPair(cfg,m.id,t.id)).toContain(t.group+'-E1')
 expect(t.missing.length).toBe(5)
 const c=t.group==='GM'?mill:list2
 expect(differences('G90',c,c,t.id)[0]).toMatchObject({kind:'待核实',to:'版本待核实'})
 expect(()=>copyFor(src,null,m,{...c,id:t.id},setup,false)).toThrow()
 expect(problem(m,{...c,id:t.id+'-plus'})).toBeTruthy()
})
it('S2–S4 pending profiles cannot gain support from an existing machine',()=>{
 for(const target of targets){
  const m=target.group==='GM'?machine:lathe
  expect(gradable(m.id,target.id)).toBe(false)
  for(const f of scope)expect(capability(m.id,target.id,f).status).toBe(f==='实机 PLC'?'未支持':'待核实')
 }
 expect(checkStation(templates[0],5)).toContain('超出')
 expect(checkStation(templates[0],4)).toContain('待核实')
 expect(checkStation(templates[1],24)).toContain('待核实')
 expect(capability('romi-d600',mill.id,'攻丝').status).toBe('部分支持')
})
