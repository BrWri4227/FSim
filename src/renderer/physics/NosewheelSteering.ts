import { clamp } from '../utils/MathUtils'

/** Full lock at walking speed, radians. */
export const NOSEWHEEL_MAX_RAD = 40 * Math.PI / 180
const TYRE_LATERAL_ACCEL_MS2 = 3
const MAX_YAW_RATE_RAD = 25 * Math.PI / 180

/** Fraction of available steering travel. A key press takes just over half
 * a second to reach full lock. Reversals must pass back through centre. */
export function stepSteering(travel: number, pedal: number, dt: number): number {
  const input = clamp(pedal, -1, 1)
  const target = input * (0.55 + 0.45 * input * input)
  const step = (target === 0 ? 3 : 1.8) * dt
  return travel + clamp(target - travel, -step, step)
}

/** Schedule the available wheel angle before applying travel so that small
 * corrections never saturate at the full-pedal turn rate on a fast roll. */
export function nosewheelSteering(travel: number, forwardSpeedMS: number, wheelbaseM: number, grip = 1) {
  const speed = Math.abs(forwardSpeedMS)
  const base = Math.max(1, wheelbaseM)
  const limit = speed === 0 ? MAX_YAW_RATE_RAD : Math.min(MAX_YAW_RATE_RAD, TYRE_LATERAL_ACCEL_MS2 * grip / speed)
  const lock = speed === 0 ? NOSEWHEEL_MAX_RAD : Math.min(NOSEWHEEL_MAX_RAD, Math.atan(limit * base / speed))
  const angle = clamp(travel, -1, 1) * lock
  return { angle, yawRate: forwardSpeedMS * Math.tan(angle) / base }
}
