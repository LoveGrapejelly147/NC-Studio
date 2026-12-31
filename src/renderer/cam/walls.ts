const SCALE = 1e6;
const GRID_TOL = 1e-9;
const GRID_ERR = "切深或板厚须对齐 0.000001 mm 存储网格";

interface WallMapResult {
  prior: Float64Array; wall: Float64Array; added: Float64Array; overlap: Float64Array;
  through: number; touch: number; shared: number;
  minWall: number | null; weakest: number | null; firstThrough: number | null;
}

function toGrid(v: number): number {
  const q = Math.round(v * SCALE) + 0;
  if (Math.abs(v - q / SCALE) > GRID_TOL) { throw new RangeError(GRID_ERR); }
  return q;
}

function parseDepth(v: number | undefined, thick: number): number {
  if (v === undefined || !Number.isFinite(v)) { throw new RangeError("切深须为有限数值"); }
  if (v < 0 || v > thick) { throw new RangeError("切深超出 0 至板厚范围"); }
  return toGrid(v);
}

export function wallMap(
  nx: number, ny: number, thick: number,
  first: Float64Array, second: Float64Array,
): WallMapResult {
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 2 || ny < 2) {
    throw new RangeError("网格尺寸须为不小于 2 的整数");
  }
  const total = nx * ny;
  if (total > 100000) { throw new RangeError("网格节点总数不能超过 100000"); }
  if (first.length !== total || second.length !== total) {
    throw new RangeError("数组长度与网格尺寸不一致");
  }
  if (!Number.isFinite(thick) || thick < 12 || thick > 40) {
    throw new RangeError("板厚须为 12 至 40 mm 的有限数值");
  }
  const thickNm = toGrid(thick);
  const prior = new Float64Array(total);
  const wall = new Float64Array(total);
  const added = new Float64Array(total);
  const overlap = new Float64Array(total);
  let through = 0;
  let touch = 0;
  let shared = 0;
  let minWallNm: number | null = null;
  let weakest: number | null = null;
  let firstThrough: number | null = null;
  for (let j = 0; j < ny; j += 1) {
    const dstRow = j * nx;
    const srcRow = (ny - 1 - j) * nx;
    for (let i = 0; i < nx; i += 1) {
      const idx = dstRow + i;
      const a = parseDepth(first[srcRow + i], thick);
      const b = parseDepth(second[idx], thick);
      const sum = a + b;
      const w = sum < thickNm ? thickNm - sum : 0;
      prior[idx] = a / SCALE;
      wall[idx] = w / SCALE;
      added[idx] = (b < thickNm - a ? b : thickNm - a) / SCALE;
      overlap[idx] = (sum > thickNm ? sum - thickNm : 0) / SCALE;
      if (w === 0) {
        through += 1;
        if (firstThrough === null) { firstThrough = idx; }
      }
      if (a > 0 && b > 0) {
        shared += 1;
        if (sum === thickNm) {
          touch += 1;
        } else if (w > 0 && (minWallNm === null || w < minWallNm)) {
          minWallNm = w;
          weakest = idx;
        }
      }
    }
  }
  const minWall = minWallNm === null ? null : minWallNm / SCALE;
  return { prior, wall, added, overlap, through, touch, shared, minWall, weakest, firstThrough };
}
