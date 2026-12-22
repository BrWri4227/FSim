/**
 * Guided bomb steering (WPN-07, WPN-09): the fins turn the flight path toward a
 * point, on top of the same drag and gravity the free-fall bombs fly.
 */
import type { Vec3 } from '../types/common'
import type { BombSpec } from '../data/weapons/bombs'
import { bombAcceleration } from './BombBallistics'

/** Navigation gain on the predicted miss. */
const STEER_GAIN = 3
/** Largest turning acceleration the fins give (m/s^2). */
const STEER_CAP = 30

/**
 * Turning acceleration that takes a falling bomb onto `targetNED`: it predicts
 * where the bomb would pass with no more steering and corrects that miss across
 * the flight path, so steering never adds forward speed. Time to go comes from
 * the vertical fall. Zero once the bomb is below the target.
 */
export function steerAccel(spec: BombSpec, p: Vec3, v: Vec3, targetNED: Vec3): Vec3 {
  const r: Vec3 = [targetNED[0] - p[0], targetNED[1] - p[1], targetNED[2] - p[2]]   // NED: r[2] > 0 is below
  const speed = Math.hypot(v[0], v[1], v[2])
  if (r[2] <= 0 || speed < 1) return [0, 0, 0]
  const a = bombAcceleration(spec, p, v)
  const az = Math.max(1, a[2])
  const tgo = Math.max(0.5, (-v[2] + Math.sqrt(v[2] * v[2] + 2 * az * r[2])) / az)
  const miss = (i: 0 | 1 | 2): number => r[i] - v[i] * tgo - 0.5 * a[i] * tgo * tgo
  const zem: Vec3 = [miss(0), miss(1), miss(2)]
  const u: Vec3 = [v[0] / speed, v[1] / speed, v[2] / speed]
  const along = zem[0] * u[0] + zem[1] * u[1] + zem[2] * u[2]
  const lateral = (i: 0 | 1 | 2): number => STEER_GAIN * (zem[i] - along * u[i]) / (tgo * tgo)
  const c: Vec3 = [lateral(0), lateral(1), lateral(2)]
  const m = Math.hypot(c[0], c[1], c[2])
  return m > STEER_CAP ? [c[0] * STEER_CAP / m, c[1] * STEER_CAP / m, c[2] * STEER_CAP / m] : c
}
