export type Hole = {
  id: string;
  line: number;
  x: number;
  y: number;
  diameter: number;
  depth: number | null;
};

type HoleGroup = { diameter: number; depth: number | null; holes: Hole[] };

const GROUP_CODE_RE = /^-?\d+$/;
const DRILL_LAYER_RE = /^DRILL_D(\d+(?:\.\d+)?)$/i;

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function parseGroupCode(raw: string): number | null {
  const trimmed = raw.trim();
  if (!GROUP_CODE_RE.test(trimmed)) {
    return null;
  }
  const code = Number(trimmed);
  return Number.isSafeInteger(code) ? code : null;
}

export function groupHoles(
  holes: readonly Hole[],
): { diameter: number; depth: number | null; holes: Hole[] }[] {
  const seenIds = new Set<string>();
  const groups = new Map<string, HoleGroup>();
  for (const hole of holes) {
    if (seenIds.has(hole.id)) {
      throw new Error(`第${String(hole.line)}行孔编号重复`);
    }
    if (!Number.isFinite(hole.x) || !Number.isFinite(hole.y)) {
      throw new Error(`第${String(hole.line)}行孔坐标必须为有限数`);
    }
    if (!isPositiveFinite(hole.diameter)) {
      throw new Error(`第${String(hole.line)}行孔径必须为正有限数`);
    }
    if (hole.depth !== null && !isPositiveFinite(hole.depth)) {
      throw new Error(`第${String(hole.line)}行孔深必须为正有限数`);
    }
    seenIds.add(hole.id);
    const depthKey = hole.depth === null ? "null" : String(hole.depth);
    const key = `${String(hole.diameter)}|${depthKey}`;
    const copy: Hole = { ...hole };
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, { diameter: hole.diameter, depth: hole.depth, holes: [copy] });
    } else {
      existing.holes.push(copy);
    }
  }
  return Array.from(groups.values());
}

export function depthAt(text: string | readonly string[], line: number, scale: number): number | null {
  if (!isPositiveFinite(scale)) {
    throw new Error(`第${String(line)}行比例尺必须为正有限数`);
  }
  if (!Number.isSafeInteger(line) || line < 1 || line % 2 !== 1) {
    throw new Error(`第${String(line)}行不是有效的圆实体起点`);
  }
  const lines = typeof text === "string" ? text.replace(/^\uFEFF/, "").split(/\r?\n/) : text;
  const startIndex = line - 1;
  const codeLine = lines[startIndex];
  const entityLine = lines[startIndex + 1];
  if (
    codeLine === undefined ||
    entityLine === undefined ||
    parseGroupCode(codeLine) !== 0 ||
    entityLine.trim().toUpperCase() !== "CIRCLE"
  ) {
    throw new Error(`第${String(line)}行不是有效的圆实体起点`);
  }
  let layer: string | null = null;
  for (let i = startIndex + 2; i + 1 < lines.length; i += 2) {
    const curCodeLine = lines[i];
    const curValueLine = lines[i + 1];
    if (curCodeLine === undefined || curValueLine === undefined) {
      break;
    }
    const code = parseGroupCode(curCodeLine);
    if (code === null) {
      throw new Error(`第${String(line)}行圆实体组码无效`);
    }
    if (code === 0) {
      break;
    }
    if (code === 8) {
      if (layer !== null) {
        throw new Error(`第${String(line)}行圆实体存在重复图层组码8`);
      }
      layer = curValueLine.trim();
    }
  }
  if (layer === null || !layer.toUpperCase().startsWith("DRILL")) {
    return null;
  }
  const rawDepthText = DRILL_LAYER_RE.exec(layer)?.[1];
  if (rawDepthText === undefined) {
    throw new Error(`第${String(line)}行钻孔图层格式无效`);
  }
  const rawDepth = Number(rawDepthText);
  const depthMm = rawDepth * scale;
  if (!isPositiveFinite(rawDepth) || !isPositiveFinite(depthMm)) {
    throw new Error(`第${String(line)}行钻孔深度必须为正有限数`);
  }
  return depthMm;
}
