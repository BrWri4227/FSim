/**
 * Weapon-vs-armour damage table for ground units (GRND-02).
 *
 * Every weapon that hurts a ground unit says what kind of damage it does; the
 * unit's armour class scales it. The numbers are game tuning, picked so that:
 * - small-calibre HEI barely scratches a main battle tank (thousands of rounds);
 * - 30 mm API from the GAU-8 kills light armour in a short burst and works on
 *   heavy armour only with a long one;
 * - one direct Maverick (shaped charge) kills any tank or SAM vehicle;
 * - bombs do area damage that falls off with distance, and a near miss only
 *   wrecks soft targets;
 * - an air-to-air missile's small fragmentation warhead is nearly useless
 *   against armour.
 *
 * The multiplier table lives in shared/combat/groundRules, so the server uses
 * the same numbers. Render-free.
 */
import type { GroundDamageKind } from '../../shared/combat/groundRules'

export type { GroundDamageKind }
export { armouredDamage, groundDamageMultiplier } from '../../shared/combat/groundRules'

/** Missile category → ground damage kind. */
export function missileGroundDamageKind(category: string): GroundDamageKind {
  return category === 'AGM_MISSILE' ? 'AGM' : 'AAM_FRAG'
}

/** 25 mm and up counts as API-capable heavy cannon; smaller is HEI. */
export function gunGroundDamageKind(roundDiameterM: number): GroundDamageKind {
  return roundDiameterM >= 0.025 ? 'GUN_API' : 'GUN_HEI'
}

/**
 * Raw hp a single gun round does to a ground unit before armour, by calibre.
 * Roughly proportional to projectile energy: 20 mm ≈ 2, 23 mm ≈ 2.5, 30 mm ≈ 4.
 */
export function gunRoundGroundDamage(roundDiameterM: number): number {
  return Math.max(1, roundDiameterM * 1000 * 0.13)
}
