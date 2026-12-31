export function faceLevels(depth: number): number[] {
  const tenths = Math.round(depth * 10);
  if (!Number.isFinite(depth) || Math.abs(depth - tenths / 10) > 1e-8 || tenths < 3 || tenths > 30) {
    throw new Error("端面切削深度须为0.3至3毫米间0.1毫米网格上的有限值");
  }
  const semi = tenths - 2;
  const levels: number[] = [];
  for (let rough = 10; rough < semi; rough += 10) {
    levels.push(rough / 10);
  }
  levels.push(semi / 10, tenths / 10);
  return levels;
}

export function measureFace(radii: Float32Array, cell: number): number {
  if (!Number.isFinite(cell) || cell <= 0) {
    throw new Error("采样步距须为正有限数值");
  }
  if (radii.length < 2 || radii.length > 5000) {
    throw new Error("端面轮廓采样点数须在2至5000范围内");
  }
  let cleared = 0;
  let kept = 0;
  for (const radius of radii) {
    if (!Number.isFinite(radius) || radius < 0) {
      throw new Error("轮廓半径须全部为非负有限数值");
    }
    if (radius <= 1e-6) {
      if (kept > 0) {
        throw new Error("剩余材料区后不可再次出现已切削采样");
      }
      cleared += 1;
    } else {
      kept += 1;
    }
  }
  if (cleared < 2 || kept === 0) {
    throw new Error("端面轮廓须以至少两个已切削采样起始并保留正半径材料");
  }
  return Math.round((cleared - 1) * cell * 1e6) / 1e6;
}
