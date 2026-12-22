/**
 * Where the targeting pod hangs and which parts of its own aircraft can get in
 * the way, as boxes in body axes (+x nose, +y right, +z down, metres).
 */
import type { Vec3 } from '../types/common'

export interface BodyBox { min: Vec3; max: Vec3 }
export interface PodMount {
  eyeBody: Vec3
  boxes: readonly BodyBox[]
}

/** A-10C: on station W2 under the right wing, outboard of the right gear pod. */
const A10_POD_MOUNT: PodMount = {
  eyeBody: [1.0, 5.6, 1.15],
  boxes: [
    { min: [-7, -0.9, -0.9], max: [7, 0.9, 0.9] },       // fuselage
    { min: [-1.6, -8.7, 0.3], max: [1.4, 8.7, 0.56] },   // wing
    { min: [-1, 1.9, 0.5], max: [1.8, 2.5, 1.25] },      // right gear pod
  ],
}

/** Everyone else: under the fuselage centreline. */
const CENTRELINE_POD_MOUNT: PodMount = {
  eyeBody: [0, 0, 2.5],
  boxes: [{ min: [-8, -1.2, -1.2], max: [8, 1.2, 1.2] }],
}

export function podMountFor(aircraftId: string): PodMount {
  return aircraftId === 'a10c' ? A10_POD_MOUNT : CENTRELINE_POD_MOUNT
}

/** True when a ray from the pod's eye along `dirBody` runs into the airframe. */
export function bodyBlocks(mount: PodMount, dirBody: Vec3): boolean {
  return mount.boxes.some(box => {
    let near = 0, far = Infinity
    for (let axis = 0; axis < 3; axis++) {
      const origin = mount.eyeBody[axis]!, dir = dirBody[axis]!
      if (Math.abs(dir) < 1e-9) {
        if (origin < box.min[axis]! || origin > box.max[axis]!) return false
        continue
      }
      const a = (box.min[axis]! - origin) / dir
      const b = (box.max[axis]! - origin) / dir
      near = Math.max(near, Math.min(a, b))
      far = Math.min(far, Math.max(a, b))
    }
    return near <= far
  })
}
