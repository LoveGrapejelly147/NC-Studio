// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {plateOf} from '@core/training/millStudy'
import {candidates,defaults,drillExample,drawing,example,type Setup} from '../../src/renderer/cam/model'
import {post,teachingJob} from '../../src/renderer/cam/post'
import {preflight,reread} from '../../src/renderer/cam/verify'
import {saveProcess,openProcess,changedFields} from '../../src/renderer/cam/process'
import {groupHoles,depthAt} from '../../src/renderer/cam/holes'
import {drillOps} from '../../src/renderer/cam/operations'
import fixture from './plate-expected.json'
import poses from './poses.json'
import checks from './drill-checks.json'

const base=defaults('M01')
const settings:Setup={...base,unit:'mm',fixture:{...base.fixture,drill:4,face:'back',datum:'corner'}}
const plate={cx:40,cy:30,width:80,length:60,thick:20,slotWidth:24,clearance:20}
const drill={diameter:8.5,flute:55}
const drawingFile=drillExample()
const job=(text:string)=>new File([text],'sample.nccam')
const nc=(text:string)=>new File([text],'output.nc')

describe('M01 machining setup and drilling',()=>{
  it.each(poses)('clamps back=$back mirror=$mirror corner=$corner',p=>{
    const f:Setup['fixture']={...settings.fixture,face:p.back?'back':'front',datum:p.corner?'corner':'center',
      width:p.width,length:p.length,thick:p.thick,vise:p.raised?'raised':'standard'}
    const {machine,setup}=teachingJob('M01',f)
    const o=setup.workOffsets.G54
    expect([o?.X,o?.Y,o?.Z]).toEqual(p.g54)
    if(!setup.stock)throw Error()
    expect(plateOf({machine,...setup,stock:setup.stock})).toMatchObject({x:0,y:0,seat:p.seat,width:p.width,length:p.length,thick:p.thick})
    const [first]=candidates(drawingFile,{...settings,fixture:f,mirror:p.mirror,zeroX:p.zeroX,zeroY:p.zeroY})
    expect(first).toMatchObject({x:p.x,y:p.y})
  })
  it.each(checks.cases)('$title',c=>{
    const run=()=>drillOps([{...c,id:'H1',line:1}],plate,drill)
    if(c.pass)expect(run()).toHaveLength(1)
    else expect(run).toThrow()
  })
  it('checks the tool, neighbouring holes and a positive depth rounding to zero',()=>{
    const h={x:15,y:42,id:'H1',line:1,depth:6,diameter:8.5}
    expect(()=>drillOps([{...h,depth:1e-9}],plate,drill)).toThrow()
    expect(()=>drillOps([h],plate,{...drill,flute:5})).toThrow(/刃长/)
    expect(()=>drillOps([h,{...h,id:'H2',line:2}],plate,drill)).toThrow(/间距/)
    expect(()=>drillOps([h,h],plate,drill)).toThrow(/重复/)
    expect(()=>drillOps([h],{...plate,clearance:15.0005},drill)).toThrow()
    expect(()=>drillOps([h],plate,{...drill,diameter:NaN})).toThrow()
  })
  it('does not infer blind depth from diameter, or read the next layer',()=>{
    const plain=drawing('plain.dxf',drawingFile.text.replace('DRILL_D6','0'))
    expect(candidates(plain,settings)[0]?.depth).toBeNull()
    expect(()=>post(plain,settings,1)).toThrow(/深度/)
    expect(()=>post(drawingFile,{...settings,fixture:{...settings.fixture,drill:null}},1)).toThrow(/T4/)
    expect(depthAt('\uFEFF 0\r\ncircle\r\n008\r\nDrill_D0.5\r\n0\r\nENDSEC',1,25.4)).toBe(12.7)
    for(const layer of ['DRILL_D-1','DRILL_D0','DRILL_6','DRILL_D6\n8\nDRILL_D12'])
      expect(()=>depthAt('0\nCIRCLE\n8\n'+layer,1,1)).toThrow()
    expect(()=>depthAt('0\nLINE',1,1)).toThrow()
    expect(()=>depthAt('0\nCIRCLE',2,1)).toThrow()
  })
  it('preserves per-hole operation identity after reassignment',()=>{
    const holes=candidates(drawingFile,settings)
    expect(holes).toEqual(fixture.map(h=>({line:h.line,id:'H'+String(h.line),depth:h.depth,diameter:h.diameter,x:h.backCornerX,y:h.backCornerY})))
    expect(groupHoles(holes).map(g=>[g.diameter,g.depth,g.holes.length])).toEqual([[8.5,6,2],[8.5,12,2]])
    const changed={...settings,fixture:{...settings.fixture,depths:{H47:12}}}
    expect(changedFields(settings,changed)).toEqual(['H47'])
    expect(groupHoles(candidates(drawingFile,changed)).map(g=>g.holes.length)).toEqual([3,1])
    const a=post(drawingFile,settings,3),b=post(drawingFile,changed,4)
    expect(a.drills.flatMap(o=>o.blocks)).toEqual(checks.blocks)
    expect(a.sourceMap.filter((o,i)=>o.block!==b.sourceMap[i]?.block).map(o=>o.operation)).toEqual(['T4 钻孔 H47'])
  })
  it('replays the actual file from fresh stock and identifies an edited final hole or position',async()=>{
    const plan=await preflight(post(drawingFile,settings,8))
    expect(plan.calculated.allowance).toBeCloseTo(0.2)
    expect(plan.g54).toEqual({X:-40,Y:-30,Z:-320})
    expect(plan.calculated.holes[0]).toMatchObject({entry:{x:-25,y:-12,z:-20},bottom:{x:-25,y:-12,z:-14}})
    expect(plan.calculated.holes.map(h=>[h.x,h.y,h.depth,h.passes])).toEqual([[15,42,6,2],[64,20,6,2],[15,17,12,3],[64,44,12,3]])
    expect((await reread(plan,nc(plan.text))).consistent).toBe(true)
    const changed=await reread(plan,nc(plan.text.replace('(H83)\nG0 X64. Y44.\nG99 G83 Z-12.','(H83)\nG0 X64. Y44.\nG99 G83 Z-9.')))
    expect(changed.matches).toBe(false)
    expect(changed.changes[0]?.operation).toContain('H83')
    expect(changed.actual.holes.at(-1)?.depth).toBe(9)
    expect(plan.calculated.holes.at(-1)?.depth).toBe(12)
    const moved=await reread(plan,nc(plan.text.replace('G0 X64. Y44.','G0 X62. Y43.')))
    expect(moved.matches).toBe(false)
    expect(moved.actual.holes.at(-1)).toMatchObject({x:62,y:43})
    await expect(reread(plan,nc(plan.text.replace('Q5.','Q0.')))).rejects.toThrow(/拒绝/)
  })
  it('separates the front and back entry planes and flags a roughing error after finishing',async()=>{
    const plan=await preflight(post(drawingFile,{...settings,fixture:{...settings.fixture,face:'front'}},2))
    expect(plan.calculated.holes[0]).toMatchObject({entry:{x:-25,y:-12,z:0},bottom:{x:-25,y:-12,z:-6}})
    const review=await reread(plan,nc(plan.text.replace('Z-4.8 F180.','Z-4.2 F180.')))
    expect(review.actual.allowance).toBeCloseTo(0.8)
    expect(review.actual.size).toEqual(5)
    expect(review.matches).toBe(false)
  })
  it('drills without any slot, no dummy mill pass',async()=>{
    const m=drawing('only.dxf',drawingFile.text.replace(/0\nLINE\n[\s\S]*?(?=0\nCIRCLE)/,''))
    const plan=await preflight(post(m,settings,1))
    expect(plan.calculated.holes).toHaveLength(4)
    expect(plan.text).not.toContain('T7 M6')
    expect(plan.text).not.toContain('T2 M6')
    expect((await reread(plan,nc(plan.text))).consistent).toBe(true)
  })
  it('keeps a safe plane and measures changed allowance on a raised vise',async()=>{
    const f={...settings.fixture,clearance:25,allowance:0.4,width:96,thick:25,vise:'raised' as const}
    const plan=await preflight(post(drawingFile,{...settings,fixture:f},3))
    expect(plan.calculated.allowance).toBeCloseTo(0.4)
    expect(plan.g54).toEqual({X:-48,Y:-30,Z:-295})
    expect(plan.text).toContain('G0 Z25.')
    for(const wrong of [{width:40},{length:54},{allowance:0},{clearance:10},{thick:0}])
      expect(()=>post(drawingFile,{...settings,fixture:{...f,...wrong}},4)).toThrow()
  })
})

describe('CAM recipe files',()=>{
  it.each(['L01','M01'] as const)('regenerates %s from DXF, never stores executable plans',async part=>{
    const model=part==='L01'?example('L01'):drawingFile
    const s=part==='L01'?{...defaults(part),unit:'mm' as const}:{...settings,fixture:{...settings.fixture,depths:{H59:7.5}}}
    const history=[{revision:6,fields:['model']}]
    const data=await saveProcess(model,s,6,history)
    expect(data).not.toContain('M30')
    const restored=await openProcess(job(data))
    expect(restored).toEqual({model,setup:s,revision:6,history})
    const a=await preflight(post(model,s,6)),b=await preflight(post(restored.model,restored.setup,restored.revision))
    expect(a.hash).toBe(b.hash)
    await expect(openProcess(job(data.replace('"version":1','"version":7')))).rejects.toThrow(/版本/)
    await expect(openProcess(job(data.replace('"revision":6','"revision":5')))).rejects.toThrow(/摘要/)
    await expect(openProcess(job(data.replace('"project":','"program":"M30","project":')))).rejects.toThrow(/格式/)
  })
  it('rejects stale references and damaged projects',async()=>{
    await expect(saveProcess(drawingFile,{...settings,fixture:{...settings.fixture,depths:{H13:5}}},1,[])).rejects.toThrow(/原图/)
    await expect(openProcess(job('bad'))).rejects.toThrow()
    await expect(openProcess(nc('bad'))).rejects.toThrow()
    await expect(saveProcess(drawingFile,{...settings,zeroY:NaN},1,[])).rejects.toThrow()
  })
})
