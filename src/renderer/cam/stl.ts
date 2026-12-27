import {checkLine,parseAsciiFloat} from './numbers'
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_FACETS = 20000;
const MAX_COORD = 1e6;
const HEADER_BYTES = 84;
const FACET_BYTES = 50;
const EDGE_STRIDE = 65536;
const FACET_STRIDE = 4294967296;

export class MeshBuilder {
  out: Float32Array;
  count = 0;
  private readonly verts = new Map<string, number>();
  private readonly facets = new Set<number>();
  private readonly edges = new Map<number, number>();
  private openEdges = 0;
  private hasOrigin = false;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private vol6 = 0;

  constructor(initialFacets: number) {
    this.out = new Float32Array(initialFacets * 9);
  }

  private intern(x: number, y: number, z: number): number {
    const key = `${String(x)},${String(y)},${String(z)}`;
    const id = this.verts.get(key);
    if (id !== undefined) return id;
    const next = this.verts.size;
    this.verts.set(key, next);
    return next;
  }

  private edge(tri: number, u: number, v: number): void {
    const forward = u < v;
    const key = (forward ? u : v) * EDGE_STRIDE + (forward ? v : u);
    const prev = this.edges.get(key);
    if (prev === undefined) {
      this.edges.set(key, forward ? tri : -tri);
      this.openEdges += 1;
    } else if (prev === 0) {
      throw new Error(`第 ${String(tri)} 个面片存在非流形重边`);
    } else if ((prev > 0) === forward) {
      throw new Error(`第 ${String(tri)} 个面片存在边方向冲突`);
    } else {
      this.edges.set(key, 0);
      this.openEdges -= 1;
    }
  }

  append(values: ArrayLike<number>): void {
    if (!values.length || values.length % 9) throw Error('三角面数据长度无效。')
    const coord = (i:number) => Math.fround(values[i] ?? NaN)
    for (let i=0; i<values.length; i+=9) {
      this.addFacet(this.count+1,coord(i),coord(i+1),coord(i+2),coord(i+3),coord(i+4),coord(i+5),coord(i+6),coord(i+7),coord(i+8))
    }
  }

  addFacet(
    tri: number,
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
  ): void {
    if (this.count >= MAX_FACETS) throw new Error(`第 ${String(tri)} 个面片超出 20000 上限`);
    const id0 = this.intern(x0, y0, z0);
    const id1 = this.intern(x1, y1, z1);
    const id2 = this.intern(x2, y2, z2);
    const abx = x1 - x0, aby = y1 - y0, abz = z1 - z0;
    const acx = x2 - x0, acy = y2 - y0, acz = z2 - z0;
    const cxp = aby * acz - abz * acy;
    const cyp = abz * acx - abx * acz;
    const czp = abx * acy - aby * acx;
    const crossSq = cxp * cxp + cyp * cyp + czp * czp;
    if (id0 === id1 || id1 === id2 || id2 === id0 || !Number.isFinite(crossSq) || crossSq <= 0) {
      throw new Error(`第 ${String(tri)} 个面片在 Float32 舍入后退化`);
    }
    let a = id0, b = id1, c = id2;
    if (a > b) [a, b] = [b, a];
    if (b > c) [b, c] = [c, b];
    if (a > b) [a, b] = [b, a];
    const fKey = a * FACET_STRIDE + b * EDGE_STRIDE + c;
    if (this.facets.has(fKey)) throw new Error(`第 ${String(tri)} 个面片重复定义`);
    this.facets.add(fKey);
    this.edge(tri, id0, id1);
    this.edge(tri, id1, id2);
    this.edge(tri, id2, id0);
    if (!this.hasOrigin) {
      this.ox = x0; this.oy = y0; this.oz = z0;
      this.hasOrigin = true;
    }
    const ax = x0 - this.ox, ay = y0 - this.oy, az = z0 - this.oz;
    const bx = x1 - this.ox, by = y1 - this.oy, bz = z1 - this.oz;
    const cx = x2 - this.ox, cy = y2 - this.oy, cz = z2 - this.oz;
    this.vol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    const off = this.count * 9;
    if (off + 9 > this.out.length) {
      const next = new Float32Array(Math.min(MAX_FACETS, Math.max(this.count * 2, 64)) * 9);
      next.set(this.out);
      this.out = next;
    }
    this.out[off] = x0; this.out[off + 1] = y0; this.out[off + 2] = z0;
    this.out[off + 3] = x1; this.out[off + 4] = y1; this.out[off + 5] = z1;
    this.out[off + 6] = x2; this.out[off + 7] = y2; this.out[off + 8] = z2;
    this.count += 1;
  }

  finish(): Float32Array {
    if (this.count === 0) throw new Error("STL 不包含任何有效面片");
    if (this.openEdges > 0) {
      let openTri = 1;
      for (const v of this.edges.values()) {
        if (v !== 0) { openTri = Math.abs(v); break; }
      }
      throw new Error(`第 ${String(openTri)} 个面片存在未封闭边`);
    }
    if (!Number.isFinite(this.vol6) || this.vol6 <= 0) throw new Error("网格法向朝内或体积非正");
    const len = this.count * 9;
    return this.out.length === len ? this.out : this.out.slice(0, len);
  }
}

function readBinCoord(view: DataView, off: number, tri: number): number {
  const v = view.getFloat32(off, true);
  if (!Number.isFinite(v) || Math.abs(v) > MAX_COORD) {
    throw new Error(`第 ${String(tri)} 个面片顶点坐标无效或超出范围`);
  }
  return v === 0 ? 0 : v;
}

function parseBinaryStl(view: DataView, byteLength: number): Float32Array {
  if (byteLength < HEADER_BYTES) throw new Error("二进制 STL 文件头不足 84 字节");
  const facetCount = view.getUint32(80, true);
  if (HEADER_BYTES + facetCount * FACET_BYTES !== byteLength) {
    throw new Error("二进制 STL 文件长度与面片数不匹配");
  }
  if (facetCount === 0 || facetCount > MAX_FACETS) {
    throw new Error("二进制 STL 面片数量需在 1 到 20000 之间");
  }
  const mesh = new MeshBuilder(facetCount);
  for (let i = 0; i < facetCount; i += 1) {
    const base = HEADER_BYTES + i * FACET_BYTES;
    const tri = i + 1;
    if (
      !Number.isFinite(view.getFloat32(base, true)) ||
      !Number.isFinite(view.getFloat32(base + 4, true)) ||
      !Number.isFinite(view.getFloat32(base + 8, true))
    ) {
      throw new Error(`第 ${String(tri)} 个面片法线数值无效`);
    }
    mesh.addFacet(
      tri,
      readBinCoord(view, base + 12, tri), readBinCoord(view, base + 16, tri), readBinCoord(view, base + 20, tri),
      readBinCoord(view, base + 24, tri), readBinCoord(view, base + 28, tri), readBinCoord(view, base + 32, tri),
      readBinCoord(view, base + 36, tri), readBinCoord(view, base + 40, tri), readBinCoord(view, base + 44, tri),
    );
  }
  return mesh.finish();
}

function readAscii(view: DataView, start: number, end: number): string {
  let out = "";
  for (let i = start; i < end; i += 1) out += String.fromCharCode(view.getUint8(i));
  return out;
}

function parseAsciiStl(view: DataView, byteLength: number): Float32Array {
  const mesh = new MeshBuilder(64);
  let state: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 = 0;
  let pos = 0, lineNo = 0;
  let x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0, x2 = 0, y2 = 0, z2 = 0;
  while (pos < byteLength) {
    lineNo += 1;
    const lineStart = pos;
    while (pos < byteLength && view.getUint8(pos) !== 10 && view.getUint8(pos) !== 13) pos += 1;
    const lineEnd = pos;
    checkLine(lineEnd - lineStart, lineNo);
    if (pos < byteLength) {
      const eol = view.getUint8(pos);
      pos += 1;
      if (eol === 13 && pos < byteLength && view.getUint8(pos) === 10) pos += 1;
    }
    let cur = lineStart, count = 0;
    let t0 = "", t1 = "", t2 = "", t3 = "", t4 = "";
    while (cur < lineEnd) {
      while (cur < lineEnd && (view.getUint8(cur) === 32 || view.getUint8(cur) === 9)) cur += 1;
      if (cur >= lineEnd) break;
      const tokStart = cur;
      while (cur < lineEnd && view.getUint8(cur) !== 32 && view.getUint8(cur) !== 9) cur += 1;
      if (count >= 5) throw new Error(`第 ${String(lineNo)} 行包含多余字段`);
      const tok = readAscii(view, tokStart, cur);
      if (count === 0) {
        t0 = tok; count = 1;
        if (t0 === "solid" || t0 === "endsolid") break;
      } else if (count === 1) { t1 = tok; count = 2; }
      else if (count === 2) { t2 = tok; count = 3; }
      else if (count === 3) { t3 = tok; count = 4; }
      else { t4 = tok; count = 5; }
    }
    if (count === 0) continue;
    if (state === 0) {
      if (t0 !== "solid") throw new Error(`第 ${String(lineNo)} 行缺少 solid 头部`);
      state = 1;
    } else if (state === 1) {
      if (t0 === "endsolid") {
        state = 8;
      } else if (count === 5 && t0 === "facet" && t1 === "normal") {
        parseAsciiFloat(t2, false, lineNo);
        parseAsciiFloat(t3, false, lineNo);
        parseAsciiFloat(t4, false, lineNo);
        state = 2;
      } else {
        throw new Error(`第 ${String(lineNo)} 行期望 facet normal 或 endsolid`);
      }
    } else if (state === 2) {
      if (count !== 2 || t0 !== "outer" || t1 !== "loop") throw new Error(`第 ${String(lineNo)} 行期望 outer loop`);
      state = 3;
    } else if (state === 3 || state === 4 || state === 5) {
      if (count !== 4 || t0 !== "vertex") throw new Error(`第 ${String(lineNo)} 行期望 vertex`);
      const vx = parseAsciiFloat(t1, true, lineNo);
      const vy = parseAsciiFloat(t2, true, lineNo);
      const vz = parseAsciiFloat(t3, true, lineNo);
      if (state === 3) { x0 = vx; y0 = vy; z0 = vz; state = 4; }
      else if (state === 4) { x1 = vx; y1 = vy; z1 = vz; state = 5; }
      else { x2 = vx; y2 = vy; z2 = vz; state = 6; }
    } else if (state === 6) {
      if (count !== 1 || t0 !== "endloop") throw new Error(`第 ${String(lineNo)} 行期望 endloop`);
      state = 7;
    } else if (state === 7) {
      if (count !== 1 || t0 !== "endfacet") throw new Error(`第 ${String(lineNo)} 行期望 endfacet`);
      mesh.addFacet(mesh.count + 1, x0, y0, z0, x1, y1, z1, x2, y2, z2);
      state = 1;
    } else {
      throw new Error(`第 ${String(lineNo)} 行在 endsolid 后存在多余内容`);
    }
  }
  if (state === 0) throw new Error("ASCII STL 缺少 solid 头部");
  if (state !== 8) throw new Error(`ASCII STL 在第 ${String(lineNo)} 行附近意外结束`);
  return mesh.finish();
}

function isPureAscii(view: DataView, byteLength: number): boolean {
  for (let i = 0; i < byteLength; i += 1) {
    const b = view.getUint8(i);
    if (b !== 9 && b !== 10 && b !== 13 && (b < 32 || b > 126)) return false;
  }
  return true;
}

export function parseStl(data: ArrayBuffer): Float32Array {
  const byteLength = data.byteLength;
  if (byteLength === 0 || byteLength > MAX_BYTES) {
    throw new Error("STL 文件为空或超过 4 MiB 上限");
  }
  const view = new DataView(data);
  const isExactBinary =
    byteLength >= HEADER_BYTES &&
    HEADER_BYTES + view.getUint32(80, true) * FACET_BYTES === byteLength;
  return isExactBinary || !isPureAscii(view, byteLength)
    ? parseBinaryStl(view, byteLength)
    : parseAsciiStl(view, byteLength);
}
