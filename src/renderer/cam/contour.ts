export type Segment = { line: number; x1: number; y1: number; x2: number; y2: number };
export type Rectangle = { minX: number; maxX: number; minY: number; maxY: number; lines: number[] };

const MAX_COORD = 1e6;
const MAX_MILLI_VAL = 2e6;
const DEFAULT_EPS = 1e-6;
const MILLI_TOL = 1e-9;

function fail(message: string): never {
  throw new Error(message);
}

function isCoord(v: number): boolean {
  return typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_COORD;
}

function toMicrons(v: number, name: string): number {
  if (
    typeof v !== "number" ||
    !Number.isFinite(v) ||
    Math.abs(v) > MAX_MILLI_VAL ||
    Math.abs(v - Math.round(v * 1000) / 1000) > MILLI_TOL
  ) {
    fail(`Invalid ${name}`);
  }
  return Math.round(v * 1000);
}

function validateLines(lines: readonly number[]): number[] {
  if (!Array.isArray(lines) || lines.length !== 4) fail("Expected four line numbers");
  const seen = new Set<number>();
  const out: number[] = [];
  for (const line of lines) {
    if (typeof line !== "number" || !Number.isInteger(line) || line <= 0 || seen.has(line)) {
      fail("Invalid or duplicate line number");
    }
    seen.add(line);
    out.push(line);
  }
  return out;
}

function ordered(s: Segment, byY: boolean): [number, number, number, number] {
  const forward = byY ? s.y1 <= s.y2 : s.x1 <= s.x2;
  return forward ? [s.x1, s.y1, s.x2, s.y2] : [s.x2, s.y2, s.x1, s.y1];
}

function nearAll(target: number, tol: number, a: number, b: number, c: number, d: number): boolean {
  return (
    Math.abs(a - target) <= tol &&
    Math.abs(b - target) <= tol &&
    Math.abs(c - target) <= tol &&
    Math.abs(d - target) <= tol
  );
}

function isSegment(value: unknown): value is Segment {
  if (typeof value !== 'object' || value === null) return false
  const record=value as Record<string,unknown>
  return ['line','x1','y1','x2','y2'].every(key=>typeof record[key]==='number')
}

function fmtScaled10(scaled10: number): string {
  const absMilli = Math.floor((Math.abs(scaled10) + 5) / 10);
  if (absMilli === 0) return "0.000";
  const sign = scaled10 < 0 ? "-" : "";
  const whole = Math.floor(absMilli / 1000);
  const frac = String(absMilli % 1000).padStart(3, "0");
  return `${sign}${whole}.${frac}`;
}

export function rectangleFromSegments(segments: readonly Segment[], eps?: number): Rectangle {
  const tol = eps === undefined ? DEFAULT_EPS : eps;
  if (typeof tol !== "number" || !Number.isFinite(tol) || tol < 0) fail("Invalid eps");
  if (!Array.isArray(segments) || segments.length !== 4) fail("Expected four segments");
  const rawLines: number[] = [];
  const horizontals: Segment[] = [];
  const verticals: Segment[] = [];
  for (const value of segments as readonly unknown[]) {
    if (!isSegment(value)) fail("Invalid segment")
    const seg=value
    if (!isCoord(seg.x1) || !isCoord(seg.y1) || !isCoord(seg.x2) || !isCoord(seg.y2)) {
      fail("Invalid segment coordinates");
    }
    rawLines.push(seg.line);
    const dx = Math.abs(seg.x2 - seg.x1);
    const dy = Math.abs(seg.y2 - seg.y1);
    if (dy <= tol && dx > tol) horizontals.push(seg);
    else if (dx <= tol && dy > tol) verticals.push(seg);
    else fail("Segment must be nonzero and axis aligned");
  }
  const lines = validateLines(rawLines);
  const h0 = horizontals[0];
  const h1 = horizontals[1];
  const v0 = verticals[0];
  const v1 = verticals[1];
  if (horizontals.length !== 2 || verticals.length !== 2 || !h0 || !h1 || !v0 || !v1) {
    fail("Expected two horizontal and two vertical segments");
  }
  const [bottom, top] = h0.y1 + h0.y2 <= h1.y1 + h1.y2 ? [h0, h1] : [h1, h0];
  const [left, right] = v0.x1 + v0.x2 <= v1.x1 + v1.x2 ? [v0, v1] : [v1, v0];
  const [bLx, bLy, bRx, bRy] = ordered(bottom, false);
  const [tLx, tLy, tRx, tRy] = ordered(top, false);
  const [lBx, lBy, lTx, lTy] = ordered(left, true);
  const [rBx, rBy, rTx, rTy] = ordered(right, true);
  const minX = Math.min(bLx, tLx, lBx, lTx);
  const maxX = Math.max(bRx, tRx, rBx, rTx);
  const minY = Math.min(bLy, bRy, lBy, rBy);
  const maxY = Math.max(tLy, tRy, lTy, rTy);
  if (maxX - minX <= tol * 2 || maxY - minY <= tol * 2) fail("Nonpositive rectangle");
  const cornersOk =
    Math.hypot(bLx - lBx, bLy - lBy) <= tol &&
    Math.hypot(bRx - rBx, bRy - rBy) <= tol &&
    Math.hypot(tLx - lTx, tLy - lTy) <= tol &&
    Math.hypot(tRx - rTx, tRy - rTy) <= tol;
  const boundsOk =
    nearAll(minX, tol, bLx, tLx, lBx, lTx) &&
    nearAll(maxX, tol, bRx, tRx, rBx, rTx) &&
    nearAll(minY, tol, bLy, bRy, lBy, rBy) &&
    nearAll(maxY, tol, tLy, tRy, lTy, rTy);
  if (!cornersOk || !boundsOk) fail("Segments do not form a closed rectangle");
  return { minX, maxX, minY, maxY, lines };
}

export function rasterPasses(
  rect: Rectangle,
  toolDiameter: number,
  depth: number,
  allowance: number,
  safeZ: number,
  feed: number,
): string[][] {
  validateLines(rect.lines);
  if (!isCoord(rect.minX) || !isCoord(rect.maxX) || !isCoord(rect.minY) || !isCoord(rect.maxY)) {
    fail("Invalid rectangle coordinates");
  }
  const minXu = toMicrons(rect.minX, "minX");
  const maxXu = toMicrons(rect.maxX, "maxX");
  const minYu = toMicrons(rect.minY, "minY");
  const maxYu = toMicrons(rect.maxY, "maxY");
  const widthU = maxXu - minXu;
  const heightU = maxYu - minYu;
  if (widthU <= 0 || heightU <= 0) fail("Nonpositive rectangle");
  const diamU = toMicrons(toolDiameter, "toolDiameter");
  const depthU = toMicrons(depth, "depth");
  const allowU = toMicrons(allowance, "allowance");
  const safeZu = toMicrons(safeZ, "safeZ");
  const feedU = toMicrons(feed, "feed");
  if (diamU <= 0 || diamU > widthU || diamU > heightU || allowU < 0 || depthU <= allowU) {
    fail("Invalid cutting parameters");
  }
  if (safeZu < 15000 || safeZu > 50000 || feedU < 1000 || feedU > 5000000) {
    fail("Invalid safeZ or feed");
  }
  const radius10 = diamU * 5;
  const step10 = diamU * 8;
  const startX10 = minXu * 10 + radius10;
  const endX10 = maxXu * 10 - radius10;
  const lowY = `Y${fmtScaled10(minYu * 10 + radius10)}`;
  const highY = `Y${fmtScaled10(maxYu * 10 - radius10)}`;
  const xs10: number[] = [];
  for (let x10 = startX10; x10 <= endX10; x10 += step10) xs10.push(x10);
  const lastX10 = xs10[xs10.length - 1];
  if (lastX10 === undefined || lastX10 < endX10) xs10.push(endX10);
  const safeZWord = `Z${fmtScaled10(safeZu * 10)}`;
  const cutZWord = `Z${fmtScaled10(-(depthU - allowU) * 10)}`;
  const feedWord = `F${fmtScaled10(feedU * 10)}`;
  const blocks: string[][] = [];
  let reverse = false;
  for (const x10 of xs10) {
    const xWord = `X${fmtScaled10(x10)}`;
    blocks.push(["G00", safeZWord]);
    blocks.push(["G00", xWord, reverse ? highY : lowY]);
    blocks.push(["G01", cutZWord, feedWord]);
    blocks.push(["G01", xWord, reverse ? lowY : highY, feedWord]);
    reverse = !reverse;
  }
  blocks.push(["G00", safeZWord]);
  return blocks;
}
