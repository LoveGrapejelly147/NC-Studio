type EdgeRef = { readonly idx: number; readonly line: number; readonly u: string; readonly v: string };

function toMicron(value: number, line: number): number {
  if (!Number.isFinite(value) || Math.abs(value) > 1e6) {
    throw new Error(`第${line}行存在无效或超限坐标`);
  }
  const micron = Math.round(value * 1000) + 0;
  if (Math.abs(value - micron / 1000) > 1e-8) {
    throw new Error(`第${line}行坐标未对齐0.001毫米网格`);
  }
  return micron;
}

export function loopGroups(
  edges: readonly { line: number; a: { x: number; y: number }; b: { x: number; y: number } }[],
): number[][] {
  if (edges.length < 2 || edges.length > 128) {
    const ref = edges[edges.length > 128 ? 128 : 0];
    const tag = ref !== undefined && Number.isSafeInteger(ref.line) && ref.line > 0 ? `第${ref.line}行附近` : "";
    throw new Error(`${tag}边数量必须在2至128之间`);
  }
  const seenLines = new Set<number>();
  const parsed: EdgeRef[] = [];
  const adj = new Map<string, EdgeRef[]>();
  for (const { line, a, b } of edges) {
    if (!Number.isSafeInteger(line) || line <= 0) {
      throw new Error(`第${parsed.length + 1}条边的行号必须为正安全整数`);
    }
    if (seenLines.has(line)) {
      throw new Error(`第${line}行存在重复行号`);
    }
    seenLines.add(line);
    const u = `${toMicron(a.x, line)},${toMicron(a.y, line)}`;
    const v = `${toMicron(b.x, line)},${toMicron(b.y, line)}`;
    if (u === v) {
      throw new Error(`第${line}行起点与终点重合`);
    }
    const pe: EdgeRef = { idx: parsed.length, line, u, v };
    parsed.push(pe);
    for (const key of [u, v]) {
      const list = adj.get(key) ?? [];
      list.push(pe);
      adj.set(key, list);
    }
  }
  for (const inc of adj.values()) {
    if (inc.length !== 2) {
      const ref = inc[2] ?? inc[0];
      const tag = ref !== undefined ? `第${ref.line}行` : "";
      throw new Error(inc.length < 2 ? `${tag}端点未闭合` : `${tag}端点存在分叉`);
    }
  }
  const visited = new Set<number>();
  const groups: number[][] = [];
  for (const start of parsed) {
    if (visited.has(start.idx)) {
      continue;
    }
    const comp: EdgeRef[] = [];
    const stack: EdgeRef[] = [start];
    visited.add(start.idx);
    for (let cur = stack.pop(); cur !== undefined; cur = stack.pop()) {
      comp.push(cur);
      for (const key of [cur.u, cur.v]) {
        for (const next of adj.get(key) ?? []) {
          if (!visited.has(next.idx)) {
            visited.add(next.idx);
            stack.push(next);
          }
        }
      }
    }
    if (comp.length < 2 || comp.length > 32) {
      throw new Error(`第${start.line}行所在回路边数必须在2至32之间`);
    }
    if (groups.length >= 8) {
      throw new Error(`第${start.line}行导致连通回路数量超过8个`);
    }
    groups.push(comp.sort((p, q) => p.idx - q.idx).map((e) => e.line));
  }
  return groups;
}
