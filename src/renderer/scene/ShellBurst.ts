import type * as THREE from 'three'
import type { Vec3 } from '../types/common'
import { getTrailFields } from './TrailSmoke'

/**
 * A small cannon shell destroying itself in the air: a spark and a grey puff.
 * Drawn well over life size, as it happens a kilometre or two from the jet.
 */
export function shellBurst(scene: THREE.Scene, p: Vec3): void {
  const f = getTrailFields(scene)
  if (f.frozen) return
  const at = { x: p[1], y: -p[2], z: -p[0], vx: 0, vz: 0 }
  const shade = 0.6 + Math.random() * 0.12
  f.smoke.spawn({
    ...at, vy: 0.5,
    life: 2.5 + Math.random() * 1.5, fadeIn: 0.05,
    size0: 4, size1: 16,
    r: shade, g: shade, b: shade, alpha: 0.85,
    drag: 1, rise: 0.3,
  })
  f.fire.spawn({
    ...at, vy: 0,
    life: 0.2, fadeIn: 0.001, hold: 0.4, size0: 9, size1: 4,
    r: 1, g: 0.75, b: 0.4, alpha: 1,
  })
}
