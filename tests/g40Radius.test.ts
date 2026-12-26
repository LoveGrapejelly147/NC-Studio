import { describe, expect, it } from 'vitest'
import { defaultToolOffsets, holesOf, loadProject, simulate } from '../src/core'
import { alarmConfig, controlConfig, load, machineConfig, read, toolConfig } from './helpers/configs'

const tools = toolConfig('machining-center')
const offsets = defaultToolOffsets(tools, false)
const workOffsets = { G54: { X: 200, Y: 200, Z: -400 } }

function mill(blocks: string[]) {
  const result = simulate({
    text: ['%', 'O0001', 'G21 G17 G90 G40 G49', 'T2 M6', 'G54 G0 X10 Y10 S3000 M3', 'G43 Z5 H2', ...blocks, 'M30', '%'].join('\n'),
    machine: machineConfig('romi-d600'),
    control: controlConfig('fanuc-0i-mf-romi-d'),
    tools,
    workOffsets,
    toolOffsets: {
      ...offsets,
      '12': { radius: 6, radiusWear: 0.125 },
      '13': { radius: 4.25, radiusWear: -0.125 }
    }
  })
  expect(result.finished).toBe(true)
  expect(result.diagnostics).toEqual([])
  return result.moves
}

describe('mill radius after G40', () => {
  it.each([{ code: 41, sign: 1 }, { code: 42, sign: -1 }])('G$code keeps D wear through the lead-out only', ({ code, sign }) => {
    const moves = mill([`G${code} D12 G1 X20 Y0 F300`, 'G1 X60', 'G40 G1 X70 Y-10', 'G1 X80'])
    const [entry, cut, exit, plain] = moves.filter(m => m.kind === 'feed')
    expect(entry).toMatchObject({ compStart: code, toolRadius: 6.125 })
    expect(cut?.toolCenter?.at(-1)?.[1]).toBeCloseTo(sign * 6.125, 6)
    expect(exit).toMatchObject({ compCancel: true, toolRadius: 6.125 })
    expect(plain).toMatchObject({ state: { cutterComp: 40, tool: 2 }, toolRadius: 6 })
    expect(plain?.toolCenter).toBeUndefined()
  })

  it('keeps the old D out of the next tool and applies the new D on re-entry', () => {
    const moves = mill([
      'G41 D12 G1 X20 Y0 F300', 'G1 X60', 'G40 G1 X70 Y-10',
      'T4 M6', 'G43 G0 Z5 H4', 'G1 Z-2', 'G0 Z5',
      'G42 D13 G1 X80 Y0', 'G1 X120', 'G40 G1 X130 Y10', 'G1 X140'
    ])
    const [drill, entry, cut, exit, plain] = moves.filter(m => m.kind === 'feed' && m.state.tool === 4)
    expect(entry).toMatchObject({ compStart: 42, toolRadius: 4.125 })
    expect(cut?.toolCenter?.at(-1)?.[1]).toBeCloseTo(-4.125, 6)
    expect(exit).toMatchObject({ compCancel: true, toolRadius: 4.125 })
    expect([drill?.toolRadius, plain?.toolRadius]).toEqual([4.25, 4.25])
  })

  it('reactivates a previously selected D when compensation is enabled again', () => {
    const moves = mill([
      'G41 D12 G1 X20 Y0 F300', 'G1 X60', 'G40 G1 X70 Y-10',
      'G41 D12 G1 X80 Y0', 'G1 X120', 'G40 G1 X130 Y10'
    ])
    expect(moves.filter(m => m.compStart).map(m => m.toolRadius)).toEqual([6.125, 6.125])
    expect(moves.filter(m => m.compCancel).map(m => m.toolRadius)).toEqual([6.125, 6.125])
  })

  it('keeps Siemens D1 tool-edge selection and D0 cancellation independent of Fanuc G40', () => {
    const result = simulate({
      text: ['T2 M6', 'D1', 'G54 G0 X10 Y10 Z5 S3000 M3', 'D0', 'G0 X20', 'M30'].join('\n'),
      machine: machineConfig('siemens-840d-mill'),
      control: controlConfig('siemens-840d-mill'),
      tools,
      workOffsets,
      toolOffsets: { ...offsets, '2': { ...offsets['2'], radiusWear: 0.125 } }
    })
    expect(result.finished).toBe(true)
    expect(result.moves.map(m => [m.state.cutterComp, m.toolRadius])).toEqual([[40, 6.125], [40, 6]])
  })
})

describe('O2001 after the G41 D2 contour', () => {
  const project = load(loadProject(read('examples/O2001_PLACA_D600.cncsim')))
  const control = controlConfig(project.control)
  const result = simulate({
    text: read(`examples/${project.program}`),
    machine: machineConfig(project.machine),
    control,
    alarms: control.alarms ? alarmConfig(control.alarms) : null,
    tools: project.tools ?? tools,
    workOffsets: project.workOffsets,
    toolOffsets: project.toolOffsets
  })

  it.each([[3, 5], [4, 4.25], [5, 5], [6, 3], [7, 4]])('T%i uses its own radius of %f mm', (tool, radius) => {
    const cuts = result.moves.filter(m => m.state.tool === tool && m.kind === 'feed')
    expect(cuts.length).toBeGreaterThan(0)
    expect(cuts.every(m => m.state.cutterComp === 40)).toBe(true)
    expect([...new Set(cuts.map(m => m.toolRadius))]).toEqual([radius])
  })

  it('drills all four G83 holes with the 8.5 mm drill', () => {
    expect(result.finished).toBe(true)
    expect(result.diagnostics).toEqual([])
    const holes = holesOf(result.moves).filter(h => result.moves[h.last]?.state.cycle === 'G83')
    expect(holes.map(h => [h.x, h.y, h.bottom, 2 * h.radius])).toEqual([
      [15, 15, -29, 8.5], [105, 15, -29, 8.5], [105, 65, -29, 8.5], [15, 65, -29, 8.5]
    ])
  })
})
