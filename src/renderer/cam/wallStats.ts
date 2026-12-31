function axisWeight(i: number, n: number, extent: number, cell: number): number {
  if (n === 1) { return extent; }
  if (i === 0) { return cell / 2; }
  return i === n - 1 ? extent - (n - 1.5) * cell : cell;
}

function round6(value: number): number {
  const r = Math.round(value * 1e6) / 1e6;
  return r === 0 ? 0 : r;
}

function createAcc(): { add: (v: number) => void; val: () => number } {
  let s = 0;
  let c = 0;
  const add = (v: number): void => {
    const t = s + v;
    c += Math.abs(s) >= Math.abs(v) ? s - t + v : v - t + s;
    s = t;
  };
  return { add, val: (): number => s + c };
}

export function wallStats(
  nx: number, ny: number, cell: number, width: number, length: number, thick: number,
  prior: Float64Array, wall: Float64Array, added: Float64Array, overlap: Float64Array,
): { priorMm3: number; addedMm3: number; overlapMm3: number; removedMm3: number; remainingMm3: number; throughMm2: number } {
  const [pAcc, aAcc, oAcc, wAcc, tAcc] = [createAcc(), createAcc(), createAcc(), createAcc(), createAcc()];
  for (let j = 0; j < ny; j += 1) {
    const wy = axisWeight(j, ny, length, cell);
    for (let i = 0; i < nx; i += 1) {
      const idx = j * nx + i;
      const p = prior[idx];
      const r = wall[idx];
      const a = added[idx];
      const o = overlap[idx];
      if (p === undefined || r === undefined || a === undefined || o === undefined) {
        throw new Error("网格数组长度不足");
      }
      const area = axisWeight(i, nx, width, cell) * wy;
      pAcc.add(area * p);
      aAcc.add(area * a);
      oAcc.add(area * o);
      wAcc.add(area * r);
      if (r === 0) { tAcc.add(area); }
    }
  }
  const priorMm3 = pAcc.val();
  const addedMm3 = aAcc.val();
  const remainingMm3 = wAcc.val();
  const removedMm3 = priorMm3 + addedMm3;
  if (!(Math.abs(remainingMm3 + removedMm3 - width * length * thick) <= 1e-5)) {
    throw new Error("剩余与已切除体积之和与毛坯总体积不符");
  }
  return {
    priorMm3: round6(priorMm3), addedMm3: round6(addedMm3), overlapMm3: round6(oAcc.val()),
    removedMm3: round6(removedMm3), remainingMm3: round6(remainingMm3), throughMm2: round6(tAcc.val()),
  };
}
