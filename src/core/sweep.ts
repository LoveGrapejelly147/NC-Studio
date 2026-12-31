export function sweepSegment(
  grid: { nx: number; ny: number; x0: number; y0: number; cell: number },
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  visit: (i: number, j: number) => void,
): void {
  const { nx, ny, x0, y0, cell } = grid;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const r2 = r * r + 1e-9;
  const rBase = Math.sqrt(r2);
  const scale = Math.max(Math.abs(ax), Math.abs(ay), Math.abs(bx), Math.abs(by), rBase, 1);
  const rPad = rBase + scale * 1e-13 + 1e-9;
  const yMin = (ay < by ? ay : by) - rPad;
  const yMax = (ay > by ? ay : by) + rPad;
  const jMin = Math.max(0, Math.floor((yMin - y0) / cell));
  const jMax = Math.min(ny - 1, Math.ceil((yMax - y0) / cell));

  for (let j = jMin; j <= jMax; j++) {
    const y = y0 + j * cell;
    const yRel = y - ay;
    let xMin: number;
    let xMax: number;
    if (dy === 0) {
      if (Math.abs(yRel) > rPad) continue;
      xMin = (ax < bx ? ax : bx) - rPad;
      xMax = (ax > bx ? ax : bx) + rPad;
    } else {
      const t0 = (yRel - rPad) / dy;
      const t1 = (yRel + rPad) / dy;
      const sMin = Math.max(0, dy > 0 ? t0 : t1);
      const sMax = Math.min(1, dy > 0 ? t1 : t0);
      if (sMin > sMax) continue;
      const xa = ax + sMin * dx;
      const xb = ax + sMax * dx;
      xMin = (xa < xb ? xa : xb) - rPad;
      xMax = (xa > xb ? xa : xb) + rPad;
    }
    const iMin = Math.max(0, Math.floor((xMin - x0) / cell));
    const iMax = Math.min(nx - 1, Math.ceil((xMax - x0) / cell));
    const yDot = yRel * dy;
    const yRelB = y - by;
    for (let i = iMin; i <= iMax; i++) {
      const x = x0 + i * cell;
      const px = x - ax;
      const rawT = len2 > 0 ? (px * dx + yDot) / len2 : 0;
      const ex = rawT <= 0 ? px : rawT >= 1 ? x - bx : px - rawT * dx;
      const ey = rawT <= 0 ? yRel : rawT >= 1 ? yRelB : yRel - rawT * dy;
      if (ex * ex + ey * ey <= r2) {
        visit(i, j);
      }
    }
  }
}
