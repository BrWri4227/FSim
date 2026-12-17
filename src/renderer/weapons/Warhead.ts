import type { MissileState } from '../types/weapons'
import type { AircraftState } from '../types/aircraft'
import { proximityFuse } from '../combat/HitResolver'
import type { Hittable } from '../combat/Hittable'
import { DEFAULT_AIR_HIT_VOLUME } from '../combat/HitVolume'
import { defaultRng, type Rng } from '../combat/rng'

export interface ProximityFuseResult {
  detonate: boolean
  /** Closest relative approach distance (m) reached during this tick. */
  missDistanceM: number
}

/**
 * Swept closest-approach proximity fuse.
 *
 * A same-tick point test misses high-closure shots: at ~1200 m/s closure the
 * missile can travel ~20 m in a single 1/60 s tick, stepping clean past a
 * 9-12 m fuse gate. Instead, treat missile and target as moving in straight
 * lines for the duration of the tick and solve for the time of closest
 * relative approach, clamped to [0, dt].
 *
 * Thin wrapper: the math lives in combat/HitResolver.proximityFuse.
 */
export function checkProximityFuse(
  missile: MissileState,
  targetState: AircraftState,
  dt: number
): ProximityFuseResult {
  const gate = missile.spec.proxFuseRadiusM
  // proximityFuse reads only position and velocity, so the identity and class
  // fields are placeholders: this view never leaves the call.
  const target: Hittable = {
    entityId: '',
    kind: 'AIR',
    targetClass: 'FIGHTER',
    positionNED: targetState.positionNED,
    velocityNED: targetState.velocityNED,
    volume: DEFAULT_AIR_HIT_VOLUME,
    isDestroyed: () => false,
  }
  const fuse = proximityFuse(missile.positionNED, missile.velocityNED, target, dt, gate)
  return { detonate: fuse.detonate, missDistanceM: fuse.missDistanceM }
}

export function computeLethality(missDistanceM: number, lethalRadiusM: number): number {
  if (missDistanceM <= lethalRadiusM) return 1.0
  if (missDistanceM > lethalRadiusM * 3) return 0
  return Math.max(0, 1 - (missDistanceM - lethalRadiusM) / (lethalRadiusM * 2))
}

export function hitZoneFromMissileApproach(
  missileVelNED: import('../types/common').Vec3,
  _targetQuat: import('../types/common').Quat,
  /** Source for the beam-aspect wing pick; defaults to the platform random. */
  rng: Rng = defaultRng,
): import('../types/damage').DamageZone {
  // Simplified: determine hit zone by approach vector
  // Head-on → FUSELAGE, from below → ENGINE, etc.
  const v = missileVelNED
  const spd = Math.sqrt(v[0]**2 + v[1]**2 + v[2]**2)
  if (spd < 1) return 'FUSELAGE'

  // If approaching mostly from below (positive NED z = downward, so z < 0 means from above)
  if (v[2] < -spd * 0.5) return 'ENGINE'
  if (Math.abs(v[1]) > spd * 0.4) return rng() < 0.5 ? 'WING_LEFT' : 'WING_RIGHT'
  return 'FUSELAGE'
}
