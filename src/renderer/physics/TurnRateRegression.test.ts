/**
 * Per-aircraft sustained turn-rate regression against turnPerformance reference bands.
 *
 * Uses a standardized 55° bank + moderate pull at ~400 kts / 10 000 ft.
 * Bounds are relaxed (35% of chart min, 120% of chart max) because the sim
 * maneuver is a subset of full EM-chart corner conditions.
 *
 * The start condition (speed, altitude, bank), the reference band and the
 * relaxation factors come from each aircraft's `sustainedTurn` descriptor in
 * data/aircraft/envelopes.ts. The step size and stick inputs below are harness
 * constants, not aircraft data.
 */
import { describe, expect, it } from 'vitest'
import { stepRK4, computeDerivedState } from './FlightModel'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { getEnvelope } from '../data/aircraft/envelopes'
import { makeStateVec, quatFromEulerZYX } from '../utils/MathUtils'
import type { AircraftSpec } from '../types/aircraft'
import type { ControlInputs } from '../types/aircraft'
import type { FlightPenalties } from '../types/damage'
import { neutralControls } from '../input/neutralControls'

const NO_DAMAGE: FlightPenalties = {
  thrustMultiplier: 1,
  rollAuthorityMultiplier: 1,
  pitchAuthorityMultiplier: 1,
  asymmetricDragCD: 0,
  fuelLeakMultiplier: 1,
}

const DT = 1 / 60
const ROLL_INPUT = -0.10
const PITCH_INPUT = 0.65

function makeControls(): ControlInputs {
  return neutralControls({ pitch: PITCH_INPUT, roll: ROLL_INPUT, throttle: 1 })
}

function meanSustainedTurnRateDegS(spec: AircraftSpec): number {
  const massKg = spec.mass.emptyMassKg + spec.mass.fuelCapacityKg * 0.5
  const turn = getEnvelope(spec.id).sustainedTurn
  const q = quatFromEulerZYX(0, 0, turn.bankDeg * Math.PI / 180)
  let sv = makeStateVec([0, 0, -turn.altM], [turn.tasMS, 0, 0], q, [0, 0, 0])
  const ctrl = makeControls()

  let prevHdg = computeDerivedState(sv, spec, massKg).headingDeg
  const rates: number[] = []

  for (let i = 0; i < 600; i++) {
    sv = stepRK4(sv, spec, ctrl, massKg, NO_DAMAGE, 0, DT)
    if (i >= 300) {
      const d = computeDerivedState(sv, spec, massKg)
      let dPsi = d.headingDeg - prevHdg
      if (dPsi > 180) dPsi -= 360
      if (dPsi < -180) dPsi += 360
      rates.push(Math.abs(dPsi) / DT)
    }
    prevHdg = computeDerivedState(sv, spec, massKg).headingDeg
  }

  return rates.reduce((s, v) => s + v, 0) / rates.length
}

describe('per-aircraft turn rate regression', () => {
  for (const spec of AIRCRAFT_ROSTER) {
    it(`${spec.id} sustained turn rate stays within reference band`, () => {
      const turn = getEnvelope(spec.id).sustainedTurn

      const rate = meanSustainedTurnRateDegS(spec)
      expect(rate).toBeGreaterThanOrEqual(turn.minDegS * turn.minRefFactor)
      expect(rate).toBeLessThanOrEqual(turn.maxDegS * turn.maxRefFactor)
    })
  }

  it('F-22 turns faster than F/A-18C under the same maneuver', () => {
    const f22 = AIRCRAFT_ROSTER.find(s => s.id === 'f22')!
    const fa18 = AIRCRAFT_ROSTER.find(s => s.id === 'fa18c')!
    expect(meanSustainedTurnRateDegS(f22)).toBeGreaterThan(meanSustainedTurnRateDegS(fa18))
  })
})
