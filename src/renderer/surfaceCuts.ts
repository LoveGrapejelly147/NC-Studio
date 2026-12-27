const MIN_RADIUS_DROP = 1e-7

export function surfaceCuts(
  history: readonly { index: number; radius: number }[],
  original: number,
  picked: number,
  tolerance: number,
): number[] {
  if (
    !Number.isFinite(original) ||
    original <= 0 ||
    !Number.isFinite(picked) ||
    picked < 0 ||
    !Number.isFinite(tolerance) ||
    tolerance < 0
  ) {
    return []
  }

  const length = history.length
  if (length === 0) {
    return []
  }

  const credited: number[] = []
  let minRadius = original
  let prevIndex = -1
  let finalRadius = original

  for (let i = 0; i < length; i += 1) {
    const entry = history[i]
    if (entry === undefined) {
      return []
    }

    const { index, radius } = entry
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index <= prevIndex ||
      !Number.isFinite(radius) ||
      radius < 0
    ) {
      return []
    }

    prevIndex = index
    finalRadius = radius

    if (radius < minRadius - MIN_RADIUS_DROP) {
      credited.push(index)
      minRadius = radius
    }
  }

  if (Math.abs(picked - finalRadius) > tolerance) {
    return []
  }

  return credited
}
