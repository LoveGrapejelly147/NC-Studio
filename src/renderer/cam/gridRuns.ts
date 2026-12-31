export type Runs = { length: number; data: number[] };

const MAX_LENGTH = 100_000;
const MAX_DEPTH = 100;
const SCALE = 1_000_000;
const MAX_ENCODED = MAX_DEPTH * SCALE;

const isValidLength = (n: number): boolean => Number.isSafeInteger(n) && n >= 1 && n <= MAX_LENGTH;

export function packDepths(values: ArrayLike<number>): Runs {
  const length = values.length;
  if (!isValidLength(length)) { throw new Error("网格长度必须为有效正整数且不超过上限"); }
  const data: number[] = [];
  let runCode = -1;
  let runCount = 0;
  for (let i = 0; i < length; i += 1) {
    if (!Object.hasOwn(values, i)) { throw new Error("深度序列存在稀疏空洞"); }
    const depth = values[i];
    if (depth === undefined || !Number.isFinite(depth) || depth < 0 || depth > MAX_DEPTH) {
      throw new Error("深度值必须为有限数值且在有效范围内");
    }
    const code = Math.round(depth * SCALE) + 0;
    if (code === runCode) {
      runCount += 1;
      continue;
    }
    if (runCount > 0) { data.push(runCount, runCode); }
    runCode = code;
    runCount = 1;
  }
  data.push(runCount, runCode);
  return { length, data };
}

export function unpackDepths(runs: Runs): Float64Array {
  const { length, data } = runs;
  if (!isValidLength(length)) { throw new Error("网格长度必须为有效正整数且不超过上限"); }
  const rawData: unknown = data;
  if (!Array.isArray(rawData) || data.length < 2 || data.length % 2 !== 0 || data.length > length * 2) {
    throw new Error("行程数据必须为非空偶数长度有效数组");
  }
  let total = 0;
  let prevCode = -1;
  for (let i = 0; i < data.length; i += 2) {
    if (!Object.hasOwn(data, i) || !Object.hasOwn(data, i + 1)) { throw new Error("行程数据存在稀疏空洞"); }
    const count = data[i];
    const code = data[i + 1];
    if (count === undefined || !Number.isSafeInteger(count) || count < 1 || count > length - total) {
      throw new Error("行程计数无效或超出网格总长度");
    }
    if (code === undefined || !Number.isSafeInteger(code) || code < 0 || code > MAX_ENCODED) {
      throw new Error("行程深度编码无效或超出范围");
    }
    if (code === prevCode) { throw new Error("行程数据存在相邻重复深度"); }
    prevCode = code;
    total += count;
  }
  if (total !== length) { throw new Error("行程累计像元数与网格长度不一致"); }
  const out = new Float64Array(length);
  for (let i = 0, offset = 0; i < data.length; i += 2) {
    const count = data[i];
    const code = data[i + 1];
    if (count === undefined || code === undefined) { throw new Error("行程数据读取失败"); }
    out.fill(code / SCALE + 0, offset, offset + count);
    offset += count;
  }
  return out;
}
