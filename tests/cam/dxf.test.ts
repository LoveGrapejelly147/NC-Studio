import {describe,expect,it} from 'vitest'
import {parseDxf} from '../../src/renderer/cam/dxf'
import {bounds} from '../../src/renderer/cam/bounds'
import fixtures from './dxf.json'

describe('DXF independent fixtures',()=>{
  it.each(fixtures)('$title',({text,expect:want})=>{
    if(!want)expect(()=>parseDxf(text)).toThrow(/行/)
    else expect(parseDxf(text)).toEqual(want)
  })
  it('enforces file, count, plane and number limits',()=>{
    const line='0\nLINE\n10\n0\n20\n0\n11\n4\n21\n5\n'
    const wrap=(s:string)=>'0\nSECTION\n2\nENTITIES\n'+s+'0\nENDSEC\n0\nEOF'
    for(const s of ['67\n1','30\n1','31\n-1','210\n1','220\n-1','230\n-1','39\n5','38\n5'])
      expect(()=>parseDxf(wrap(line+s+'\n'))).toThrow(/行/)
    expect(()=>parseDxf(wrap(line.repeat(4097)))).toThrow()
    expect(()=>parseDxf(wrap(line.replace('4','1000001')))).toThrow()
    expect(()=>parseDxf(' '.repeat(2**21+1))).toThrow()
    expect(()=>parseDxf(wrap(line.replace('4','4'+' '.repeat(8192)+'x')))).toThrow(/单行/)
    expect(()=>parseDxf(wrap('0\nARC\n10\n0\n20\n0\n40\n1\n50\n45\n51\n405\n'))).toThrow()
    expect(()=>parseDxf(wrap(line.repeat(2)).replace('0\nEOF',wrap(line)))).toThrow()
    expect(()=>parseDxf(wrap('999\nx\n'.repeat(125000)+line))).toThrow(/行数/)
    expect(()=>parseDxf(wrap(line)+'\n0\nEOF')).toThrow()
    expect(()=>parseDxf(wrap(line)+ '\n'+wrap(line))).toThrow()
    expect(()=>parseDxf(wrap(line.replace('4','1e500')))).toThrow()
  })
  it('includes only extrema on the CCW sweep, including after mirroring',()=>{
    const arc={kind:'arc' as const,line:1,x:1,y:2,r:5,start:270,end:450}
    expect(bounds([arc])).toEqual({minX:1,maxX:6,minY:-3,maxY:7})
    const small=bounds([{...arc,start:-45,end:45}])
    expect(small.minX).toBeCloseTo(1+5/Math.SQRT2)
    expect(small.maxX).toBe(6)
    expect(bounds([{...arc,start:90,end:270}])).toEqual({minX:-4,maxX:1,minY:-3,maxY:7})
    expect(bounds([{...arc,kind:'circle'}])).toEqual({minX:-4,maxX:6,minY:-3,maxY:7})
    expect(()=>bounds([])).toThrow()
  })
})
