import { describe, expect, it } from 'vitest'
import { LandingRecord, crosswind, landingReview, routeWeather, safeLanding } from './Practice'
import { DOGFIGHT, FREE_FLIGHT, HEAD_ON_BVR, MULTIPLAYER_SCENARIOS, RELAY, SOLO_SCENARIOS } from './scenarios'
import { RWY_HALF_W } from '../scene/airbase/AirbaseLayout'
import { Checklist, type ChecklistTarget } from './Checklist'
import { Replay } from './Replay'
import { RUNWAY_ELEV_M, RUNWAY_HALF_LEN_M } from '../scene/TerrainHeight'
import type { AircraftState, ControlInputs } from '../types/aircraft'
import { neutralControls } from '../input/neutralControls'

type Sample = Parameters<LandingRecord['sample']>[0]
const air = (n: number, e: number, h: number, vd: number): Sample => ({
  positionNED: [n, e, -(RUNWAY_ELEV_M + h)], velocityNED: [70, 0, vd], onGround: false,
  gearCollapsed: false, lastTouchdownSinkMS: null,
})
const ground = (n: number, e: number, sink: number): Sample => ({
  positionNED: [n, e, -RUNWAY_ELEV_M], velocityNED: [60, 0, 0], onGround: true,
  gearCollapsed: false, lastTouchdownSinkMS: sink,
})

it('offers human-only scenarios in multiplayer and keeps solo-capable missions available', () => {
  for (const mission of [RELAY, DOGFIGHT]) {
    expect(SOLO_SCENARIOS).not.toContain(mission)
    expect(MULTIPLAYER_SCENARIOS).toContain(mission)
  }
  for (const mission of [FREE_FLIGHT, HEAD_ON_BVR]) expect(SOLO_SCENARIOS).toContain(mission)
})

describe('landing scorecard', () => {
  it.each([
    [-RUNWAY_HALF_LEN_M, -RWY_HALF_W, true],
    [RUNWAY_HALF_LEN_M, RWY_HALF_W, true],
    [0, 100, false],
    [0, -RWY_HALF_W - 0.01, false],
    [RUNWAY_HALF_LEN_M + 1, 0, false],
    [-RUNWAY_HALF_LEN_M - 1, 0, false],
  ] as const)('uses the same limits at touchdown and rollout (%d, %d)', (n, e, inside) => {
    const record = new LandingRecord()
    const stop = { ...ground(n, e, 1), iasKts: 45 }
    record.sample(stop, 0.1)
    expect(landingReview(record.last!).includes('Outside runway')).toBe(!inside)
    expect(safeLanding(stop, record.last)).toBe(inside)
    const center = { ...ground(0, 0, 1), iasKts: 45 }
    expect(safeLanding(center, record.last)).toBe(inside)
    expect(safeLanding(stop, { ...record.last!, offsetM: 0, thresholdM: 2500 })).toBe(inside)
  })

  it('records centreline offset, touchdown zone and a bounce', () => {
    const r = new LandingRecord()
    r.sample(air(-RUNWAY_HALF_LEN_M - 800, 4, 60, 3), 0.1)
    r.sample(ground(-RUNWAY_HALF_LEN_M + 400, 4, 1.2), 0.1)
    r.sample(air(-RUNWAY_HALF_LEN_M + 450, 4, 2, -1), 1)
    r.sample(ground(-RUNWAY_HALF_LEN_M + 520, 4, 0.8), 0.1)
    expect(r.last).toMatchObject({ offsetM: 4, bounces: 1, gearIntact: true })
    expect(Math.round(r.last!.thresholdM)).toBe(400)
    expect(landingReview(r.last!)).toContain('Touchdown zone')
    expect(landingReview(r.last!)).toContain('Hold a steady pitch')
  })

  it('counts a go-around from short final as safe airmanship', () => {
    const r = new LandingRecord()
    r.sample(air(-RUNWAY_HALF_LEN_M - 900, 0, 70, 3), 0.1)
    r.sample(air(-RUNWAY_HALF_LEN_M - 200, 0, 200, -8), 0.1)
    expect(r.goArounds).toBe(1)
  })
})

describe('practice weather', () => {
  it('is a pure function of place and time, so two clients agree', () => {
    expect(routeWeather(8000, 30)).toEqual(routeWeather(8000, 30))
    expect(routeWeather(0, 0).cloudCover).toBe('CLEAR')
    expect(routeWeather(16000, 60).cloudCover).toBe('BROKEN')
  })

  it('crosswind blows from the west and never exceeds the chosen peak', () => {
    for (let t = 0; t < 60; t += 0.5) {
      const w = crosswind(t, 10)
      expect(w.surfaceWindFromDeg).toBe(270)
      expect(w.surfaceWindMS!).toBeLessThanOrEqual(10)
    }
    expect(crosswind(5, 0).surfaceWindMS).toBe(0)
  })
})

describe('preflight checklist', () => {
  function target(): ChecklistTarget & { radar: string } {
    const t = {
      radar: 'OFF',
      state: { flaps: 0, speedBrake: true, gLimiterOff: false, throttle: 0.5, fuelKg: 3000, onGround: true } as ChecklistTarget['state'],
      radarMode: () => t.radar,
      setRadarOn: () => { t.radar = 'RWS' },
      setThrottle: (v: number) => { t.state.throttle = v },
    }
    return t
  }

  it('reads the real cockpit state and acts on it when clicked', () => {
    const t = target()
    const c = new Checklist(t)
    const flaps = c.items.find(i => i.id === 'flaps')!
    expect(c.isDone(flaps)).toBe(false)
    t.state.flaps = 1 // set with the keyboard instead
    expect(c.isDone(flaps)).toBe(true)
    c.complete(c.items.find(i => i.id === 'radar')!)
    expect(t.radar).toBe('RWS')
  })

  it('only accepts ready once everything else is done, and skip sets everything', () => {
    const t = target()
    const c = new Checklist(t)
    c.complete(c.items.find(i => i.id === 'ready')!)
    expect(c.allDone).toBe(false)
    c.skip()
    expect(c.allDone).toBe(true)
    expect(t.state).toMatchObject({ flaps: 1, speedBrake: false, throttle: 0 })
  })
})

describe('local replay', () => {
  it('keeps the most recent 20 seconds in order', () => {
    const replay = new Replay('f16c', 'DAY')
    const state = {
      positionNED: [0, 0, -1000], attitudeQuat: [1, 0, 0, 0], throttle: 0.5, iasKts: 300,
      gCurrent: 1, gearPosition: 0,
    } as unknown as AircraftState
    const controls: ControlInputs = neutralControls({})
    for (let i = 0; i < 60 * 30; i++) replay.record(i / 60, state, controls)
    const frames = replay.snapshot()
    expect(frames.length).toBe(401)
    const span = frames.at(-1)!.time - frames[0]!.time
    expect(span).toBeCloseTo(20, 0)
    expect(frames.every((f, i) => i === 0 || f.time > frames[i - 1]!.time)).toBe(true)
  })
})
