export type Hole = { id: string; line: number; x: number; y: number; diameter: number; depth: number | null };

const TOOL_DIA = 8.5;
const TOOL_RAD = 4.25;
const MIN_STOCK = 1;
const MAX_HOLES = 32;
const PREC_TOL = 1e-8;
const GEO_EPS = 1e-9;

function isExactMm(v: number): boolean {
  if (!Number.isFinite(v)) { return false; }
  const m = Math.round(v * 1000);
  return Number.isSafeInteger(m) && Math.abs(v - m / 1000) <= PREC_TOL;
}

function round3(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
}

function fmt(v: number): string {
  return round3(v).toFixed(3).replace(/0+$/, "");
}

export function drillOps(
  holes: readonly Hole[],
  plate: { cx: number; cy: number; width: number; length: number; thick: number; slotWidth: number; clearance: number },
  tool: { diameter: number; flute: number },
): { id: string; line: number; blocks: string[] }[] {
  const { cx, cy, width, length, thick, slotWidth, clearance } = plate;
  const dimsOk =
    Number.isFinite(cx) && Number.isFinite(cy) &&
    Number.isFinite(width) && width > 0 &&
    Number.isFinite(length) && length > 0 &&
    Number.isFinite(thick) && thick > 0;
  if (!dimsOk) { throw new Error("板材尺寸无效"); }
  if (!Number.isFinite(slotWidth) || slotWidth < 0 || slotWidth >= width) { throw new Error("板材槽宽无效"); }
  if (!isExactMm(clearance) || clearance < 15 || clearance > 50) {
    throw new Error("安全高度须在15至50毫米且精确到0.001");
  }
  if (!isExactMm(tool.diameter) || Math.round(tool.diameter * 1000) !== 8500) {
    throw new Error("仅支持直径8.5毫米的T4刀具");
  }
  if (!Number.isFinite(tool.flute) || tool.flute <= 0) { throw new Error("刀具刃长无效"); }
  if (holes.length === 0) { return []; }
  if (holes.length > MAX_HOLES) { throw new Error("钻孔数量超过32个上限"); }

  const zClear = fmt(clearance);
  const maxDx = width / 2 - TOOL_RAD - MIN_STOCK + GEO_EPS;
  const maxDy = length / 2 - TOOL_RAD - MIN_STOCK + GEO_EPS;
  const minSlotDx = slotWidth / 2 + TOOL_RAD + MIN_STOCK - GEO_EPS;
  const minPairDist = TOOL_DIA + MIN_STOCK - GEO_EPS;
  const seen = new Set<string>();
  const placed: { id: string; x: number; y: number }[] = [];
  const ops: { id: string; line: number; blocks: string[] }[] = [];

  for (const h of holes) {
    if (!Number.isSafeInteger(h.line) || h.line <= 0 || h.id !== "H" + String(h.line)) {
      throw new Error("孔 " + h.id + " 编号或行号无效");
    }
    if (seen.has(h.id)) { throw new Error("孔 " + h.id + " 编号重复"); }
    seen.add(h.id);
    if (!isExactMm(h.x) || !isExactMm(h.y)) { throw new Error("孔 " + h.id + " 坐标无效或精度不足"); }
    if (!isExactMm(h.diameter) || Math.round(h.diameter * 1000) !== 8500) {
      throw new Error("孔 " + h.id + " 孔径与T4刀具8.5毫米不匹配");
    }
    if (h.depth === null) { throw new Error("孔 " + h.id + " 缺少钻孔深度"); }
    if (!isExactMm(h.depth) || h.depth <= 0) { throw new Error("孔 " + h.id + " 深度无效或精度不足"); }
    const depth = round3(h.depth);
    if (depth < 0.001) { throw new Error("孔 " + h.id + " 深度不得小于0.001毫米"); }
    if (depth > tool.flute + GEO_EPS) { throw new Error("孔 " + h.id + " 深度超过刀具刃长"); }
    if (depth > thick - MIN_STOCK + GEO_EPS) { throw new Error("孔 " + h.id + " 深度超过板厚余量"); }

    const hx = round3(h.x);
    const hy = round3(h.y);
    if (Math.abs(hx - cx) > maxDx || Math.abs(hy - cy) > maxDy) {
      throw new Error("孔 " + h.id + " 距板边余量不足1毫米");
    }
    if (slotWidth > 0 && Math.abs(hx - cx) < minSlotDx) {
      throw new Error("孔 " + h.id + " 距槽边余量不足1毫米");
    }
    for (const p of placed) {
      if (Math.hypot(hx - p.x, hy - p.y) < minPairDist) {
        throw new Error("孔 " + h.id + " 与孔 " + p.id + " 间距余量不足1毫米");
      }
    }
    placed.push({ id: h.id, x: hx, y: hy });
    ops.push({
      id: h.id,
      line: h.line,
      blocks: [
        "G0 X" + fmt(hx) + " Y" + fmt(hy),
        "G99 G83 Z" + fmt(-depth) + " R2. Q5. F220.",
        "G80",
        "G0 Z" + zClear,
      ],
    });
  }
  return ops;
}
