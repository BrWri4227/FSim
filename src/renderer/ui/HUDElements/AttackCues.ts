/**
 * Air-to-ground HUD cues (A10-04, WPN-05, WPN-06): what to draw, worked out
 * from the same ballistics the weapons fly, so a cue never disagrees with
 * where the weapon lands.
 *
 * - gun cross: the gun line a fixed range ahead;
 * - gun CCIP pipper: where rounds fired now meet the ground;
 * - bomb CCIP pipper: where a bomb released now lands, with a time of fall and
 *   an arming warning when it would land before its fuze arms;
 * - rocket CCIP pipper;
 * - CCRP: the designated point (TD box), the steering bearing and the time to
 *   the automatic release;
 * - the status lines both HUDs print: what the bomb is aimed at or why it
 *   cannot be released, and the laser and its code while a laser bomb is
 *   selected or falling (NO SPOT in amber, D-11).
 *
 * Pure apart from the player object it reads; drawing is in HUD.
 */
import type { Vec3 } from '../../types/common'
import type { AttackSource, PlayerAircraft } from '../../entities/PlayerAircraft'
import { BOMB_SPECS } from '../../data/weapons/bombs'
import { ROCKET_SPECS } from '../../data/weapons/rockets'
import { ccrpSolution, predictBombImpact, type CcrpSolution } from '../../weapons/BombBallistics'
import { predictRocketImpact, rocketLaunchVelocity } from '../../weapons/RocketBallistics'
import { dragCoefficient, stepProjectile } from '../../physics/Ballistics'
import { quatRotateVec } from '../../utils/MathUtils'
import { isLasing } from '../../avionics/TargetingPod'

export type HeightAt = (ned: Vec3) => number

/** Range the gun cross is drawn at (m). */
const GUN_CROSS_RANGE_M = 1000

export interface AttackCues {
  /** A point down the gun line: where the gun cross sits. Null without a gun. */
  gunCrossNED: Vec3 | null
  /** Where gun rounds fired now meet the ground, and their slant range. */
  gunImpact: { impactNED: Vec3; rangeM: number } | null
  /** Bomb CCIP: where a bomb released now lands. */
  bombImpact: { impactNED: Vec3; timeOfFallSec: number; armed: boolean } | null
  /** Rocket CCIP. */
  rocketImpact: { impactNED: Vec3; rangeM: number } | null
  /** CCRP, when a bomb is selected and a target designated. */
  ccrp: (CcrpSolution & { targetNED: Vec3; consented: boolean }) | null
  /** The designated point (TD box). */
  designatedNED: Vec3 | null
  /** Where the selected bomb's aim point came from, when it has one. */
  source: AttackSource | null
  /** Short lines for both HUDs, amber when the pilot has to act. */
  status: AttackStatus[]
}

export interface AttackStatus {
  text: string
  amber: boolean
}

/** Where a round fired along the gun line now meets the ground, within its max range. */
export function gunGroundImpact(player: PlayerAircraft, heightAt: HeightAt): { impactNED: Vec3; rangeM: number } | null {
  const gun = player.spec.gunSpec
  if (!gun) return null
  const s = player.state
  const fwd = quatRotateVec(s.attitudeQuat, [1, 0, 0])
  let p: Vec3 = [s.positionNED[0], s.positionNED[1], s.positionNED[2]]
  let v: Vec3 = [s.velocityNED[0] + fwd[0] * gun.muzzleVelocityMS, s.velocityNED[1] + fwd[1] * gun.muzzleVelocityMS, s.velocityNED[2] + fwd[2] * gun.muzzleVelocityMS]
  const k = dragCoefficient(gun)
  const dt = 1 / 60
  const maxSec = gun.maxRangeM / gun.muzzleVelocityMS * 2
  for (let t = 0; t < maxSec; t += dt) {
    const n = stepProjectile(p, v, k, dt)
    if (-n.positionNED[2] <= heightAt(n.positionNED)) {
      const impact: Vec3 = [n.positionNED[0], n.positionNED[1], -heightAt(n.positionNED)]
      const r = Math.hypot(impact[0] - s.positionNED[0], impact[1] - s.positionNED[1], impact[2] - s.positionNED[2])
      return r <= gun.maxRangeM ? { impactNED: impact, rangeM: r } : null
    }
    p = n.positionNED
    v = n.velocityNED
  }
  return null
}

/** The laser line: only while a laser bomb is selected or one of ours is falling. */
function laserStatus(player: PlayerAircraft, selectedId: string | undefined): AttackStatus | null {
  const selected = selectedId !== undefined && BOMB_SPECS[selectedId]?.laserGuided === true
  if (!selected && !player.laserBombsInFlight) return null
  const pod = player.targetingPod.state
  if (pod.noSpot) return { text: `NO SPOT ${pod.laserCode}`, amber: true }
  const state = isLasing(pod) ? 'LASE' : pod.laserOn ? 'LSR ON' : 'LSR'
  return { text: `${state} ${pod.laserCode}`, amber: false }
}

export function computeAttackCues(player: PlayerAircraft, heightAt: HeightAt): AttackCues {
  const s = player.state
  const gun = player.spec.gunSpec
  const fwd = quatRotateVec(s.attitudeQuat, [1, 0, 0])
  const cues: AttackCues = {
    gunCrossNED: gun
      ? [s.positionNED[0] + fwd[0] * GUN_CROSS_RANGE_M, s.positionNED[1] + fwd[1] * GUN_CROSS_RANGE_M, s.positionNED[2] + fwd[2] * GUN_CROSS_RANGE_M]
      : null,
    gunImpact: null,
    bombImpact: null,
    rocketImpact: null,
    ccrp: null,
    designatedNED: player.ccrpTarget(),
    source: null,
    status: [],
  }
  const store = player.getSelectedGroundStore()
  if (store?.category === 'AGM_MISSILE') {
    const seeker = player.getMaverickSeeker()
    if (seeker) cues.status.push({ text: seeker.text, amber: seeker.refusal !== null })
  }
  const laser = laserStatus(player, store?.weaponId)
  if (laser) cues.status.push(laser)
  if (!store) {
    cues.gunImpact = gunGroundImpact(player, heightAt)
    return cues
  }
  const station = player.stationBodyM(store) ?? [0, 0, 0]
  const off = quatRotateVec(s.attitudeQuat, station)
  const release: Vec3 = [s.positionNED[0] + off[0], s.positionNED[1] + off[1], s.positionNED[2] + off[2]]

  const bomb = BOMB_SPECS[store.weaponId]
  if (bomb) {
    cues.source = player.attackPoint(store)?.source ?? null
    // The aim point reads first, ahead of the laser line.
    if (cues.source) cues.status.unshift({ text: `TGT ${cues.source}`, amber: false })
    else if (bomb.gpsGuided) cues.status.unshift({ text: 'NO TARGET POINT', amber: true })
    // A GPS bomb is not released without a target, so it has no CCIP pipper.
    const imp = bomb.gpsGuided ? null : predictBombImpact(bomb, release, s.velocityNED, heightAt, 1 / 30)
    if (imp) cues.bombImpact = { impactNED: imp.impactNED, timeOfFallSec: imp.timeSec, armed: imp.timeSec >= (bomb.armingSec ?? 0) }
    if (cues.designatedNED) {
      const sol = ccrpSolution(bomb, release, s.velocityNED, cues.designatedNED, heightAt)
      if (sol) cues.ccrp = { ...sol, targetNED: cues.designatedNED, consented: player.ccrpPending !== null }
    }
  }
  const rocket = ROCKET_SPECS[store.weaponId]
  if (rocket) {
    const imp = predictRocketImpact(rocket, release, rocketLaunchVelocity(s.velocityNED, fwd), heightAt, 1 / 30)
    if (imp) {
      const r = Math.hypot(imp.impactNED[0] - s.positionNED[0], imp.impactNED[1] - s.positionNED[1], imp.impactNED[2] - s.positionNED[2])
      cues.rocketImpact = { impactNED: imp.impactNED, rangeM: r }
    }
  }
  return cues
}
