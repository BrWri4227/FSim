import type { AircraftSpec } from '../types/aircraft'
import type { DamageState } from '../types/damage'
import { applyHit } from './DamageModel'
import { clamp } from '../utils/MathUtils'

/**
 * Airframe over-G: what pulling past the placard costs once the G limiter is
 * overridden.
 *
 * With the limiter off the FCS stops limiting the stick: the stabilators go to
 * full travel and the jet pulls whatever the wing can make — 14–16 G for the
 * F-22 and Su-27 at 350–420 m/s. Tuned around keyboard play, where a held pitch
 * key is always a full-stick pull and the only choice is how long to hold:
 *  - Authority is fed in over a held pull ({@link heldPullOverrideFraction}):
 *    the first 0.35 s of a pull is still limited to placard, and full
 *    deflection takes ~1.85 s. A keyboard jink or a short defensive yank stays
 *    at placard; only a deliberate held pull goes deep. Sticks get the same
 *    ramp, so keyboard and pad play to the same envelope.
 *  - Damage is fatigue, not a per-frame threshold: it accumulates with how far
 *    *and* how long the jet is over placard, with a deadband for the overshoot
 *    any hard pull makes. A momentary spike costs nothing; a held max pull
 *    wears the wings down over seconds, with OVER G flashing the whole time.
 *  - Past ultimate load (2× placard held for half a second) a wing breaks
 *    off — an edge case, not the price of holding the key. The jet keeps
 *    flying on what is left (see DamageModel / FlightModel).
 */

/**
 * Reference over-G for tuning: the F/A-18's paddle override, 7.5 → 10 G
 * (×1.33). A held pull here costs a few hundredths of wing per second.
 */
export const OVERRIDE_G_FACTOR = 1.33

/** Fractional excess over placard that does no damage: the overshoot any hard keyboard yank makes. */
const OVER_G_DEADBAND = 0.07
/**
 * Wing damage per second = rate × (excess past the deadband)^{@link DAMAGE_EXPONENT}.
 * At ×1.33 (0.26 past the deadband) ~0.04/s per wing; at a full-deflection
 * ×1.8 (0.73 past) ~0.15/s, so a 3 s max-deflection hold takes ~0.45 off each
 * wing (roll authority badly down) and ~6–7 s loses the airframe. Easing off
 * always cuts the rate by more than the G you give up.
 */
const WING_DAMAGE_RATE = 0.23
/**
 * Steeper than linear so a little over placard is cheap, but not quadratic:
 * full deflection reaches nearly 2× placard, where a quadratic curve broke the
 * jet in about two seconds of a held key.
 */
const DAMAGE_EXPONENT = 1.3
/** Fuselage fatigue relative to the wings — the wings go first. */
const FUSELAGE_SHARE = 0.4
/** Ultimate load: past this × placard (smoothed), held, the structure lets go. */
const ULTIMATE_FACTOR = 2.0
/** Time (s) beyond ultimate before failure, so a transient can't kill. */
const ULTIMATE_HOLD_SEC = 0.5
/**
 * The structure is charged on load low-passed over this time constant (s), not
 * per-frame G: limiter hunting at high q-bar and frame-time jitter make brief
 * peaks a couple of G over the mean, which a keyboard player cannot avoid and
 * which would otherwise dominate the damage curve.
 */
const LOAD_TAU_SEC = 0.25
/** Wing damage rate (/s) worth an OVER G caution — below this it is noise a pilot can't act on. */
const CAUTION_RATE = 0.003

/** How long a held pull stays at placard before the override starts to feed in (s). */
const KB_OVERRIDE_DELAY_SEC = 0.35
/** Time (s) from the delay to full, unlimited authority. */
const KB_OVERRIDE_RAMP_SEC = 1.5

/**
 * Fraction (0..1) of the override G margin a pull has earned after being held
 * (same direction, never released) for `heldSec`. 0 = still at placard.
 */
export function heldPullOverrideFraction(heldSec: number): number {
  // Eased in: the authority that matters (well past placard) arrives late in
  // the hold, so a 1 s defensive yank stays near placard.
  const x = clamp((heldSec - KB_OVERRIDE_DELAY_SEC) / KB_OVERRIDE_RAMP_SEC, 0, 1)
  return x * x
}

/**
 * Positive / negative G limits the FCS holds with the limiter overridden, for a
 * given share of authority released. Opens from placard (0) toward 2× placard,
 * then unlimited at 1 — the stick goes straight to the surfaces.
 */
export function overrideGLimits(spec: AircraftSpec, fraction = 1, massKg?: number): { pos: number; neg: number } {
  const f = clamp(fraction, 0, 1)
  if (f >= 1) return { pos: Infinity, neg: -Infinity }
  return { pos: positiveGLimit(spec, massKg) * (1 + f), neg: spec.maxGNegative * (1 + f) }
}

/**
 * Positive G placard at a gross mass. Aircraft without `loadFactorLimits` (and
 * any caller that does not know the mass) get `maxGPositive`, so the fighter
 * fleet is unchanged. With a table the limit is interpolated between mass
 * breakpoints and held at the end values outside them.
 */
export function positiveGLimit(spec: AircraftSpec, massKg?: number): number {
  const table = spec.loadFactorLimits
  if (!table || table.length === 0 || massKg === undefined || !Number.isFinite(massKg)) return spec.maxGPositive
  const first = table[0]!
  if (massKg <= first.massKg) return first.positiveG
  for (let i = 1; i < table.length; i++) {
    const hi = table[i]!
    if (massKg <= hi.massKg) {
      const lo = table[i - 1]!
      const t = (massKg - lo.massKg) / Math.max(hi.massKg - lo.massKg, 1e-6)
      return lo.positiveG + (hi.positiveG - lo.positiveG) * t
    }
  }
  return table[table.length - 1]!.positiveG
}

/** How far over its placard the airframe is, as a fraction (0 = within limits). */
export function overGExcess(g: number, spec: AircraftSpec, massKg?: number): number {
  const limit = positiveGLimit(spec, massKg)
  if (g > limit) return g / limit - 1
  if (spec.maxGNegative < 0 && g < spec.maxGNegative) return g / spec.maxGNegative - 1
  return 0
}

/** Wing damage per second at load factor `g`. */
export function overGDamageRate(g: number, spec: AircraftSpec, massKg?: number): number {
  const e = overGExcess(g, spec, massKg) - OVER_G_DEADBAND
  return e > 0 ? WING_DAMAGE_RATE * e ** DAMAGE_EXPONENT : 0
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
 * How a symmetric pull's load splits between the wings. Rolling while pulling
 * loads the rising wing harder (its angle of attack goes up), and a wing that
 * is already damaged is weaker — so one wing always lets go first.
 * Returns [left, right] multipliers on the fatigue rate.
 */
function wingLoadShare(dmg: DamageState, rollRateRadS: number): [number, number] {
  const roll = clamp(rollRateRadS / 1.5, -1, 1)
  // +p rolls right: the left wing rises and takes more of the load.
  const left = (1 + 0.25 * roll) * (1 + 0.5 * dmg.zones.WING_LEFT)
  const right = (1 - 0.25 * roll) * (1 + 0.5 * dmg.zones.WING_RIGHT)
  return [left, right]
}

/**
 * Apply one tick of over-G fatigue for instantaneous load factor `g`. Returns
 * true when the airframe is being stressed enough to warn about (the OVER G
 * caution). `invincible` absorbs the damage but still reports the stress.
 *
 * Over-stress breaks a wing off, not the whole jet: past ultimate load the
 * more heavily loaded wing fails outright, and fatigue never takes both wings
 * on the same tick. Losing a wing unloads the jet (half the lift is gone), so
 * the other one survives unless the pilot keeps pulling on it.
 * `rollRateRadS` (body p) decides which wing is carrying more.
 */
export function applyOverG(
  dmg: DamageState,
  g: number,
  spec: AircraftSpec,
  mem: OverGMemory,
  dt: number,
  invincible = false,
  rollRateRadS = 0,
  massKg?: number,
): boolean {
  if (dt > 0) mem.loadG += (g - mem.loadG) * (1 - Math.exp(-dt / LOAD_TAU_SEC))
  const load = mem.loadG
  const excess = overGExcess(load, spec, massKg)
  mem.pastUltimateSec = excess > ULTIMATE_FACTOR - 1 ? mem.pastUltimateSec + dt : 0
  const rate = overGDamageRate(load, spec, massKg)
  if (invincible || dt <= 0) return rate > CAUTION_RATE

  const [shareL, shareR] = wingLoadShare(dmg, rollRateRadS)
  if (mem.pastUltimateSec >= ULTIMATE_HOLD_SEC) {
    // The weaker or harder-loaded wing goes; if one is already gone, the other.
    const leftGoes = dmg.wingLeftLost ? false : dmg.wingRightLost ? true : shareL >= shareR
    applyHit(dmg, leftGoes ? 'WING_LEFT' : 'WING_RIGHT', 1)
    applyHit(dmg, 'FUSELAGE', 0.1)
    mem.pastUltimateSec = 0
    return true
  }
  if (rate <= 0) return false
  const leftWasLost = dmg.wingLeftLost, rightWasLost = dmg.wingRightLost
  const wasStructural = dmg.structuralFailure
  // Both wings together (symmetric pull), so the jet doesn't start rolling
  // off on its own; the fuselage follows more slowly.
  if (!leftWasLost) applyHit(dmg, 'WING_LEFT', rate * shareL * dt)
  if (!rightWasLost) applyHit(dmg, 'WING_RIGHT', rate * shareR * dt)
  // Never both wings on one tick: the one carrying less holds on, unloaded by
  // the other's failure.
  if (!leftWasLost && !rightWasLost && dmg.wingLeftLost && dmg.wingRightLost) {
    if (shareL >= shareR) { dmg.wingRightLost = false; dmg.zones.WING_RIGHT = 0.97 }
    else { dmg.wingLeftLost = false; dmg.zones.WING_LEFT = 0.97 }
    dmg.structuralFailure = wasStructural
  }
  applyHit(dmg, 'FUSELAGE', rate * FUSELAGE_SHARE * dt)
  return rate > CAUTION_RATE
}
