/**
 * How weapons see a target: one interface for aircraft now, ground units later.
 *
 * Adapters wrap the existing classes without changing their shape. Position
 * and velocity are read live from the wrapped entity, so an adapter built at
 * the start of an update stays correct for the rest of it.
 *
 * Render-free: the Aircraft and GroundTarget classes are type-only imports.
 */
import type { Aircraft } from '../entities/Aircraft'
import type { GroundTarget } from '../entities/GroundTarget'
import type { Vec3 } from '../types/common'
import type { GroundCategory } from '../types/groundTarget'
import { isAirframeLost } from '../types/damage'
import type { TargetKind } from './CombatEvents'
import { DEFAULT_AIR_HIT_VOLUME, GROUND_POINT_VOLUME, type HitVolume } from './HitVolume'

export type TargetClass = 'FIGHTER' | 'ATTACKER' | 'ARMOR' | 'SOFT' | 'SAM' | 'AAA' | 'SHIP' | 'STRUCTURE'

export interface Hittable {
  readonly entityId: string
  readonly kind: TargetKind
  readonly targetClass: TargetClass
  readonly positionNED: Vec3
  readonly velocityNED: Vec3
  readonly volume: HitVolume
  isDestroyed(): boolean
}

/** Every current aircraft is a FIGHTER inside the 5 m air sphere. */
export function hittableFromAircraft(a: Aircraft): Hittable {
  return {
    entityId: a.entityId,
    kind: 'AIR',
    targetClass: 'FIGHTER',
    get positionNED() { return a.state.positionNED },
    get velocityNED() { return a.state.velocityNED },
    volume: a.spec.hitVolume ?? DEFAULT_AIR_HIT_VOLUME,
    isDestroyed: () => isAirframeLost(a.damage),
  }
}

/** Weapon-facing class for each ground category. */
const GROUND_TARGET_CLASS: Readonly<Record<GroundCategory, TargetClass>> = Object.freeze({
  SAM_SITE: 'SAM',
  ARMOR: 'ARMOR',
  SHIP: 'SHIP',
  STRUCTURE: 'STRUCTURE',
  AAA: 'AAA',
  SOFT_VEHICLE: 'SOFT',
})

/**
 * A ground unit as a point target: zero velocity (every ground check today
 * tests position only) and the 0 m point volume, so each weapon applies its
 * own fuze or blast radius. Gun rounds pass `radiusM`, the vehicle's own size,
 * since a round has no fuze. Position and destroyed state are read live.
 */
export function hittableFromGround(gt: GroundTarget, radiusM?: number): Hittable {
  const velocityNED: Vec3 = [0, 0, 0]
  const volume: HitVolume = radiusM === undefined ? GROUND_POINT_VOLUME : { shape: 'SPHERE', radiusM }
  return {
    entityId: gt.entityId,
    kind: 'GROUND',
    targetClass: GROUND_TARGET_CLASS[gt.spec.category],
    get positionNED() { return gt.state.positionNED },
    velocityNED,
    volume,
    isDestroyed: () => gt.state.destroyed,
  }
}
