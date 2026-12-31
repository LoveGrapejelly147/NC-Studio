const MICRONS_PER_INCH = 25400;
const INCH_SCALE = 100000;
const HALF_INCH_MICRONS = 12700;
const NANO_MM_PER_STEP = 254;
const MAX_NANO_MM = 1000000127;
const INCH_WORD_RE = /^-?(?:0|[1-9][0-9]*)\.[0-9]{5}$/;

export function inchWord(mm: number): string {
  if (!Number.isFinite(mm)) {
    throw new Error("毫米数值必须为有限数");
  }
  if (Math.abs(mm) > 1000) {
    throw new Error("毫米绝对值超出允许范围");
  }
  const microns = Math.round(mm * 1000);
  if (Math.abs(mm - microns / 1000) > 1e-8) {
    throw new Error("毫米数值未对齐千分之一毫米网格");
  }
  const steps = Math.floor((Math.abs(microns) * INCH_SCALE + HALF_INCH_MICRONS) / MICRONS_PER_INCH);
  if (steps === 0) {
    return "0.00000";
  }
  const whole = Math.floor(steps / INCH_SCALE);
  const frac = String(steps % INCH_SCALE).padStart(5, "0");
  return `${microns < 0 ? "-" : ""}${whole}.${frac}`;
}

export function inchAsMm(word: string): number {
  if (!INCH_WORD_RE.test(word)) {
    throw new Error("英寸文本格式无效");
  }
  const negative = word.startsWith("-");
  const unsigned = negative ? word.slice(1) : word;
  const steps = Number(unsigned.slice(0, -6)) * INCH_SCALE + Number(unsigned.slice(-5));
  if (negative && steps === 0) {
    throw new Error("不允许负零英寸输入");
  }
  const nanoMm = steps * NANO_MM_PER_STEP;
  if (nanoMm > MAX_NANO_MM) {
    throw new Error("英寸转换后的毫米绝对值超出范围");
  }
  return (negative ? -nanoMm : nanoMm) / 1000000;
}
