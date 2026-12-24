import * as THREE from 'three'

/**
 * Copy a material off a jet for a piece that has left it, with nothing clipped.
 *
 * The player's exterior carries the first-person clipping planes. They are
 * parked here rather than removed: a different plane count is a different
 * shader, and compiling it freezes the frame the piece breaks away.
 */
export function cloneUnclipped<T extends THREE.Material>(source: T): T {
  const copy = source.clone()
  copy.clippingPlanes = source.clippingPlanes?.map(() => new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e12)) ?? null
  return copy
}
