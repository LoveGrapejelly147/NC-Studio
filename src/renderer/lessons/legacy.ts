import type { Part } from './grading'
// Frozen V0.5 recognition, only for replay of archived lessons.
export function legacyIdentify(text: string, part: Part) {
  const lines = text.split(/\r\n?|\n/)
  const pattern = part === 'L01'
    ? /^\s*N10\s*G0*0\s*X\s*([+-]?(?:\d+\.?\d*|\.\d+))(?=\s|;|$)/i
    : /^\s*G0*1\s*Z\s*([+-]?(?:\d+\.?\d*|\.\d+))(?=[\sF;]|$)/i
  const cuts = lines.flatMap((raw,i) => {
    const m = pattern.exec(raw.replace(/\([^()]*\)/g,'').split(';')[0] ?? '')
    return m ? [{line:i+1,raw,value:Number(m[1])}] : []
  })
  const first = cuts[0]
  if(!first || !Number.isFinite(first.value) || cuts.length !== (part==='L01'?1:2)
    || cuts.some(x=>x.value!==first.value)) throw Error(part==='L01'
      ? '仅支持 L01 的 N10 G00 X 轮廓。请检查源程序。'
      : '仅支持 M01 两处深度一致的 G1 Z 下刀段。请核对两把刀的程序。')
  return { ...first, lines:cuts.map(c=>c.line) }
}
