import {vi,expect,it} from 'vitest'
import type {SimulationInput,SimulationResult} from '../../src/core'
import {createSimulator} from '../../src/renderer/simulation'

const {workers}=vi.hoisted(()=>({workers:[] as {onmessage:(e:{data:{id:number;result:SimulationResult}})=>void;onerror:(e:{preventDefault:()=>void})=>void}[]}))
vi.mock('../../src/renderer/simulation.worker?worker&inline',()=>({default:class {
  onmessage=vi.fn()
  onerror=vi.fn()
  constructor(){workers.push(this)}
  postMessage=vi.fn()
  terminate=vi.fn()
}}))
it('SYS-06 delayed and cancelled worker messages cannot overwrite the current A after A-B-A',async()=>{
 const sim=createSimulator()
 const stages:string[]=[]
 const submit=(label:string)=>void sim.run({text:label} as SimulationInput).then(()=>stages.push(label))
 const reply=(idx:number,id:number)=>workers[idx]?.onmessage({data:{id,result:{} as SimulationResult}})
 submit('A1')
 submit('B')
 submit('A2')
 reply(0,2);reply(0,3);reply(0,1)
 await Promise.resolve()
 expect(stages).toEqual(['A2'])
 submit('cancel')
 sim.cancel()
 reply(0,4)
 submit('disposed')
 sim.dispose()
 submit('A3')
 workers[0]?.onerror({preventDefault:vi.fn()})
 reply(0,6)
 reply(1,8)
 await Promise.resolve()
 expect(stages).toEqual(['A2','A3'])
 sim.dispose()
})
