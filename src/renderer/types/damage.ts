export type DamageZone = 'ENGINE' | 'WING_LEFT' | 'WING_RIGHT' | 'FUSELAGE' | 'TAIL' | 'COCKPIT'

/** One engine's condition. Index 0 is the left engine (or the only one), 1 the right. */
export interface EngineDamage {
  /** 0 = intact, 1 = destroyed. */
  damage: number
  onFire: boolean
  /** Not producing thrust: shot out, burnt out or flamed out. */
  failed: boolean
  /** How long the fire has burned since the engine stopped (s); it goes out once the fuel is cut off. */
  burnAfterFailSec: number
  /** Spooled-down share of this engine's thrust (0..1) — lags `failed` so an engine winds down. */
  output: number
}

export interface DamageState {
  /**
   * Per-zone damage, 0 = intact, 1 = destroyed. `ENGINE` mirrors the worst
   * engine so the HUD, radar and older callers keep one number to read.
   */
  zones: Record<DamageZone, number>
  /** Any engine on fire. */
  onFire: boolean
  /** Every engine out — no thrust at all. One engine out on a twin is `engines[i].failed`. */
  engineFailed: boolean
  ejected: boolean
  structuralFailure: boolean         // catastrophic airframe loss
  /** Engines this airframe has (1 or 2); `engines` always holds two slots. */
  engineCount: number
  engines: EngineDamage[]
  /** The wing has come off: no lift, no aileron, no stores on that side. */
  wingLeftLost: boolean
  wingRightLost: boolean
  /** The fins have come off: next to no directional stability or rudder. */
  tailLost: boolean
}

export interface FlightPenalties {
  thrustMultiplier: number      // 1.0 = full, 0 = zero thrust
  rollAuthorityMultiplier: number
  pitchAuthorityMultiplier: number
  asymmetricDragCD: number
  fuelLeakMultiplier: number    // 1.0 = normal consumption, 5.0 = fast leak
  /** Total lift (CL) multiplier from missing or shredded wing area. Default 1. */
  liftMultiplier?: number
  /**
   * Rolling-moment coefficient per unit CL from unequal wing lift
   * (negative = rolls left, toward a missing left wing). Default 0.
   */
  asymmetricLiftCl?: number
  /** Roll-damping (Clp) multiplier: half the wing gone damps half the roll. Default 1. */
  rollDampingMultiplier?: number
  /** Rudder effectiveness multiplier (fins shot away). Default 1. */
  yawAuthorityMultiplier?: number
  /** Weathercock stability and yaw damping (Cnβ, Cnr) multiplier. Default 1. */
  directionalStabilityMultiplier?: number
  /**
   * Yaw moment arm (m) per newton of whole-aircraft thrust from unequal engine
   * output: N = thrust × this. Positive yaws the nose right (left engine
   * stronger). Default 0.
   */
  thrustYawArmM?: number
}

function intactEngine(): EngineDamage {
  return { damage: 0, onFire: false, failed: false, burnAfterFailSec: 0, output: 1 }
}

export function defaultDamageState(engineCount = 1): DamageState {
  return {
    zones: {
      ENGINE: 0,
      WING_LEFT: 0,
      WING_RIGHT: 0,
      FUSELAGE: 0,
      TAIL: 0,
      COCKPIT: 0
    },
    onFire: false,
    engineFailed: false,
    ejected: false,
    structuralFailure: false,
    engineCount: engineCount >= 2 ? 2 : 1,
    engines: [intactEngine(), intactEngine()],
    wingLeftLost: false,
    wingRightLost: false,
    tailLost: false,
  }
}

/**
 * The airframe is gone or the pilot is dead: a kill. A jet that has merely
 * lost a wing or an engine is still flying (badly) and is not on this list —
 * it is down when it hits the ground or the pilot ejects.
 */
export function isAirframeLost(dmg: DamageState): boolean {
  return dmg.structuralFailure || dmg.zones.FUSELAGE >= 1 || dmg.zones.COCKPIT >= 1
}

/** Lost parts as a small bitmask for the network. */
export const PART_BITS = {
  WING_LEFT: 1,
  WING_RIGHT: 2,
  TAIL: 4,
  ENGINE0_OUT: 8,
  ENGINE1_OUT: 16,
  ENGINE0_FIRE: 32,
  ENGINE1_FIRE: 64,
} as const

/**
 * Each engine's smoke level rides above the part flags as two bits (0..3), so
 * a peer or a replay draws the same grey trail the owner sees, not just fire.
 */
const ENGINE_LEVEL_SHIFT = [7, 9] as const
/** Engine damage below this trails no smoke (matches the exterior's smoke threshold). */
export const ENGINE_SMOKE_FROM = 0.35

export const MAX_PART_BITS = 2047

/** Engine damage as a 0..3 smoke level: 0 is clean, 3 is just short of fire. */
export function engineSmokeLevel(damage: number): number {
  if (damage <= ENGINE_SMOKE_FROM) return 0
  return Math.min(3, 1 + Math.floor(((damage - ENGINE_SMOKE_FROM) / (1 - ENGINE_SMOKE_FROM)) * 3))
}

/** The engine damage a smoke level stands for: the middle of its band. */
export function engineDamageForLevel(level: number): number {
  if (level <= 0) return 0
  return ENGINE_SMOKE_FROM + ((Math.min(3, level) - 0.5) / 3) * (1 - ENGINE_SMOKE_FROM)
}

export function encodeDamageParts(dmg: DamageState): number {
  let m = 0
  if (dmg.wingLeftLost) m |= PART_BITS.WING_LEFT
  if (dmg.wingRightLost) m |= PART_BITS.WING_RIGHT
  if (dmg.tailLost) m |= PART_BITS.TAIL
  if (dmg.engines[0]!.failed) m |= PART_BITS.ENGINE0_OUT
  if (dmg.engines[1]!.failed) m |= PART_BITS.ENGINE1_OUT
  if (dmg.engines[0]!.onFire) m |= PART_BITS.ENGINE0_FIRE
  if (dmg.engines[1]!.onFire) m |= PART_BITS.ENGINE1_FIRE
  m |= engineSmokeLevel(dmg.engines[0]!.damage) << ENGINE_LEVEL_SHIFT[0]
  m |= engineSmokeLevel(dmg.engines[1]!.damage) << ENGINE_LEVEL_SHIFT[1]
  return m
}

/** Smoke level (0..3) of engine `i` in an encoded mask. */
export function decodeEngineLevel(m: number, i: 0 | 1): number {
  return (m >> ENGINE_LEVEL_SHIFT[i]) & 3
}

/** Mirror a peer's lost parts onto a local copy (visual only — peers are not integrated). */
export function applyDamageParts(dmg: DamageState, m: number): void {
  dmg.wingLeftLost = (m & PART_BITS.WING_LEFT) !== 0
  dmg.wingRightLost = (m & PART_BITS.WING_RIGHT) !== 0
  dmg.tailLost = (m & PART_BITS.TAIL) !== 0
  const e0 = dmg.engines[0]!, e1 = dmg.engines[1]!
  e0.failed = (m & PART_BITS.ENGINE0_OUT) !== 0
  e1.failed = (m & PART_BITS.ENGINE1_OUT) !== 0
  e0.onFire = (m & PART_BITS.ENGINE0_FIRE) !== 0
  e1.onFire = (m & PART_BITS.ENGINE1_FIRE) !== 0
  e0.damage = engineDamageForLevel(decodeEngineLevel(m, 0))
  e1.damage = engineDamageForLevel(decodeEngineLevel(m, 1))
  dmg.zones.ENGINE = Math.max(e0.damage, dmg.engineCount >= 2 ? e1.damage : 0)
  e0.output = e0.failed ? 0 : 1
  e1.output = e1.failed ? 0 : 1
  dmg.onFire = e0.onFire || e1.onFire
  dmg.engineFailed = e0.failed && (dmg.engineCount < 2 || e1.failed)
}
