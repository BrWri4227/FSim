/**
 * How weapons see a target: one interface for aircraft now, ground units later.
 *
 * Adapters wrap the existing classes without changing their shape. Position
 * and velocity are read live from the wrapped entity, so an adapter built at
 * the start of an update stays correct for the rest of it.
 *
 * Render-free: the Aircraft class is a type-only import.
 */
import type { Aircraft } from '../entities/Aircraft'
import type { Vec3 } from '../types/common'
import { isAirframeLost } from '../types/damage'
import type { TargetKind } from './CombatEvents'
import { DEFAULT_AIR_HIT_VOLUME, type HitVolume } from './HitVolume'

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
    volume: DEFAULT_AIR_HIT_VOLUME,
    isDestroyed: () => isAirframeLost(a.damage),
  }
}
