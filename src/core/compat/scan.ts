export interface SourceWord {
  line: number;
  column: number;
  raw: string;
  letter: string;
  value: number | null;
  start: number;
  end: number;
}

const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const isLetter = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isDigit = (c: number): boolean => c >= 48 && c <= 57;
const isNumChar = (c: number): boolean => isDigit(c) || c === 46 || c === 43 || c === 45;

function skipBracket(text: string, i: number): number {
  let depth = 1;
  for (i += 1; i < text.length && depth > 0; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 10 || c === 13 || c === 59) break;
    depth += c === 91 ? 1 : c === 93 ? -1 : 0;
  }
  return i;
}

function skipMacro(text: string, i: number): number {
  while (i < text.length && text.charCodeAt(i) === 35) i += 1;
  const c = i < text.length ? text.charCodeAt(i) : -1;
  if (c === 91) return skipBracket(text, i);
  if (c === 60) {
    for (i += 1; i < text.length; ) {
      const ch = text.charCodeAt(i);
      if (ch === 10 || ch === 13 || ch === 59) break;
      i += 1;
      if (ch === 62) break;
    }
    return i;
  }
  while (i < text.length && isDigit(text.charCodeAt(i))) i += 1;
  return i;
}

export function scan(text: string): SourceWord[] {
  const words: SourceWord[] = [];
  const len = text.length;
  let i = 0;
  let line = 1;
  let lineStart = 0;

  const eatNewline = (c: number): void => {
    i += c === 13 && i + 1 < len && text.charCodeAt(i + 1) === 10 ? 2 : 1;
    line += 1;
    lineStart = i;
  };

  while (i < len) {
    const c = text.charCodeAt(i);
    if (c === 13 || c === 10) eatNewline(c);
    else if (c === 59) while (++i < len && text.charCodeAt(i) !== 10 && text.charCodeAt(i) !== 13) { /* comment */ }
    else if (c === 40) {
      let depth = 1;
      for (i += 1; i < len && depth > 0; ) {
        const ch = text.charCodeAt(i);
        if (ch === 13 || ch === 10) eatNewline(ch);
        else { depth += ch === 40 ? 1 : ch === 41 ? -1 : 0; i += 1; }
      }
    } else if (c === 91) i = skipBracket(text, i);
    else if (c === 35) i = skipMacro(text, i);
    else if (isLetter(c)) {
      const start = i;
      i += 1;
      if (i < len && isLetter(text.charCodeAt(i))) {
        while (i < len && isLetter(text.charCodeAt(i))) i += 1;
        continue;
      }
      const afterLetter = i;
      while (i < len && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i += 1;
      if (i >= len) break;
      const vStart = i;
      const vc = text.charCodeAt(i);
      let value: number | null = null;
      if (vc === 35) i = skipMacro(text, i);
      else if (vc === 91) i = skipBracket(text, i);
      else if (isNumChar(vc)) {
        while (i < len && isNumChar(text.charCodeAt(i))) i += 1;
        const numText = text.slice(vStart, i);
        const nc = i < len ? text.charCodeAt(i) : -1;
        if ((numText === "+" || numText === "-") && (nc === 35 || nc === 91)) {
          i = nc === 35 ? skipMacro(text, i) : skipBracket(text, i);
        } else if (NUM_RE.test(numText)) {
          const parsed = Number(numText);
          value = Number.isFinite(parsed) ? (parsed === 0 ? 0 : parsed) : null;
        }
      } else {
        i = afterLetter;
        continue;
      }
      words.push({
        line, column: start - lineStart + 1, raw: text.slice(start, i),
        letter: text.slice(start, start + 1).toUpperCase(), value, start, end: i,
      });
    } else i += 1;
  }
  return words;
}
