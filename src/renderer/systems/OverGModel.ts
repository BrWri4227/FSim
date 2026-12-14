import type { AircraftSpec } from '../types/aircraft'
import type { DamageState } from '../types/damage'
import { applyHit } from './DamageModel'
import { clamp } from '../utils/MathUtils'

/**
 * Airframe over-G: what pulling past the placard costs once the G limiter is
 * overridden.
 *
 * Tuned around keyboard play. A keyboard pitch key is binary, so with the
 * limiter off a held key is a full-stick pull: the player cannot choose to sit
 * "a little" over placard, only how long to hold. So:
 *  - The override does not open the envelope to whatever the wing can make. It
 *    raises the limit to {@link OVERRIDE_G_FACTOR} × placard (the F/A-18 paddle
 *    is 7.5 → 10 G, ×1.33), and that extra G is fed in over a held pull
 *    ({@link heldPullOverrideFraction}), so a keyboard jink or a short
 *    defensive yank stays at placard and only a deliberate held pull goes deep.
 *    It applies to sticks too, so keyboard and pad play to the same envelope.
 *  - Damage is fatigue, not a per-frame threshold: it accumulates with how far
 *    *and* how long the jet is over placard, quadratically in the excess, with
 *    a deadband for the overshoot any hard pull makes. A momentary spike costs
 *    nothing; a sustained max-override pull wears the wings down over seconds.
 *  - Only far past the override ceiling, held, does the airframe fail outright.
 */

/** With the limiter overridden, the FCS still caps load factor at this × placard. */
export const OVERRIDE_G_FACTOR = 1.33

/** Fractional excess over placard that does no damage: the overshoot any hard keyboard yank makes. */
const OVER_G_DEADBAND = 0.07
/**
 * Wing damage per second per (excess past the deadband)². At the override
 * ceiling (0.33 over, 0.26 past the deadband) that is ~0.047/s per wing: a 4 s
 * held max pull at the ceiling takes ~0.19 off each wing (roll authority down
 * a quarter); about 20 s in total there loses the airframe. In practice jets
 * bleed energy and fall off the ceiling, so a real 8 s held pull at 350 m/s
 * costs 0.1–0.25. Halfway to the ceiling costs a quarter as much, so easing off
 * is always worth it.
 */
const WING_DAMAGE_RATE = 0.7
/** Fuselage fatigue relative to the wings — the wings go first. */
const FUSELAGE_SHARE = 0.4
/** Ultimate load: past this × placard the structure lets go. */
const ULTIMATE_FACTOR = 1.5
/** Time (s) beyond ultimate before failure, so a one-frame physics spike can't kill. */
const ULTIMATE_HOLD_SEC = 0.25
/**
 * The structure is charged on load low-passed over this time constant (s), not
 * per-frame G: limiter hunting at high q-bar and frame-time jitter make brief
 * peaks a couple of G over the mean, which a keyboard player cannot avoid and
 * which would otherwise dominate a quadratic damage curve.
 */
const LOAD_TAU_SEC = 0.25
/** Wing damage rate (/s) worth an OVER G caution — below this it is noise a pilot can't act on. */
const CAUTION_RATE = 0.003

/** How long a held pull stays at placard before the override starts to feed in (s). */
const KB_OVERRIDE_DELAY_SEC = 0.35
/** Time (s) from the delay to the full override ceiling. */
const KB_OVERRIDE_RAMP_SEC = 1.5

/**
 * Fraction (0..1) of the override G margin a pull has earned after being held
 * (same direction, never released) for `heldSec`. 0 = still at placard.
 */
export function heldPullOverrideFraction(heldSec: number): number {
  return clamp((heldSec - KB_OVERRIDE_DELAY_SEC) / KB_OVERRIDE_RAMP_SEC, 0, 1)
}

/** Positive / negative G limits the FCS holds with the limiter overridden, for a given override fraction. */
export function overrideGLimits(spec: AircraftSpec, fraction = 1): { pos: number; neg: number } {
  const k = 1 + (OVERRIDE_G_FACTOR - 1) * clamp(fraction, 0, 1)
  return { pos: spec.maxGPositive * k, neg: spec.maxGNegative * k }
}

/** How far over its placard the airframe is, as a fraction (0 = within limits). */
export function overGExcess(g: number, spec: AircraftSpec): number {
  if (g > spec.maxGPositive) return g / spec.maxGPositive - 1
  if (spec.maxGNegative < 0 && g < spec.maxGNegative) return g / spec.maxGNegative - 1
  return 0
}

/** Wing damage per second at load factor `g`. */
export function overGDamageRate(g: number, spec: AircraftSpec): number {
  const e = overGExcess(g, spec) - OVER_G_DEADBAND
  return e > 0 ? WING_DAMAGE_RATE * e * e : 0
}

export interface OverGMemory {
  /** Smoothed load factor the structure is charged on. */
  loadG: number
  /** Seconds continuously past ultimate load. */
  pastUltimateSec: number
}

export function createOverGMemory(): OverGMemory {
  return { loadG: 1, pastUltimateSec: 0 }
}

/**
 * Apply one tick of over-G fatigue for instantaneous load factor `g`. Returns
 * true when the airframe is being stressed enough to warn about (the OVER G
 * caution). `invincible` absorbs the damage but still reports the stress.
 */
export function applyOverG(
  dmg: DamageState,
  g: number,
  spec: AircraftSpec,
  mem: OverGMemory,
  dt: number,
  invincible = false,
): boolean {
  if (dt > 0) mem.loadG += (g - mem.loadG) * (1 - Math.exp(-dt / LOAD_TAU_SEC))
  const load = mem.loadG
  const excess = overGExcess(load, spec)
  mem.pastUltimateSec = excess > ULTIMATE_FACTOR - 1 ? mem.pastUltimateSec + dt : 0
  const rate = overGDamageRate(load, spec)
  if (invincible || dt <= 0) return rate > CAUTION_RATE

  if (mem.pastUltimateSec >= ULTIMATE_HOLD_SEC) {
    dmg.structuralFailure = true
    return true
  }
  if (rate <= 0) return false
  // Both wings together (symmetric pull), so the jet doesn't start rolling
  // off on its own; the fuselage follows more slowly.
  applyHit(dmg, 'WING_LEFT', rate * dt)
  applyHit(dmg, 'WING_RIGHT', rate * dt)
  applyHit(dmg, 'FUSELAGE', rate * FUSELAGE_SHARE * dt)
  return rate > CAUTION_RATE
}
