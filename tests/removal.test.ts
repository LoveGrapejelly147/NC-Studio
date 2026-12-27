import { describe, expect, it } from 'vitest'
import {
  chuckGeometry,
  compareParts,
  copyBarModel,
  createBarModel,
  createHeightfield,
  createProfile,
  cutBar,
  cutHeightfield,
  cutProfile,
  findChuckCollisions,
  loadProject,
  offsetForZero,
  profileMinRadiusAt,
  simulate,
  stockFromPath,
  threadRadiusAt,
  threadRootAt,
  type Stock,
  type ToolLibrary
} from '../src/core'
import { copyProfile, replayTo } from '../src/renderer/geometry/machined'
import { traceSurface } from '../src/renderer/surfaceTrace'
import { controlConfig, load, machineConfig, read, toolConfig } from './helpers/configs'

const mill = machineConfig('mill-3axis')
const fanucM = controlConfig('fanuc-0i-mf')
const gl300 = machineConfig('romi-gl300')
const fanucT = controlConfig('fanuc-0i-tf-system-b')
const endmill: ToolLibrary = { id: 't', name: 't', units: 'mm', holders: [], tools: [{ number: 1, name: 'Ø10', type: 'flat-endmill', diameter: 10, length: 40 }] }

const millRun = (blocks: string[]) => simulate({ text: ['O0001', 'G21 G17 G90', 'T1 M6', 'S2000 M3', ...blocks, 'M30'].join('\n'), machine: mill, control: fanucM, tools: endmill }).moves
const latheRun = (blocks: string[]) =>
  simulate({ text: ['O0001;', 'G21 G95;', 'T0101;', 'G97 S1000 M3;', ...blocks.map((b) => `${b};`), 'M30;'].join('\n'), machine: gl300, control: fanucT }).moves

const block: Stock = { shape: 'block', x: 100, y: 80, z: 30 }

describe('material removal', () => {
  it('lowers the block where a flat endmill cuts, and only there', () => {
    const h = createHeightfield(block, [0, 0, 0])
    for (const m of millRun(['G0 X20 Y40 Z5', 'G1 Z-4 F200', 'G1 X80'])) cutHeightfield(h, m, false)
    const at = (x: number, y: number) => h.heights[Math.round((y - h.y0) / h.cell) * h.nx + Math.round((x - h.x0) / h.cell)]
    expect(at(50, 40)).toBeCloseTo(-4, 5)
    expect(at(50, 44)).toBeCloseTo(-4, 5)
    expect(at(50, 60)).toBe(0)
  })

  it('leaves a rounded groove with a ball endmill', () => {
    const h = createHeightfield(block, [0, 0, 0])
    for (const m of millRun(['G0 X20 Y40 Z5', 'G1 Z-4 F200', 'G1 X80'])) cutHeightfield(h, m, true)
    const at = (x: number, y: number) => h.heights[Math.round((y - h.y0) / h.cell) * h.nx + Math.round((x - h.x0) / h.cell)] ?? 0
    expect(at(50, 40)).toBeCloseTo(-4, 1)
    expect(at(50, 44)).toBeGreaterThan(-4 + 1)
  })

  it('turns the bar down where the tool passes', () => {
    const p = createProfile({ shape: 'cylinder', diameter: 50, length: 60 }, [0, 0, 0])
    for (const m of latheRun(['G0 X40 Z2', 'G1 Z-20 F0.2', 'G1 X52'])) cutProfile(p, m)
    expect(p.radii[Math.round(10 / p.cell)]).toBeCloseTo(20, 5)
    expect(p.radii[Math.round(40 / p.cell)]).toBe(25)
  })
  it('facing to the center takes off everything in front of the cut', () => {
    // Bar face at Z1, faced at Z0: the 1 mm layer is gone, not just the slice at Z0
    const p = createProfile({ shape: 'cylinder', diameter: 50, length: 60, offset: { Z: 1 } }, [0, 0, 0])
    for (const m of latheRun(['G0 X54 Z0', 'G1 X-1 F0.15', 'G0 Z2'])) cutProfile(p, m)
    expect(p.radii[0]).toBe(0)
    expect(p.radii[Math.round(0.5 / p.cell)]).toBe(0)
    expect(p.radii[Math.round(5 / p.cell)]).toBe(25)
  })
})

describe('stock from the program', () => {
  it('wraps a mill program with a margin, top at Z0', () => {
    const s = stockFromPath(millRun(['G0 X20 Y40 Z5', 'G1 Z-4 F200', 'G1 X80']), false)
    // Tool Ø10 from X20 to X80 at Y40: X 15…85, Y 35…45, plus 2 mm
    expect(s).toEqual({ shape: 'block', x: 74, y: 14, z: 8, offset: { X: 13, Y: 33, Z: 0 } })
  })

  it('gives a lathe program a bar from the face', () => {
    const s = stockFromPath(latheRun(['G0 X40 Z2', 'G1 Z-20 F0.2', 'G1 X52']), true)
    expect(s).toMatchObject({ shape: 'cylinder', diameter: 56 })
  })

  it('places the work zero on a corner or the center of the block', () => {
    expect(offsetForZero(block, 'front-left')).toEqual({ X: 0, Y: 0, Z: 0 })
    expect(offsetForZero(block, 'center')).toEqual({ X: -50, Y: -40, Z: 0 })
    expect(offsetForZero(block, 'back-right')).toEqual({ X: -100, Y: -80, Z: 0 })
  })
})

describe('chuck', () => {
  const bar: Stock = { shape: 'cylinder', diameter: 50, length: 60 }

  it('grips the end of the bar', () => {
    expect(chuckGeometry(bar, [0, 0, 0])).toMatchObject({ face: -60, grip: 24, barRadius: 25 })
  })

  it('flags turning into the jaws, not turning on the free length', () => {
    expect(findChuckCollisions(latheRun(['G0 X40 Z2', 'G1 Z-30 F0.2', 'G1 X52']), bar, [0, 0, 0])).toEqual([])
    const hits = findChuckCollisions(latheRun(['G0 X40 Z2', 'G1 Z-50 F0.2', 'G1 X52']), bar, [0, 0, 0])
    // The cut down to Z-50 and the move out at Z-50: both blocks are inside the jaws' reach
    expect(hits.map((h) => h.z)).toEqual([-50, -50])
  })

  it('takes its size from the machine', () => {
    const chuck = { diameter: 254, jawHeight: 60, jawLength: 30, jaws: 3 }
    expect(chuckGeometry(bar, [0, 0, 0], chuck)).toMatchObject({ grip: 24, bodyRadius: 127, jawStep: 46, jawOuter: 85, jaws: 3 })
    // Past the gripping step, over the lower outer step of the long jaws
    const run = latheRun(['G0 X120 Z2', 'G1 Z-50 F0.2'])
    expect(findChuckCollisions(run, bar, [0, 0, 0])).toEqual([])
    expect(findChuckCollisions(run, bar, [0, 0, 0], chuck).map((h) => h.z)).toEqual([-50])
  })
})

describe('thread removal and replay', () => {
  const turningTools = toolConfig('lathe-turning')

  it('records O1002 G76 M20x2.5 progressively, keeps Ø20 crests, and rewinds via checkpoints', () => {
    const project = load(loadProject(read('examples/O1002_CICLOS_GL300.cncsim')))
    const stock = project.stock as Stock
    const moves = simulate({ text: read('examples/' + project.program), machine: gl300, control: fanucT, tools: turningTools }).moves
    const threadIdxs = moves.map((m, i) => (m.thread && m.kind === 'feed' ? i : -1)).filter((i) => i >= 0)
    expect(threadIdxs).toHaveLength(13)

    const key = {}
    const beforeIdx = (threadIdxs[0] ?? 1) - 1
    const pass1Idx = threadIdxs[0] ?? 0
    const pass5Idx = threadIdxs[4] ?? 0
    const finalIdx = moves.length - 1

    const r0 = replayTo(key, () => createProfile(stock, [0, 0, 0]), copyProfile, cutProfile, moves, beforeIdx)
    expect(r0.model.threads).toEqual([])
    expect(r0.model.radii[Math.round(11 / r0.model.cell)]).toBeCloseTo(10, 4)

    const r1 = replayTo(key, () => createProfile(stock, [0, 0, 0]), copyProfile, cutProfile, moves, pass1Idx)
    expect(r1.model.threads).toHaveLength(1)
    const rootPass1 = r1.model.threads[0]?.rAtZMin ?? 0
    expect(rootPass1).toBeCloseTo(9.6, 2)

    const r5 = replayTo(key, () => createProfile(stock, [0, 0, 0]), copyProfile, cutProfile, moves, pass5Idx)
    const rootPass5 = r5.model.threads[0]?.rAtZMin ?? 0
    expect(rootPass5).toBeLessThan(rootPass1 - 0.3)

    const rFull = replayTo(key, () => createProfile(stock, [0, 0, 0]), copyProfile, cutProfile, moves, finalIdx)
    const zone = rFull.model.threads[0]
    expect(zone).toBeDefined()
    expect(zone?.lead).toBe(2.5)
    expect(zone?.angle).toBe(60)
    expect(zone?.hand).toBe(1)
    expect(zone?.rAtZMin).toBeCloseTo(16.933 / 2, 3)
    // Crest envelope in 1D radii remains Ø20 (r = 10)
    expect(rFull.model.radii[Math.round(11 / rFull.model.cell)]).toBeCloseTo(10, 4)
    expect(profileMinRadiusAt(rFull.model, -10)).toBeCloseTo(16.933 / 2, 3)

    // Seeking backwards restores earlier shallower pass and pre-thread empty state
    const rewound5 = replayTo(key, () => createProfile(stock, [0, 0, 0]), copyProfile, cutProfile, moves, pass5Idx)
    expect(rewound5.model.threads[0]?.rAtZMin).toBeCloseTo(rootPass5, 5)
    const rewound0 = replayTo(key, () => createProfile(stock, [0, 0, 0]), copyProfile, cutProfile, moves, beforeIdx)
    expect(rewound0.model.threads).toEqual([])
  })

  it('parses G76 P m r a tool angle and pullout chamfer, and supports G78/G92 tapered and G32/G33 LH/RH threads', () => {
    // G76 with 55° tool angle and 1.0x lead pullout chamfer (P021055)
    const g76 = latheRun(['G0 X20 Z2', 'G1 Z-25 F0.2', 'G0 X24 Z4', 'G76 P021055 Q100 R0.05', 'G76 X17.5 Z-20 P1250 Q400 F2.0'])
    const p76 = createProfile({ shape: 'cylinder', diameter: 24, length: 40 }, [0, 0, 0])
    for (const m of g76) cutProfile(p76, m)
    const t76 = p76.threads[0]
    expect(t76).toMatchObject({ lead: 2, angle: 55, hand: 1, pullout: 2, cutDir: -1 })
    if (!t76) throw Error('missing G76 thread zone')
    // Pullout lifts root radius smoothly near exit zMin = -20
    expect(threadRootAt(t76, -10)).toBeCloseTo(8.75, 3)
    expect(threadRootAt(t76, -20)).toBeCloseTo(10.75, 3)

    // G78 (Fanuc system B equivalent of G92) tapered thread with R-1.0 cone
    const g78 = latheRun(['G0 X22 Z2', 'G1 Z-25 F0.2', 'G0 X26 Z4', 'G78 X19.6 Z-20 R-1.0 F2.0', 'X18.6 R-1.0', 'X17.8 R-1.0'])
    const p78 = createProfile({ shape: 'cylinder', diameter: 24, length: 40 }, [0, 0, 0])
    for (const m of g78) cutProfile(p78, m)
    const t78 = p78.threads[0]
    expect(t78).toBeDefined()
    expect(t78?.rAtZMax).toBeLessThan((t78?.rAtZMin ?? 0) - 0.5)
    expect(t78?.rAtZMin).toBeCloseTo(17.8 / 2, 3)

    // G32 left-hand thread via M04 (spindleCcw = true) cutting toward chuck
    const g32Lh = latheRun(['G0 X20 Z2', 'G1 Z-25 F0.2', 'M4', 'G0 X18.8 Z4', 'G32 Z-20 F1.5'])
    const pLh = createProfile({ shape: 'cylinder', diameter: 24, length: 40 }, [0, 0, 0])
    for (const m of g32Lh) cutProfile(pLh, m)
    expect(pLh.threads[0]?.hand).toBe(-1)
    expect(pLh.threads[0]?.lead).toBe(1.5)

    // G32 left-hand thread via M03 cutting toward face (+Z)
    const g32PlusZ = latheRun(['G0 X20 Z2', 'G1 Z-25 F0.2', 'G0 X18.8 Z-20', 'G32 Z0 F1.5'])
    const pPlusZ = createProfile({ shape: 'cylinder', diameter: 24, length: 40 }, [0, 0, 0])
    for (const m of g32PlusZ) cutProfile(pPlusZ, m)
    expect(pPlusZ.threads[0]?.hand).toBe(-1)
    expect(pPlusZ.threads[0]?.cutDir).toBe(1)

    // Siemens 840D G33 loop (SIE1001_EIXO_840D.mpf M30x1.5)
    const sie = load(loadProject(read('examples/SIE1001_EIXO_840D.cncsim')))
    const sieMoves = simulate({
      text: read('examples/' + sie.program),
      machine: machineConfig(sie.machine),
      control: controlConfig(sie.control),
      tools: turningTools
    }).moves
    const pSie = createProfile(sie.stock as Stock, [0, 0, 0])
    for (const m of sieMoves) cutProfile(pSie, m)
    expect(pSie.threads).toHaveLength(1)
    expect(pSie.threads[0]).toMatchObject({ lead: 1.5, hand: 1, angle: 60 })
    expect(pSie.threads[0]?.rAtZMin).toBeCloseTo(28.16 / 2, 3)

    // Analytic helical radius varies around θ and follows hand
    const t = pSie.threads[0]
    if (!t) throw Error('missing G33 thread zone')
    const r0 = threadRadiusAt(t, 15, 0, -10)
    const rHalf = threadRadiusAt(t, 15, Math.PI, -10)
    expect(Math.abs(r0 - rHalf)).toBeGreaterThan(0.2)
  })

  it('trims, splits, skims, or erases threads overwritten by later turning, grooving, or facing', () => {
    const stock: Stock = { shape: 'cylinder', diameter: 24, length: 40 }
    const baseBlocks = ['G0 X20 Z2', 'G1 Z-25 F0.2', 'G0 X24 Z4', 'G76 P010060 Q100 R0.05', 'G76 X17.5 Z-20 P1250 Q400 F2.0']

    // 1. Turning front half down below root trims zMax to ~ -10
    const turnedFront = latheRun([...baseBlocks, 'G0 X16 Z2', 'G1 Z-10 F0.2'])
    const pFront = createProfile(stock, [0, 0, 0])
    for (const m of turnedFront) cutProfile(pFront, m)
    expect(pFront.threads).toHaveLength(1)
    expect(pFront.threads[0]?.zMax).toBeLessThan(-9.8)
    expect(pFront.threads[0]?.zMin).toBeCloseTo(-20, 2)
    // Clicking the newly turned Ø16 zone credits the later turning cut, not the old thread
    const tr = traceSurface({ moves: turnedFront, index: turnedFront.length - 1, stock, zero: [0, 0, 0], lathe: true, ballTools: new Set(), radialTools: new Set() }, [8, 0, -5])
    expect(tr.reason).toBe('')
    expect(turnedFront[tr.candidates.at(-1) ?? -1]?.thread).toBeUndefined()

    // 2. Cutting a central groove splits one thread into two phase-locked zones
    const grooved = latheRun([...baseBlocks, 'G0 X22 Z-10', 'G1 X14 F0.1', 'G1 Z-13', 'G1 X22'])
    const pGrooved = createProfile(stock, [0, 0, 0])
    for (const m of grooved) cutProfile(pGrooved, m)
    expect(pGrooved.threads).toHaveLength(2)
    expect(pGrooved.threads[0]?.phaseZ).toBe(pGrooved.threads[1]?.phaseZ)

    // 3. Turning the whole threaded length below root removes the thread completely
    const erased = latheRun([...baseBlocks, 'G0 X16 Z2', 'G1 Z-22 F0.2'])
    const pErased = createProfile(stock, [0, 0, 0])
    for (const m of erased) cutProfile(pErased, m)
    expect(pErased.threads).toEqual([])

    // 4. Skimming crests only (Ø20 -> Ø19) keeps the thread intact; deep groove click still credits thread
    const skimmed = latheRun([...baseBlocks, 'G0 X19 Z2', 'G1 Z-20 F0.2'])
    const pSkimmed = createProfile(stock, [0, 0, 0])
    for (const m of skimmed) cutProfile(pSkimmed, m)
    expect(pSkimmed.threads).toHaveLength(1)
    expect(pSkimmed.radii[Math.round(10 / pSkimmed.cell)]).toBeCloseTo(9.5, 4)
    const skimGroove = traceSurface({ moves: skimmed, index: skimmed.length - 1, stock, zero: [0, 0, 0], lathe: true, ballTools: new Set(), radialTools: new Set() }, [8.8, 0, -10])
    expect(skimGroove.reason).toBe('')
    expect(skimmed[skimGroove.candidates.at(-1) ?? -1]?.thread).toBe(true)

    // 5. compareParts detects missing threads on lathe exercises
    const plain = latheRun(['G0 X20 Z2', 'G1 Z-25 F0.2'])
    const refThread = latheRun(baseBlocks)
    const cmp = compareParts(refThread, plain, stock, [0, 0, 0], true)
    expect(cmp.left).toBeGreaterThan(2)
    expect(cmp.gouge).toBe(0)
  })

  it('records and clones threads on BarModel without flattening radii', () => {
    const stock: Stock = { shape: 'cylinder', diameter: 24, length: 40 }
    const b = createBarModel(stock, [0, 0, 0])
    const moves = latheRun(['G0 X20 Z2', 'G1 Z-25 F0.2', 'G0 X24 Z4', 'G76 P010060 Q100 R0.05', 'G76 X17.5 Z-20 P1250 Q400 F2.0'])
    for (const m of moves) cutBar(b, m, false)
    expect(b.threads).toHaveLength(1)
    expect(b.radii[Math.round(10 / b.cell) * b.nTheta]).toBeCloseTo(10, 4)
    const clone = copyBarModel(b)
    if (clone.threads[0]) clone.threads[0].rAtZMin = 1
    expect(b.threads[0]?.rAtZMin).toBeCloseTo(8.75, 3)
  })
})
