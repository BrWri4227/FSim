/**
 * Per-aircraft performance envelope against published figures.
 *
 * Static (trimmed, 1 G, clean, 50 % fuel) top speeds at sea level and 11 km in
 * afterburner and on military power, plus a dynamic max-G pull through the real
 * FCS. Bands are deliberately loose — this guards the *shape* of each jet's
 * envelope (who supercruises, roughly how fast each one tops out, that the G
 * limiter holds the placard) against regressions in the shared aero/engine code.
 *
 * Every per-aircraft number and test condition (published Vmax, tolerance,
 * dash band, supercruise flag and floors, G-check speed) comes from the
 * aircraft's descriptor in data/aircraft/envelopes.ts. This file holds only the
 * harness and the comparison operators.
 *
 * Checks the descriptor leaves null (stall, climb, roll, loadout G) do not run
 * for that aircraft, so the fighter fleet's results are unchanged. Where a
 * descriptor carries them they are measured from the simulated aero, engine and
 * flight-control code, never read back from the descriptor. A bound whose
 * reference is an estimate is titled as one: it guards against regressions and
 * is not verification against a published figure.
 */
import { describe, expect, it } from 'vitest'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { getEnvelope } from '../data/aircraft/envelopes'
import { computeAeroCoeffs } from './AeroCoefficients'
import { computeControlDeltas } from './ControlEffectiveness'
import { computeAtmosphere } from './Atmosphere'
import { computeCommandedThrustN, computeDerivedState, pitchStickToElevator, stepRK4, thrustLapse } from './FlightModel'
import { applyFCSLimits, createFCSMemory } from '../avionics/FCS'
import { measureHandling } from '../data/aircraft/handling'
import { summariseStores } from '../data/hardpoints/presets'
import { positiveGLimit } from '../systems/OverGModel'
import { makeStateVec, quatFromEulerZYX } from '../utils/MathUtils'
import { neutralControls } from '../input/neutralControls'
import type { AircraftSpec, AircraftState } from '../types/aircraft'
import type { FlightPenalties } from '../types/damage'

const G0 = 9.80665
const D2R = Math.PI / 180
const MAX_ELEV = 28 * D2R
const NO_DAMAGE: FlightPenalties = {
  thrustMultiplier: 1, rollAuthorityMultiplier: 1, pitchAuthorityMultiplier: 1,
  asymmetricDragCD: 0, fuelLeakMultiplier: 1,
}


const halfFuelMass = (s: AircraftSpec) => s.mass.emptyMassKg + s.mass.fuelCapacityKg * 0.5

/** Trimmed drag (N) at Mach/altitude and load factor `n` (default 1 G), or null if the jet can't make that lift there. */
function trimmedDragN(s: AircraftSpec, mach: number, altM: number, massKg: number, n = 1): number | null {
  const a = computeAtmosphere(altM, 0)
  const V = mach * a.speedOfSoundMS
  const q = 0.5 * a.densityKgM3 * V * V
  const S = s.mass.wingAreaM2
  const clReq = n * massKg * G0 / (q * S)
  const unitElev = computeControlDeltas(s.controlEffectiveness, mach, 1, 0, 0)
  const at = (aDeg: number) => {
    const c = computeAeroCoeffs(s.aero, aDeg, 0, mach, 0, 0, 0, s.mass.wingspanM, s.mass.macM, V)
    const de = Math.max(-MAX_ELEV, Math.min(MAX_ELEV, -c.Cm / unitElev.dCm))
    return { CL: c.CL + unitElev.dCL * de, CD: c.CD }
  }
  let lo = -5, hi = s.maxAoADeg
  if (at(hi).CL < clReq) return null
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (at(mid).CL < clReq) lo = mid; else hi = mid
  }
  return at(hi).CD * q * S
}

function vmax(s: AircraftSpec, altM: number, throttle: number): number {
  const m = halfFuelMass(s)
  const rho = computeAtmosphere(altM, 0).densityKgM3
  const T0 = computeCommandedThrustN(s, throttle)
  let best = 0
  for (let M = 0.3; M <= 3.0; M += 0.01) {
    const D = trimmedDragN(s, M, altM, m)
    if (D !== null && T0 * thrustLapse(s, rho, M, T0) >= D) best = M
  }
  return best
}

const KT_PER_MS = 1.94384
const FPM_PER_MS = 196.85

/** 1 g stall speed (kt) at sea level: trimmed CL max up to the placard AoA, flaps up. */
function stallSpeedKts(s: AircraftSpec, massKg: number): number {
  const mach = 0.2
  const a = computeAtmosphere(0, 0)
  const V = mach * a.speedOfSoundMS
  const unitElev = computeControlDeltas(s.controlEffectiveness, mach, 1, 0, 0)
  let clMax = 0
  for (let aDeg = 0; aDeg <= s.maxAoADeg; aDeg += 0.25) {
    const c = computeAeroCoeffs(s.aero, aDeg, 0, mach, 0, 0, 0, s.mass.wingspanM, s.mass.macM, V)
    const de = Math.max(-MAX_ELEV, Math.min(MAX_ELEV, -c.Cm / unitElev.dCm))
    clMax = Math.max(clMax, c.CL + unitElev.dCL * de)
  }
  return Math.sqrt((2 * massKg * G0) / (a.densityKgM3 * s.mass.wingAreaM2 * clMax)) * KT_PER_MS
}

/** Best specific excess power (ft/min) at full throttle, 1 g, clean, at an altitude. */
function bestClimbFpm(s: AircraftSpec, altM: number, massKg: number): number {
  const rho = computeAtmosphere(altM, 0).densityKgM3
  const T0 = computeCommandedThrustN(s, 1)
  let best = 0
  for (let M = 0.1; M <= 0.9; M += 0.005) {
    const D = trimmedDragN(s, M, altM, massKg)
    if (D === null) continue
    const V = M * computeAtmosphere(altM, 0).speedOfSoundMS
    const excess = (T0 * thrustLapse(s, rho, M, T0) - D) * V / (massKg * G0)
    best = Math.max(best, excess)
  }
  return best * FPM_PER_MS
}

/**
 * Best steady level turn rate (deg/s) at full throttle: at each speed the most
 * load factor whose trimmed drag the thrust still balances, capped at the
 * structural limit for this weight, then the best over speed.
 */
function steadyTurnRateDegS(s: AircraftSpec, altM: number, massKg: number): number {
  const a = computeAtmosphere(altM, 0)
  const T0 = computeCommandedThrustN(s, 1)
  const nCap = positiveGLimit(s, massKg)
  let best = 0
  for (let M = 0.15; M <= 0.9; M += 0.01) {
    const T = T0 * thrustLapse(s, a.densityKgM3, M, T0)
    const holds = (n: number): boolean => {
      const D = trimmedDragN(s, M, altM, massKg, n)
      return D !== null && D <= T
    }
    if (!holds(1)) continue
    let lo = 1
    if (holds(nCap)) lo = nCap
    else {
      let hi = nCap
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2
        if (holds(mid)) lo = mid; else hi = mid
      }
    }
    const V = M * a.speedOfSoundMS
    best = Math.max(best, (G0 * Math.sqrt(lo * lo - 1) / V) / D2R)
  }
  return best
}

/** Full-aft-stick pull through the real FCS; returns peak and settled G. */
function maxPull(s: AircraftSpec, kias: number, massKg?: number): { peak: number; settled: number } {
  const m = massKg ?? halfFuelMass(s)
  const dt = 1 / 120
  const altM = 3048
  const V = kias / 1.94384 / Math.sqrt(computeAtmosphere(altM, 0).densityKgM3 / 1.225)
  let sv = makeStateVec([0, 0, -altM], [V, 0, 0], quatFromEulerZYX(0, 0, 0), [0, 0, 0])
  const mem = createFCSMemory()
  let last = neutralControls({ throttle: 1 })
  let peak = 0
  let g = 1
  for (let i = 0; i < 300; i++) {
    const d = computeDerivedState(sv, s, m, last)
    const state = {
      ...d, pitchDeg: d.pitch, rollDeg: d.roll,
      velocityNED: [sv[3], sv[4], sv[5]], angularRateBody: [sv[10], sv[11], sv[12]],
      totalMassKg: m,
    } as unknown as AircraftState
    last = applyFCSLimits(neutralControls({ pitch: 1, throttle: 1 }), state, s, mem, dt)
    sv = stepRK4(sv, s, last, m, NO_DAMAGE, 0, dt, 0, 0, 0, s.mass.fuelCapacityKg * 0.5)
    g = computeDerivedState(sv, s, m, last).gCurrent
    peak = Math.max(peak, g)
  }
  return { peak, settled: g }
}

describe('performance envelope vs published figures', () => {
  for (const s of AIRCRAFT_ROSTER) {
    const env = getEnvelope(s.id)
    const vmaxHigh = env.vmaxMachAt11km

    it.skipIf(vmaxHigh === null)(
      vmaxHigh === null
        ? `${s.id}: top speed at 11 km skipped - no published Vmax at altitude for this ${env.aircraftClass}; the sea-level dash band is its top-speed check`
        : `${s.id}: top speed at 11 km within ${env.vmaxToleranceMach} M of published`,
      () => {
        expect(Math.abs(vmax(s, 11000, 1) - vmaxHigh!)).toBeLessThan(env.vmaxToleranceMach)
      },
    )

    const dashBasis = env.references ? ` [${env.references.seaLevelDash.basis}]` : ''
    it(`${s.id}: sea-level dash stays between ${env.seaLevelDash.minMach} and ${env.seaLevelDash.maxMach} M${dashBasis}`, () => {
      const v = vmax(s, 0, 1)
      expect(v).toBeGreaterThan(env.seaLevelDash.minMach)
      expect(v).toBeLessThan(env.seaLevelDash.maxMach)
    })

    it(`${s.id}: supercruise only where the real aircraft has it`, () => {
      const mil = vmax(s, 11000, s.engine.afterburnerThrottleMin)
      if (env.supercruise) expect(mil).toBeGreaterThan(env.supercruiseMinMach)
      else expect(mil).toBeLessThan(env.subsonicMilCeilingMach)
    })

    it(`${s.id}: G limiter settles on the placard at ${env.gPlacardCheckKts} kt without big overshoot`, () => {
      const { peak, settled } = maxPull(s, env.gPlacardCheckKts)
      expect(settled).toBeGreaterThan(s.maxGPositive - 0.4)
      expect(settled).toBeLessThan(s.maxGPositive + 0.3)
      expect(peak).toBeLessThan(s.maxGPositive + 1.5)
    })

    if (env.stall) {
      const stall = env.stall
      it(`${s.id}: 1 g stall speed between ${stall.minKts} and ${stall.maxKts} kt [${stall.reference.basis}]`, () => {
        const kts = stallSpeedKts(s, halfFuelMass(s))
        expect(kts).toBeGreaterThan(stall.minKts)
        expect(kts).toBeLessThan(stall.maxKts)
      })
    }

    if (env.climb) {
      const climb = env.climb
      it(`${s.id}: best climb rate between ${climb.minFpm} and ${climb.maxFpm} ft/min at ${climb.altM} m [${climb.reference.basis}]`, () => {
        const fpm = bestClimbFpm(s, climb.altM, halfFuelMass(s))
        expect(fpm).toBeGreaterThan(climb.minFpm)
        expect(fpm).toBeLessThan(climb.maxFpm)
      })
    }

    if (env.steadyTurn) {
      const turn = env.steadyTurn
      it(`${s.id}: best sustained level turn between ${turn.minDegS} and ${turn.maxDegS} deg/s at ${turn.altM} m [${turn.reference.basis}]`, () => {
        const rate = steadyTurnRateDegS(s, turn.altM, halfFuelMass(s))
        expect(rate).toBeGreaterThan(turn.minDegS)
        expect(rate).toBeLessThan(turn.maxDegS)
      })
    }

    if (env.roll) {
      const roll = env.roll
      it(`${s.id}: roll to 90 deg bank between ${roll.minSec} and ${roll.maxSec} s [${roll.reference.basis}]`, () => {
        const sec = measureHandling(s).rollTo90Sec
        expect(sec).toBeGreaterThan(roll.minSec)
        expect(sec).toBeLessThan(roll.maxSec)
      })
    }

    for (const load of env.loadoutG ?? []) {
      it(`${s.id}: G limit with ${load.label} is ${load.positiveG} g +/-${load.toleranceG} [${load.reference.basis}]`, () => {
        const massKg = s.mass.emptyMassKg + s.mass.fuelCapacityKg * load.fuelFraction + summariseStores({ ...load.selection }).massKg
        // The placard the airframe publishes at this weight...
        expect(Math.abs(positiveGLimit(s, massKg) - load.positiveG)).toBeLessThan(load.toleranceG)
        // ...and the limit the flight-control law actually holds in a full-aft-stick pull.
        const { settled, peak } = maxPull(s, env.gPlacardCheckKts, massKg)
        expect(Math.abs(settled - load.positiveG)).toBeLessThan(load.toleranceG + 0.15)
        expect(peak).toBeLessThan(load.positiveG + 1.5)
      })
    }
  }

  it('a heavier load lowers the settled pull limit, and a fighter is unaffected by weight', () => {
    const a10 = AIRCRAFT_ROSTER.find(s => s.id === 'a10c')!
    const light = maxPull(a10, 400, a10.mass.emptyMassKg + a10.mass.fuelCapacityKg * 0.5).settled
    const heavy = maxPull(a10, 400, a10.mass.emptyMassKg + a10.mass.fuelCapacityKg + 2200).settled
    expect(heavy).toBeLessThan(light - 1)
    const f16 = AIRCRAFT_ROSTER.find(s => s.id === 'f16c')!
    expect(positiveGLimit(f16, 6000)).toBe(f16.maxGPositive)
    expect(positiveGLimit(f16, 20000)).toBe(f16.maxGPositive)
  })

  it('pitch gearing is linear at small stick and full at full stick', () => {
    for (const s of AIRCRAFT_ROSTER) {
      expect(pitchStickToElevator(s, 1)).toBeCloseTo(1, 6)
      expect(pitchStickToElevator(s, -1)).toBeCloseTo(-1, 6)
      expect(pitchStickToElevator(s, 0)).toBe(0)
    }
  })
})
