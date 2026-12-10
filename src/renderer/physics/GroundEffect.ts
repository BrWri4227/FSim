import { clamp } from '../utils/MathUtils'

/**
 * Ground effect.
 *
 * Within about one wingspan of the surface the ground blocks the wing's
 * downwash: the tip vortices can't fully form, so the induced angle shrinks.
 * Two consequences, both from that one change in induced angle:
 *  - induced drag drops, so the jet stops decelerating as hard in the flare;
 *  - the effective AoA rises, so the same attitude makes a little more lift.
 * Together they are the "cushion" that lets a jet float a few feet off the
 * runway while the speed bleeds, instead of going straight from flying to
 * sinking onto the gear.
 *
 * Induced-downwash reduction from McCormick: in ground effect the induced
 * drag is φ times its free-air value, φ = (16h/b)² / (1 + (16h/b)²),
 * so the removed fraction is 1 − φ = 1 / (1 + (16h/b)²).
 */

/** Wing height above the wheels' contact height, m (≈ CG height on the gear). */
export const GE_WING_ABOVE_CONTACT_M = 1.5
/** Oswald span efficiency used for the induced angle (fighter planform). */
const GE_OSWALD = 0.8

/** Fraction (0..1) of the induced downwash the ground removes at this wing height. */
export function groundEffectFraction(wingHeightM: number, spanM: number): number {
  const r = (16 * Math.max(wingHeightM, 0.1)) / Math.max(spanM, 1)
  return 1 / (1 + r * r)
}

export interface GroundEffectDeltas {
  dCL: number
  dCD: number
}

const NONE: GroundEffectDeltas = { dCL: 0, dCD: 0 }

/**
 * Lift and drag increments from ground effect.
 *
 * @param wheelHeightM  height of the wheels above their contact surface, m
 * @param CL            total lift coefficient in free air (table + controls + flaps)
 * @param alphaDeg      angle of attack; the effect fades once the wing separates
 */
export function groundEffectDeltas(
  wheelHeightM: number,
  spanM: number,
  wingAreaM2: number,
  CL: number,
  alphaDeg: number,
): GroundEffectDeltas {
  if (CL <= 0 || wheelHeightM > 2 * spanM) return NONE
  const frac = groundEffectFraction(Math.max(wheelHeightM, 0) + GE_WING_ABOVE_CONTACT_M, spanM)
  // Separated flow has no organised tip vortex to suppress.
  const attached = 1 - clamp((alphaDeg - 20) / 15, 0, 1)
  if (frac * attached < 1e-4) return NONE

  const AR = (spanM * spanM) / wingAreaM2
  const K = 1 / (Math.PI * GE_OSWALD * AR)
  // Finite-wing lift-curve slope (Helmbold), per rad.
  const clAlpha = (2 * Math.PI * AR) / (2 + Math.sqrt(AR * AR + 4))
  // Induced angle α_i = K·CL; the ground removes `frac` of it.
  const dAlphaRad = frac * attached * K * CL
  return {
    dCL: clAlpha * dAlphaRad,
    dCD: -frac * attached * K * CL * CL,
  }
}
