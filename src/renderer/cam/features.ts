export type Segment = { line: number; x1: number; y1: number; x2: number; y2: number };
export type FeatureKind = 'open-slot' | 'contour' | 'pocket';
export type Feature = { kind: FeatureKind; lines: number[]; minX: number; maxX: number; minY: number; maxY: number };

const COORD_LIMIT = 1e6;
const EPS = 1e-9;

type NormSeg = { line: number; axis: 'H' | 'V'; minX: number; maxX: number; minY: number; maxY: number };

const near = (a: number, b: number): boolean => Math.abs(a - b) <= EPS;
const cleanZero = (v: number): number => (v === 0 ? 0 : v);

function checkCoord(v: number, label: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > COORD_LIMIT) {
    throw new Error(`Invalid coordinate ${label}`);
  }
  return cleanZero(v);
}

function checkMilli(v: number, label: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`Invalid ${label}`);
  }
  const scaled = Math.round(v * 1000);
  if (!Number.isSafeInteger(scaled) || Math.abs(v - scaled / 1000) > EPS) {
    throw new Error(`${label} must match 0.001 resolution`);
  }
  return scaled;
}

function fmt(v: number): string {
  const rounded = Math.round(v * 1000) / 1000;
  return (rounded === 0 ? 0 : rounded).toFixed(3);
}

function isSegment(value: unknown): value is Segment {
  if(typeof value!=='object'||value===null)return false
  const record=value as Record<string,unknown>
  return ['line','x1','y1','x2','y2'].every(key=>typeof record[key]==='number')
}

function normalizeSegments(segments: readonly Segment[]): NormSeg[] {
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error('Segments must be a non-empty array');
  }
  const seen = new Set<number>();
  const out: NormSeg[] = [];
  for (const value of segments as readonly unknown[]) {
    if (!isSegment(value)) {
      throw new Error('Invalid segment');
    }
    const seg=value
    if (typeof seg.line !== 'number' || !Number.isInteger(seg.line) || seg.line <= 0) {
      throw new Error('Line number must be a positive integer');
    }
    if (seen.has(seg.line)) {
      throw new Error(`Duplicate line number ${seg.line}`);
    }
    seen.add(seg.line);
    const x1 = checkCoord(seg.x1, 'x1');
    const y1 = checkCoord(seg.y1, 'y1');
    const x2 = checkCoord(seg.x2, 'x2');
    const y2 = checkCoord(seg.y2, 'y2');
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    if (dx <= EPS && dy <= EPS) throw new Error(`Zero-length segment at line ${seg.line}`);
    if (dx > EPS && dy > EPS) throw new Error(`Diagonal segment at line ${seg.line}`);
    out.push({
      line: seg.line,
      axis: dy <= EPS ? 'H' : 'V',
      minX: cleanZero(Math.min(x1, x2)),
      maxX: cleanZero(Math.max(x1, x2)),
      minY: cleanZero(Math.min(y1, y2)),
      maxY: cleanZero(Math.max(y1, y2)),
    });
  }
  return out;
}

export function featureCandidates(segments: readonly Segment[]): Feature[] {
  const items = normalizeSegments(segments);
  const lines = items.map((s) => s.line);

  if (items.length === 2) {
    const [a, b] = items;
    if (a === undefined || b === undefined || a.axis !== 'V' || b.axis !== 'V') {
      throw new Error('Open-slot requires two parallel vertical segments');
    }
    const minX = cleanZero(Math.min(a.minX, b.minX));
    const maxX = cleanZero(Math.max(a.maxX, b.maxX));
    if (maxX - minX <= EPS || !near(a.minY, b.minY) || !near(a.maxY, b.maxY)) {
      throw new Error('Invalid open-slot vertical segment bounds');
    }
    return [{ kind: 'open-slot', lines, minX, maxX, minY: a.minY, maxY: a.maxY }];
  }

  if (items.length === 4) {
    const minX = cleanZero(Math.min(...items.map((s) => s.minX)));
    const maxX = cleanZero(Math.max(...items.map((s) => s.maxX)));
    const minY = cleanZero(Math.min(...items.map((s) => s.minY)));
    const maxY = cleanZero(Math.max(...items.map((s) => s.maxY)));
    if (maxX - minX <= EPS || maxY - minY <= EPS) throw new Error('Degenerate rectangle bounds');
    let bottom = false;
    let top = false;
    let left = false;
    let right = false;
    for (const s of items) {
      if (s.axis === 'H' && near(s.minX, minX) && near(s.maxX, maxX)) {
        if (near(s.minY, minY) && !bottom) { bottom = true; continue; }
        if (near(s.minY, maxY) && !top) { top = true; continue; }
      }
      if (s.axis === 'V' && near(s.minY, minY) && near(s.maxY, maxY)) {
        if (near(s.minX, minX) && !left) { left = true; continue; }
        if (near(s.minX, maxX) && !right) { right = true; continue; }
      }
      throw new Error('Segments do not form a closed axis-aligned rectangle');
    }
    if (!bottom || !top || !left || !right) throw new Error('Incomplete rectangle edges');
    return [
      { kind: 'contour', lines: [...lines], minX, maxX, minY, maxY },
      { kind: 'pocket', lines: [...lines], minX, maxX, minY, maxY },
    ];
  }

  throw new Error('Unsupported geometry');
}

export function profilePasses(
  feature: Feature,
  toolDiameter: number,
  depth: number,
  allowance: number,
  safeZ: number,
  feed: number,
): string[][] {
  if (feature.kind !== 'contour') {
    throw new Error('profilePasses supports contour features only');
  }
  const minX = checkCoord(feature.minX, 'minX');
  const maxX = checkCoord(feature.maxX, 'maxX');
  const minY = checkCoord(feature.minY, 'minY');
  const maxY = checkCoord(feature.maxY, 'maxY');
  if (maxX - minX <= EPS || maxY - minY <= EPS) throw new Error('Invalid contour bounds');
  const toolM = checkMilli(toolDiameter, 'toolDiameter');
  const depthM = checkMilli(depth, 'depth');
  const allowM = checkMilli(allowance, 'allowance');
  const safeZM = checkMilli(safeZ, 'safeZ');
  const feedM = checkMilli(feed, 'feed');
  if (toolM <= 0 || depthM <= 0 || allowM < 0 || depthM <= allowM) {
    throw new Error('Invalid toolDiameter, depth, or allowance');
  }
  if (safeZM < 15000 || safeZM > 50000 || feedM < 1000 || feedM > 5000000) {
    throw new Error('safeZ or feed out of range');
  }
  const radius = toolDiameter / 2;
  const xMin = minX + radius;
  const xMax = maxX - radius;
  const yMin = minY + radius;
  const yMax = maxY - radius;
  if (xMax - xMin <= EPS || yMax - yMin <= EPS) throw new Error('Tool does not fit inside contour');
  const zSafe = `Z${fmt(safeZM / 1000)}`;
  const zCut = `Z${fmt(-(depthM - allowM) / 1000)}`;
  const fWord = `F${fmt(feedM / 1000)}`;
  const x0 = `X${fmt(xMin)}`;
  const x1 = `X${fmt(xMax)}`;
  const y0 = `Y${fmt(yMin)}`;
  const y1 = `Y${fmt(yMax)}`;
  return [
    ['G00', zSafe],
    ['G00', x0, y0],
    ['G01', zCut, fWord],
    ['G01', x1, y0],
    ['G01', x1, y1],
    ['G01', x0, y1],
    ['G01', x0, y0],
    ['G00', zSafe],
  ];
}
