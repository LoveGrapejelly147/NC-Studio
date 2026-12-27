type Vec3 = readonly [number, number, number];
interface Vec2 { readonly x: number; readonly y: number; }

const MAX_VERTICES = 128;
const MAX_COORD = 1e6;
const SIN_TOL_SQ = 1e-14;

function at<T extends Vec3 | Vec2 | number>(arr: readonly T[], idx: number, tag: string): T {
  const item = arr[idx];
  if (item === undefined) {
    throw new Error(`${tag}索引越界`);
  }
  return item;
}

function cross2(a: Vec2, b: Vec2, c: Vec2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function distSq2(a: Vec2, b: Vec2): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

function onSegment(a: Vec2, b: Vec2, p: Vec2, lenAB: number, eps: number): boolean {
  const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
  const pad = eps * lenAB;
  return dot >= -pad && dot <= lenAB * lenAB + pad;
}

function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2, eps: number): boolean {
  if (
    Math.max(a.x, b.x) + eps < Math.min(c.x, d.x) || Math.max(c.x, d.x) + eps < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) + eps < Math.min(c.y, d.y) || Math.max(c.y, d.y) + eps < Math.min(a.y, b.y)
  ) {
    return false;
  }
  const lenAB = Math.hypot(b.x - a.x, b.y - a.y);
  const lenCD = Math.hypot(d.x - c.x, d.y - c.y);
  const tolAB = eps * lenAB;
  const tolCD = eps * lenCD;
  const o1 = cross2(a, b, c);
  const o2 = cross2(a, b, d);
  const o3 = cross2(c, d, a);
  const o4 = cross2(c, d, b);
  if (
    ((o1 > tolAB && o2 < -tolAB) || (o1 < -tolAB && o2 > tolAB)) &&
    ((o3 > tolCD && o4 < -tolCD) || (o3 < -tolCD && o4 > tolCD))
  ) {
    return true;
  }
  return (
    (Math.abs(o1) <= tolAB && onSegment(a, b, c, lenAB, eps)) ||
    (Math.abs(o2) <= tolAB && onSegment(a, b, d, lenAB, eps)) ||
    (Math.abs(o3) <= tolCD && onSegment(c, d, a, lenCD, eps)) ||
    (Math.abs(o4) <= tolCD && onSegment(c, d, b, lenCD, eps))
  );
}

function pointInTri(p: Vec2, a: Vec2, b: Vec2, c: Vec2, eps: number): boolean {
  return (
    cross2(a, b, p) >= -eps * Math.hypot(b.x - a.x, b.y - a.y) &&
    cross2(b, c, p) >= -eps * Math.hypot(c.x - b.x, c.y - b.y) &&
    cross2(c, a, p) >= -eps * Math.hypot(a.x - c.x, a.y - c.y)
  );
}

function findBestEar(ring: readonly number[], pts: readonly Vec2[], areaEps: number, triEps: number, tag: string): number {
  const m = ring.length;
  let bestPos = -1;
  let bestQuality = -1;
  for (let i = 0; i < m; i += 1) {
    const prev = (i + m - 1) % m;
    const next = (i + 1) % m;
    const a = at(pts, at(ring, prev, tag), tag);
    const b = at(pts, at(ring, i, tag), tag);
    const c = at(pts, at(ring, next, tag), tag);
    const area2 = cross2(a, b, c);
    if (area2 <= areaEps) {
      continue;
    }
    let blocked = false;
    for (let j = 0; j < m; j += 1) {
      if (j !== prev && j !== i && j !== next && pointInTri(at(pts, at(ring, j, tag), tag), a, b, c, triEps)) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      const quality = area2 / (distSq2(a, b) + distSq2(b, c) + distSq2(c, a));
      if (quality > bestQuality) {
        bestQuality = quality;
        bestPos = i;
      }
    }
  }
  return bestPos;
}

function pushTri(out: number[], verts: readonly Vec3[], i0: number, i1: number, i2: number, tag: string): void {
  const a = at(verts, i0, tag);
  const b = at(verts, i1, tag);
  const c = at(verts, i2, tag);
  out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

export function triangulate(vertices: readonly (readonly [number, number, number])[], faceId: number): number[] {
  const tag = `面#${String(faceId)}`;
  const n = vertices.length;
  if (n < 3 || n > MAX_VERTICES) {
    throw new Error(`${tag}顶点数量须在3到128之间`);
  }
  const origin = at(vertices, 0, tag);
  const rel: Vec3[] = [];
  let maxCoord = 1;
  let maxExtent = 0;
  for (const [x, y, z] of vertices) {
    if (
      !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) ||
      Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD || Math.abs(z) > MAX_COORD
    ) {
      throw new Error(`${tag}存在非法或超界坐标`);
    }
    maxCoord = Math.max(maxCoord, Math.abs(x), Math.abs(y), Math.abs(z));
    const dx = x - origin[0];
    const dy = y - origin[1];
    const dz = z - origin[2];
    rel.push([dx, dy, dz]);
    maxExtent = Math.max(maxExtent, Math.hypot(dx, dy, dz));
  }
  const dupEps = Math.max(1e-9, maxExtent * 1e-9);
  const dupEpsSq = dupEps * dupEps;
  for (let i = 0; i < n; i += 1) {
    const a = at(rel, i, tag);
    for (let j = i + 1; j < n; j += 1) {
      const b = at(rel, j, tag);
      if ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 <= dupEpsSq) {
        throw new Error(`${tag}存在重复顶点`);
      }
    }
  }
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < n; i += 1) {
    const a = at(rel, i, tag);
    const b = at(rel, (i + 1) % n, tag);
    nx += a[1] * b[2] - a[2] * b[1];
    ny += a[2] * b[0] - a[0] * b[2];
    nz += a[0] * b[1] - a[1] * b[0];
  }
  const normalLen = Math.hypot(nx, ny, nz);
  if (normalLen <= Math.max(1e-12, maxExtent * maxExtent * 1e-10)) {
    throw new Error(`${tag}多边形退化或面积为零`);
  }
  const ux = nx / normalLen;
  const uy = ny / normalLen;
  const uz = nz / normalLen;
  let minD = 0;
  let maxD = 0;
  for (const [x, y, z] of rel) {
    const d = x * ux + y * uy + z * uz;
    minD = Math.min(minD, d);
    maxD = Math.max(maxD, d);
  }
  if (maxD - minD > Math.max(1e-9, maxExtent * 1e-6, maxCoord * 1e-12)) {
    throw new Error(`${tag}顶点不共面`);
  }
  const ax = Math.abs(ux);
  const ay = Math.abs(uy);
  const az = Math.abs(uz);
  const pts: Vec2[] = rel.map(([x, y, z]): Vec2 => {
    if (az >= ax && az >= ay) { return uz >= 0 ? { x, y } : { x: y, y: x }; }
    if (ax >= ay) { return ux >= 0 ? { x: y, y: z } : { x: z, y }; }
    return uy >= 0 ? { x: z, y: x } : { x, y: z };
  });
  const ring: number[] = [];
  for (let i = 0; i < n; i += 1) {
    ring.push(i);
    const prev = at(pts, (i + n - 1) % n, tag);
    const curr = at(pts, i, tag);
    const next = at(pts, (i + 1) % n, tag);
    const cross = cross2(prev, curr, next);
    if (cross * cross <= SIN_TOL_SQ * distSq2(prev, curr) * distSq2(curr, next)) {
      throw new Error(`${tag}存在共线边`);
    }
  }
  for (let i = 0; i < n; i += 1) {
    const a = at(pts, i, tag);
    const b = at(pts, (i + 1) % n, tag);
    for (let j = i + 2; j < n; j += 1) {
      if (!(i === 0 && j === n - 1) && segmentsIntersect(a, b, at(pts, j, tag), at(pts, (j + 1) % n, tag), dupEps)) {
        throw new Error(`${tag}多边形存在自交`);
      }
    }
  }
  const out: number[] = [];
  const earAreaEps = Math.max(1e-12, maxExtent * maxExtent * 1e-12);
  const triEps = Math.max(1e-10, maxExtent * 1e-10);
  for (let clip = 0; clip < n - 3; clip += 1) {
    const m = ring.length;
    const earPos = findBestEar(ring, pts, earAreaEps, triEps, tag);
    const pos = earPos >= 0 ? earPos : findBestEar(ring, pts, 0, 0, tag);
    if (pos < 0) {
      throw new Error(`${tag}三角剖分失败`);
    }
    pushTri(out, vertices, at(ring, (pos + m - 1) % m, tag), at(ring, pos, tag), at(ring, (pos + 1) % m, tag), tag);
    ring.splice(pos, 1);
  }
  const i0 = at(ring, 0, tag);
  const i1 = at(ring, 1, tag);
  const i2 = at(ring, 2, tag);
  if (cross2(at(pts, i0, tag), at(pts, i1, tag), at(pts, i2, tag)) <= 0) {
    throw new Error(`${tag}三角剖分失败`);
  }
  pushTri(out, vertices, i0, i1, i2, tag);
  return out;
}
