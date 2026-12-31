export function lowestPass(
  x: number, y: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r: number,
): number | null {
  const tol = 1e-9;
  const r2 = r * r;
  const r2Tol = r2 + tol;
  const rev = bz < az;
  const x0 = rev ? bx : ax;
  const y0 = rev ? by : ay;
  const z0 = rev ? bz : az;
  const x1 = rev ? ax : bx;
  const y1 = rev ? ay : by;
  const z1 = rev ? az : bz;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const qax = x - x0;
  const qay = y - y0;
  if (dx === 0 && dy === 0) return qax * qax + qay * qay <= r2Tol ? z0 : null;
  const rawLenSq = dx * dx + dy * dy;
  const scale = rawLenSq < 1e-290 ? 2 ** 960 : 1;
  const sx = dx * scale;
  const sy = dy * scale;
  const sLenSq = scale === 1 ? rawLenSq : sx * sx + sy * sy;
  const dot = qax * sx + qay * sy;
  if (dot <= 0) return qax * qax + qay * qay <= r2Tol ? z0 : null;
  const qbx = x - x1;
  const qby = y - y1;
  const dotB = qbx * sx + qby * sy;
  if (dotB >= 0) {
    const dB2 = qbx * qbx + qby * qby;
    if (dB2 > r2Tol) return null;
    if (dB2 >= r2) return z1;
  }
  const sLen = Math.sqrt(sLenSq);
  const cross = dot <= -dotB ? qax * sy - qay * sx : qbx * sy - qby * sx;
  const ad = Math.abs(cross) / sLen;
  const rem = (r - ad) * (r + ad);
  if (dotB < 0) {
    if (rem < -tol) return null;
    if (rem <= 0) return z0 + (dot / (dot - dotB)) * dz;
  }
  if (dz === 0) return z0;
  const len = sLen / scale;
  const t = (dot / sLen - (rem > 0 ? Math.sqrt(rem) : 0)) / len;
  return t <= 0 ? z0 : t >= 1 ? z1 : z0 + t * dz;
}
