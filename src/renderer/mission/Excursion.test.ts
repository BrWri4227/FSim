import { expect, it, vi } from 'vitest'
import { restorePlan, cruiseStart, Navigator, formationData, routes, eventWind, LAKE } from './Excursion'
import { getAGLM, sampleTerrainHeightM, WATER_LEVEL_M } from '../scene/TerrainHeight'
import { relativeSound } from '../audio/FlightSounds'
import { Replay } from './Replay'
import { Checklist, startupItems } from './Checklist'
import { neutralControls } from '../input/neutralControls'
import type { AircraftState } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { cameraProfile } from '../ui/FlightDesk'
import { setStorageBackend, writeJSON } from '../persistence/Storage'

const motion = (n: number, v: number) => ({
  positionNED: [n, 0, -1000] as Vec3, velocityNED: [v, 0, 0] as Vec3, headingDeg: 0,
})

it('rejects malformed saved settings and spawns clear of a mountain', () => {
  const p = restorePlan({ north: 35, east: -5, altitude: 500, speed: 220, weather: 'mist',
    traffic: 5000, wind: -5, custom: 'yes', fuel: 0 })
  expect(p).toMatchObject({ weather: 'Loadout', traffic: 1, wind: 0, custom: false, fuel: 100 })
  const start = cruiseStart(p)
  expect(start.velocityNED[0]).toBeCloseTo(220 / 1.94384)
  expect(getAGLM(start.positionNED)).toBeGreaterThanOrEqual(449.99)
})

it('brings the wind back to its starting speed and wraps headings', () => {
  expect(eventWind(0, 8, 350).surfaceWindMS).toBe(8)
  expect(eventWind(42.5, 8, 350)).toMatchObject({ surfaceWindMS: 14, surfaceWindFromDeg: 15 })
  expect(eventWind(80, 8, 350).surfaceWindMS).toBe(8)
})

it('uses real landmark coordinates and sequences waypoints on arrival', () => {
  expect(sampleTerrainHeightM(LAKE.north, LAKE.east)).toBeLessThan(WATER_LEVEL_M)
  const nav = new Navigator()
  nav.route = [...routes['Coastal crossing']]
  const point = nav.route[0]!
  const s = motion(point.north, 80)
  s.positionNED[1] = point.east
  nav.step(s, 100, 1)
  expect(nav.route[0]?.name).toBe('Cape Coast')
  expect(routes['Coastal crossing']).toHaveLength(4)
})

it('reports relative geometry, closure, time together, distance and fuel rate', () => {
  const own = motion(0, 200), partner = motion(250, 196)
  expect(formationData(own, partner)).toMatchObject({ closure: 4, ahead: 250, steady: true })
  const nav = new Navigator()
  for (let i = 0; i <= 30; i++) {
    own.positionNED[0] = i * 200
    partner.positionNED[0] = i * 196 + 250
    nav.step(own, 100 - i, 1, partner)
  }
  expect(nav.distance).toBe(6000)
  expect(nav.burn).toBeCloseTo(1, 3)
  expect(nav.seconds).toBe(31)
  nav.step(own, 5, 1, motion(20000, 0))
  expect(nav.seconds).toBe(31)
  expect(nav.burn).toBeCloseTo(1, 3)
})

it('bounds Doppler and distinguishes approaching and departing traffic', () => {
  const listener = motion(0, 0)
  expect(relativeSound(listener, motion(500, -210)).rate).toBeGreaterThan(1)
  expect(relativeSound(listener, motion(500, 210)).rate).toBeLessThan(1)
  expect(relativeSound(listener, motion(0, 200)).rate).toBe(1)
  expect(relativeSound(listener, motion(500, -343)).rate).toBeLessThan(2)
})

it('retains the touchdown clip and full flight after a long taxi', () => {
  const replay = new Replay('f16c', 'DAY')
  const state = { ...motion(0, 100), attitudeQuat: [1, 0, 0, 0], gearPosition: 1,
    gCurrent: 1, throttle: 0.3, iasKts: 180, onGround: false } as AircraftState
  const inputs = neutralControls({})
  for (let i = 0; i < 60 * 60; i++) {
    state.onGround = i >= 60 * 23
    replay.record(i / 60, state, inputs)
  }
  expect(replay.snapshot()[0]!.time).toBeGreaterThan(39)
  expect(replay.landing?.at(-1)?.time).toBeCloseTo(27)
  expect(replay.recording()[0]?.time).toBe(0)
  expect(replay.recording().at(-1)!.time).toBeGreaterThan(59)
})

it.each([1, 2])('requires ordered startup for %i engines', engines => {
  const start = vi.fn()
  const items = startupItems('Test', engines, start)
  const checklist = new Checklist({
    state: { flaps: 0, onGround: true, fuelKg: 500, speedBrake: false, throttle: 0, gLimiterOff: false },
    radarMode: () => 'OFF', setRadarOn() {}, setThrottle() {},
  }, items)
  checklist.complete(items[engines]!)
  expect(start).not.toHaveBeenCalled()
  for (const item of items.slice(0, engines + 1)) checklist.complete(item)
  expect(start).toHaveBeenCalledTimes(1)
})

it('isolates seat and zoom preferences per airframe', () => {
  const data = new Map<string, string>()
  setStorageBackend({ getItem: k => data.get(k) ?? null, setItem: (k, value) => data.set(k, value), removeItem: k => data.delete(k) })
  try {
    writeJSON('camera.f16c', { zoom: 155, height: 5, forward: 500 })
    expect(cameraProfile('f16c')).toEqual({ zoom: 155, height: 5, forward: 0 })
    expect(cameraProfile('f15c').zoom).toBe(100)
  } finally { setStorageBackend(null) }
})
