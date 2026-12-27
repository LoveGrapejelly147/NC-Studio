import { describe, expect, it } from 'vitest'
import { BufferAttribute, BufferGeometry, Uint32BufferAttribute } from 'three'
import { createBarModel, createHeightfield, createProfile, cutBar, cutProfile, loadProject, simulate, type Move, type Stock, type Vec3 } from '../src/core'
import { disposeLiveBar, drawLiveBar, liveBarParts } from '../src/renderer/geometry/liveBar'
import { barGeometry, copyProfile, holeGeometry, replayTo, seatHole, writeCells } from '../src/renderer/geometry/machined'
import { buildLayer, rotateZ, toScene } from '../src/renderer/geometry/paths'
import { controlConfig, load, machineConfig, read, toolConfig } from './helpers/configs'

const move = (points: Vec3[], kind: Move['kind'] = 'feed'): Move => ({ kind, line: 0, points, durationS: 1, toolRadius: 1 }) as unknown as Move

describe('path layers', () => {
  it('puts every segment of the picked moves in one buffer, with where each move starts', () => {
    const moves = [move([[0, 0, 0], [1, 0, 0], [1, 1, 0]]), move([[1, 1, 0], [5, 5, 5]], 'rapid'), move([[2, 2, 2], [3, 3, 3]])]
    const layer = buildLayer(moves, (m) => (m.kind === 'feed' ? m.points : undefined))
    expect([...layer.starts]).toEqual([0, 4, 4, 6])
    expect(layer.positions.length).toBe(6 * 3)
  })

  it('draws machine Z up on mills and turns points around Z', () => {
    expect(toScene([1, 2, 3], false)).toEqual([1, 3, -2])
    expect(toScene([1, 2, 3], true)).toEqual([1, 2, 3])
    expect(rotateZ([1, 0, 5], Math.PI / 2).map((v) => Math.round(v * 1e9) / 1e9)).toEqual([0, 1, 5])
  })
})

describe('replay of the cuts', () => {
  // A counter as the "model": each move adds its index, so the state shows which moves were applied
  const moves = Array.from({ length: 1200 }, (_, k) => move([[k, 0, 0]]))
  const apply = (m: { sum: number }, mv: Move) => {
    m.sum += mv.points[0]?.[0] ?? 0
    return true
  }
  const run = (key: object, index: number) => replayTo(key, () => ({ sum: 0 }), (m) => ({ ...m }), apply, moves, index)
  const sumTo = (n: number) => (n * (n + 1)) / 2

  it('applies moves forward and restarts from a checkpoint when going back', () => {
    const key = {}
    expect(run(key, 999).model.sum).toBe(sumTo(999))
    const back = run(key, 600)
    expect(back.applied).toBe(600)
    expect(back.model.sum).toBe(sumTo(600))
    expect(back.checkpoints.length).toBeGreaterThan(0)
  })

  it('starts a new key from the raw model', () => {
    run({}, 50)
    expect(run({}, 3).model.sum).toBe(sumTo(3))
  })

  it('copies profiles without sharing their radii', () => {
    const p = createProfile({ shape: 'cylinder', diameter: 40, length: 20 }, [0, 0, 0])
    const c = copyProfile(p)
    c.radii[0] = 1
    expect(p.radii[0]).toBe(20)
  })
})

describe('machined meshes', () => {
  const block = { shape: 'block' as const, x: 20, y: 20, z: 10 }

  it('writes a flat field as a flat surface, normals up', () => {
    const h = createHeightfield(block, [0, 0, 0])
    const g = new BufferGeometry()
    for (const name of ['position', 'normal', 'color']) g.setAttribute(name, new BufferAttribute(new Float32Array(h.nx * h.ny * 3), 3))
    g.setIndex(new Uint32BufferAttribute(new Uint32Array((h.nx - 1) * (h.ny - 1) * 6), 1))
    writeCells(g, h, [0, 0, h.nx - 1, h.ny - 1], '#9aa6b1')
    const nor = g.getAttribute('normal')
    expect([nor.getX(5), nor.getY(5), nor.getZ(5)]).toEqual([-0, -0, 1])
    expect(g.getAttribute('position').getZ(5)).toBe(0)
  })

  it('seats a drilled hole at its bottom and draws its wall and rim', () => {
    const h = createHeightfield(block, [0, 0, 0])
    const hole = { x: 10, y: 10, radius: 2, bottom: -6, last: 0 }
    const floor = new Float32Array(h.nx * h.ny).fill(Infinity)
    seatHole(floor, h, hole)
    const center = Math.round((10 - h.y0) / h.cell) * h.nx + Math.round((10 - h.x0) / h.cell)
    expect(floor[center]).toBe(-6)
    const { walls, rims } = holeGeometry([hole], h, '#9aa6b1')
    expect(walls.getAttribute('position').count).toBeGreaterThan(0)
    expect(rims.getAttribute('position').count).toBe(walls.getAttribute('position').count)
  })

  it('turns the bar profile into a closed solid, colored by cut and raw stock', () => {
    const p = createProfile({ shape: 'cylinder', diameter: 40, length: 20 }, [0, 0, 0])
    p.radii.fill(15, 0, 10)
    const g = barGeometry(p, '#9aa6b1')
    const colors = g.getAttribute('color')
    expect(colors.count).toBe(g.getAttribute('position').count)
    const distinct = new Set(Array.from({ length: colors.count }, (_, k) => colors.getX(k).toFixed(3)))
    expect(distinct.size).toBe(2)
    g.dispose()
  })

  it('builds crisp helical 3D threads on O1002 with valid bounds, split flank normals, AO contrast, and pass evolution', () => {
    const project = load(loadProject(read('examples/O1002_CICLOS_GL300.cncsim')))
    const stock = project.stock as Stock
    const moves = simulate({
      text: read('examples/' + project.program),
      machine: machineConfig(project.machine),
      control: controlConfig(project.control),
      tools: toolConfig('lathe-turning')
    }).moves
    const firstThreadIdx = moves.findIndex((m) => m.thread && m.kind === 'feed')

    const p1 = createProfile(stock, [0, 0, 0])
    for (const m of moves.slice(0, firstThreadIdx + 1)) cutProfile(p1, m)
    const pFull = createProfile(stock, [0, 0, 0])
    for (const m of moves) cutProfile(pFull, m)

    const g1 = barGeometry(p1, '#9aa6b1', 1)
    const gFull = barGeometry(pFull, '#9aa6b1', 2)

    const pos = gFull.getAttribute('position')
    const nor = gFull.getAttribute('normal')
    const col = gFull.getAttribute('color')
    expect(pos.count).toBeGreaterThan(3000)
    expect(pos.count).toBeLessThan(120_000)
    expect(nor.count).toBe(pos.count)
    expect(col.count).toBe(pos.count)

    // In barGeometry Y-axis space: gy is part Z, radial distance is hypot(gx, gz)
    let minY = Infinity, maxY = -Infinity, maxR = 0
    let posFlankCount = 0, negFlankCount = 0
    let minRootLuma = Infinity, maxCrestLuma = 0
    const sliceRadiiTop: number[] = []
    const sliceRadiiBottom: number[] = []

    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k)
      const nx = nor.getX(k), ny = nor.getY(k), nz = nor.getZ(k)
      const cr = col.getX(k), cg = col.getY(k), cb = col.getZ(k)
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true)
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 3)
      const r = Math.hypot(x, z)
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (r > maxR) maxR = r

      // Mid-thread slice around Z = -10 mm (well inside [-22, -1.5])
      if (y > -18 && y < -4) {
        const luma = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb
        if (r < 8.6) minRootLuma = Math.min(minRootLuma, luma)
        if (r > 9.9) maxCrestLuma = Math.max(maxCrestLuma, luma)
        // Sharp 60° flank normals have strong axial ny ≈ ±0.866
        if (ny > 0.7) posFlankCount++
        if (ny < -0.7) negFlankCount++
      }
      // At fixed Z = -10.0 (±0.25 mm), true helix sits at root (r ≈ 8.47) on +X (θ=0) and crest (r ≈ 10.0) on -X (θ=π)
      if (Math.abs(y - -10.0) < 0.25) {
        if (x > 5 && Math.abs(z) < 2) sliceRadiiTop.push(r)
        if (x < -5 && Math.abs(z) < 2) sliceRadiiBottom.push(r)
      }
    }

    expect(minY).toBeGreaterThanOrEqual(-89 - 1e-4)
    expect(maxY).toBeLessThanOrEqual(1 + 1e-4)
    expect(maxR).toBeLessThanOrEqual(25 + 1e-3)
    // Opposing crisp V-flanks exist on both +Z and -Z sides
    expect(posFlankCount).toBeGreaterThan(200)
    expect(negFlankCount).toBeGreaterThan(200)
    // Strong visual contrast between darkened root valley and bright metallic crest
    expect(maxCrestLuma / Math.max(1e-4, minRootLuma)).toBeGreaterThan(2.5)
    // Helical asymmetry across 180° at the same Z proves real helix rather than parallel rings
    const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length)
    expect(sliceRadiiTop.length).toBeGreaterThan(0)
    expect(sliceRadiiBottom.length).toBeGreaterThan(0)
    expect(Math.abs(avg(sliceRadiiTop) - avg(sliceRadiiBottom))).toBeGreaterThan(1.0)

    // Pass 1 is noticeably shallower than the finished Pass 13 geometry
    const minRadiusMid = (g: BufferGeometry) => {
      const p = g.getAttribute('position')
      let m = Infinity
      for (let k = 0; k < p.count; k++) {
        const y = p.getY(k)
        if (y > -18 && y < -4) m = Math.min(m, Math.hypot(p.getX(k), p.getZ(k)))
      }
      return m
    }
    expect(minRadiusMid(g1)).toBeGreaterThan(9.5)
    expect(minRadiusMid(gFull)).toBeLessThan(8.55)

    g1.dispose()
    gFull.dispose()
  })

  it('builds valid geometry for tapered, trapezoidal, left-hand, shouldered, and multi-thread bars', () => {
    const gl300 = machineConfig('romi-gl300')
    const fanucT = controlConfig('fanuc-0i-tf-system-b')
    const run = (blocks: string[]) =>
      simulate({ text: ['O0001;', 'G21 G95;', 'T0101;', 'G97 S800 M3;', ...blocks.map((b) => `${b};`), 'M30;'].join('\n'), machine: gl300, control: fanucT }).moves
    // Two separate threads on one bar: front tapered 30° trapezoidal thread + rear LH thread up against a Ø30 shoulder
    // plus a mid-depth relief groove (Ø18.4, between root Ø16.8 and crest Ø20) exercising stitch-ring crossing splits
    const moves = run([
      'G0 X20 Z2', 'G1 Z-15 F0.2', 'X30', 'Z-45', 'X40',
      'G0 X24 Z-14', 'G1 X18.4 F0.1', 'G1 Z-15', 'G1 X24',
      'G0 X24 Z4', 'G76 P011030 Q100 R0.05', 'G76 X16.8 Z-14 R-0.5 P1600 Q500 F3.0',
      'M4', 'G0 X28.2 Z-18', 'G32 Z-40 F2.0', 'M3'
    ])
    const p = createProfile({ shape: 'cylinder', diameter: 40, length: 50 }, [0, 0, 0])
    for (const m of moves) cutProfile(p, m)
    expect(p.threads).toHaveLength(2)
    const g = barGeometry(p, '#9aa6b1')
    expect(g.getAttribute('position').count).toBeGreaterThan(4000)
    g.dispose()
  })
})

describe('bar cut with live tools', () => {
  it('gives the outer surface and the face programs of their own (one shared program clipped the face wrong)', () => {
    const parts = liveBarParts(createBarModel({ shape: 'cylinder', diameter: 40, length: 20 }, [0, 0, 0]))
    expect(parts.outerMaterial.customProgramCacheKey()).not.toBe(parts.faceMaterial.customProgramCacheKey())
    // Each shader gets the maps and its own clipping
    const compile = (m: typeof parts.faceMaterial) => {
      const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <clipping_planes_fragment>' } as unknown as Parameters<typeof m.onBeforeCompile>[0]
      m.onBeforeCompile(shader, undefined as never)
      return shader
    }
    const face = compile(parts.faceMaterial)
    expect(face.fragmentShader).toContain('length(vPart.xy) > radiusAt(vPart)')
    expect(Object.keys(face.uniforms)).toEqual(['uFace', 'uFaceGrid', 'uRadial', 'uRadialGrid'])
    expect(compile(parts.outerMaterial).fragmentShader).toContain('vPart.z > faceAt(vPart.xy)')
    disposeLiveBar(parts)
  })

  it('writes the whole bar: the outer surface on its radius, the face map at the face', () => {
    const b = createBarModel({ shape: 'cylinder', diameter: 40, length: 20 }, [0, 0, 0])
    const parts = liveBarParts(b)
    drawLiveBar(parts, b, '#9aa6b1', true)
    const outer = parts.outer.getAttribute('position')
    // Row 1 is the face's rim (row 0 the center of the face cap)
    expect(Math.hypot(outer.getX(b.nTheta), outer.getY(b.nTheta))).toBeCloseTo(20, 6)
    expect(parts.face.getAttribute('position').getZ(0)).toBe(b.faceMap.top)
    disposeLiveBar(parts)
  })

  it('redraws only what a cut changed, on the side (radial tool) and on the face (axial tool)', () => {
    const b = createBarModel({ shape: 'cylinder', diameter: 40, length: 20 }, [0, 0, 0])
    const parts = liveBarParts(b)
    drawLiveBar(parts, b, '#9aa6b1', true)
    const live = (points: Vec3[]) => ({ ...move(points), toolRadius: 3, state: { liveToolOn: true, spindleOn: false, tool: 1 } }) as unknown as Move
    // Radial: across the side at Z-10; axial: into the face near the rim
    expect(cutBar(b, live([[25, 0, -10], [17, 0, -10]]), true)).toBe(true)
    expect(cutBar(b, live([[15, 0, 1], [15, 0, -2]]), false)).toBe(true)
    drawLiveBar(parts, b, '#9aa6b1', false)
    const outer = parts.outer.getAttribute('position')
    const row = 1 + Math.round(10 / b.cell)
    expect(Math.hypot(outer.getX(row * b.nTheta), outer.getY(row * b.nTheta))).toBeLessThan(20)
    expect(Math.min(...Array.from({ length: parts.face.getAttribute('position').count }, (_, k) => parts.face.getAttribute('position').getZ(k)))).toBeLessThan(0)
    // Nothing new: nothing to draw
    drawLiveBar(parts, b, '#9aa6b1', false)
    disposeLiveBar(parts)
  })

  it('draws helical threads on live-tool bars, clips against radial flats, and clears when threads are removed', () => {
    const gl250 = machineConfig('romi-gl250-m')
    const fanucT = controlConfig('fanuc-0i-tf-system-b')
    const b = createBarModel({ shape: 'cylinder', diameter: 30, length: 40 }, [0, 0, 0])
    const parts = liveBarParts(b)
    const moves = simulate({
      text: ['%', 'O0001;', 'G21 G18 G95;', 'T0101;', 'G97 S800 M3;', 'G0 X24 Z2;', 'G1 Z-25 F0.2;', 'G0 X26 Z4;', 'G76 P010060 Q100 R0.05;', 'G76 X21.5 Z-20 P1250 Q400 F2.0;', 'M30;', '%'].join('\n'),
      machine: gl250,
      control: fanucT
    }).moves
    for (const m of moves) cutBar(b, m, false)
    drawLiveBar(parts, b, '#9aa6b1', true)
    expect(parts.threads.getAttribute('position').count).toBeGreaterThan(2000)
    // Radial flat across the threaded section lowers the rendered vertices near C0
    const radial = ({ ...move([[18, 0, -10], [9.5, 0, -10]]), toolRadius: 4, state: { liveToolOn: true, spindleOn: false, tool: 3 } }) as unknown as Move
    expect(cutBar(b, radial, true)).toBe(true)
    drawLiveBar(parts, b, '#9aa6b1', false)
    const tPos = parts.threads.getAttribute('position')
    let minNearC0 = Infinity
    for (let k = 0; k < tPos.count; k++) {
      const x = tPos.getX(k), y = tPos.getY(k), z = tPos.getZ(k)
      if (Math.abs(z - -10) < 1 && x > 0 && Math.abs(y) < 1.5) minNearC0 = Math.min(minNearC0, Math.hypot(x, y))
    }
    expect(minNearC0).toBeLessThan(10)
    // Clearing threads (e.g. backward seek to pre-thread model) empties parts.threads cleanly
    const fresh = createBarModel({ shape: 'cylinder', diameter: 30, length: 40 }, [0, 0, 0])
    drawLiveBar(parts, fresh, '#9aa6b1', true)
    expect(parts.threads.getAttribute('position').count).toBe(0)
    disposeLiveBar(parts)
  })
})
