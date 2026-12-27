function sampleDepth(centerZ: number, signedLead: number, u: number, depthAt: (z: number) => number): number {
  const d = depthAt(centerZ + signedLead * u)
  return Number.isFinite(d) && d > 0 ? d : 0
}

/** Find the crest offset along one flank, sampling the envelope at the actual crossing. */
export function flankOffset(
  centerZ: number,
  direction: 1 | -1,
  lead: number,
  halfFlat: number,
  tanHalf: number,
  depthAt: (z: number) => number,
): number {
  if (
    !Number.isFinite(centerZ) ||
    !Number.isFinite(lead) || lead <= 0 ||
    !Number.isFinite(halfFlat) || halfFlat < 0 || halfFlat >= 0.5 ||
    !Number.isFinite(tanHalf) || tanHalf <= 0
  ) return halfFlat

  const signedLead = direction * lead
  const d0 = sampleDepth(centerZ, signedLead, halfFlat, depthAt)
  if (d0 === 0) return halfFlat

  const uEst = halfFlat + (d0 * tanHalf) / lead
  const uProbe = uEst < 0.5 ? uEst : 0.5
  const dProbe = sampleDepth(centerZ, signedLead, uProbe, depthAt)
  if (dProbe === d0 || (Math.abs(dProbe - d0) <= 1e-12 * d0)) return uProbe

  const probeCrossed = ((uProbe - halfFlat) * lead) / tanHalf >= dProbe
  const searchMax = probeCrossed ? uProbe : 0.5
  let lo = halfFlat
  let hi = -1
  for (let i = 1; i <= 16; i++) {
    if (i === 16 && searchMax === uProbe) {
      if (probeCrossed) hi = uProbe
      break
    }
    const u = i === 16 ? searchMax : halfFlat + ((searchMax - halfFlat) * i) / 16
    if (((u - halfFlat) * lead) / tanHalf >= sampleDepth(centerZ, signedLead, u, depthAt)) {
      hi = u
      break
    }
    lo = u
  }
  if (hi < 0) return 0.5

  for (let iter = 0; iter < 18 && hi - lo > 1e-9; iter++) {
    const mid = 0.5 * (lo + hi)
    if (((mid - halfFlat) * lead) / tanHalf >= sampleDepth(centerZ, signedLead, mid, depthAt)) hi = mid
    else lo = mid
  }
  return hi
}
