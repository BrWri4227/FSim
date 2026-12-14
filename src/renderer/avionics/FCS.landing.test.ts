import { describe, expect, it } from 'vitest'
import { applyFCSLimits, landingLawsActive } from './FCS'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { neutralControls } from '../input/neutralControls'
import type { AircraftSpec, AircraftState } from '../types/aircraft'

const spec = (id: string): AircraftSpec => AIRCRAFT_ROSTER.find(s => s.id === id)!

/** Slow, level, 1 g. Enough state for the limiter; nothing near a limit. */
function slowState(alphaDeg: number, gearDown: boolean, flaps: 0 | 1 | 2 = 0): AircraftState {
  return {
    alphaDeg, iasKts: 140, velocityNED: [72, 0, 0], pitchDeg: 0, rollDeg: 0,
    angularRateBody: [0, 0, 0], gCurrent: 1, gLimiterOff: false, gearDown, flaps,
  } as unknown as AircraftState
}

const fullStick = neutralControls({ pitch: 1, roll: 1 })

describe('takeoff/landing control laws', () => {
  it('engage on the gear for the F-16 and on the flaps for the Hornets', () => {
    expect(landingLawsActive(spec('f16c'), { gearDown: true, flaps: 0 })).toBe(true)
    expect(landingLawsActive(spec('f16c'), { gearDown: false, flaps: 2 })).toBe(false)
    for (const id of ['fa18c', 'fa18e']) {
      expect(landingLawsActive(spec(id), { gearDown: true, flaps: 0 })).toBe(false)
      expect(landingLawsActive(spec(id), { gearDown: false, flaps: 1 })).toBe(true)
    }
  })

  it('never engage on jets without a landing mode', () => {
    for (const id of ['mig29', 'f15c']) {
      expect(landingLawsActive(spec(id), { gearDown: true, flaps: 2 })).toBe(false)
    }
  })

  it('soften full-stick roll in the landing configuration only', () => {
    const f16 = spec('f16c')
    expect(applyFCSLimits(fullStick, slowState(5, false), f16).roll).toBeCloseTo(1)
    expect(applyFCSLimits(fullStick, slowState(5, true), f16).roll).toBeCloseTo(f16.landingLaws!.rollScale)
    // Su-27: fly-by-wire pitch, mechanical roll — roll unchanged.
    expect(applyFCSLimits(fullStick, slowState(5, true), spec('su27')).roll).toBeCloseTo(1)
  })

  it('hold a slow pull at the placard AoA in landing mode, but not on a mechanical jet', () => {
    // 24° is inside the 6° soft band below a 28–30° placard, but well short of
    // the opened post-stall gate a slow jet normally gets.
    const f16 = spec('f16c')
    const landingPitch = applyFCSLimits(fullStick, slowState(f16.maxAoADeg - 3, true), f16).pitch
    const cleanPitch = applyFCSLimits(fullStick, slowState(f16.maxAoADeg - 3, false), f16).pitch
    expect(landingPitch).toBeLessThan(0.6)
    expect(cleanPitch).toBeCloseTo(1)

    const mig = spec('mig29')
    const gearDown = applyFCSLimits(fullStick, slowState(mig.maxAoADeg - 3, true, 2), mig)
    const gearUp = applyFCSLimits(fullStick, slowState(mig.maxAoADeg - 3, false, 2), mig)
    expect(gearDown.pitch).toBeCloseTo(gearUp.pitch)
    expect(gearDown.roll).toBeCloseTo(gearUp.roll)
  })
})
