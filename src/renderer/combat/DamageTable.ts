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
 * Render-free: imports only ../types.
 */
import type { ArmourClass } from '../types/groundTarget'

/** The kind of damage a weapon does to a ground unit. */
export type GroundDamageKind =
  /** 20-23 mm high-explosive incendiary (fighter cannon, AAA). */
  | 'GUN_HEI'
  /** 30 mm armour-piercing incendiary mix (GAU-8, GSh-30). */
  | 'GUN_API'
  /** Air-to-air missile blast-fragmentation warhead. */
  | 'AAM_FRAG'
  /** Air-to-ground missile shaped charge or heavy blast (Maverick). */
  | 'AGM'
  /** General-purpose and laser-guided bomb blast. */
  | 'BOMB'
  /** Cluster bomblet (shaped charge, many small hits). */
  | 'CLUSTER'
  /** Unguided rocket HE warhead. */
  | 'ROCKET'

const T: Readonly<Record<GroundDamageKind, Readonly<Record<ArmourClass, number>>>> = Object.freeze({
  GUN_HEI:   { SOFT: 1.0,  LIGHT: 0.35, HEAVY: 0.02, STRUCTURE: 0.05, SHIP: 0.05 },
  GUN_API:   { SOFT: 1.0,  LIGHT: 1.0,  HEAVY: 0.3,  STRUCTURE: 0.1,  SHIP: 0.15 },
  AAM_FRAG:  { SOFT: 1.0,  LIGHT: 0.5,  HEAVY: 0.15, STRUCTURE: 0.2,  SHIP: 0.3 },
  AGM:       { SOFT: 1.5,  LIGHT: 1.6,  HEAVY: 2.0,  STRUCTURE: 1.2,  SHIP: 1.0 },
  BOMB:      { SOFT: 1.5,  LIGHT: 1.2,  HEAVY: 1.0,  STRUCTURE: 1.0,  SHIP: 1.0 },
  CLUSTER:   { SOFT: 1.5,  LIGHT: 1.3,  HEAVY: 1.0,  STRUCTURE: 0.3,  SHIP: 0.3 },
  ROCKET:    { SOFT: 1.5,  LIGHT: 1.0,  HEAVY: 0.3,  STRUCTURE: 0.4,  SHIP: 0.4 },
})

/** Multiplier applied to a weapon's raw damage against a unit of this armour class. */
export function groundDamageMultiplier(kind: GroundDamageKind, armour: ArmourClass): number {
  return T[kind][armour]
}

/** Damage after armour. A missing kind (legacy callers, tests) passes the raw amount through. */
export function armouredDamage(raw: number, kind: GroundDamageKind | undefined, armour: ArmourClass): number {
  if (kind === undefined) return raw
  return raw * groundDamageMultiplier(kind, armour)
}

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
