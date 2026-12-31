/**
 * Air-to-ground release: target selection and store release for bombs,
 * laser-guided bombs and air-to-ground missiles, moved out of
 * PlayerAircraft.fireMissile.
 *
 * This is the Track 2 boundary for air-to-ground release. Pod designation,
 * CCIP and the GBU-12 / JDAM work extend this file; Track 1's air-to-air
 * launch gating stays in PlayerAircraft.launchAirToAir, so neither track
 * edits the other's code.
 *
 * The caller owns the store's remaining rounds, the "launch refused" timer
 * and the LAUNCH_REFUSED event; this module only picks, releases and reports.
 */
import type { AircraftState } from '../types/aircraft'
import type { LoadedStore } from '../types/weapons'
import type { Vec3 } from '../types/common'
import type { GroundTarget } from '../entities/GroundTarget'
import type { BombSystem } from './BombSystem'
import type { MissileSystem } from './MissileSystem'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { LAUNCH_REFUSAL, type LaunchRefusal } from '../combat/CombatEvents'
import { quatRotateVec } from '../utils/MathUtils'
import type { MaverickSeeker } from './MaverickSeeker'

/** Air-to-ground missile target cone, degrees off the nose, and its cosine. */
export const AGM_TARGET_CONE_DEG = 30
const AGM_TARGET_MIN_DOT = 0.866
/** Air-to-ground missile maximum target range (m). */
export const AGM_MAX_RANGE_M = 12000

export type AirToGroundReleaseResult =
  | { kind: 'RELEASED' }
  | { kind: 'REFUSED'; reason: LaunchRefusal }
  /** Unknown store: nothing happened (no release, no refusal). */
  | { kind: 'NONE' }

/**
 * The closest live ground target inside a forward cone of the shooter's nose.
 *
 * - Destroyed targets are skipped.
 * - With a finite `maxRangeM`, a target further than it is skipped (a target
 *   at exactly `maxRangeM` is kept).
 * - A target is in the cone when (d . fwd) / max(|d|, 1) >= `minDot`.
 * - The closest by distance wins; null when none qualifies.
 */
export function pickGroundTargetInCone(
  shooter: AircraftState,
  targets: readonly GroundTarget[],
  minDot: number,
  maxRangeM: number,
): GroundTarget | null {
  const ps = shooter.positionNED
  const fwd = quatRotateVec(shooter.attitudeQuat, [1, 0, 0])
  const rangeLimited = Number.isFinite(maxRangeM)
  const maxRange2 = maxRangeM * maxRangeM
  let best: GroundTarget | null = null
  let bestDist2 = Infinity
  for (const gt of targets) {
    if (gt.state.destroyed) continue
    const dx = gt.state.positionNED[0] - ps[0]
    const dy = gt.state.positionNED[1] - ps[1]
    const dz = gt.state.positionNED[2] - ps[2]
    const d2 = dx*dx + dy*dy + dz*dz
    if (rangeLimited && d2 > maxRange2) continue
    const d = Math.sqrt(d2)
    const dot = (dx*fwd[0] + dy*fwd[1] + dz*fwd[2]) / Math.max(d, 1)
    if (dot < minDot) continue
    if (d2 < bestDist2) { bestDist2 = d2; best = gt }
  }
  return best
}

export interface AirToGroundReleaseArgs {
  store: LoadedStore
  state: AircraftState
  /** Body-frame offset of the store's hardpoint, when the airframe defines one. */
  hardpointBodyM?: Vec3
  groundTargets: readonly GroundTarget[]
  bombs: BombSystem
  missiles: MissileSystem
  /** Shooter id the missile launches under. */
  shooterId: string
  /** Where a GPS bomb is to go: the pod's designation or the 9-line target. */
  aimPointNED?: Vec3 | null
  maverick?: MaverickSeeker | null
}

/** The live ground target closest to a point on the ground, within `radiusM` of it. */
export function nearestGroundTarget(
  pointNED: Vec3, targets: readonly GroundTarget[], radiusM: number,
): GroundTarget | null {
  let best: GroundTarget | null = null
  let bestM = radiusM
  for (const gt of targets) {
    if (gt.state.destroyed) continue
    const p = gt.state.positionNED
    const d = Math.hypot(p[0] - pointNED[0], p[1] - pointNED[1], p[2] - pointNED[2])
    if (d <= bestM) { best = gt; bestM = d }
  }
  return best
}

/** Find the forward marker with the pre-existing game acquisition rule. */
export function acquireBoresightGroundTarget(
  state: AircraftState, groundTargets: readonly GroundTarget[],
): GroundTarget | null {
  return pickGroundTargetInCone(state, groundTargets, AGM_TARGET_MIN_DOT, AGM_MAX_RANGE_M)
}

/**
 * Release one air-to-ground store.
 *
 * - BOMB / LGB: an unknown bomb id is NONE. A GPS bomb with no aim point is
 *   REFUSED (NO_TARGET_POINT). Otherwise the bomb drops and the result is
 *   RELEASED. Nothing is designated at release for an LGB: it follows the live
 *   laser spot it sees on the way down.
 * - AGM_MISSILE: with no live target within 12 km in a 30-degree cone the
 *   result is REFUSED (NO_GROUND_TARGET); otherwise the missile launches at
 *   it and the result is RELEASED.
 * - Any other category is NONE.
 */
export function releaseAirToGround(args: AirToGroundReleaseArgs): AirToGroundReleaseResult {
  const { store, state, hardpointBodyM, groundTargets, bombs, missiles, shooterId, aimPointNED, maverick } = args

  if (store.category === 'BOMB' || store.category === 'LGB') {
    const bombSpec = BOMB_SPECS[store.weaponId]
    if (!bombSpec) return { kind: 'NONE' }
    // A GPS bomb takes a copy of its point now, and nothing later moves it.
    if (bombSpec.gpsGuided && !aimPointNED) return { kind: 'REFUSED', reason: LAUNCH_REFUSAL.NO_TARGET_POINT }
    const designated: Vec3 | null = bombSpec.gpsGuided && aimPointNED ? [...aimPointNED] as Vec3 : null
    bombs.drop(bombSpec, state.positionNED, state.velocityNED, state.attitudeQuat, hardpointBodyM, designated)
    return { kind: 'RELEASED' }
  }

  if (store.category === 'AGM_MISSILE') {
    if (maverick?.refusal) return { kind: 'REFUSED', reason: maverick.refusal }
    const best = maverick ? maverick.target : acquireBoresightGroundTarget(state, groundTargets)
    if (!best) return { kind: 'REFUSED', reason: LAUNCH_REFUSAL.NO_GROUND_TARGET }
    missiles.launch(
      store.weaponId,
      state,
      best.entityId,
      shooterId,
      [...best.state.positionNED] as Vec3,
      [...best.state.velocityNED] as Vec3,
      hardpointBodyM,
    )
    return { kind: 'RELEASED' }
  }

  return { kind: 'NONE' }
}
