import type { WeaponCategory } from '../../types/aircraft'
import { BOMB_SPECS } from './bombs'
import { MISSILE_SPECS, getStoreDragPenalty } from './catalog'
import { ROCKET_SPECS } from './rockets'

/** Drag penalty for a bomb on a pylon, matching the debug A/G loader. */
const BOMB_DRAG_PENALTY = 0.0025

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
  const missile = MISSILE_SPECS[weaponId]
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
  const bomb = BOMB_SPECS[weaponId]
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
  const rocket = ROCKET_SPECS[weaponId]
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
