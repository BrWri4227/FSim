/**
 * Guided bombs (WPN-07, WPN-09): the steering that turns a falling bomb's flight
 * path toward a point, on top of the same drag and gravity the free-fall bombs
 * fly, and what a laser bomb's seeker sees of the coded spots (D-12).
 */
import type { Vec3 } from '../types/common'
import type { BombSpec } from '../data/weapons/bombs'
import { bombAcceleration } from './BombBallistics'
import type { Marks } from '../battlefield/Marks'
import { hasTerrainLOS, type HeightAt } from '../battlefield/TerrainLOS'

/** Half the laser seeker's view about the flight path (deg), and its reach (m). */
const SEEKER_HALF_FOV_DEG = 60
const SEEKER_RANGE_M = 15_000
/** A spot lies on the ground: look a little above it, and let the line skim. */
const SPOT_RAISE_M = 2
const SPOT_CLEARANCE_M = 0.5

/** How long before impact the pod lases by itself for a falling laser bomb (D-09). */
export const AUTO_LASE_SEC = 10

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

/**
 * The spot on `code` in a falling bomb's view now, or null: outside the cone
 * about its flight path, out of reach, behind terrain or on another code.
 */
export function seekSpot(
  marks: Marks, code: number, positionNED: Vec3, velocityNED: Vec3, heightAt: HeightAt,
): Vec3 | null {
  return marks.visibleLaser({
    code,
    positionNED,
    axisNED: velocityNED,
    halfFovDeg: SEEKER_HALF_FOV_DEG,
    maxRangeM: SEEKER_RANGE_M,
    sees: p => hasTerrainLOS(positionNED, [p[0], p[1], p[2] - SPOT_RAISE_M], heightAt, { clearanceM: SPOT_CLEARANCE_M }),
  })?.positionNED ?? null
}
