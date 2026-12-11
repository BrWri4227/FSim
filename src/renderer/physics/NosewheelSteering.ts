/**
 * Nosewheel steering.
 *
 * On the ground the jet used to turn only by rudder aerodynamics, which the
 * weight-on-wheels yaw damper then cancelled: ten seconds of full rudder at
 * taxi speed turned it less than a degree. You could not line up, turn off the
 * runway, or taxi at all.
 *
 * The pedals now steer the nosewheel. The yaw rate is the bicycle-model rate
 * for that wheel angle, capped by how hard the tyres can push sideways — so a
 * jet at walking pace turns about its main gear, and one at rotation speed only
 * corrects its line.
 */

/** Full-pedal nosewheel deflection, radians. */
export const NOSEWHEEL_MAX_RAD = 40 * Math.PI / 180
/** Sideways acceleration the tyres will give before skidding, m/s². */
const TYRE_LATERAL_ACCEL_MS2 = 3
/** Hard cap on steered yaw rate, rad/s. */
const MAX_YAW_RATE_RAD = 25 * Math.PI / 180

/**
 * Body yaw rate (rad/s, + = nose right) from pedal input (−1..1, + = right),
 * along-track speed (m/s, negative when rolling backwards) and the nose-to-
 * mains wheelbase.
 */
export function nosewheelYawRate(pedal: number, forwardSpeedMS: number, wheelbaseM: number): number {
  const delta = Math.max(-1, Math.min(1, pedal)) * NOSEWHEEL_MAX_RAD
  const kinematic = forwardSpeedMS * Math.tan(delta) / Math.max(1, wheelbaseM)
  const speed = Math.abs(forwardSpeedMS)
  const limit = Math.min(MAX_YAW_RATE_RAD, speed > 0.1 ? TYRE_LATERAL_ACCEL_MS2 / speed : MAX_YAW_RATE_RAD)
  return Math.max(-limit, Math.min(limit, kinematic))
}
