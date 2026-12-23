/**
 * The rules an attack on a CAS tasking is judged by. A task's requested weapons
 * are families, so a rule and the card never name single stores.
 */
import type { WeaponId } from '../../../shared/registry/ids'
import type { WeaponClass } from '../../combat/CombatEvents'

export const WEAPON_FAMILIES = [
  'gun', 'maverick', 'bomb', 'lgb', 'jdam', 'cluster', 'rocket', 'rocket_wp', 'aam',
] as const

export type WeaponFamily = typeof WEAPON_FAMILIES[number]

const STORE_FAMILIES: Record<WeaponId, WeaponFamily> = {
  aim9x: 'aam', aim9m: 'aam', aim120b: 'aam', aim260: 'aam', r73: 'aam', r77: 'aam',
  agm65: 'maverick', agm65d: 'maverick', agm65h: 'maverick', agm65e: 'maverick',
  mk82: 'bomb', gbu12: 'lgb', gbu38: 'jdam', cbu87: 'cluster',
  hydra70_he: 'rocket', hydra70_wp: 'rocket_wp',
}

/**
 * The family of a weapon as a store or a combat event names it; null for one
 * that is not known. Guns are not stores, so they are known by class.
 */
export function weaponFamily(weaponId: string, weaponClass?: WeaponClass): WeaponFamily | null {
  if (weaponClass === 'GUN') return 'gun'
  return Object.hasOwn(STORE_FAMILIES, weaponId) ? STORE_FAMILIES[weaponId as WeaponId] : null
}
