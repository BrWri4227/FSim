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
 */
import { describe, expect, it } from 'vitest'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { getEnvelope } from '../data/aircraft/envelopes'
import { computeAeroCoeffs } from './AeroCoefficients'
import { computeControlDeltas } from './ControlEffectiveness'
import { computeAtmosphere } from './Atmosphere'
import { computeCommandedThrustN, computeDerivedState, pitchStickToElevator, stepRK4, thrustLapse } from './FlightModel'
import { applyFCSLimits, createFCSMemory } from '../avionics/FCS'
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

/** 1 G trimmed drag (N) at Mach/altitude, or null if the jet can't hold 1 G there. */
function trimmedDragN(s: AircraftSpec, mach: number, altM: number, massKg: number): number | null {
  const a = computeAtmosphere(altM, 0)
  const V = mach * a.speedOfSoundMS
  const q = 0.5 * a.densityKgM3 * V * V
  const S = s.mass.wingAreaM2
  const clReq = massKg * G0 / (q * S)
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

/** Full-aft-stick pull through the real FCS; returns peak and settled G. */
function maxPull(s: AircraftSpec, kias: number): { peak: number; settled: number } {
  const m = halfFuelMass(s)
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

    it(`${s.id}: sea-level dash stays between ${env.seaLevelDash.minMach} and ${env.seaLevelDash.maxMach} M`, () => {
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
  }

  it('pitch gearing is linear at small stick and full at full stick', () => {
    for (const s of AIRCRAFT_ROSTER) {
      expect(pitchStickToElevator(s, 1)).toBeCloseTo(1, 6)
      expect(pitchStickToElevator(s, -1)).toBeCloseTo(-1, 6)
      expect(pitchStickToElevator(s, 0)).toBe(0)
    }
  })
})
