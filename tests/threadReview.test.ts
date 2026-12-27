import { flankOffset } from '../src/renderer/geometry/threadStations'
import { stockHit } from '../src/renderer/geometry/stockHit'
import { FrontSide, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { barGeometry } from '../src/renderer/geometry/machined'
import { activeThreadSpans } from '../src/renderer/geometry/threadMesh'
import { planHelix, previewFits } from '../src/core/helixBudget'
import { surfaceCuts } from '../src/renderer/surfaceCuts'
import angles from './helixCases.json'
import { sampleAngles } from '../src/core/helixComparison'
import { threadFields } from '../src/core/interp/threadFields'
import { describe, expect, it } from 'vitest'
import { compareParts, createProfile, cutProfile, simulate, threadRadiusAt, type Stock, type Vec3 } from '../src/core'
import { traceSurface } from '../src/renderer/surfaceTrace'
import { controlConfig, machineConfig } from './helpers/configs'

function required<T>(item:T | null | undefined):T {
  if (item === null || item === undefined) throw new Error('Missing expected fixture, mesh hit or thread')
  return item
}
const stock: Stock = {shape:'cylinder',diameter:24,length:40}
const zero:Vec3 = [0,0,0]
const run=(blocks:string[])=>simulate({
  text:['%','O0012','G21 G18 G95','T0101','G97 S800 M3','G0 X20 Z2','G1 Z-25 F0.2',...blocks,'M30','%'].join(';\n'),
  control:controlConfig('fanuc-0i-tf-system-b'),machine:machineConfig('romi-gl300')
})
const stroke=(lead:number,ccw=false,start=2)=>run([ccw?'M4':'M3','G0 X18 Z'+String(start),'G32 Z-20 F'+String(lead)]).moves
const ref=stroke(2)
const build=(moves:typeof ref)=>{
  const p=createProfile(stock,zero)
  for(const m of moves) cutProfile(p,m)
  return p
}
const part={stock,zero,lathe:true,moves:ref,index:ref.length-1,ballTools:new Set<number>(),radialTools:new Set<number>()}

describe('independent external helix regressions',()=>{
  it('keeps a whole-pitch translation equivalent',()=>{
    expect(build(ref).threads).toHaveLength(1)
    expect(compareParts(ref,stroke(2,false,4),stock,zero,true)).toMatchObject({left:0,gouge:0})
  })
  it.each([['lead',stroke(2.5)],['hand',stroke(2,true)],['half-pitch shift',stroke(2,false,3)]] as const)('rejects identical envelopes with wrong %s',(_,moves)=>{
    const d=compareParts(ref,moves,stock,zero,true)
    expect(d.left).toBeGreaterThan(1)
    expect(d.gouge).toBeGreaterThan(1)
  })
  it('does not merge distinct phase starts with identical clipped bounds',()=>{
    const shifts=stroke(2,false,3).filter(m=>m.thread)
    expect(build([...ref,...shifts]).threads).toHaveLength(2)
  })
  it('attributes the uncut crest to turning, not the later thread pass',()=>{
    const t=required(build(ref).threads[0])
    expect(threadRadiusAt(t,10,Math.PI,-10)).toBeCloseTo(10)
    const crest=traceSurface(part,[-10,0,-10])
    expect(crest.candidates).not.toHaveLength(0)
    expect(ref[crest.candidates.at(-1) ?? -1]?.thread).not.toBe(true)
    const root=traceSurface(part,[9,0,-10])
    expect(ref[root.candidates.at(-1) ?? -1]?.thread).toBe(true)
  })
  it('rejects clicks in empty space above the thread root',()=>{
    expect(traceSurface(part,[10,0,-10]).candidates).toHaveLength(0)
  })
  it.each(['020000','020099','020056','1020060'])('does not invent a drawable angle for P%s',(p)=>{
    const result=run(['G0 X24 Z2','G76 P'+p+' Q100 R0.05','G76 X18. Z-20. P1000 Q300 F2.'])
    expect(result.finished).toBe(false)
    expect(result.moves.some(m=>m.thread)).toBe(false)
    expect(result.diagnostics.some(d=>d.code==='cycle-not-simulated' && !d.alarm)).toBe(true)
  })
})

describe('phase and decoder fixtures',()=>{
  it.each(angles)('matches hand $hand lead $lead at $z',row=>{
    const t = {...required(build(ref).threads[0]),...row,hand:row.hand as 1|-1,zMin:-40,zMax:40}
    const samples = sampleAngles(row.z,[t],[])
    for(const [degrees,r] of [[row.rootDegrees,9],[row.crestDegrees,10]] as const) {
      const theta = degrees*Math.PI/180
      expect(samples.some(x=>Math.abs(x-theta)<1e-8)).toBe(true)
      expect(threadRadiusAt(t,10,theta,row.z)).toBeCloseTo(r,6)
    }
  })
  it('decodes zero without inventing another angle and rejects a fractional input',()=>{
    expect(threadFields(20000)).toEqual({repeats:2,chamfer:0,angle:0})
    expect(threadFields(20060.1)).toBeNull()
    expect(threadFields(-20060)).toBeNull()
    expect(threadFields(999980)).toEqual({repeats:99,chamfer:9.9,angle:80})
  })
})

describe('actual mesh, including both directions',()=>{
  it.each([false,true])('ray tests a complete turn, ccw %s',(ccw)=>{
    const p=build(stroke(2,ccw))
    const mesh=new Mesh(barGeometry(p,'#dedede'),new MeshBasicMaterial({side:FrontSide}))
    try {
      for(let i=0;i<16;i++) {
        const theta=i*Math.PI/8
        const ray=new Vector3(Math.cos(theta),0,-Math.sin(theta))
        const rootZ=-10+(ccw?-1:1)*2*i/16
        for(const [z,r] of [[rootZ,9],[rootZ+1,10],[rootZ+0.5,9+0.375*Math.sqrt(3)]] as const) {
          const start=ray.clone().multiplyScalar(15)
          start.y=z
          const hit=new Raycaster(start,ray.clone().negate()).intersectObject(mesh)[0]
          expect(hit).toBeDefined()
          expect(Math.abs((15-required(hit).distance)-r)).toBeLessThan(0.03)
        }
      }
    } finally {mesh.geometry.dispose();mesh.material.dispose()}
  })
  it('splits the end wall where the thread crosses a turned shoulder', () => {
    const profile = build(ref)
    const shoulder = 9.5 // midway between root (9 mm) and crest (10 mm)
    const end = required(profile.threads[0]).zMin
    const last = Math.round((profile.face - end) / profile.cell)
    profile.radii.fill(shoulder, last + 1)
    const geometry = barGeometry(profile, '#dedede')
    try {
      const pos = geometry.getAttribute('position')
      const normal = geometry.getAttribute('normal')
      const facing = new Set<number>()
      // The spindle axis is Y in barGeometry. No end-wall triangle may straddle
      // the radius at which the outward normal changes sign.
      for (let k = 0; k < pos.count; k += 3) {
        const vertices = [k, k + 1, k + 2]
        if (!vertices.every(v => Math.abs(pos.getY(v) - end) < 1e-5)) continue
        const offsets = vertices.map(v => Math.hypot(pos.getX(v), pos.getZ(v)) - shoulder)
        const low = Math.min(...offsets), high = Math.max(...offsets)
        if (high - low < 1e-5) continue
        expect(low >= -1e-5 || high <= 1e-5).toBe(true)
        const direction = high > 1e-5 ? -1 : 1
        expect(vertices.every(v => normal.getY(v) === direction)).toBe(true)
        facing.add(direction)
      }
      expect(facing).toEqual(new Set([-1, 1]))
    } finally {
      geometry.dispose()
    }
  })

  it('closes a thread that reaches the back face of the blank', () => {
    const profile = createProfile({ ...stock, length: 20 }, zero)
    for (const move of ref) cutProfile(profile, move)
    const mesh = new Mesh(barGeometry(profile, '#dedede'), new MeshBasicMaterial({ side: FrontSide }))
    try {
      const probe = (x: number) => new Raycaster(new Vector3(x, -21, 0), new Vector3(0, 1, 0), 0, 1.01)
      // At the back face the same radius is inside the crest and outside the root.
      expect(required(probe(-9.5).intersectObject(mesh)[0]).distance).toBeCloseTo(1, 5)
      expect(probe(9.5).intersectObject(mesh)).toHaveLength(0)
    } finally {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  })

  it('does not choose one of two overlapping cuts as a complete model',()=>{
    const shifts=stroke(2,false,3).filter(m=>m.thread)
    const multi=[...ref,...shifts]
    const p=build(multi)
    expect(activeThreadSpans(p.face,p.cell,p.radii.length,p.threads,()=>10)).toEqual([])
    expect(compareParts(ref,multi,stock,zero,true)).toHaveProperty('review',true)
  })
  it('bounds fine thread work before allocating mesh buffers',()=>{
    const p=build(ref)
    for (const lead of [0.00011,0.001]) {
      const t={...required(p.threads[0]),lead}
      expect(activeThreadSpans(p.face,p.cell,p.radii.length,[t],()=>10)).toEqual([])
    }
  })
})

describe('work budget and selection boundaries',()=>{
  it('bounds the shared budget, including individually valid disjoint zones',()=>{
    const base={...required(build(ref).threads[0]),lead:0.05}
    expect(previewFits([base],0.1)).toBe(true)
    expect(previewFits([base,{...base,zMin:-40,zMax:-20}],0.1)).toBe(false)
    for(const bad of [Infinity,NaN,0,-1,1e-5])expect(planHelix(-20,0,bad,2,12000)).toBeNull()
    expect(planHelix(-20,0,2,1e22,12000)).toBeNull()
    expect(planHelix(-20,0,2,202,1)).toBeNull()
    const plan=required(planHelix(-20,0,2,-201.5,12000))
    expect(plan.phase).toBeCloseTo(-19.5,6)
    expect(plan.cost).toBeLessThanOrEqual(12000)
    expect(plan.first).toBeGreaterThan(-5)
  })
  it('invalid or stale histories cannot credit a previous cut',()=>{
    expect(surfaceCuts([{index:2,radius:8},{index:1,radius:7}],10,7,0.01)).toEqual([])
    expect(surfaceCuts([{index:0,radius:NaN}],10,7,0.01)).toEqual([])
    expect(surfaceCuts([{index:0,radius:8},{index:3,radius:8}],10,8,0.01)).toEqual([0])
    expect(surfaceCuts([{index:0,radius:8}],10,8,-1)).toEqual([])
  })
  it('renders an intact plain envelope on budget exhaustion',()=>{
    const p=build(ref)
    required(p.threads[0]).lead=0.0002
    const spans=activeThreadSpans(p.face,p.cell,p.radii.length,p.threads,()=>10)
    expect(spans).toHaveLength(0)
    const mesh=barGeometry(p,'#999999')
    expect(mesh.getAttribute('position').count).toBeLessThan(1000000)
    expect(mesh.boundingSphere?.radius ?? 0).toBeLessThan(100)
    mesh.dispose()
  })
})


describe('ray hits on a spinning stock frame',()=>{
  it('keeps root and crest origins after a parent rotation and an animated half-turn',()=>{
    const partParent=new Group()
    const spindle=new Group()
    const frame=new Group()
    const mesh=new Group()
    partParent.add(spindle)
    spindle.add(frame)
    frame.add(mesh)
    mesh.rotation.x=Math.PI/2
    partParent.position.set(10,20,30)
    partParent.rotation.z=Math.PI/2
    partParent.updateMatrixWorld()
    spindle.rotation.z=Math.PI // matrixWorld is stale before conversion
    const world=new Vector3(10,11,20)
    const root=required(stockHit(frame,world))
    expect(world.toArray()).toEqual([10,11,20])
    expect(root[0]).toBeCloseTo(9)
    expect(root[1]).toBeCloseTo(0)
    expect(root[2]).toBeCloseTo(-10)
    const crest=required(stockHit(frame,new Vector3(10,30,20)))
    const origin=(pt:Vec3)=>required(ref[required(traceSurface(part,pt).candidates.at(-1))])
    expect(origin(root).thread).toBe(true)
    expect(origin(crest).thread).not.toBe(true)
  })
  it('keeps the static frame unchanged and rejects missing, singular or invalid transforms',()=>{
    const frame=new Group()
    const hit=new Vector3(5,-6,2)
    expect(stockHit(frame,hit)).toEqual([5,-6,2])
    expect(stockHit(null,hit)).toBeNull()
    expect(stockHit(frame,new Vector3(NaN,0,0))).toBeNull()
    frame.scale.y=0
    expect(stockHit(frame,hit)).toBeNull()
    frame.scale.y=1
    frame.position.z=Infinity
    expect(stockHit(frame,hit)).toBeNull()
  })
})

describe('flank intersections with a variable envelope',()=>{
  it('solves opposite flanks separately and clips a deep or vanished cut',()=>{
    const slope=(z:number)=>1+z/2
    // 2(u-0.1)/0.5 = 1 ± u
    expect(flankOffset(0,1,2,0.1,0.5,slope)).toBeCloseTo(1.4/3,4)
    expect(flankOffset(0,-1,2,0.1,0.5,slope)).toBeCloseTo(1.4/5,4)
    expect(flankOffset(0,1,2,0.1,0.5,()=>3)).toBe(0.5)
    expect(flankOffset(0,1,2,0.1,0.5,()=>-1)).toBe(0.1)
    expect(flankOffset(0,1,2,0.1,0.5,()=>NaN)).toBe(0.1)
  })
})
