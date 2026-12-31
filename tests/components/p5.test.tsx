// @vitest-environment node
import {describe,it,expect} from 'vitest'
import {orderedLoop} from '../../src/renderer/cam/chain'
import {traceEdges,pointAt} from '../../src/renderer/cam/trace'
import {faceLevels,measureFace} from '../../src/renderer/cam/turning'
import {defaults,example,traceExample,drawing,featureOptions,recognize,type Setup} from '../../src/renderer/cam/model'
import {post} from '../../src/renderer/cam/post'
import {preflight,reread} from '../../src/renderer/cam/verify'
import {openProcess,saveProcess} from '../../src/renderer/cam/process'
import loops from './loops.json'
import turning from './turning.json'
import polygon from '../../examples/cam/M01-polygon.dxf?raw'

const nc=(text:string)=>new File([text],'cut.nc')
const turn:Setup={...defaults('L01'),feature:'facing',unit:'mm'}
const mill:Setup={...defaults('M01'),feature:'trace',unit:'mm'}
const model=traceExample()
const shaft=example('L01')
const arc={kind:'arc' as const,line:10,x:0,y:0,r:10,start:0,end:180}
const line=(n:number,x1:number,y1:number,x2:number,y2:number)=>({kind:'line' as const,line:n,x1,y1,x2,y2})
const last=(text:string,from:string,to:string)=>{
  const i=text.lastIndexOf(from)
  if(i<0)throw Error('missing block '+from)
  return text.slice(0,i)+to+text.slice(i+from.length)
}
describe('P5 lathe section and facing',()=>{
  it.each(turning.cases)('plans face depth $depth',({depth,levels})=>{
    if(levels)expect(faceLevels(depth)).toEqual(levels)
    else expect(()=>faceLevels(depth)).toThrow()
  })
  it('rejects spurious gaps in cleared stock',()=>{
    expect(measureFace(new Float32Array([0,0,0,20,20]),0.1)).toBe(0.2)
    for(const row of [[0,0,20,0],[0,0],[0,NaN,3],[0,20],[20,20]])
      expect(()=>measureFace(new Float32Array(row),0.1)).toThrow()
  })
  it('selects the outer section without facing it',async()=>{
    const job=await preflight(post(shaft,{...turn,feature:'shaft'},1))
    expect(job.target.lines).toEqual([15,27,39])
    expect(job.calculated).toMatchObject({size:30,span:25})
    expect(job.text).toBe(post(shaft,{...turn,feature:'auto'},2).text)
    expect(()=>post(shaft,{...turn,feature:'pocket'},1)).toThrow()
  })
  it.each([0.3,1,1.2,2.4,3])('faces to %s mm and reports rough stock',async depth=>{
    const plan=await preflight(post(shaft,{...turn,faceDepth:depth},3))
    expect(plan.text).not.toMatch(/G7[01] /)
    expect(plan.calculated).toMatchObject({faceDepth:depth,allowance:0.2,issue:''})
    expect(plan.calculated.roughDepth).toBeCloseTo(depth-0.2)
    expect((await reread(plan,nc(plan.text))).consistent).toBe(true)
  })
  it('identifies modified facing independently of the original profile',async()=>{
    const plan=await preflight(post(shaft,turn,4))
    const r=await reread(plan,nc(plan.text.replace('G01 X0.000 Z-1.000','G01 X0.000 Z-1.500')))
    expect(r.matches).toBe(false)
    expect(r.actual.faceDepth).toBe(1.5)
    expect(r.actual.sloped).toBe(true)
    expect(plan.calculated.sloped).toBe(false)
    await expect(reread(plan,nc(plan.text.replace('Z-1.000 F','Z-0.000 F')))).rejects.toThrow(/拒绝/)
    expect(plan.calculated.faceDepth).toBe(1)
    expect(r.changes[0]?.operation).toBe('T2 端面精车')
    await expect(reread(plan,nc(plan.text.replace('Z-1.000 F','Z-9.000 F')))).rejects.toThrow()
  })
})
describe('P5 mixed DXF and native arcs',()=>{
  it.each(loops)('$title',({edges,order})=>{
    const copy=structuredClone(edges)
    if(!order)expect(()=>orderedLoop(edges)).toThrow()
    else {
      const result=orderedLoop(edges)
      expect(result.map(e=>edges.find(o=>o.line===e.line)?.a.x===e.a.x&&edges.find(o=>o.line===e.line)?.a.y===e.a.y?e.line:-e.line)).toEqual(order)
      for(const e of result){
        if(!e.center)continue
        const original=edges.find(o=>o.line===e.line)
        expect(e.cw).toBe(order.includes(e.line)?original?.cw:!original?.cw)
      }
    }
    expect(edges).toEqual(copy)
  })
  it('requires a tool-centre choice and rejects crossed, open, unrepresentable and oversized curves',()=>{
    expect(featureOptions(model,mill).map(o=>o.value)).toEqual(['auto','trace'])
    expect(()=>post(model,{...mill,feature:'auto'},1)).toThrow(/确认/)
    expect(()=>post(model,{...mill,zeroX:15},1)).toThrow(/半径/)
    expect(()=>traceEdges([line(1,0,0,10,10),line(2,10,10,0,10),line(3,0,10,10,0),line(4,10,0,0,0)],false)).toThrow(/自交/)
    expect(()=>traceEdges([arc,line(2,-10,0,0,15),line(3,0,15,10,0)],false)).toThrow(/自交/)
    expect(()=>traceEdges([arc,{...arc,line:11}],false)).toThrow(/重叠/)
    expect(()=>traceEdges([{...arc,start:5}],false)).toThrow(/精度/)
    expect(()=>traceEdges([{...arc,r:51}],false)).toThrow()
    expect(()=>traceEdges([line(1,0,0,10,10)],false)).toThrow()
  })
  it('simulates one open arc and measures the arc instead of its chord',async()=>{
    const start=model.text.indexOf('0\nARC\n')
    const one=drawing('arc.dxf',model.text.slice(0,model.text.indexOf('0\nLINE\n'))+model.text.slice(start,model.text.indexOf('0\nLINE\n',start))+'0\nENDSEC\n0\nEOF\n')
    const job=await preflight(post(one,mill,1))
    expect(job.calculated.samples).toEqual([5,5,5,5,5])
    expect(job.target.trace).toHaveLength(1)
    const edge=job.target.trace?.[0]
    if(!edge)throw Error()
    expect(pointAt(edge,0.5)).toMatchObject({x:22})
    expect(job.calculated.feeds.some(f=>f.path.length>20)).toBe(true)
  })
  it.each([false,true])('reverses G02/G03 under reflection including back face, mirror=%s',async mirror=>{
    for(const face of ['front','back'] as const){
      const setup={...mill,mirror,fixture:{...mill.fixture,face,datum:'corner' as const}}
      const plan=await preflight(post(model,setup,2))
      const direction=mirror!==(face==='back')?'G02':'G03'
      const commands=plan.sourceMap.filter(row=>row.block.startsWith(direction+' '))
      expect(commands).toHaveLength(4)
      expect(commands[0]?.block).toBe(direction+' X'+(mirror?'30':'50')+'.000 Y'+(face==='back'?'18':'42')+'.000 I0.000 J'+(face==='back'?'-':'')+'12.000')
      expect(commands[0]?.dxfLine).toBe(27)
      expect(plan.calculated.samples).toEqual(Array<number>(25).fill(5))
      expect(plan.calculated.allowance).toBe(0.2)
      const review=await reread(plan,nc(last(plan.text,'Z-5.000 F420.000','Z-6.000 F420.000')))
      expect(review.matches).toBe(false)
      expect(review.actual.samples.every(z=>z===6)).toBe(true)
      expect(review.changes[0]?.operation).toContain('精铣')
      await expect(reread(plan,nc(plan.text.replace(' I0.000',' I0.001')))).rejects.toThrow(/拒绝/)
    }
  })
  it('checks arc precision, crossings and the four quadrants of complementary arcs',async()=>{
    const other={...arc,line:12,start:180,end:360}
    const ring=traceEdges([arc,other],false)
    expect(ring).toHaveLength(2)
    expect(ring.map(e=>pointAt(e,0.5).y)).toEqual([10,-10])
    expect(()=>traceEdges([arc,{...other,y:0.0004}],false)).toThrow(/精度/)
    const crossed=[arc,line(2,-10,0,-5,-5),{...arc,line:3,x:5,y:-5},line(4,15,-5,10,0)]
    expect(()=>traceEdges(crossed,false)).toThrow(/自交/)
    const plan=await preflight(post(model,mill,1))
    await expect(reread(plan,nc(plan.text.replace('G03 X','G02 X')))).rejects.toThrow(/拒绝/)
    await expect(reread(plan,nc(plan.text.replace('Z-5.000 F420','Z-8.001 F420')))).rejects.toThrow(/拒绝/)
    const rough=await reread(plan,nc(plan.text.replace('Z-2.000 F420','Z-2.100 F420')))
    expect(rough.actual.samples).toEqual(plan.calculated.samples)
    expect(rough.pathChanged).toBe(true)
    expect(rough.matches).toBe(false)
  })
  it('detects a wrong semicircle even when both ends and the depth are correct',async()=>{
    const plan=post(model,mill,1)
    const reversed={...plan,text:plan.text.replace('G03 X','G02 X')}
    await expect(preflight(reversed)).rejects.toThrow(/刀心线/)
    const chord={...plan,text:plan.text.replace('G03 X10.000 Y12.000 I0.000 J12.000','G01 X10.000 Y12.000')}
    await expect(preflight(chord)).rejects.toThrow(/刀心线/)
    const result=await preflight(plan)
    expect(result.calculated.traceCheck?.sections).toBe(20)
    expect(result.calculated.traceCheck?.vertices).toBe(276)
    expect(result.calculated.traceCheck?.maxChordError).toBeCloseTo(12*(1-Math.cos(Math.PI/120)),6)
  })
  it.each([0.1,50])('keeps a 270-degree arc at allowed radius %s including after reflection',async r=>{
    const model=drawing('major.dxf',['0','SECTION','2','ENTITIES','0','ARC','10','0','20','0','40',String(r),'50','0','51','270','0','ENDSEC','0','EOF',''].join('\n'))
    for(const mirror of [false,true]){
      const job=await preflight(post(model,{...mill,mirror,fixture:{...mill.fixture,width:120,length:120}},5))
      expect(job.calculated.traceCheck?.vertices).toBe(364)
      expect(job.calculated.traceCheck?.maxChordError).toBeCloseTo(r*(1-Math.cos(Math.PI/120)),6)
      expect(job.calculated.samples).toEqual([5,5,5,5,5])
      expect(job.text).toContain(mirror?'G02 X0.000':'G03 X0.000')
    }
    const bad=drawing('bad.dxf',model.text.replace('51\n270','51\n269'))
    expect(()=>post(bad,{...mill,feature:'auto',fixture:{...mill.fixture,width:120,length:120}},6)).toThrow(/精度/)
  })
  it('runs the DSH oblique polygon and rejects mismatched features',async()=>{
    expect(polygon.replace(/\r\n/g,'\n')).toBe(turning.polygon)
    const example=drawing('p.dxf',polygon)
    expect(recognize(example,mill).trace).toHaveLength(5)
    const plan=await preflight(post(example,mill,1))
    expect(plan.text).not.toMatch(/G0[23] X/)
    expect((await reread(plan,nc(plan.text))).consistent).toBe(true)
    expect(()=>post(example,{...mill,feature:'facing'},1)).toThrow()
  })
  it.each([turn,mill])('preserves $feature and regenerates after opening',async settings=>{
    const model=settings.part==='M01'?traceExample():shaft
    const setup=settings.part==='M01'?settings:{...settings,faceDepth:1.7}
    const text=await saveProcess(model,setup,3,[])
    const restored=await openProcess(new File([text],'saved.nccam'))
    expect(restored.setup).toEqual(setup)
    expect(post(restored.model,restored.setup,3).text).toBe(post(model,setup,3).text)
  })
})
