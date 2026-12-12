import type { ControlInputs } from '../../types/aircraft'
import type { AIAircraft } from '../AIAircraft'
import type { Aircraft } from '../../entities/Aircraft'
import { clamp } from '../../utils/MathUtils'
import { neutralControls } from '../../input/neutralControls'
import { getAGLM } from '../../scene/TerrainHeight'

/** Leader ground speed (m/s) that counts as "rolling": the wingman releases brakes. */
const LEADER_ROLLING_MS = 8
/** Rotate at this IAS. */
const ROTATE_KTS = 150
const ROTATE_PITCH_DEG = 10
const CLIMB_PITCH_DEG = 12
/** Gear up once this high with a positive climb. */
const GEAR_UP_AGL_M = 15
const FLAPS_UP_AGL_M = 120
/** Takeoff is over here: the wingman hands over to its next behaviour. */
const HANDOVER_AGL_M = 400
const HANDOVER_KTS = 260

/**
 * Wingman formation takeoff.
 *
 * Holds the brakes until the leader starts rolling, then runs full power down
 * its own line on the runway, rotates, cleans up gear and flaps, and climbs out
 * wings level before handing over to `afterTakeoffBehavior` (rejoin by default).
 *
 * The runway heading and lateral line are the ones the wingman was spawned on.
 * Gear and flaps are set directly: the AI has no gear handle of its own.
 */
export function takeoff(self: AIAircraft, leader: Aircraft, _dt: number): ControlInputs {
  const s = self.state
  const lineE = self.initPositionNED[1]

  if (s.onGround && !self.takeoffRolling) {
    const lv = leader.state.velocityNED
    const leaderRolling = Math.hypot(lv[0], lv[1]) > LEADER_ROLLING_MS || !leader.state.onGround
    if (!leaderRolling) return neutralControls({ throttle: 0, brakeHeld: true })
    self.takeoffRolling = true
  }

  if (s.onGround) {
    // Runway heading is north: steer the nosewheel back onto the spawn line.
    const hdgErrDeg = ((s.headingDeg + 540) % 360) - 180
    const lateralErrM = s.positionNED[1] - lineE
    const yaw = clamp(-hdgErrDeg * 0.15 - lateralErrM * 0.05, -1, 1)
    const pitch = s.iasKts >= ROTATE_KTS ? clamp((ROTATE_PITCH_DEG - s.pitchDeg) / 8, -0.2, 0.6) : 0
    return neutralControls({ throttle: 1, yaw, pitch, roll: clamp(-s.rollDeg / 10, -1, 1) })
  }

  const agl = getAGLM(s.positionNED)
  if (agl > GEAR_UP_AGL_M && s.vviMps > 1) s.gearDown = false
  if (agl > FLAPS_UP_AGL_M) s.flaps = 0

  if (agl > HANDOVER_AGL_M && s.iasKts > HANDOVER_KTS) {
    self.behavior = self.afterTakeoffBehavior
  }

  return neutralControls({
    throttle: 1,
    pitch: clamp((CLIMB_PITCH_DEG - s.pitchDeg) / 8, -0.4, 0.6),
    roll: clamp(-s.rollDeg / 15, -1, 1),
  })
}
