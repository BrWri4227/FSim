/**
 * Measured handling for the aircraft selection card (roadmap item 20).
 *
 * Every number here comes from flying the real flight model headless, the same
 * way the turn-rate regression test does, so the card stays honest if an
 * airframe is retuned. Nothing is hand-authored.
 */
import { computeAeroCoeffs } from '../../physics/AeroCoefficients'
import { computeDerivedState, stepRK4 } from '../../physics/FlightModel'
import { neutralControls } from '../../input/neutralControls'
import { clamp, makeStateVec, quatFromEulerZYX } from '../../utils/MathUtils'
import { positiveGLimit } from '../../systems/OverGModel'
import { DEFAULT_APPROACH_AOA_DEG, type AircraftSpec } from '../../types/aircraft'
import type { FlightPenalties } from '../../types/damage'

const NO_DAMAGE: FlightPenalties = {
  thrustMultiplier: 1,
  rollAuthorityMultiplier: 1,
  pitchAuthorityMultiplier: 1,
  asymmetricDragCD: 0,
  fuelLeakMultiplier: 1,
}
const DT = 1 / 60
const G0 = 9.80665
const SEA_LEVEL_DENSITY = 1.225

export interface HandlingMeasure {
  /** Seconds from wings level to 90° of bank, full keyboard roll at 350 kt. */
  rollTo90Sec: number
  /** Mean turn rate over the standard 10-second turn (55° bank, 65% pull). */
  turnRateDegS: number
  /** Ground-track points (north, east, metres) for the same 10-second turn. */
  turnTrack: Array<[number, number]>
  /** Indicated airspeed for 1 g flight at the on-speed approach AoA, before flaps. */
  approachKts: number
  approachAoADeg: number
}

function combatMass(spec: AircraftSpec): number {
  return spec.mass.emptyMassKg + spec.mass.fuelCapacityKg * 0.5
}

function measureRoll(spec: AircraftSpec): number {
  const mass = combatMass(spec)
  let sv = makeStateVec([0, 0, -3048], [180, 0, 0], quatFromEulerZYX(0, 0, 0), [0, 0, 0])
  const ctrl = neutralControls({ roll: 1, throttle: 0.85 })
  for (let i = 1; i <= 600; i++) {
    sv = stepRK4(sv, spec, ctrl, mass, NO_DAMAGE, 0, DT)
    const bank = Math.abs(computeDerivedState(sv, spec, mass).roll) // degrees
    if (bank >= 90) return i * DT
  }
  return 10
}

/** Stick held through the standard turn. */
const STANDARD_PULL = 0.65

function measureTurn(spec: AircraftSpec): Pick<HandlingMeasure, 'turnRateDegS' | 'turnTrack'> {
  const mass = combatMass(spec)
  let sv = makeStateVec([0, 0, -3048], [206, 0, 0], quatFromEulerZYX(0, 0, 55 * Math.PI / 180), [0, 0, 0])
  // The flight controls would not let the pull past the G limit. No fighter gets there on this much stick.
  const limitG = positiveGLimit(spec, mass)
  let pull = STANDARD_PULL
  let prev = computeDerivedState(sv, spec, mass).headingDeg
  let turned = 0
  const track: Array<[number, number]> = [[0, 0]]
  for (let i = 1; i <= 600; i++) {
    const ctrl = neutralControls({ pitch: pull, roll: -0.1, throttle: 1 })
    sv = stepRK4(sv, spec, ctrl, mass, NO_DAMAGE, 0, DT)
    const { headingDeg: hdg, gCurrent } = computeDerivedState(sv, spec, mass, ctrl)
    pull = clamp(pull + (limitG - gCurrent) * 2 * DT, 0, STANDARD_PULL)
    let d = hdg - prev
    if (d > 180) d -= 360
    if (d < -180) d += 360
    turned += Math.abs(d)
    prev = hdg
    if (i % 15 === 0) track.push([sv[0]!, sv[1]!])
  }
  return { turnRateDegS: turned / 10, turnTrack: track }
}

function measureApproach(spec: AircraftSpec): Pick<HandlingMeasure, 'approachKts' | 'approachAoADeg'> {
  const aoa = spec.approachAoADeg ?? DEFAULT_APPROACH_AOA_DEG
  const { CL } = computeAeroCoeffs(spec.aero, aoa, 0, 0.2, 0, 0, 0, spec.mass.wingspanM, spec.mass.macM, 70)
  // Landing weight: a fifth of the fuel left.
  const mass = spec.mass.emptyMassKg + spec.mass.fuelCapacityKg * 0.2
  const v = Math.sqrt((2 * mass * G0) / (SEA_LEVEL_DENSITY * spec.mass.wingAreaM2 * Math.max(CL, 0.1)))
  return { approachKts: v * 1.94384, approachAoADeg: aoa }
}

const cache = new Map<string, HandlingMeasure>()

export function measureHandling(spec: AircraftSpec): HandlingMeasure {
  const hit = cache.get(spec.id)
  if (hit) return hit
  const result = { rollTo90Sec: measureRoll(spec), ...measureTurn(spec), ...measureApproach(spec) }
  cache.set(spec.id, result)
  return result
}

/** One-line plain-language summary relative to the rest of the roster. */
export function handlingSummary(m: HandlingMeasure, roster: HandlingMeasure[]): string {
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0
  const roll = m.rollTo90Sec / median(roster.map(r => r.rollTo90Sec))
  const turn = m.turnRateDegS / median(roster.map(r => r.turnRateDegS))
  const app = m.approachKts / median(roster.map(r => r.approachKts))
  const rollText = roll < 0.92 ? 'Quick to roll' : roll > 1.08 ? 'Slow to roll' : 'Average roll'
  const turnText = turn > 1.1 ? 'turns tighter than most' : turn < 0.9 ? 'turns wider than most' : 'turns like the pack'
  const appText = app > 1.05 ? 'lands fast — start slowing early.' : app < 0.95 ? 'forgiving slow approach.' : 'typical approach speed.'
  return `${rollText}, ${turnText}; ${appText}`
}
