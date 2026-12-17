import type { ControlInputs, AircraftSpec, AircraftState } from '../types/aircraft'
import { clamp, lerp, DEG2RAD } from '../utils/MathUtils'
import { overrideGLimits, positiveGLimit } from '../systems/OverGModel'

/**
 * Flight Control System — "carefree handling" AoA/G limiter.
 *
 * Rather than a hard fence at the placard AoA, this is a soft ceiling that the
 * pilot can lean on (and briefly punch through). The ceiling is speed-scheduled:
 *  - Fast (structural regime): held to the placard AoA / structural G.
 *  - Slow (< ~220 kt IAS): opens up to a post-stall gate so the player can pull
 *    off high-alpha nose-pointing (cobra, J-turn, high-AoA snaps).
 * Pitch authority is never fully zeroed — the stick always does something — with
 * a hard backstop only far past the gate to keep departures recoverable.
 *
 * The G limiter can be overridden in flight (state.gLimiterOff). Over a held
 * pull (see OverGModel.heldPullOverrideFraction) the G limit, the soft AoA
 * limit and the high-AoA lateral trim are all released until the stick goes
 * straight to the surfaces — full deflection. The first instants of a pull are
 * still held to placard, so a keyboard yank can't spike the jet, and time past
 * placard is what OverGModel charges for. Only the deep-stall runaway backstop
 * stays in.
 */
/**
 * Share of the pitch-rate lead (V·q/g) in the predicted G. 0.25 let the
 * overshoot backstop limit-cycle at high q-bar: supersonic, pitch rate answers
 * the stabilator far faster than G does, the under-led prediction let each pull
 * run long, the backstop then cut hard, and the stabilators pumped 0.1 ↔ 1.0 at
 * ~3 Hz with G bouncing ±1. 0.5 holds a steady stab at every speed with G
 * within ~0.1 of the old steady values (see GLimiterStability.test).
 */
const G_LEAD_WEIGHT = 0.5
/** Stateless fallback ramp width (G) when no limiter memory is supplied. */
const G_SOFT_BAND = 1.5
/** Integral limiter rate: d(ln scale)/dt per G of error (τ ≈ 1/(rate·G) ≈ 0.06 s at 9 G). */
const G_LIMIT_RATE = 2.0
/** Instant backstop above the limit: stick cut by 1 per this many G of predicted overshoot. */
const G_OVERSHOOT_BAND = 1.0

/**
 * Per-aircraft limiter memory. With it the G limiter is an integral loop that
 * settles exactly on the placard G; a purely proportional limiter either stops a
 * couple of G short or, with a narrow band, hunts ±1 G at high q-bar where a
 * few percent of stick is worth several G.
 */
export interface FCSMemory {
  gScale: number
  /** Last tick's AoA (deg) and filtered AoA rate (deg/s) for the limiter's lead. */
  prevAlphaDeg: number | null
  alphaRateDegS: number
  /**
   * With the limiter overridden: 0..1 share of the override G margin available
   * (0 = placard, 1 = full override). Set each tick by the owner from how long
   * the pull has been held.
   */
  overrideFraction: number
}

export function createFCSMemory(): FCSMemory {
  return { gScale: 1, prevAlphaDeg: null, alphaRateDegS: 0, overrideFraction: 1 }
}

/**
 * True while the jet's takeoff/landing control laws are engaged: gear down for
 * most fly-by-wire fighters, flaps out of UP for the Hornet's powered approach.
 * Always false for jets without such a mode.
 */
export function landingLawsActive(
  spec: Pick<AircraftSpec, 'landingLaws'>,
  state: Pick<AircraftState, 'gearDown' | 'flaps'>,
): boolean {
  const laws = spec.landingLaws
  if (!laws) return false
  return laws.trigger === 'gear' ? state.gearDown : state.flaps > 0
}

/** AoA limiter lead time (s): limit on where AoA will be, not where it is. */
const AOA_LEAD_SEC = 0.18

export function applyFCSLimits(
  controls: ControlInputs,
  state: AircraftState,
  spec: AircraftSpec,
  memory?: FCSMemory,
  dt = 0,
): ControlInputs {
  let pitch = controls.pitch
  let roll = controls.roll
  let yaw = controls.yaw

  const alphaAbs = Math.abs(state.alphaDeg)
  const alphaSign = state.alphaDeg >= 0 ? 1 : -1
  const alphaIncreasing = alphaAbs < 0.5
    ? Math.abs(controls.pitch) > 0
    : controls.pitch * alphaSign > 0

  // Speed-scheduled AoA ceiling. lowSpeedFrac: 0 above 250 kt, 1 below ~90 kt.
  const lowSpeedFrac = clamp((250 - state.iasKts) / 160, 0, 1)
  const postStallGateDeg = Math.min(72, spec.maxAoADeg * 2.3)
  // Landing laws (fly-by-wire jets only): the post-stall gate stays shut, so a
  // flare pull is held at the placard AoA (mushing, high-drag, still flying)
  // instead of opening up to the cobra gate and dropping the jet into a stall.
  // Jets without such a mode behave the same with the gear up or down.
  const landing = landingLawsActive(spec, state)
  const aoaCeilingDeg = landing
    ? spec.maxAoADeg
    : lerp(spec.maxAoADeg, postStallGateDeg, lowSpeedFrac)

  // AoA rate, low-passed. Limiting on current AoA alone let the jet overshoot
  // the ceiling, the stick got cut, AoA fell back and the stick returned — a
  // visible pitch bob in every hard pull. A short lead brakes the pull early.
  let alphaLead = 0
  if (memory && dt > 0) {
    if (memory.prevAlphaDeg !== null) {
      const raw = (state.alphaDeg - memory.prevAlphaDeg) / dt
      memory.alphaRateDegS += (raw - memory.alphaRateDegS) * (1 - Math.exp(-dt / 0.05))
    }
    memory.prevAlphaDeg = state.alphaDeg
    alphaLead = Math.max(0, memory.alphaRateDegS * alphaSign) * AOA_LEAD_SEC
  }

  // Limiter overridden: how much of the pilot's raw authority is restored
  // (0 = fully limited, 1 = straight to the surfaces), fed in over a held pull.
  const release = state.gLimiterOff ? clamp(memory?.overrideFraction ?? 1, 0, 1) : 0

  if (alphaIncreasing) {
    const softBandDeg = 6.0
    const margin = aoaCeilingDeg - (alphaAbs + alphaLead)
    if (margin < softBandDeg) {
      // Floor at 0.15 — never a dead stick.
      pitch *= lerp(clamp(margin / softBandDeg, 0.15, 1), 1, release)
    }
    // Hard backstop well past the gate: keeps a runaway tumble recoverable.
    if (alphaAbs > aoaCeilingDeg + 15) pitch *= 0.05
  }

  // G limiter (positive side): integral loop when limiter memory is supplied,
  // otherwise a soft ramp over a 1.5 G margin, floored so it never fully cuts.
  // Real G-command laws limit the G the jet is *heading toward*, not the G it is
  // at: pitch rate leads load factor, and in a steady pull n ≈ V·q/g. Limiting on
  // that lead stops a hard pull at high q-bar overshooting to 11–12 G before the
  // limiter catches up, so the soft band can be narrower and the jet gets close
  // to its placard G instead of settling a couple of G short.
  const [vn, ve, vd] = state.velocityNED
  const speedMS = Math.sqrt(vn * vn + ve * ve + vd * vd)
  const gravityN = Math.cos(state.pitchDeg * DEG2RAD) * Math.cos(state.rollDeg * DEG2RAD)
  const gLead = speedMS * state.angularRateBody[1] / 9.80665 + gravityN
  // Partial lead only: in a long pull the AoA keeps creeping up as speed bleeds,
  // so V·q/g reads ~0.5–1 G high and a full lead would stop the jet short; too
  // little lead and the backstop hunts at high q-bar (see G_LEAD_WEIGHT).
  const gPred = state.gCurrent + G_LEAD_WEIGHT * (gLead - state.gCurrent)
  const limits = state.gLimiterOff
    ? overrideGLimits(spec, release, state.totalMassKg)
    : { pos: positiveGLimit(spec, state.totalMassKg), neg: spec.maxGNegative }
  const gUpperMargin = limits.pos - Math.max(state.gCurrent, gPred)
  if (memory && dt > 0) {
    if (controls.pitch > 0) {
      memory.gScale = clamp(memory.gScale * Math.exp(G_LIMIT_RATE * gUpperMargin * dt), 0.03, 1)
      // Fast backstop for the first instants of a yank, before the integrator
      // has wound down: only bites on predicted overshoot, so it doesn't fight
      // the integrator at equilibrium.
      const overshootCut = clamp(1 + gUpperMargin / G_OVERSHOOT_BAND, 0.1, 1)
      pitch *= memory.gScale * overshootCut
    } else {
      memory.gScale = 1
    }
  } else if (gUpperMargin < G_SOFT_BAND && controls.pitch > 0) {
    pitch *= clamp(gUpperMargin / G_SOFT_BAND, 0.1, 1.0)
  }
  const gLowerMargin = Math.min(state.gCurrent, gPred) - limits.neg
  if (gLowerMargin < 2.0 && controls.pitch < 0) {
    pitch *= clamp(gLowerMargin / 2.0, 0.1, 1.0)
  }

  // Trim lateral authority once well past the placard AoA (departure resistance),
  // but keep most of it so high-alpha rolls still work.
  const aoaFrac = clamp(alphaAbs / Math.max(spec.maxAoADeg, 1), 0, 1)
  const lateralScale = 1 - 0.35 * clamp((aoaFrac - 0.85) / 0.5, 0, 1)
  roll *= lerp(lateralScale, 1, release)
  yaw *= lerp(lateralScale, 1, release)

  // Landing gains ask for a gentler roll at full stick. The surfaces keep their
  // full travel; the same input simply commands less of it. Not released by the
  // G-limiter override, which is a pitch-axis switch.
  if (landing) roll *= spec.landingLaws!.rollScale

  return { ...controls, pitch, roll, yaw }
}
