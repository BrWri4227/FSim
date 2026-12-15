import { GPWS } from '../avionics/GPWS'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { neutralControls } from '../input/neutralControls'
import { applyPlayerSpawn } from './ScenarioSpawner'
import { FREE_FLIGHT } from './scenarios'
import { expect, it } from 'vitest'
import * as THREE from 'three'
import { F16C } from '../data/aircraft/f16c'
import { approachStart, FIELDS, HOME, nearestField } from '../scene/Fields'
import { airfieldClearance, sampleTerrainHeightM } from '../scene/TerrainHeight'
import { approachData, approachLines, referenceKts, towerReply } from './Approach'
import { LandingRecord, safeLanding } from './Practice'
import { runwayOccupied } from '../scene/AirfieldLife'
import { getWeather } from '../physics/WeatherState'
import { LandingGear } from '../physics/LandingGear'
import { LowFlight, wakeKind } from '../scene/LowFlight'
import { speedFovOffset } from '../camera/ChaseFrame'
import { restore } from '../input/PilotPreferences'

it.each(FIELDS)('keeps $name level, clear of trees and reachable in either direction', field => {
  for (const sign of [1, -1]) {
    for (let i = 0; i <= field.half + 6000; i += 100) {
      const n = field.north + i * sign
      const h = sampleTerrainHeightM(n, field.east)
      if (i <= field.half) {
        expect(h).toBeCloseTo(field.elevation)
        expect(airfieldClearance(n, field.east)).toBe(0)
      } else expect(h).toBeLessThan(field.elevation + (i - field.half + 300) * 0.052)
    }
    const s = { ...approachStart(field, 150), onGround: false, gearDown: true }
    s.positionNED[0] = field.north - sign * (field.half + 1000)
    s.positionNED[2] = -field.elevation - 70
    s.velocityNED = [80 * sign, 0, 4.2]
    expect(approachData(s)).toMatchObject({ field, onFinal: true, runway: sign === 1 ? '36' : '18' })
    expect(approachLines(s, 150, 2, false).join(' ')).toContain('ON PATH')
    expect(approachLines(s, 150, 2, false).join(' ')).toContain('TD 295 M IN')
    const record = new LandingRecord()
    const stop = { ...s, onGround: true, gearCollapsed: false, iasKts: 45, lastTouchdownSinkMS: 1 }
    stop.positionNED = [field.north - sign * (field.half - 300), field.east, -field.elevation - 2]
    record.sample(stop, 1 / 60)
    expect(record.last?.thresholdM).toBe(300)
    expect(safeLanding(stop, record.last)).toBe(true)
    expect(runwayOccupied([stop.positionNED], field)).toBe(true)
    if (field !== HOME) expect(runwayOccupied([stop.positionNED])).toBe(false)
  }
})

it('gives heavier jets a higher speed and prompts flaring only over a viable touchdown', () => {
  expect(referenceKts(F16C, 13000)).toBeGreaterThan(referenceKts(F16C, 10000))
  const s = { ...approachStart(HOME, 140), onGround: false, gearDown: true }
  s.positionNED = [-2500, 0, -59]
  expect(approachLines(s, 140, 2, true)).toContain('FLARE')
  expect(approachLines(s, 140, 2, false)).not.toContain('FLARE')
  s.positionNED[1] = 80
  expect(approachLines(s, 140, 2, true)).not.toContain('FLARE')
})

it('distinguishes a routine final from high sink and off-runway descents', () => {
  function calls(offset: number, sink: number) {
    const gpws = new GPWS()
    const s = { ...approachStart(HOME, 150), gearDown: true, onGround: false, gearPosition: 1, gearCollapsed: false }
    s.positionNED = [-3200, offset, -104]
    s.velocityNED = [80, 0, sink]
    const events: string[] = []
    gpws.update(s, 0.1, event => events.push(event))
    s.positionNED[2] += sink * 0.1
    gpws.update(s, 0.1, event => events.push(event))
    return events
  }
  expect(calls(0, 4)).toEqual([])
  expect(calls(70, 4)).toContain('PULL_UP_URGENT')
  expect(calls(0, 8)).toContain('PULL_UP_URGENT')
})

it('responds to radio requests by flight phase, traffic and weather', () => {
  const s = { ...approachStart(HOME, 155), onGround: false, gearDown: true }
  const w = { ...getWeather(), surfaceWindMS: 10 }
  expect(towerReply('Landing', s, false, w)).toContain('cleared to land')
  expect(towerReply('Landing', s, true, w)).toContain('Go around')
  expect(towerReply('Go around', s, false, w)).toContain('acknowledged')
  expect(towerReply('Weather', s, false, w)).toContain('19 knots')
  s.positionNED = [0, 0, -52]
  s.onGround = true
  expect(towerReply('Taxi', s, false, w)).toContain('hold short')
  expect(towerReply('Departure', s, true, w)).toContain('Hold position')
  s.positionNED = [100000, 0, -500]
  expect(towerReply('Departure', s, false, w)).toContain('No tower')
})

it('damps strut travel, limits rebound and shares traction on wet pavement', () => {
  const gear = new LandingGear()
  expect(gear.impact(1)).toBe(0)
  expect(gear.impact(4.9)).toBeGreaterThan(1)
  gear.step(1 / 60, true, true)
  expect(gear.travel).toBeGreaterThan(0)
  for (let i = 0; i < 60; i++) gear.step(1 / 60, true, true)
  expect(gear.travel).toBeCloseTo(0.045, 3)
  const straight = gear.friction(50, 0, 1 / 60, false, true)
  expect(gear.friction(50, 4, 1 / 60, false, true)[0]).toBeGreaterThan(straight[0])
  expect(gear.friction(50, 0, 1 / 60, true, true)[0]).toBeGreaterThan(straight[0])
  expect(gear.impact(6)).toBe(0)
})

it('returns a firm touchdown to the air and records the second contact', () => {
  const p = new PlayerAircraft(F16C, [], new THREE.Scene(), true, false)
  try {
    applyPlayerSpawn(p, { ...FREE_FLIGHT, playerSpawn: { onRunway: true } })
    const s = p.state
    s.onGround = false
    s.velocityNED[0] = s.sv[3] = 42
    s.velocityNED[2] = s.sv[5] = 4.95
    const record = new LandingRecord()
    for (let i = 0; i < 100; i++) {
      p.update(1 / 60, neutralControls({ throttle: 0 }), [])
      record.sample(s, 1 / 60)
    }
    expect(record.last?.bounces).toBe(1)
    expect(s.gearCollapsed).toBe(false)
    expect(s.onGround).toBe(true)
  } finally { p.dispose() }
})

it('keeps fixed FOV by default and smooths speed changes independent of refresh rate', () => {
  expect(restore({}).speedFov).toBe(false)
  expect(restore({ approach: 'Unknown', chase: 'Unknown' })).toMatchObject({ approach: 'Cruise', chase: 'Standard' })
  let x = 0
  for (let i = 0; i < 60; i++) x = speedFovOffset(650, x, 1 / 60)
  expect(x).toBeCloseTo(speedFovOffset(650, 0, 1))
  expect(x).toBeLessThan(9)
  expect(speedFovOffset(60, x, 1)).toBeLessThan(x)
})

it('selects ground effects by terrain and releases the scenery batches', () => {
  expect(nearestField(0, 0)).toBe(HOME)
  expect(wakeKind(0, 0, 50, false)).toBe('pavement')
  expect(wakeKind(0, 500, 50, false)).toBe('dust')
  expect(wakeKind(0, 0, 50, true)).toBe('spray')
  expect(wakeKind(0, 0, 2400, false)).toBe('snow')
  const scene = new THREE.Scene()
  const fx = new LowFlight(scene)
  scene.traverse(obj => {
    if (obj instanceof THREE.InstancedMesh) expect(obj.count).toBeLessThanOrEqual(obj.instanceMatrix.count)
  })
  fx.dispose()
  expect(scene.children).toHaveLength(0)
})
