import { describe, expect, it } from 'vitest'
import { ENGINE_SOUND_PROFILES, engineProfileFor, engineSpool } from './AircraftAudio'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'

const spec = { engine: { idleThrustN: 5000, maxThrustDryN: 76300, maxThrustWetN: 129000 } } as never

describe('engine spool mapping', () => {
  it('reads idle, military and full afterburner from spooled thrust', () => {
    expect(engineSpool(spec, 5000)).toEqual({ rpm: 0, ab: 0 })
    expect(engineSpool(spec, 76300).rpm).toBe(1)
    expect(engineSpool(spec, 76300).ab).toBe(0)
    expect(engineSpool(spec, 129000)).toEqual({ rpm: 1, ab: 1 })
  })
})

describe('engine sound profiles', () => {
  it('gives every flyable aircraft its own profile', () => {
    for (const a of AIRCRAFT_ROSTER) expect(ENGINE_SOUND_PROFILES[a.id], a.id).toBeDefined()
  })

  it('falls back for unknown airframes', () => {
    expect(engineProfileFor('nope').pitch).toBeGreaterThan(0)
  })
})
