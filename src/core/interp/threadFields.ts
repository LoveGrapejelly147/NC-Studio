/** FANUC 0i-F B-64604EN-1/01, two-block G76 only. Reject ambiguous teaching inputs.
 * Preserve 00, which the helical renderer cannot draw. No machine defaults or alarm IDs. */
export function threadFields(
  p: number
): { repeats: number; chamfer: number; angle: number } | null {
  if (!Number.isSafeInteger(p) || p < 0 || p > 999999) {
    return null
  }

  const repeats = Math.floor(p / 10000)
  if (repeats < 1 || repeats > 99) {
    return null
  }

  const chamfer = (Math.floor(p / 100) % 100) / 10
  const angle = p % 100

  if (![0, 29, 30, 55, 60, 80].includes(angle)) return null

  return { repeats, chamfer, angle }
}
