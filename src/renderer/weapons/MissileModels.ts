import type * as THREE from 'three'
import { buildMunition, munitionShape } from './munitions/Munitions'
import type { MunitionId } from './munitions/MunitionShapes'

/**
 * Which model each missile flies and hangs as. The shapes themselves are in
 * munitions/MunitionShapes.ts; models have the nose at +Z and are centred.
 */
const MODELS: Record<string, MunitionId> = {
  aim9x: 'aim9x', aim9m: 'aim9x', r73: 'r73', aim120b: 'aim120b', aim260: 'aim260', r77: 'r77',
  agm65: 'agm65', agm65d: 'agm65d', agm65h: 'agm65h', agm65e: 'agm65e',
  sam_radar: 'sam_radar', sam_ir: 'sam_ir',
}

/** Model used by each category when only the category is known. */
const CATEGORY_DEFAULT: Record<string, string> = {
  IR_MISSILE: 'aim9x', ARH_MISSILE: 'aim120b', AGM_MISSILE: 'agm65',
}

export function hasMissileModel(weaponId: string | undefined): boolean {
  return weaponId !== undefined && Object.hasOwn(MODELS, weaponId)
}

export function defaultMissileModelFor(category: string): string | undefined {
  return Object.hasOwn(CATEGORY_DEFAULT, category) ? CATEGORY_DEFAULT[category] : undefined
}

export function missileModelIds(): string[] {
  return [...new Set(Object.values(MODELS))]
}

/** The model that stands in for a missile; an unknown one looks like an AMRAAM. */
export const missileModelFor = (weaponId: string): MunitionId => hasMissileModel(weaponId) ? MODELS[weaponId]! : 'aim120b'

/**
 * Build a missile model. `userData.tailZ` is the nozzle exit plane and
 * `userData.radius` the body radius.
 */
export function buildMissileModel(weaponId: string, mats: { paint: THREE.Material; glass: THREE.Material }): THREE.Group {
  return buildMunition(missileModelFor(weaponId), mats)
}

export function missileModelRadius(weaponId: string): number {
  return munitionShape(missileModelFor(weaponId)).radius
}
