import { describe, it, expect, afterEach } from 'vitest'
import { pack, parsePack, starter, shelf, saveLesson, scoreLesson } from '../../src/renderer/lessons/book'
import { archive } from '../../src/renderer/lessons/archive'

afterEach(() => localStorage.removeItem('nc05.lessons'))

describe('练习版本与离线归档', () => {
  it('拒绝机型不符、未知字段、权重总数错误和无效 JSON', () => {
    const l = starter('L01')
    const s = pack(l)
    expect(parsePack(s, 'L01')).toEqual(l)
    expect(() => parsePack(s, 'M01')).toThrow()
    expect(() => parsePack(s.slice(0, -2), 'L01')).toThrow()
    expect(() => parsePack(s.replace('"L01"', '"L01","path":"external"'), 'L01')).toThrow()
    expect(() => parsePack(pack({ ...l, weights: { ...l.weights, process: 40 } }), 'L01')).toThrow()
  })

  it('副本独立，旧版本不能覆盖新题，重读不受调用者修改影响', () => {
    const a = saveLesson(starter('L01'), true)
    const b = saveLesson({ ...a, tolerance: 0.02 }, true)
    const update = saveLesson({ ...b, tolerance: 0.3 }, false)
    expect(update.version).toBe(2)
    expect(() => saveLesson(b, false)).toThrow(/已更新/)
    update.weights.dimension = 0
    expect(shelf('L01').map(v => [v.tolerance, v.weights.dimension])).toEqual([[0.3,35],[0.1,35],[0.1,35]])
    expect(shelf('M01')).toEqual([starter('M01')])
  })

  it('损坏时禁止覆盖，拒绝重复记录并提示配额不足', () => {
    const validator = (x: unknown): x is {id:string} => Boolean(x && typeof x === 'object' && 'id' in x)
    const rows = archive(localStorage, 'nc05.lessons', validator)
    rows.append({ id: 'one' })
    expect(() => rows.append({ id: 'one' })).toThrow(/已存在/)
    localStorage.setItem('nc05.lessons', '{')
    expect(() => rows.append({ id: 'two' })).toThrow(/未做覆盖/)
    expect(localStorage.getItem('nc05.lessons')).toBe('{')
    const full = archive({getItem:()=>null, setItem:()=>{throw Error('quota exceeded')}}, 'x', validator)
    expect(() => full.append({ id: 'three' })).toThrow(/空间不足/)
  })

  it('按自定义题目权重核分，证据不足和联锁违规分别标记', () => {
    const l = starter('M01')
    l.weights = { operation: 20, process: 30, dimension: 45, review: 5 }
    const r = scoreLesson(l, { part:'M01',aligned:true,finished:true,wrongTool:false,blocked:true,programIssue:true,
      offsetIssue:null,traceable:false,verdict:'待复核',reflectionCorrect:true })
    expect(r).toMatchObject({total:62, critical:true, pending:true})
    expect(r.deductions.reduce((sum,d)=>sum+d.cost,0)).toEqual(100-r.total)
  })
})
