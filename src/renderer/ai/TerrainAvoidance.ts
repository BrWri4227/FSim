import type { ControlInputs } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { clamp } from '../utils/MathUtils'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'

/**
 * Terrain avoidance for every AI pilot, applied on top of whatever the
 * behaviour asked for.
 *
 * No behaviour knew the ground existed. BVR points the nose at its target, so a
 * bandit chasing a player who is still on the runway dives straight at the
 * airfield; a radar notch descends 2500 ft below where it spawned, whatever is
 * under it; a wave spawned at runway height 45 km north starts inside a hill.
 * Rather than teach each behaviour about terrain, the brain passes every control
 * frame through here, so every current and future behaviour inherits it.
 *
 * Two layers:
 *   - SOFT: the projected flight path comes within {@link SOFT_CLEARANCE_M} of
 *     the ground. Bank is limited and the stick is not allowed to command less
 *     climb than the path needs, but the behaviour keeps steering.
 *   - RECOVER: impact is closer than the aircraft can pull out of. Wings level,
 *     full aft stick, full power, weapons held, until climbing clear. Latched so
 *     it does not hand control back mid pull-out and dive in again.
 */

/** Never plan to pass closer than this to the ground. */
export const MIN_CLEARANCE_M = 150
/** Start shaping the behaviour's commands when the path gets this close. */
export const SOFT_CLEARANCE_M = 450
/** How far ahead the straight-line flight path is checked (s). */
const LOOKAHEAD_S = 20
const LOOKAHEAD_STEP_S = 1
/** Load the recovery estimate assumes (g). Conservative versus the jets' limits. */
const RECOVERY_G = 5
/** Pilot reaction before the pull starts (s). */
const REACTION_S = 1
/** Roll rate assumed while rolling wings level (deg/s). */
const ROLL_RATE_DEG_S = 120
/** Bank allowed while terrain is shaping the commands. */
const SOFT_MAX_BANK_DEG = 50
const G = 9.81

export interface TerrainAvoidanceSubject {
  state: {
    positionNED: Vec3
    velocityNED: Vec3
    rollDeg: number
    vviMps: number
  }
  /** Latched hard recovery in progress. */
  terrainRecovery: boolean
}

export type TerrainSampler = (positionNED: readonly [number, number, number]) => number

export interface TerrainAssessment {
  /** Smallest predicted clearance (m) on the straight-line path within the lookahead. */
  minClearanceM: number
  /** Time (s) along the path at which that minimum occurs. */
  minClearanceAtS: number
  /** Smallest predicted clearance within the time it takes to recover. */
  recoveryClearanceM: number
  /** Altitude (m) lost between now and level flight in a max-effort pull-out. */
  recoveryLossM: number
  /** Height above the ground right now (m). */
  aglM: number
}

/** Project the current velocity forward and measure clearance against the terrain. */
export function assessTerrain(
  self: TerrainAvoidanceSubject,
  sample: TerrainSampler = getTerrainHeightAtNED,
): TerrainAssessment {
  const [n, e, d] = self.state.positionNED
  const [vn, ve, vd] = self.state.velocityNED
  const speed = Math.max(Math.hypot(vn, ve, vd), 50)

  // Time and altitude needed to roll level and pull the flight path back to the horizon.
  const diveRad = Math.max(0, Math.asin(clamp(vd / speed, -1, 1)))
  const rollS = Math.min(Math.abs(self.state.rollDeg), 180) / ROLL_RATE_DEG_S
  const pullRateRadS = (G * (RECOVERY_G - 1)) / speed
  const pullS = diveRad / pullRateRadS
  const radiusM = (speed * speed) / (G * (RECOVERY_G - 1))
  const sinkMS = Math.max(0, vd)
  const recoveryLossM = sinkMS * (REACTION_S + rollS) + radiusM * (1 - Math.cos(diveRad))
  const recoveryS = REACTION_S + rollS + pullS

  const aglM = -d - sample(self.state.positionNED)
  let minClearanceM = aglM
  let minClearanceAtS = 0
  let recoveryClearanceM = aglM
  // Check the recovery window plus a few seconds of margin, and at least far
  // enough for a hill in front of a level jet to register.
  const recoveryWindowS = recoveryS + 4
  for (let t = LOOKAHEAD_STEP_S; t <= LOOKAHEAD_S; t += LOOKAHEAD_STEP_S) {
    const p: Vec3 = [n + vn * t, e + ve * t, d + vd * t]
    const clearance = -p[2] - sample(p)
    if (clearance < minClearanceM) {
      minClearanceM = clearance
      minClearanceAtS = t
    }
    if (t <= recoveryWindowS && clearance < recoveryClearanceM) recoveryClearanceM = clearance
  }

  return { minClearanceM, minClearanceAtS, recoveryClearanceM, recoveryLossM, aglM }
}

/**
 * Shape a behaviour's controls so the aircraft does not fly into the ground.
 * Updates `self.terrainRecovery`.
 */
export function applyTerrainAvoidance(
  self: TerrainAvoidanceSubject,
  controls: ControlInputs,
  sample: TerrainSampler = getTerrainHeightAtNED,
): ControlInputs {
  const a = assessTerrain(self, sample)
  const roll = self.state.rollDeg
  const vvi = self.state.vviMps

  const mustRecover =
    a.recoveryClearanceM < MIN_CLEARANCE_M ||
    a.aglM - a.recoveryLossM < MIN_CLEARANCE_M

  if (mustRecover) {
    self.terrainRecovery = true
  } else if (self.terrainRecovery && vvi > 0 && a.minClearanceM > SOFT_CLEARANCE_M) {
    self.terrainRecovery = false
  }

  if (self.terrainRecovery) {
    // Roll the lift vector up first; pulling while inverted pulls into the ground.
    const absRoll = Math.abs(roll)
    const pitch = absRoll < 60 ? 1 : absRoll < 100 ? 0.3 : 0
    return {
      ...controls,
      pitch,
      roll: clamp(-roll / 25, -1, 1),
      yaw: 0,
      throttle: 1,
      fireGun: false,
      fireMissile: false,
    }
  }

  const softDeficitM = SOFT_CLEARANCE_M - Math.min(a.minClearanceM, a.aglM)
  if (softDeficitM <= 0) return controls

  // Extra climb rate needed to arrive at the closest point with the soft margin.
  const tS = Math.max(a.minClearanceAtS, 3)
  const neededVviMS = vvi + softDeficitM / tS
  const climbPitch = clamp((neededVviMS - vvi) * 0.04 + 0.05, 0, 0.9)

  // Keep the bank shallow enough that aft stick still climbs.
  let rollCmd = controls.roll
  if (Math.abs(roll) > SOFT_MAX_BANK_DEG) {
    rollCmd = clamp((Math.sign(roll) * SOFT_MAX_BANK_DEG - roll) / 20, -1, 1)
  }
  return { ...controls, pitch: Math.max(controls.pitch, climbPitch), roll: rollCmd }
}

/** Highest terrain under a spawn point must sit this far below the aircraft. */
export const MIN_SPAWN_AGL_M = 1000

/** Lift a spawn point clear of the terrain under it. Mutates and returns `positionNED`. */
export function liftSpawnClearOfTerrain(
  positionNED: Vec3,
  sample: TerrainSampler = getTerrainHeightAtNED,
): Vec3 {
  const floorD = -(sample(positionNED) + MIN_SPAWN_AGL_M)
  if (positionNED[2] > floorD) positionNED[2] = floorD
  return positionNED
}
