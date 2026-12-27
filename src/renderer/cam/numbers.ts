const MAX_LINE_LEN = 4096;
const MAX_TOKEN_LEN = 64;
const MAX_COORD = 1e6;
const ASCII_FLOAT_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function checkLine(length: number, lineNo: number): void {
  if (!Number.isFinite(length) || length > MAX_LINE_LEN) {
    throw new Error(`第 ${String(lineNo)} 行长度超过 ${String(MAX_LINE_LEN)} 字符上限`);
  }
}

export function parseAsciiFloat(tok: string, isCoord: boolean, lineNo: number): number {
  if (tok.length === 0 || tok.length > MAX_TOKEN_LEN || !ASCII_FLOAT_RE.test(tok)) {
    throw new Error(`第 ${String(lineNo)} 行数值格式无效或超出长度上限`);
  }
  const num = Number(tok);
  if (!Number.isFinite(num)) {
    throw new Error(`第 ${String(lineNo)} 行数值不是有限实数`);
  }
  if (isCoord) {
    if (Math.abs(num) > MAX_COORD) {
      throw new Error(`第 ${String(lineNo)} 行坐标绝对值超出范围上限`);
    }
    const f32 = Math.fround(num);
    return f32 === 0 ? 0 : f32;
  }
  if (!Number.isFinite(Math.fround(num))) {
    throw new Error(`第 ${String(lineNo)} 行法线分量超出单精度浮点范围`);
  }
  return num === 0 ? 0 : num;
}
