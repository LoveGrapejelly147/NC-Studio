import type { Object3D, Vector3 } from 'three'

/**
 * Converts a world-space hit point into original stock coordinates using the
 * stock frame Group (inside spindle spin, outside child mesh rotations).
 */
export function stockHit(
  frame: Object3D | null,
  point: Vector3,
): [number, number, number] | null {
  if (!frame || !point.toArray().every(Number.isFinite)) return null
  frame.updateWorldMatrix(true, false)
  const det = frame.matrixWorld.determinant()
  if (!Number.isFinite(det) || !Number.isFinite(1 / det)) return null
  const local = frame.worldToLocal(point.clone())
  return local.toArray().every(Number.isFinite) ? [local.x, local.y, local.z] : null
}
