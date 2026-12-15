import * as THREE from 'three'

export function speedFovOffset(knots: number, current: number, dt: number): number {
  const t = THREE.MathUtils.smoothstep(knots, 120, 650)
  return THREE.MathUtils.lerp(current, 9 * t, 1 - Math.exp(-2 * dt))
}

/** How quickly the chase view swings round to the nose (1/s). */
const FOLLOW_RATE = 8
/** How quickly the view rolls back level once away from vertical (1/s). */
const LEVEL_RATE = 1.5
const WORLD_UP = new THREE.Vector3(0, 1, 0)

/**
 * The chase camera's reference frame. It follows the nose so the target ahead
 * stays ahead, and carries its own up vector so a loop does not whip the view
 * round when the nose passes through vertical.
 */
export class ChaseFrame {
  readonly forward = new THREE.Vector3(0, 0, -1)
  readonly up = new THREE.Vector3(0, 1, 0)
  readonly right = new THREE.Vector3(1, 0, 0)
  private initialized = false

  update(nose: THREE.Vector3, dt: number, followRate = FOLLOW_RATE): void {
    const target = nose.clone().normalize()
    if (!this.initialized) {
      this.forward.copy(target)
      this.initialized = true
    } else {
      const swing = new THREE.Quaternion().setFromUnitVectors(this.forward, target)
      const step = new THREE.Quaternion().slerp(swing, 1 - Math.exp(-followRate * dt))
      this.forward.applyQuaternion(step).normalize()
      this.up.applyQuaternion(step)
    }

    // Ease toward level, except near vertical where "level" is undefined.
    const level = WORLD_UP.clone().addScaledVector(this.forward, -WORLD_UP.dot(this.forward))
    if (level.lengthSq() > 0.1) this.up.lerp(level.normalize(), 1 - Math.exp(-LEVEL_RATE * dt))

    this.up.addScaledVector(this.forward, -this.up.dot(this.forward)).normalize()
    this.right.crossVectors(this.forward, this.up).normalize()
  }

  /** Camera offset from the aircraft for an orbit angle measured from dead astern. */
  offset(azimuth: number, elevation: number, distance: number): THREE.Vector3 {
    return new THREE.Vector3()
      .addScaledVector(this.right, Math.sin(azimuth) * Math.cos(elevation))
      .addScaledVector(this.up, Math.sin(elevation))
      .addScaledVector(this.forward, -Math.cos(azimuth) * Math.cos(elevation))
      .multiplyScalar(distance)
  }
}
