import { describe, expect, it } from 'vitest'
import { Radar } from './Radar'
import { F16C } from '../data/aircraft/f16c'
import type { Aircraft } from '../entities/Aircraft'
import type { AircraftState } from '../types/aircraft'

const DT = 1 / 60

const own = {
  positionNED: [0, 0, -5000],
  velocityNED: [250, 0, 0],
  attitudeQuat: [1, 0, 0, 0],
} as unknown as AircraftState

function bandit(north: number): Aircraft {
  return {
    entityId: 'bandit',
    spec: F16C,
    state: { positionNED: [north, 0, -5000], velocityNED: [0, 0, 0], ejected: false },
    damage: { structuralFailure: false, zones: { ENGINE: 0, FUSELAGE: 0, COCKPIT: 0 } },
  } as unknown as Aircraft
}

function run(radar: Radar, target: Aircraft, seconds: number, skipBeamCheck = false): void {
  for (let i = 0; i < seconds / DT; i++) radar.update(DT, own, [target], skipBeamCheck)
}

/** A radar that already holds a track on a bandit ahead. */
function tracking(north = 10_000): { radar: Radar; target: Aircraft } {
  const radar = new Radar(F16C)
  const target = bandit(north)
  radar.update(DT, own, [target], true)
  return { radar, target }
}

describe('radar lock', () => {
  it('does not report a track-while-scan contact as a lock', () => {
    const { radar } = tracking()
    expect(radar.state.tracks).toHaveLength(1)
    expect(radar.getSttTargetId()).toBeNull()
  })

  it('holds a lock on a target ahead', () => {
    const { radar, target } = tracking()
    radar.lockSelectedTarget()
    run(radar, target, 3)
    expect(radar.getSttTargetId()).toBe('bandit')
  })

  it('breaks the lock once the target stays behind, and refuses to re-lock', () => {
    const { radar, target } = tracking()
    radar.lockSelectedTarget()
    target.state.positionNED = [-8000, 0, -5000]
    run(radar, target, 0.5)
    expect(radar.getSttTargetId()).toBe('bandit')   // still inside the memory window
    run(radar, target, 1)
    expect(radar.getSttTargetId()).toBeNull()
    radar.lockSelectedTarget()
    expect(radar.getSttTargetId()).toBeNull()
  })

  it('leaves AI radar locks unrestricted', () => {
    const { radar, target } = tracking()
    radar.lockSTT('bandit')
    target.state.positionNED = [-8000, 0, -5000]
    run(radar, target, 3, true)
    expect(radar.getSttTargetId()).toBe('bandit')
  })
})

describe('radar scope range', () => {
  it('fits the scale to the contact', () => {
    const { radar, target } = tracking(12_000)
    expect(radar.state.rangeModeM).toBe(18520)      // 10 nm
    target.state.positionNED = [30_000, 0, -5000]
    run(radar, target, 0.1, true)
    expect(radar.state.rangeModeM).toBe(37040)      // 20 nm
  })

  it('searches at 40 nm with no contacts', () => {
    const radar = new Radar(F16C)
    radar.update(DT, own, [])
    expect(radar.state.rangeModeM).toBe(74080)
  })
})
