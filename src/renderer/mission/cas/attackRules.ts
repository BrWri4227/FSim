/**
 * The rules an attack on a CAS tasking is judged by. A task's requested weapons
 * are families, so a rule and the card never name single stores.
 */
import type { WeaponId } from '../../../shared/registry/ids'
import type { WeaponClass } from '../../combat/CombatEvents'
import { AGM65 } from '../../data/weapons/agm65'
import { BOMB_SPECS } from '../../data/weapons/bombs'
import { ROCKET_SPECS } from '../../data/weapons/rockets'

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

/** A release is aimed at the vehicle this close to its direction of flight. */
export const AIM_CONE_DEG = 10
const GUN_FOOTPRINT_M = 10
const AAM_FOOTPRINT_M = 10

/** How far from where a weapon goes off a unit can still be what it was spent on. */
export function weaponFootprintM(weaponId: string, family: WeaponFamily): number {
  switch (family) {
    case 'gun': return GUN_FOOTPRINT_M
    case 'maverick': return AGM65.lethalRadiusM
    case 'cluster': return BOMB_SPECS[weaponId]!.cluster!.maxRadiusM
    case 'bomb': case 'lgb': case 'jdam': return BOMB_SPECS[weaponId]!.lethalRadiusM
    case 'rocket': case 'rocket_wp': return ROCKET_SPECS[weaponId]!.lethalRadiusM
    case 'aam': return AAM_FOOTPRINT_M
  }
}
