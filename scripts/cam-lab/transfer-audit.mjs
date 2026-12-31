// Independent audit for the 80 x 60 x 20 mm, four-hole M01 drill coupon.
// Reads the extracted teaching samples, without importing any app code.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

assert.equal(process.argv.length,3,'Supply a directory containing 教学样件')
const base=path.resolve(process.argv[2])
const dir=path.join(base,'教学样件')
const label='delivered'
const read = name => {
  assert.match(name, /^[^\\/:]+[.](nc|txt)$/i)
  return fs.readFileSync(path.join(dir, name))
}
const json = name => JSON.parse(read(name).toString('utf8').trim())
const digest = data => createHash('sha256').update(data).digest('hex')
const NX = 261, NY = 196, N = NX * NY, S = 1_000_000, T = 20 * S
const report = {label, pairs: [], singleFaceStages: 0, singleFacePoints: 0, combinedStages: 0, combinedPoints: 0, holeChecks: 0}

// Pitch 4/13 mm. Node area numerator over 13^2 is 16 inside, 8 at an
// edge and 4 at a corner. Integer volume totals stay below 2^53.
const area = Uint8Array.from({length:N}, (_, k) => {
  const i = k % NX, j = Math.floor(k / NX)
  return (i === 0 || i === NX - 1 ? 2 : 4) * (j === 0 || j === NY - 1 ? 2 : 4)
})
assert.equal(area.reduce((x, y) => x + y), 80 * 60 * 169)
function mm3(total) {
  assert.ok(Number.isSafeInteger(total))
  return Math.round(total / 169) / S
}

function decode(rle) {
  assert.equal(rle.length, N)
  assert.ok(Array.isArray(rle.data) && rle.data.length % 2 === 0)
  const out = new Int32Array(N)
  let at = 0
  for (let i = 0; i < rle.data.length; i += 2) {
    const count = rle.data[i], depth = rle.data[i + 1]
    assert.ok(Number.isInteger(count) && count > 0 && at + count <= N)
    assert.ok(Number.isInteger(depth) && depth >= 0 && depth <= T)
    assert.notEqual(depth, rle.data[i - 1])
    out.fill(depth, at, at + count)
    at += count
  }
  assert.equal(at, N)
  return out
}

function sameMap(a, b, name) {
  const at = a.findIndex((v, i) => v !== b[i])
  if (at !== -1) assert.equal(a[at], b[at], name + ' at node ' + at)
}

// Reconstruct an analytic strip or circular footprint directly from the
// fixed teaching NC template. Coordinates below are in 1/13000 mm.
function operations(text, back) {
  const raw = text.split(/\r?\n/)
  const line = i => raw[i - 1]
  const x0 = back ? 40 : 0, y0 = back ? 30 : 0
  assert.equal(line(3), '(STOCK 80 X 60 X 20 - G54 TOP ' + (back ? 'CORNER - BACK)' : 'CENTER - FRONT)'))
  assert.equal(line(4), 'G21')
  assert.equal(line(8), 'T7 M6')
  assert.equal(line(9), 'G90 G54 G0 X' + x0 + '. Y' + (y0 - 36) + '. S5000 M3')
  assert.equal(line(30), 'T2 M6')
  assert.equal(line(31), 'G90 G54 G0 X' + (x0 - 6) + '. Y' + (y0 - 36) + '. S4000 M3')
  assert.equal(line(43), 'T4 M6')
  const out = []
  for (const firstLine of [12, 17, 22, 34]) {
    const rough = firstLine < 34
    const cut = line(firstLine).match(/^G1 Z-(\d+\.\d{0,3}) F180\.$/)
    assert.ok(cut, 'unexpected slot at L' + firstLine)
    assert.equal(line(firstLine + 1), 'G1 Y' + (y0 + 36) + '. F420.')
    if (rough && firstLine > 12) assert.equal(line(firstLine - 2), 'G0 Y' + (y0 - 36) + '.')
    if (!rough) {
      assert.equal(line(36), 'G1 X' + (x0 + 6) + '.')
      assert.equal(line(37), 'G1 Y' + (y0 - 36) + '.')
    }
    out.push({firstLine, lastLine: rough ? firstLine + 1 : 37, depth: +cut[1], tool: rough ? 7 : 2,
      operation: rough ? 'T7 轴向分层粗铣 · 第 ' + (out.length + 1) + ' 层' : 'T2 双侧精铣',
      contains: k => Math.abs(k % NX - 130) <= (rough ? 13 : 39)})
  }
  const ids = ['H47', 'H59', 'H71', 'H83']
  assert.equal(raw.filter(s => s.includes('G83')).length, ids.length)
  for (const [i, id] of ids.entries()) {
    const firstLine = 48 + i * 5
    assert.equal(line(firstLine - 2), '(' + id + ')')
    const xy = line(firstLine - 1).match(/^G0 X(-?\d+\.?\d{0,3}) Y(-?\d+\.?\d{0,3})$/)
    const z = line(firstLine).match(/^G99 G83 Z-(\d+\.?\d{0,3}) R2\. Q5\. F220\.$/)
    assert.ok(xy && z, 'unexpected hole at L' + firstLine)
    const x = +xy[1], y = +xy[2]
    const u = Math.round((40 - x0 + x) * 13000), v = Math.round((30 - y0 + y) * 13000)
    out.push({id, x, y, firstLine, lastLine:firstLine, depth:+z[1], tool:4, operation:'T4 钻孔 ' + id,
      contains: k => (4000 * (k % NX) - u) ** 2 + (4000 * Math.floor(k / NX) - v) ** 2 <= 55250 ** 2})
  }
  return out
}

function checkFile(doc, meta, back) {
  const {plan, review} = doc, f = plan.setup.fixture
  assert.equal(plan.model, 'M01-drill.dxf')
  assert.equal(plan.unit, 'mm')
  assert.deepEqual([f.face, f.datum, f.width, f.length, f.thick], [back?'back':'front', back?'corner':'center', 80, 60, 20])
  assert.deepEqual(plan.g54, {X:back?-40:0, Y:back?-30:0, Z:f.vise === 'raised' ? -300 : -320})
  assert.equal(plan.sourceMap.map(row => row.block).join('\n'), plan.text)
  assert.equal(digest(plan.text), plan.hash)
  assert.equal(meta.planHash, plan.hash)
  assert.equal(meta.name, review.name)
  assert.equal(meta.sha256, review.hash)
  assert.equal(digest(read(review.name)), review.hash)
  assert.equal(digest(review.text), review.hash)
  assert.equal(meta.consistent, review.consistent)
  assert.equal(review.consistent, plan.hash === review.hash)
  assert.equal(meta.issue, review.actual.issue)
  if (!back) {
    assert.equal(review.actual.issue, '')
    assert.equal(meta.offsetY, 0)
    for (const key of ['model', 'unit', 'revision', 'g54', 'binding']) assert.deepEqual(meta[key], plan[key])
    assert.deepEqual(meta.fixture, f)
    assert.deepEqual(meta.changes, review.changes)
    assert.deepEqual(meta.grid, review.actual.surface.grid)
  }
}

function sweep(text, cut, back, combined, prior) {
  const ops = operations(text, back)
  const s = cut.surface
  assert.deepEqual(s.grid, {axes:'XY', nx:NX, ny:NY, x0:back?0:-40, y0:back?0:-30, cell:4/13, width:80, length:60, radius:0})
  assert.equal(s.stages.length, ops.length)
  assert.equal(cut.holes.length, 4)
  if (back) {
    assert.equal(combined.thickness, 20)
    assert.deepEqual(combined.grid, s.grid)
    assert.equal(combined.stages.length, ops.length)
  }
  const current = new Int32Array(N), wall = new Int32Array(N)
  let first = null
  for (const [n, op] of ops.entries()) {
    const step = s.stages[n]
    for (const key of ['operation', 'firstLine', 'lastLine', 'tool']) assert.equal(step[key], op[key])
    const delta = decode(step.increment)
    // The teaching heightfield stores single precision before report rounding.
    const d = Math.round(Math.fround(Math.min(op.depth, 20)) * S)
    let moved = 0, total = 0
    for (let i = 0; i < N; i++) {
      const add = op.contains(i) ? Math.max(0, d - current[i]) : 0
      if (add !== delta[i]) assert.equal(delta[i], add, op.operation + ' increment at node ' + i)
      current[i] += add
      if (add) moved++
      total += current[i] * area[i]
    }
    assert.equal(step.changed, moved)
    assert.equal(step.volumeMm3, mm3(total))
    report.singleFaceStages++
    report.singleFacePoints += N
    if (!back) continue
    const expected = calc(prior, current, wall)
    if (expected.through && first === null) first = n
    const {operation, firstLine, lastLine} = op
    assert.deepEqual(combined.stages[n], {operation, firstLine, lastLine, ...expected})
    report.combinedStages++
    report.combinedPoints += N
  }
  const holes = ops.slice(4).map((op, i) => {
    const h = cut.holes[i]
    for (const key of ['id', 'x', 'y', 'tool']) assert.equal(h[key], op[key])
    assert.equal(h.line, op.firstLine)
    assert.equal(h.z, -op.depth)
    assert.equal(h.code, 'G83')
    if (back) return holeSummary(op, prior, current, wall)
  })
  if (!back) return current
  assert.equal(combined.first, first)
  assert.deepEqual(combined.holes, holes)
  return wall
}

function calc(front, back, wall) {
  let prior = 0, swept = 0, remaining = 0, opened = 0
  let shared = 0, touch = 0, through = 0, weakest = null, firstThrough = null
  for (let i = 0; i < N; i++) {
    const gap = T - front[i] - back[i]
    wall[i] = Math.max(0, gap)
    prior += front[i] * area[i]
    swept += back[i] * area[i]
    remaining += wall[i] * area[i]
    if (gap <= 0) {
      opened += area[i]
      through++
      firstThrough ??= i
    }
    if (front[i] && back[i]) {
      shared++
      if (gap === 0) touch++
      if (gap > 0 && (weakest === null || gap < wall[weakest])) weakest = i
    }
  }
  const removed = 80 * 60 * T * 169 - remaining
  const added = removed - prior, overlap = swept - added
  assert.ok(added >= 0 && overlap >= 0 && removed >= swept)
  return {through, touch, shared, minWall:weakest === null ? null : wall[weakest] / S, weakest, firstThrough,
    priorMm3:mm3(prior), addedMm3:mm3(added), overlapMm3:mm3(overlap), removedMm3:mm3(removed),
    remainingMm3:mm3(remaining), throughMm2:mm3(opened * S)}
}

function holeSummary(op, front, back, wall) {
  const {id, x, y, firstLine:line} = op
  const points = []
  let excess = 0
  for (let i = 0; i < N; i++) {
    if (!op.contains(i)) continue
    points.push(wall[i])
    excess = Math.max(excess, front[i] + back[i] - T)
  }
  const through = points.filter(v => v === 0).length
  const state = !points.length ? '超出板料' : !through ? '未贯通' : through < points.length ? '部分贯通' : '全部贯通'
  report.holeChecks++
  return {id, line, x, y, materialX:Math.round((x - 40) * S) / S, materialY:Math.round((30 - y) * S) / S,
    points:points.length, through, min:points.length ? Math.min(...points) / S : null,
    max:points.length ? Math.max(...points) / S : null, overlap:excess / S, state}
}

function verify(name, second) {
  const t = second.twoSides
  assert.equal(t.format, 'NC-Studio-CAM-Two-Sides')
  assert.equal(t.version, 1)
  assert.equal(name, t.second.name.replace(/\.nc$/i, '.txt'))
  const first = json(t.first.name.replace(/\.nc$/i, '.txt'))
  checkFile(first, t.first, false)
  checkFile(second, t.second, true)
  assert.equal(t.consistent, t.first.consistent && t.second.consistent)
  sweep(first.plan.text, first.plan.calculated, false)
  const actual = sweep(first.review.text, first.review.actual, false)
  // Map from front grid indices to material coordinates, then to back G54.
  const prior = new Int32Array(N)
  for (let k = 0; k < N; k++) {
    const x = (k % NX) * 4 - 40 * 13
    const y = Math.floor(k / NX) * 4 - 30 * 13
    prior[(30 * 13 - y) / 4 * NX + (x + 40 * 13) / 4] = actual[k]
  }
  sameMap(decode(t.prior), prior, name + ' mapped first surface')
  sweep(second.plan.text, second.plan.calculated, true, t.preview, prior)
  const wall = sweep(second.review.text, second.review.actual, true, t.actual, prior)
  sameMap(decode(t.wall), wall, name + ' final wall')
  report.pairs.push({name, first:t.first.name, firstSha256:t.first.sha256, second:t.second.name,
    secondSha256:t.second.sha256, consistent:t.consistent, firstThroughStage:t.actual.first,
    last:t.actual.stages.at(-1), holes:t.actual.holes})
}

for (const name of fs.readdirSync(dir).filter(f => f.endsWith('.txt')).sort()) {
  const doc = json(name)
  if (doc.twoSides) verify(name, doc)
}
assert.ok(report.pairs.length > 0, 'No paired NC report')
fs.writeFileSync(path.join(base,'transfer.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
