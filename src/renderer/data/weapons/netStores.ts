import type { WeaponCategory } from '../../types/aircraft'
import type { LoadedStore } from '../../types/weapons'
import type { NetStore } from '../../../shared/network/MultiplayerTypes'

const CATEGORIES: readonly WeaponCategory[] = [
  'IR_MISSILE', 'ARH_MISSILE', 'AGM_MISSILE', 'LGB', 'BOMB', 'GUN_POD', 'FUEL_TANK', 'EMPTY',
]

export function isWeaponCategory(v: string): v is WeaponCategory {
  return (CATEGORIES as readonly string[]).includes(v)
}

/** Stores still on a rail, in wire form, so peers draw the jet as loaded. */
export function netStores(stores: readonly LoadedStore[]): NetStore[] {
  const out: NetStore[] = []
  for (const s of stores) {
    if (s.remainingRounds > 0 && s.category !== 'EMPTY') out.push([s.hardpointId, s.weaponId, s.category])
  }
  return out
}
