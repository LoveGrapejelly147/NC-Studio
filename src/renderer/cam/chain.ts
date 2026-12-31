export type Point = { x: number; y: number };
export type Edge = { line: number; a: Point; b: Point; center?: Point; cw?: boolean };

type NormEdge =
  | { line: number; a: Point; b: Point; ka: string; kb: string; arc: false }
  | { line: number; a: Point; b: Point; ka: string; kb: string; arc: true; center: Point; cw: boolean };

type Slot = { first: number; second?: number };

function toMicron(v: number): number {
  if (!Number.isFinite(v) || Math.abs(v) > 1e6) { throw new Error("坐标须为有限数且绝对值不超过1000000"); }
  const m = Math.round(v * 1000);
  const q = m === 0 ? 0 : m;
  if (Math.abs(v - q / 1000) > 1e-8) { throw new Error("坐标须精确到三位小数"); }
  return q;
}

function toEdge(e: NormEdge, rev: boolean): Edge {
  const a = rev ? e.b : e.a;
  const b = rev ? e.a : e.b;
  return e.arc ? { line: e.line, a, b, center: e.center, cw: rev ? !e.cw : e.cw } : { line: e.line, a, b };
}

export function orderedLoop(input: readonly Edge[]): Edge[] {
  const n = input.length;
  if (n < 2 || n > 32) { throw new Error("图元数量须在2到32之间"); }
  const seenLines = new Set<number>();
  const seenSegs = new Set<string>();
  const edges = new Map<number, NormEdge>();
  const adj = new Map<string, Slot>();
  const addInc = (key: string, idx: number): void => {
    const slot = adj.get(key);
    if (slot === undefined) { adj.set(key, { first: idx }); }
    else if (slot.second === undefined) { slot.second = idx; }
    else { throw new Error("轮廓存在分支无法成单环"); }
  };
  for (const e of input) {
    if (!Number.isSafeInteger(e.line) || e.line <= 0 || seenLines.has(e.line)) {
      throw new Error("行号须为唯一正安全整数");
    }
    seenLines.add(e.line);
    const ax = toMicron(e.a.x);
    const ay = toMicron(e.a.y);
    const bx = toMicron(e.b.x);
    const by = toMicron(e.b.y);
    if (ax === bx && ay === by) { throw new Error("图元起点与终点重合"); }
    if (Math.hypot(bx - ax, by - ay) < 10) { throw new Error("图元弦长小于0.01"); }
    const ka = `${ax},${ay}`;
    const kb = `${bx},${by}`;
    const a: Point = { x: ax / 1000, y: ay / 1000 };
    const b: Point = { x: bx / 1000, y: by / 1000 };
    const idx = edges.size;
    if (e.center !== undefined) {
      if (typeof e.cw !== "boolean") { throw new Error("圆弧缺少布尔方向标志"); }
      const cx = toMicron(e.center.x);
      const cy = toMicron(e.center.y);
      const ra = Math.hypot(ax - cx, ay - cy);
      const rb = Math.hypot(bx - cx, by - cy);
      if (Math.abs(ra - rb) > 1e-4) { throw new Error("圆弧起终点半径不一致"); }
      if (ra < 100 || rb < 100) { throw new Error("圆弧半径小于0.1"); }
      edges.set(idx, { line: e.line, a, b, ka, kb, arc: true, center: { x: cx / 1000, y: cy / 1000 }, cw: e.cw });
    } else {
      if (e.cw !== undefined) { throw new Error("直线图元不应包含圆弧方向"); }
      const segKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (seenSegs.has(segKey)) { throw new Error("存在重复无向直线段"); }
      seenSegs.add(segKey);
      edges.set(idx, { line: e.line, a, b, ka, kb, arc: false });
    }
    addInc(ka, idx);
    addInc(kb, idx);
  }
  for (const slot of adj.values()) {
    if (slot.second === undefined) { throw new Error("轮廓存在断口未闭合"); }
  }
  const first = edges.get(0);
  if (first === undefined) { throw new Error("轮廓连接异常未闭合"); }
  const out: Edge[] = [toEdge(first, false)];
  const visited = new Set<number>([0]);
  let curKey = first.kb;
  let curIdx = 0;
  for (let step = 1; step < n; step += 1) {
    const slot = adj.get(curKey);
    if (slot === undefined || slot.second === undefined) { throw new Error("轮廓连接异常未闭合"); }
    const nextIdx = slot.first === curIdx ? slot.second : slot.first;
    if (visited.has(nextIdx)) { throw new Error("存在多个独立闭环"); }
    const next = edges.get(nextIdx);
    if (next === undefined) { throw new Error("轮廓连接异常未闭合"); }
    visited.add(nextIdx);
    const rev = next.kb === curKey;
    if (!rev && next.ka !== curKey) { throw new Error("轮廓连接异常未闭合"); }
    out.push(toEdge(next, rev));
    curKey = rev ? next.ka : next.kb;
    curIdx = nextIdx;
  }
  if (curKey !== first.ka) { throw new Error("轮廓存在断口未闭合"); }
  return out;
}
