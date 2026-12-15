import type { ControlInputs } from '../../types/aircraft'
import type { AIAircraft } from '../AIAircraft'
import { clamp } from '../../utils/MathUtils'
import { RUNWAY_ELEV_M } from '../../scene/TerrainHeight'
import { flyVelocity } from './FlightDirector'

/** The home field: the runway is centred on the world origin (BASE waypoint). */
export const HOME_BASE_NE: readonly [number, number] = [0, 0]
/** Transit altitude (m MSL) while still far from the field. */
const CRUISE_ALT_M = 6000
/** Inside this range the wingman starts down to the overhead. */
const DESCENT_RANGE_M = 25_000
/** Holding overhead: altitude above the field and orbit radius. */
const OVERHEAD_AGL_M = 1500
export const ORBIT_RADIUS_M = 4000
/** Radial correction onto the orbit: full strength at this much off the circle. */
const ORBIT_CAPTURE_M = 1500
/** True airspeed in transit and in the hold (m/s). */
const CRUISE_TAS_MS = 230
const HOLD_TAS_MS = 180
const CLIMB_GAIN = 0.05
const MAX_VERTICAL_MS = 20

/**
 * Return to base: fly home at transit altitude, let down inside 25 km and hold
 * a left-hand orbit over the field.
 *
 * RTB used to be FLY_STRAIGHT: wings level on whatever heading the call caught
 * it on, at the altitude it spawned at — runway height for a scramble wingman,
 * so it went looking for the ground. The AI has no landing logic, so it holds
 * overhead rather than recovering.
 */
export function returnToBase(self: AIAircraft, dt: number): ControlInputs {
  const p = self.state.positionNED
  const toN = HOME_BASE_NE[0] - p[0]
  const toE = HOME_BASE_NE[1] - p[1]
  const dist = Math.hypot(toN, toE)

  const altTarget = dist > DESCENT_RANGE_M ? CRUISE_ALT_M : RUNWAY_ELEV_M + OVERHEAD_AGL_M
  const vD = -clamp((altTarget - self.state.altitudeM) * CLIMB_GAIN, -MAX_VERTICAL_MS, MAX_VERTICAL_MS)

  let dirN: number, dirE: number, speed: number
  let turnRateFF = 0
  if (dist > ORBIT_RADIUS_M * 2) {
    dirN = toN / dist
    dirE = toE / dist
    speed = CRUISE_TAS_MS
  } else {
    // Orbit vector field: tangent for a left-hand (anticlockwise) hold, plus a
    // radial pull back onto the circle.
    const uN = dist > 1 ? -toN / dist : 1
    const uE = dist > 1 ? -toE / dist : 0
    const radial = clamp((dist - ORBIT_RADIUS_M) / ORBIT_CAPTURE_M, -1, 1)
    dirN = uE - radial * uN
    dirE = -uN - radial * uE
    const n = Math.hypot(dirN, dirE)
    dirN /= n
    dirE /= n
    speed = HOLD_TAS_MS
    // Anticlockwise from above is a left turn: negative turn rate.
    turnRateFF = -speed / ORBIT_RADIUS_M
  }

  return flyVelocity(self, [dirN * speed, dirE * speed, vD], dt, { maxBankDeg: 45, turnRateFF })
}
