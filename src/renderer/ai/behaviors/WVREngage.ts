import type { ControlInputs } from '../../types/aircraft'
import type { AIAircraft } from '../AIAircraft'
import type { Aircraft } from '../../entities/Aircraft'
import { v3sub, v3len, v3add, v3scale, quatRotateVec, quatConjugate, RAD2DEG, clamp } from '../../utils/MathUtils'
import { neutralControls } from '../../input/neutralControls'
import { solveGunLead } from '../../physics/Ballistics'
import { gunTier } from '../../weapons/GunSight'
import { isAirframeLost } from '../../types/damage'
import type { GunSystem } from '../../weapons/GunSystem'

const MERGE_RANGE_M = 5000
const IR_FIRE_RANGE_M = 3500
const GUN_RANGE_M = 1200
const IR_AZ_LIMIT_DEG = 35
const GUN_AZ_LIMIT_DEG = 8
const EXTEND_CLOSURE_MS = 70   // pull vertical when closing this fast inside gun range

/** Exported so BVREngage can delegate at merge range. */
export const WVR_MERGE_RANGE_M = MERGE_RANGE_M

/**
 * WVR / merge engagement:
 *   1. ENERGY  — extend vertically when about to overshoot; max AB when slow
 *   2. IR SHOT  — inside ~3.5 km, aspect < 35°, fire IR missile
 *   3. GUN TRACK — lead-computed pipper inside ~1.2 km
 */
export function pursuitMode(range: number, closure: number, targetAhead: boolean, overshootClosure = EXTEND_CLOSURE_MS): 'lead' | 'pure' | 'lag' {
  if (targetAhead && range < 1800 && closure > overshootClosure) return 'lag'
  if (targetAhead && range > 800) return 'lead'
  return 'pure'
}

export function wvrEngage(self: AIAircraft, target: Aircraft, dt: number): ControlInputs {
  const profile = self.pilotProfile
  const fight = self.visualFight ??= {
    targetId: target.entityId,
    aimBiasDeg: (self.decisionRng() * 2 - 1) * profile.aimErrorDeg,
    stance: 'neutral',
    dwell: 0,
  }
  fight.dwell += dt
  const relPos = v3sub(target.state.positionNED, self.state.positionNED)
  const relVel = v3sub(target.state.velocityNED, self.state.velocityNED)
  const range = v3len(relPos)

  // Simple lead point for gun solution (constant-velocity intercept).
  const closing = -(relPos[0] * relVel[0] + relPos[1] * relVel[1] + relPos[2] * relVel[2]) / Math.max(range, 1)
  const forward = quatRotateVec(self.state.attitudeQuat, [1, 0, 0])
  const ahead = relPos[0] * forward[0] + relPos[1] * forward[1] + relPos[2] * forward[2]
  const headingCos = ahead / Math.max(range, 1)
  const stance = headingCos > 0.65 ? 'offensive' : headingCos < -0.35 ? 'defensive' : 'neutral'
  if (fight.dwell >= profile.reactionSec && stance !== fight.stance) {
    fight.stance = stance
    fight.dwell = 0
  }
  const mode = profile.advancedPursuit ? pursuitMode(range, closing, headingCos > 0.2, profile.overshootClosure) : 'pure'
  const leadT = mode === 'lag' ? -0.45 : mode === 'lead' ? 0.7 : 0
  const leadPos = v3add(target.state.positionNED, v3scale(target.state.velocityNED, leadT))
  const toLead = v3sub(leadPos, self.state.positionNED)

  const bodyDir = quatRotateVec(quatConjugate(self.state.attitudeQuat), toLead)
  const azDeg = Math.atan2(bodyDir[1], bodyDir[0]) * RAD2DEG
  const elDeg = Math.atan2(-bodyDir[2], Math.max(0.1, bodyDir[0])) * RAD2DEG

  const aspectBody = quatRotateVec(quatConjugate(self.state.attitudeQuat), relPos)
  const aspectDeg = Math.abs(Math.atan2(aspectBody[1], aspectBody[0]) * RAD2DEG)

  const iasDelta = self.state.iasKts - target.state.iasKts
  const irCooldown = self.wvrFireCooldownSec ?? 0
  const stockedIR = self.getRemainingIR?.() ?? 0
  const gun = self.spec.gunSpec

  let fireMissile = false
  if (
    irCooldown <= 0 &&
    stockedIR > 0 &&
    range < IR_FIRE_RANGE_M &&
    aspectDeg < IR_AZ_LIMIT_DEG &&
    Math.abs(azDeg) < IR_AZ_LIMIT_DEG
  ) {
    fireMissile = true
  }

  const muzzle = self.gun.muzzlePosition(self.state, self.spec)
  const lead = gun && self.gun.getRoundsRemaining() > 0 && range < Math.min(gun.maxRangeM, GUN_RANGE_M) &&
    aspectBody[0] > 0 && !isAirframeLost(target.damage) &&
    (!('side' in target) || target.side !== self.side)
    ? solveGunLead({
      ownPositionNED: muzzle, ownVelocityNED: self.state.velocityNED,
      targetPositionNED: target.state.positionNED, targetVelocityNED: target.state.velocityNED,
      muzzleVelocityMS: gun.muzzleVelocityMS, ballistics: gun,
    }) : null
  const aim = lead ? quatRotateVec(quatConjugate(self.state.attitudeQuat), v3sub(lead.aimPointNED, muzzle)) : null
  const aimError = aim ? Math.atan2(Math.hypot(aim[1], aim[2]), aim[0]) * RAD2DEG : Infinity
  const onGunSolution = !!(gun && lead?.converged && gunTier(lead, gun) !== 'FAR' &&
    aimError < GUN_AZ_LIMIT_DEG && mode !== 'lag')
  if (!onGunSolution || self.gunBurstTargetId !== target.entityId) self.gunBurstLeft = 0
  if (onGunSolution && self.gunBurstLeft <= 0 && self.gunBurstCooldown <= 0) {
    self.gunBurstTargetId = target.entityId
    self.gunBurstCooldown = 1.4 / profile.aggression
    if (self.decisionRng() >= profile.mistakeChance) self.gunBurstLeft = profile.burstSec
  }

  const incomingGun = (target as Aircraft & { gun?: GunSystem }).gun?.firedRecently
  if (incomingGun && range < GUN_RANGE_M && headingCos < -0.45 && self.defenseCooldown <= 0) {
    self.defenseLeft = profile.defenseDuration
    self.defenseCooldown = profile.defenseDuration + 1.5 * profile.reactionSec
    self.defenseRoll = aspectBody[1] >= 0 ? -1 : 1
    fight.stance = 'defensive'
    fight.dwell = 0
  }
  if (self.defenseLeft > 0) {
    self.gunBurstLeft = 0
    return neutralControls({ roll: self.defenseRoll * 0.85, pitch: 0.65 * profile.pullScale, throttle: 1 })
  }

  // Energy fighting: extend vertically when closing fast (overshoot risk).
  const trackGunLead = gun && lead && aim && lead.converged && gunTier(lead, gun) !== 'FAR' && aim[0] > 0
  let pitchTarget = trackGunLead ? Math.atan2(-aim[2], aim[0]) * RAD2DEG : elDeg
  let rollTarget = trackGunLead ? Math.atan2(aim[1], aim[0]) * RAD2DEG + fight.aimBiasDeg : azDeg
  let throttle = 1.0

  if (mode === 'lag') {
    pitchTarget = Math.max(pitchTarget, 7)
    throttle = 0.62
  } else if (fight.stance === 'defensive') {
    pitchTarget = Math.min(pitchTarget, 14)
    rollTarget = azDeg
  } else if (iasDelta < -40 && range < 2500) {
    // Slower than bandit — prioritize nose-on and max power.
    throttle = 1.0
    rollTarget = azDeg
    pitchTarget = elDeg + 4
  } else if (iasDelta > 60 && range < 2000) {
    // Faster — bleed energy with a slight climb before re-engaging.
    pitchTarget = Math.max(elDeg, 12)
    throttle = 0.85
  }

  const pitch = clamp(pitchTarget / 16, -0.5, 0.95) * profile.pullScale
  const roll = clamp(rollTarget / 16, -1, 1)

  return neutralControls({ pitch, roll, throttle, fireMissile, fireGun: onGunSolution && self.gunBurstLeft > 0 })
}
