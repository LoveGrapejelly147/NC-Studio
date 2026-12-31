interface DepthDeviation {
  total: number; over: number; under: number; maxOver: number; maxUnder: number;
  first: number | null; worst: number | null; sumOver: number; sumUnder: number;
}

export function compareDepths(reference: ArrayLike<number>, measured: ArrayLike<number>, tolerance: number): DepthDeviation {
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1) {
    throw new Error("公差必须为0到1之间的有限实数");
  }
  const total = reference.length;
  const measuredLength = measured.length;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(measuredLength) || total < 1 || total > 500000 || total !== measuredLength) {
    throw new Error("数组长度必须为1到500000的安全整数且参考与实测长度相等");
  }
  let over = 0;
  let under = 0;
  let maxOverMillionths = 0;
  let maxUnderMillionths = 0;
  let sumOverMillionths = 0;
  let sumUnderMillionths = 0;
  let first: number | null = null;
  let worst: number | null = null;
  let worstMillionths = 0;
  for (let i = 0; i < total; i += 1) {
    const ref = reference[i];
    const meas = measured[i];
    if (!(i in reference) || !(i in measured) || ref === undefined || meas === undefined || !Number.isFinite(ref) || !Number.isFinite(meas) || ref < 0 || ref > 100000 || meas < 0 || meas > 100000) {
      throw new Error("深度数据存在缺失项或超出0到100000的有限实数范围");
    }
    const deltaMillionths = Math.round((meas - ref) * 1e6);
    if (Math.abs(deltaMillionths / 1e6) <= tolerance) {
      continue;
    }
    const magnitudeMillionths = Math.abs(deltaMillionths);
    if (first === null) {
      first = i;
    }
    if (magnitudeMillionths > worstMillionths) {
      worst = i;
      worstMillionths = magnitudeMillionths;
    }
    if (deltaMillionths > 0) {
      over += 1;
      maxOverMillionths = Math.max(maxOverMillionths, magnitudeMillionths);
      if (magnitudeMillionths > Number.MAX_SAFE_INTEGER - sumOverMillionths) {
        throw new Error("过切偏差总和超出安全整数范围");
      }
      sumOverMillionths += magnitudeMillionths;
    } else {
      under += 1;
      maxUnderMillionths = Math.max(maxUnderMillionths, magnitudeMillionths);
      if (magnitudeMillionths > Number.MAX_SAFE_INTEGER - sumUnderMillionths) {
        throw new Error("欠切偏差总和超出安全整数范围");
      }
      sumUnderMillionths += magnitudeMillionths;
    }
  }
  return {
    total, over, under, maxOver: maxOverMillionths / 1e6, maxUnder: maxUnderMillionths / 1e6,
    first, worst, sumOver: sumOverMillionths / 1e6, sumUnder: sumUnderMillionths / 1e6,
  };
}
