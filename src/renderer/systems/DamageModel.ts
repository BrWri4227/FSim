import type { DamageState, DamageZone, EngineDamage, FlightPenalties } from '../types/damage'
import { clamp } from '../utils/MathUtils'

/** Engine damage past which it catches fire. */
const ENGINE_FIRE_AT = 0.65
/** Engine damage past which it stops producing thrust. */
const ENGINE_FAIL_AT = 0.85
/**
 * One hit at least this severe on an engine is a blast in the engine bay, not
 * a hole in a duct: it carries into the fuselage (and the other engine), so a
 * dead-centre missile from below is still a kill.
 */
const ENGINE_BLAST_SEVERITY = 0.9
/** Fuselage damage per unit severity from an engine-bay blast. */
const ENGINE_BLAST_FUSELAGE = 0.65
/** Damage carried into the neighbouring engine by an engine-bay blast, per unit severity. */
const ENGINE_BLAST_NEIGHBOUR = 0.35
/** Fuselage damage when a turbine lets go (engine damage reaches 1). */
const TURBINE_BURST_FUSELAGE = 0.1
/** Engine damage per second while it burns. */
const FIRE_ENGINE_RATE = 0.03
/** Fuselage damage per second while an engine burns — a long fire can still kill the jet. */
const FIRE_FUSELAGE_RATE = 0.008
/** Seconds a fire keeps burning after its engine has stopped and the fuel is cut off. */
const FIRE_BURNOUT_SEC = 8
/** Time constant (s) of a failed engine winding down. */
const ENGINE_RUNDOWN_TAU_SEC = 1.2
/** Fuselage damage at which the airframe breaks up. */
const FUSELAGE_BREAKUP_AT = 0.88
/** Cockpit damage at which the pilot is incapacitated and the jet is lost. */
const COCKPIT_LOSS_AT = 0.8

/** Share of the jet's lift the two wings make; the rest is body and LEX lift. */
export const WING_LIFT_SHARE = 0.75
/** Spanwise centre of one wing's lift, as a fraction of the full span. */
const WING_LIFT_ARM_FRACTION = 0.2

/**
 * Apply a damage hit to a specific zone.
 * invincible: when true (e.g. debug god-mode), hits are absorbed silently.
 * engineIndex: which engine an ENGINE hit lands on (0 left, 1 right); random on a twin when omitted.
 * Returns true if the aircraft is now destroyed (should be removed from simulation).
 */
export function applyHit(
  dmg: DamageState,
  zone: DamageZone,
  severity: number,
  invincible = false,
  engineIndex?: number,
  /** Share of an engine blast that reaches the other engine (widely separated nacelles: much less). */
  neighbourBlast = ENGINE_BLAST_NEIGHBOUR,
): boolean {
  if (invincible) return false

  if (zone === 'ENGINE') {
    hitEngine(dmg, engineIndex ?? pickEngine(dmg), severity, neighbourBlast)
  } else {
    dmg.zones[zone] = clamp(dmg.zones[zone] + severity, 0, 1)
  }
  return settleDamage(dmg)
}

/** A twin's engine bays are side by side: either one can take the hit. */
function pickEngine(dmg: DamageState): number {
  return dmg.engineCount >= 2 && Math.random() < 0.5 ? 1 : 0
}

function hitEngine(dmg: DamageState, index: number, severity: number, neighbourBlast: number): void {
  const i = dmg.engineCount >= 2 ? clamp(Math.round(index), 0, 1) : 0
  const e = dmg.engines[i]!
  const before = e.damage
  e.damage = clamp(e.damage + severity, 0, 1)
  if (before < 1 && e.damage >= 1) {
    dmg.zones.FUSELAGE = clamp(dmg.zones.FUSELAGE + TURBINE_BURST_FUSELAGE, 0, 1)
  }
  if (severity >= ENGINE_BLAST_SEVERITY) {
    dmg.zones.FUSELAGE = clamp(dmg.zones.FUSELAGE + ENGINE_BLAST_FUSELAGE * severity, 0, 1)
    if (dmg.engineCount >= 2) {
      const other = dmg.engines[1 - i]!
      other.damage = clamp(other.damage + neighbourBlast * severity, 0, 1)
      updateEngineFlags(other)
    }
  }
  updateEngineFlags(e)
}

function updateEngineFlags(e: EngineDamage): void {
  // A burnt-out fire does not relight on its own; only fresh damage can.
  if (e.damage > ENGINE_FIRE_AT && !e.failed) e.onFire = true
  if (e.damage > ENGINE_FAIL_AT) e.failed = true
}

/**
 * Turn zone damage into lost parts and the summary flags, and decide whether
 * the airframe is gone. Losing one wing, the tail or an engine is not a kill:
 * the jet keeps flying with whatever it has left.
 */
function settleDamage(dmg: DamageState): boolean {
  const z = dmg.zones
  if (z.WING_LEFT >= 1) dmg.wingLeftLost = true
  if (z.WING_RIGHT >= 1) dmg.wingRightLost = true
  if (z.TAIL >= 1) dmg.tailLost = true

  if (z.FUSELAGE > FUSELAGE_BREAKUP_AT || z.COCKPIT > COCKPIT_LOSS_AT) {
    for (const e of dmg.engines) e.failed = true
    dmg.structuralFailure = true
  }

  // Both wings gone: nothing left to fly on.
  const destroyed =
    z.FUSELAGE >= 1 ||
    z.COCKPIT >= 1 ||
    (dmg.wingLeftLost && dmg.wingRightLost)

  if (destroyed) dmg.structuralFailure = true
  syncEngineSummary(dmg)
  return destroyed
}

function syncEngineSummary(dmg: DamageState): void {
  const n = dmg.engineCount >= 2 ? 2 : 1
  let worst = 0
  let fire = false
  let allOut = true
  for (let i = 0; i < n; i++) {
    const e = dmg.engines[i]!
    worst = Math.max(worst, e.damage)
    fire ||= e.onFire
    allOut &&= e.failed
  }
  dmg.zones.ENGINE = worst
  dmg.onFire = fire
  dmg.engineFailed = allOut
}

/**
 * Advance the damage that keeps happening between hits: engine fires eat
 * their engine and, slowly, the fuselage; a fire goes out a few seconds after
 * its engine stops (fuel shut off); a failed engine winds down rather than
 * cutting out in one frame. Returns true if this tick destroyed the airframe.
 */
export function updateDamage(dmg: DamageState, dt: number, invincible = false): boolean {
  if (dt <= 0 || dmg.structuralFailure) return false
  const n = dmg.engineCount >= 2 ? 2 : 1
  for (let i = 0; i < n; i++) {
    const e = dmg.engines[i]!
    if (e.onFire && !invincible) {
      e.damage = clamp(e.damage + FIRE_ENGINE_RATE * dt, 0, 1)
      dmg.zones.FUSELAGE = clamp(dmg.zones.FUSELAGE + FIRE_FUSELAGE_RATE * dt, 0, 1)
      if (e.damage > ENGINE_FAIL_AT) e.failed = true
    }
    if (e.failed && e.onFire) {
      e.burnAfterFailSec += dt
      if (e.burnAfterFailSec >= FIRE_BURNOUT_SEC) e.onFire = false
    }
    const target = engineThrustShare(e)
    e.output = target >= e.output ? target : target + (e.output - target) * Math.exp(-dt / ENGINE_RUNDOWN_TAU_SEC)
  }
  return settleDamage(dmg)
}

/** Share of rated thrust a damaged engine still makes (before wind-down). */
function engineThrustShare(e: EngineDamage): number {
  return e.failed ? 0 : clamp(1 - e.damage * 0.85, 0.05, 1)
}

/**
 * What an engine is making right now: a damaged engine loses thrust at once,
 * a failed one winds down over a second or two.
 */
function engineThrustNow(e: EngineDamage): number {
  return e.failed ? e.output : Math.min(e.output, engineThrustShare(e))
}

/** Every engine has flamed out (fuel exhausted). No fire — there is nothing left to burn. */
export function flameOutAllEngines(dmg: DamageState): void {
  for (const e of dmg.engines) e.failed = true
  syncEngineSummary(dmg)
}

/** Start again engines that only stopped for want of fuel. */
export function relightEngines(dmg: DamageState, dry: readonly EngineDamage[]): void {
  for (const e of dry) {
    e.failed = false
    e.output = engineThrustShare(e)
  }
  syncEngineSummary(dmg)
}

/** How much of its lift one wing still makes. */
function wingLiftFraction(zone: number, lost: boolean): number {
  if (lost) return 0
  // A few holes cost little; a shredded wing loses a good part of its lift.
  return 1 - 0.3 * clamp((zone - 0.4) / 0.6, 0, 1)
}

/**
 * @param engineArmM lateral distance (m) from the centreline to each engine of a twin;
 *   0 (or a single engine) means no asymmetric-thrust yaw.
 */
export function computeFlightPenalties(dmg: DamageState, engineArmM = 0): FlightPenalties {
  const wl   = dmg.zones.WING_LEFT
  const wr   = dmg.zones.WING_RIGHT
  const tail = dmg.zones.TAIL
  const fus  = dmg.zones.FUSELAGE

  // Fuselage damage can depressurize the shared flight-control hydraulics.
  const hydraulicAuthority = 1 - 0.55 * clamp((fus - 0.2) / 0.68, 0, 1)

  // Wing damage reduces roll authority and adds asymmetric drag
  const rollMult  = clamp(1 - (wl + wr) * 0.65, 0.05, 1)
  // Tail damage reduces pitch and yaw authority
  const pitchMult = clamp(1 - tail * 0.75 - fus * 0.25, 0.05, 1)

  // Thrust: each engine's spooled output, averaged over the engines fitted.
  const twin = dmg.engineCount >= 2
  const t0 = engineThrustNow(dmg.engines[0]!), t1 = engineThrustNow(dmg.engines[1]!)
  const thrustMult = dmg.engineFailed
    ? 0
    : twin ? (t0 + t1) / 2 : t0
  // Left engine stronger → nose right (+N). Half the arm: each engine is half the jet's thrust.
  const thrustYawArmM = twin && !dmg.engineFailed ? engineArmM * (t0 - t1) / 2 : 0

  // Asymmetric drag from unequal wing damage
  const asymDrag = Math.abs(wl - wr) * 0.06
  // Fuel leak: ramps up quickly once an engine is damaged
  const en = dmg.zones.ENGINE
  const fuelLeakMult = en > 0.3 ? 1 + en * 6 : 1.0

  // Wing lift: losing a wing takes its share of lift and leaves the other one
  // rolling the jet toward the stump. Body lift keeps some of it flying.
  const fL = wingLiftFraction(wl, dmg.wingLeftLost)
  const fR = wingLiftFraction(wr, dmg.wingRightLost)
  const liftMult = 1 - WING_LIFT_SHARE * (1 - (fL + fR) / 2)
  const asymLiftCl = -0.5 * WING_LIFT_SHARE * (fR - fL) * WING_LIFT_ARM_FRACTION
  const rollDamping = clamp(1 - 0.5 * ((dmg.wingLeftLost ? 1 : 0) + (dmg.wingRightLost ? 1 : 0)), 0.2, 1)

  // Fins: rudder authority falls with damage; once they are gone, so does the
  // weathercock stability that keeps the nose into wind.
  const yawAuth = dmg.tailLost ? 0.1 : clamp(1 - 0.5 * tail, 0.1, 1)
  const dirStab = dmg.tailLost ? 0.15 : 1 - 0.3 * clamp((tail - 0.5) / 0.5, 0, 1)

  return {
    thrustMultiplier:          thrustMult,
    rollAuthorityMultiplier:   rollMult * hydraulicAuthority,
    pitchAuthorityMultiplier:  pitchMult * hydraulicAuthority,
    asymmetricDragCD:          asymDrag,
    fuelLeakMultiplier:        fuelLeakMult,
    liftMultiplier:            liftMult,
    asymmetricLiftCl:          asymLiftCl,
    rollDampingMultiplier:     rollDamping,
    yawAuthorityMultiplier:    yawAuth * hydraulicAuthority,
    directionalStabilityMultiplier: dirStab,
    thrustYawArmM,
  }
}

/** Overall 0–1 damage level (for visual tinting). */
export function overallDamage(dmg: DamageState): number {
  const zones = dmg.zones
  return clamp(
    (zones.ENGINE * 0.35 + zones.FUSELAGE * 0.25 + zones.COCKPIT * 0.20 +
     (zones.WING_LEFT + zones.WING_RIGHT) * 0.10 + zones.TAIL * 0.10),
    0, 1
  )
}
