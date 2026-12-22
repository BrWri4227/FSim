import type { AircraftSpec, WeaponCategory } from '../../types/aircraft'
import type { LoadedStore } from '../../types/weapons'
import { BOMB_SPECS } from './bombs'
import { MISSILE_SPECS, getStoreDragPenalty } from './catalog'
import { ROCKET_SPECS } from './rockets'

/** Drag penalty for a bomb on a pylon, matching the debug A/G loader. */
const BOMB_DRAG_PENALTY = 0.0025
export const A10_POD_ID = 'targeting_pod'

export interface LoadoutStoreInfo {
  id: string
  label: string
  category: WeaponCategory
  massKg: number
  dragPenalty: number
  /** Nation lock; bombs are free-issue, so left undefined. */
  nation?: 'USA' | 'RUS'
  /** Rounds in the store (rocket pods); 1 for everything else. */
  rounds: number
}

/**
 * Loadout-facing info for any missile or bomb. Bombs live in BOMB_SPECS rather
 * than MISSILE_SPECS, so a lookup that only consults the missile catalog never
 * offers them (or accepts them back from a saved loadout).
 */
export function getLoadoutStore(weaponId: string): LoadoutStoreInfo | undefined {
  if (weaponId === A10_POD_ID) {
    return { id: weaponId, label: 'Targeting Pod', category: 'TGP_POD', massKg: 125, dragPenalty: 0.002, nation: 'USA', rounds: 1 }
  }
  const missile = Object.hasOwn(MISSILE_SPECS, weaponId) ? MISSILE_SPECS[weaponId] : undefined
  if (missile) {
    return {
      id: weaponId,
      label: missile.displayName,
      category: missile.category as WeaponCategory,
      massKg: missile.massKg,
      dragPenalty: getStoreDragPenalty(missile),
      nation: missile.nation,
      rounds: 1,
    }
  }
  const bomb = Object.hasOwn(BOMB_SPECS, weaponId) ? BOMB_SPECS[weaponId] : undefined
  if (bomb) {
    return {
      id: weaponId,
      label: bomb.displayName,
      category: bomb.laserGuided ? 'LGB' : 'BOMB',
      massKg: bomb.massKg,
      dragPenalty: BOMB_DRAG_PENALTY,
      rounds: 1,
    }
  }
  const rocket = Object.hasOwn(ROCKET_SPECS, weaponId) ? ROCKET_SPECS[weaponId] : undefined
  if (rocket) {
    return {
      id: weaponId,
      label: rocket.displayName,
      category: 'ROCKET_POD',
      massKg: rocket.podEmptyMassKg + rocket.massKg * rocket.podRounds,
      dragPenalty: rocket.podDragPenalty,
      nation: 'USA',
      rounds: rocket.podRounds,
    }
  }
  return undefined
}

export function hasTargetingPod(spec: AircraftSpec, stores: readonly LoadedStore[]): boolean {
  return spec.id === 'a10c'
    ? stores.some(store => store.weaponId === A10_POD_ID && store.remainingRounds > 0)
    : spec.sensors?.targetingPod === true
}
