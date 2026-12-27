// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { importModel } from '../../src/renderer/cam/model'
import { parseStep } from '../../src/renderer/cam/step'
import { triangulate } from '../../src/renderer/cam/faces'
import step from '../../examples/cam/plate.step?raw'
import dxf from '../../examples/cam/plate.dxf?raw'
import stl from '../../examples/cam/plate.stl?raw'

describe('Faceted STEP subset',()=>{
  it('matches the common origin and XY extents across independent data sets',async()=>{
    const [a,b,c]=await Promise.all([importModel(new File([step],'plate.stp')),
      importModel(new File([stl],'plate.stl')),importModel(new File([dxf],'plate.dxf'))])
    if(a.kind!=='mesh'||b.kind!=='mesh'||c.kind!=='drawing')throw Error()
    expect(a.unit).toBe('mm')
    expect(b.unit).toBeNull()
    expect(c.unit).toBe('mm')
    expect(a.min).toEqual([-40,-30,-20])
    expect(a.max).toEqual([40,30,0])
    expect(b.min).toEqual(a.min)
    expect(b.max).toEqual(a.max)
    expect(c.box).toEqual({minX:-40,minY:-30,maxX:40,maxY:30})
    expect(a.faces.map(f=>f.id)).toEqual([29,30,31,32,33,34])
    expect(a.faces.every(f=>f.solid===36&&f.end-f.start===18)).toBe(true)
    expect(a.triangles.length).toBe(108)
    expect(a.triangles.slice(18,36).filter((_,i)=>i%3===2)).toEqual(new Float32Array(6))
  })
  it('obeys reversed outer bounds and keeps units unknown until confirmed',()=>{
    const flipped=step.replace('#13,#14,#15,#16','#16,#15,#14,#13').replace('#18,.T.','#18,.F.')
    expect(parseStep(flipped).triangles.length).toBe(108)
    expect(parseStep(step.replace('GLOBAL_UNIT_ASSIGNED_CONTEXT((#37,#38,#39))','')).unit).toBeNull()
  })
  it.each([
    ['open shell',',#34))','))'],
    ['dangling reference','#13,#14','#13,#500'],
    ['duplicate id','#10 =','#9 ='],
    ['misoriented face','#18,.T.','#18,.F.'],
    ['face hole','(#23)','(#23,#24)'],
    ['wrong unit','.MILLI.','.CENTI.'],
    ['nonplanar vertex','40.,30.,0.','40.,30.,1.'],
    ['unsupported geometry','FACETED_BREP(','MANIFOLD_SOLID_BREP('],
    ['truncated','END-ISO-10303-21;',''],
    ['invalid number','-40.,','1e308,'],
    ['split token','-40.,','-4 0.,']
  ])('rejects %s',(_,from,to)=>{
    const sample=step.replace(from,to)
    expect(sample).not.toBe(step)
    expect(()=>parseStep(sample)).toThrow()
  })
  it('triangulates a concave face and preserves winding',()=>{
    const out=triangulate([[0,0,1],[2,0,1],[2,2,1],[1,1,1],[0,2,1]],90)
    expect(out).toHaveLength(27)
    let total=0
    for(let i=0;i<out.length;i+=9){
      const [ax=0,ay=0,,bx=0,by=0,,cx=0,cy=0]=out.slice(i,i+9)
      const twice=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay)
      expect(twice).toBeGreaterThan(0)
      total+=twice/2
    }
    expect(total).toBe(3)
  })
  it('rejects invalid and ambiguous boundaries',()=>{
    expect(()=>triangulate([[0,0,0],[2,2,0],[2,0,0],[0,2,0]],90)).toThrow(/90/)
    expect(()=>triangulate([[0,0,0],[1,0,0],[2,0,0],[0,2,0]],90)).toThrow()
    expect(()=>triangulate([[0,0,0],[1,0,0],[1,0,0],[0,2,0]],90)).toThrow()
    expect(()=>triangulate([[0,0,0],[1,0,0],[1,1,0],[0,2,1]],90)).toThrow()
    expect(()=>triangulate([[0,0,0],[0,0,1000010],[1,0,0]],90)).toThrow()
  })
})
