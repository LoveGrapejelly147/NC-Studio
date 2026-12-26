export interface Sample {
  line: number;
  kind: string;
  state: { tool: number; offset: number; workOffset: string };
  position: { X: number; Y: number; Z: number };
  iteration?: number;
  callPath?: readonly number[];
}

const EPS = 1e-6;

function fmt(v: number): string {
  if (!Number.isFinite(v)) { return String(v); }
  const r = Number(v.toFixed(6));
  return String(r === 0 ? 0 : r);
}

function sameMove(a: Sample, b: Sample): boolean {
  const sa = a.callPath ?? [];
  const sb = b.callPath ?? [];
  return (
    a.kind === b.kind && a.line === b.line && a.iteration === b.iteration &&
    a.state.tool === b.state.tool && a.state.offset === b.state.offset && a.state.workOffset === b.state.workOffset &&
    sa.length === sb.length && sa.every((v, idx) => v === sb[idx]) &&
    Math.abs(a.position.X - b.position.X) <= EPS && Math.abs(a.position.Y - b.position.Y) <= EPS &&
    Math.abs(a.position.Z - b.position.Z) <= EPS
  );
}

function label(s: Sample | undefined): string {
  if (s === undefined) { return "无动作"; }
  const { X, Y, Z } = s.position;
  const base = `第${String(s.line + 1)}行 ${s.kind} X${fmt(X)} Y${fmt(Y)} Z${fmt(Z)} T${String(s.state.tool)} 刀补${String(s.state.offset)} 坐标系${s.state.workOffset}`;
  const iter = s.iteration !== undefined ? ` 迭代${String(s.iteration)}` : "";
  const stack = s.callPath !== undefined && s.callPath.length > 0 ? ` 调用栈${s.callPath.map(n=>n+1).join("/")}` : "";
  return `${base}${iter}${stack}`;
}

export function motionDiff(
  a: readonly Sample[],
  b: readonly Sample[],
): { sequence: number; line: number; left: string; right: string } | null {
  const count = Math.max(a.length, b.length);
  for (let i = 0; i < count; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left !== undefined && right !== undefined && sameMove(left, right)) { continue; }
    const ref = left ?? right;
    if (ref === undefined) { continue; }
    return { sequence: i + 1, line: ref.line + 1, left: label(left), right: label(right) };
  }
  return null;
}
