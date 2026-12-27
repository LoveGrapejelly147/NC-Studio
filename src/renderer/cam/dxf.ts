export type Entity =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; line: number }
  | { kind: 'circle'; x: number; y: number; r: number; line: number }
  | { kind: 'arc'; x: number; y: number; r: number; start: number; end: number; line: number };

type Unit = 'mm' | 'inch' | null;

interface Pair {
  readonly code: number;
  readonly value: string;
  readonly codeLine: number;
  readonly valueLine: number;
}

interface EntitySpec {
  readonly codes: ReadonlySet<number>;
  readonly build: (req: (code: number) => number, line: number) => Entity;
}

const MAX_CHARS = 2 * 1024 * 1024;
const MAX_LINES = 250_000;
const MAX_LINE_LEN = 4096;
const MAX_ENTITIES = 4096;
const MAX_VALUE = 1e6;
const EPS = 1e-9;
const FULL_CIRCLE = 360;

const GROUP_CODE_RE = /^-?\d+$/;
const STRICT_INT_RE = /^[+-]?\d+$/;
const STRICT_NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

const COMMON_NUM_CODES: readonly number[] = [30, 38, 39, 210, 220, 230];
const ZERO_CODES: ReadonlySet<number> = new Set([30, 31, 38, 39, 210, 220]);
const ALL_NUM_CODES: ReadonlySet<number> = new Set([
  ...COMMON_NUM_CODES, 10, 20, 11, 21, 31, 40, 50, 51,
]);
const UNIT_MAP: ReadonlyMap<number, Unit> = new Map<number, Unit>([
  [0, null],
  [1, 'inch'],
  [4, 'mm'],
]);

function fail(line: number, msg: string): never {
  throw new Error(`第${String(line)}行 ${msg}`);
}

function parseStrictInt(raw: string, line: number): number {
  if (!STRICT_INT_RE.test(raw)) { fail(line, '整数格式无效'); }
  const val = Number(raw);
  if (!Number.isSafeInteger(val)) { fail(line, '整数超出安全范围'); }
  return val === 0 ? 0 : val;
}

function parseStrictNum(raw: string, line: number): number {
  if (!STRICT_NUM_RE.test(raw)) { fail(line, '数值格式无效'); }
  const val = Number(raw);
  if (!Number.isFinite(val)) { fail(line, '数值格式无效'); }
  if (Math.abs(val) > MAX_VALUE) { fail(line, '数值超过允许上限'); }
  return val === 0 ? 0 : val;
}

function positiveRadius(r: number, line: number): number {
  if (r <= 0) { fail(line, '半径必须为正数'); }
  return r;
}

const makeCodes = (extra: readonly number[]): ReadonlySet<number> =>
  new Set([...COMMON_NUM_CODES, ...extra]);

const ENTITY_SPECS: ReadonlyMap<string, EntitySpec> = new Map<string, EntitySpec>([
  [
    'LINE',
    {
      codes: makeCodes([10, 20, 11, 21, 31]),
      build: (req, line) => {
        const x1 = req(10);
        const y1 = req(20);
        const x2 = req(11);
        const y2 = req(21);
        if (Math.hypot(x2 - x1, y2 - y1) <= EPS) { fail(line, '直线退化长度为零'); }
        return { kind: 'line', x1, y1, x2, y2, line };
      },
    },
  ],
  [
    'CIRCLE',
    {
      codes: makeCodes([10, 20, 40]),
      build: (req, line) => ({
        kind: 'circle', x: req(10), y: req(20), r: positiveRadius(req(40), line), line,
      }),
    },
  ],
  [
    'ARC',
    {
      codes: makeCodes([10, 20, 40, 50, 51]),
      build: (req, line) => {
        const x = req(10);
        const y = req(20);
        const r = positiveRadius(req(40), line);
        const start = req(50);
        const end = req(51);
        const sweep = (((end - start) % FULL_CIRCLE) + FULL_CIRCLE) % FULL_CIRCLE;
        if (sweep <= EPS || FULL_CIRCLE - sweep <= EPS) { fail(line, '圆弧退化扫掠角为零'); }
        return { kind: 'arc', x, y, r, start, end, line };
      },
    },
  ],
]);

function applyEntityPair(spec: EntitySpec, nums: Map<number, number>, pair: Pair): void {
  const { code, value, codeLine, valueLine } = pair;
  if (code === 67) {
    if (nums.has(67)) { fail(codeLine, '重复的空间标记组码'); }
    const space = parseStrictInt(value, valueLine);
    if (space !== 0) { fail(valueLine, '不支持图纸空间实体'); }
    nums.set(67, space);
    return;
  }
  if (!ALL_NUM_CODES.has(code)) { return; }
  if (!spec.codes.has(code)) { fail(codeLine, '实体包含无效几何组码'); }
  if (nums.has(code)) { fail(codeLine, '重复的几何数值组码'); }
  const num = parseStrictNum(value, valueLine);
  if (ZERO_CODES.has(code) && num !== 0) { fail(valueLine, '仅支持零标高与零厚度平面XY几何'); }
  if (code === 230 && num <= 0) { fail(valueLine, '仅支持正向Z拉伸方向'); }
  nums.set(code, num);
}

export function parseDxf(text: string): { unit: 'mm' | 'inch' | null; entities: Entity[] } {
  if (text.length > MAX_CHARS) { fail(1, '文件内容超过长度上限'); }
  const src = text.startsWith('\uFEFF') ? text.slice(1) : text;
  if (src.length === 0) { fail(1, '文件内容为空'); }

  let pos = 0;
  let lineNo = 0;

  const readLine = (): { text: string; line: number } | null => {
    if (pos >= src.length) { return null; }
    lineNo += 1;
    if (lineNo > MAX_LINES) { fail(lineNo, '文件行数超过上限'); }
    const nl = src.indexOf('\n', pos);
    const rawEnd = nl === -1 ? src.length : nl;
    const end = nl > pos && src.charCodeAt(nl - 1) === 13 ? nl - 1 : rawEnd;
    if (end - pos > MAX_LINE_LEN) { fail(lineNo, '单行长度超过上限'); }
    const raw = src.slice(pos, end);
    if (raw.includes('\r')) { fail(lineNo, '包含不支持的单独回车符'); }
    pos = nl === -1 ? src.length : nl + 1;
    return { text: raw.trim(), line: lineNo };
  };

  const readPair = (): Pair | null => {
    const codeEntry = readLine();
    if (codeEntry === null) { return null; }
    if (!GROUP_CODE_RE.test(codeEntry.text)) { fail(codeEntry.line, '组码格式无效'); }
    const code = Number(codeEntry.text);
    if (!Number.isSafeInteger(code) || code < -5 || code > 1071) {
      fail(codeEntry.line, '组码超出有效范围');
    }
    const valEntry = readLine();
    if (valEntry === null) { fail(codeEntry.line, '组码缺少对应值行'); }
    return { code, value: valEntry.text, codeLine: codeEntry.line, valueLine: valEntry.line };
  };

  const parseHeader = (sectionLine: number): Unit => {
    let inVar = false;
    let inInsunits = false;
    let unitState: 0 | 1 | 2 = 0;
    let headerUnit: Unit = null;

    for (let pair = readPair(); pair !== null; pair = readPair()) {
      if (pair.code === 0) {
        if (pair.value.toUpperCase() !== 'ENDSEC') { fail(pair.codeLine, '文件头段未正常结束'); }
        if (unitState === 1) { fail(pair.codeLine, '单位变量缺少70组码'); }
        return headerUnit;
      }
      if (pair.code === 999) { continue; }
      if (pair.code === 9) {
        if (unitState === 1) { fail(pair.codeLine, '单位变量缺少70组码'); }
        const name = pair.value.toUpperCase();
        if (name === '') { fail(pair.valueLine, '文件头变量名为空'); }
        inVar = true;
        inInsunits = name === '$INSUNITS';
        if (inInsunits) {
          if (unitState === 2) { fail(pair.codeLine, '重复的单位变量定义'); }
          unitState = 1;
        }
        continue;
      }
      if (!inVar) { fail(pair.codeLine, '文件头段存在无效项'); }
      if (inInsunits) {
        if (pair.code !== 70) { fail(pair.codeLine, '单位变量包含无效组码'); }
        if (unitState === 2) { fail(pair.codeLine, '单位变量存在重复70组码'); }
        const unitCode = parseStrictInt(pair.value, pair.valueLine);
        const mapped = UNIT_MAP.get(unitCode);
        if (mapped === undefined) { fail(pair.valueLine, '不支持的图形单位代码'); }
        headerUnit = mapped;
        unitState = 2;
      }
    }
    fail(sectionLine, '文件头段缺少结束标记');
  };

  const skipSection = (sectionLine: number): void => {
    for (let pair = readPair(); pair !== null; pair = readPair()) {
      if (pair.code !== 0) { continue; }
      const kw = pair.value.toUpperCase();
      if (kw === 'ENDSEC') { return; }
      if (kw === 'SECTION' || kw === 'EOF') { fail(pair.codeLine, '分段未正常结束'); }
    }
    fail(sectionLine, '分段缺少结束标记');
  };

  const parseEntities = (sectionLine: number): Entity[] => {
    const list: Entity[] = [];
    let activeSpec: EntitySpec | null = null;
    let activeLine = 0;
    let nums = new Map<number, number>();

    const flush = (): void => {
      if (activeSpec === null) { return; }
      const req = (code: number): number => {
        const val = nums.get(code);
        if (val === undefined) { fail(activeLine, `实体缺少必需组码${String(code)}`); }
        return val;
      };
      list.push(activeSpec.build(req, activeLine));
      activeSpec = null;
      nums = new Map<number, number>();
    };

    for (let pair = readPair(); pair !== null; pair = readPair()) {
      if (pair.code === 0) {
        flush();
        const kw = pair.value.toUpperCase();
        if (kw === 'ENDSEC') {
          if (list.length === 0) { fail(pair.codeLine, '实体段为空'); }
          return list;
        }
        if (kw === 'SECTION' || kw === 'EOF') { fail(pair.codeLine, '实体段未正常结束'); }
        const spec = ENTITY_SPECS.get(kw);
        if (spec === undefined) { fail(pair.codeLine, '不支持的实体类型'); }
        if (list.length >= MAX_ENTITIES) { fail(pair.codeLine, '实体数量超过上限'); }
        activeSpec = spec;
        activeLine = pair.codeLine;
        continue;
      }
      if (pair.code === 999) { continue; }
      if (activeSpec === null) { fail(pair.codeLine, '实体段起始前存在多余数据'); }
      applyEntityPair(activeSpec, nums, pair);
    }
    fail(sectionLine, '实体段缺少结束标记');
  };

  let sawHeader = false;
  let sawEntities = false;
  let unit: Unit = null;
  let entities: Entity[] = [];

  for (let pair = readPair(); pair !== null; pair = readPair()) {
    if (pair.code === 999) { continue; }
    if (pair.code !== 0) { fail(pair.codeLine, '分段外存在无效组码'); }
    const kw = pair.value.toUpperCase();
    if (kw === 'EOF') {
      if (pos < src.length) { fail(lineNo + 1, '文件结束标记后存在多余内容'); }
      if (!sawEntities) { fail(pair.codeLine, '缺少实体段'); }
      return { unit, entities };
    }
    if (kw !== 'SECTION') { fail(pair.codeLine, '期望分段起始或文件结束标记'); }
    const namePair = readPair();
    if (namePair === null || namePair.code !== 2 || namePair.value === '') {
      fail(namePair === null ? pair.codeLine : namePair.codeLine, '分段缺少有效的2组码名称');
    }
    const secName = namePair.value.toUpperCase();
    if (secName === 'HEADER') {
      if (sawHeader) { fail(namePair.codeLine, '存在重复的文件头段'); }
      sawHeader = true;
      unit = parseHeader(pair.codeLine);
    } else if (secName === 'ENTITIES') {
      if (sawEntities) { fail(namePair.codeLine, '存在重复的实体段'); }
      sawEntities = true;
      entities = parseEntities(pair.codeLine);
    } else {
      skipSection(pair.codeLine);
    }
  }
  fail(lineNo > 0 ? lineNo : 1, '缺少文件结束标记');
}
