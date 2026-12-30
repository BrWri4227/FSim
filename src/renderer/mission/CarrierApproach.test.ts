import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GPWS } from '../avionics/GPWS'
import { getAircraftById, missionRoster } from '../data/aircraft/catalog'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { neutralControls } from '../input/neutralControls'
import { CARRIER, carrierApproachStart, CATAPULTS, alongLine } from '../scene/Carrier'
import { catapultInReach, noseGearM } from '../physics/CarrierOps'
import type { AircraftState } from '../types/aircraft'
import { carrierFinal, carrierLines } from './CarrierApproach'
import { MissionTracker } from './MissionTracker'
import { LandingRecord, landingReview, safeTrap } from './Practice'
import { applyPlayerSpawn } from './ScenarioSpawner'
import { CARRIER_QUAL, FREE_FLIGHT, SOLO_SCENARIOS, MULTIPLAYER_SCENARIOS } from './scenarios'

const KEYS = { hook: 'ENTER', catapult: 'ARROW RIGHT', brake: 'ARROW LEFT' }
const jet = (id: string) => new PlayerAircraft(getAircraftById(id)!, [], new THREE.Scene(), true, false)

describe('carrier missions', () => {
  it('is for the Hornets only, alone or in a session', () => {
    expect(SOLO_SCENARIOS).toContain(CARRIER_QUAL)
    expect(MULTIPLAYER_SCENARIOS).toContain(CARRIER_QUAL)
    expect(missionRoster(CARRIER_QUAL).map(s => s.id).sort()).toEqual(['fa18c', 'fa18e'])
    expect(missionRoster(FREE_FLIGHT).length).toBeGreaterThan(5)
  })

  it('runs launch, circuit and trap in order, and only a trap finishes it', () => {
    const t = new MissionTracker(CARRIER_QUAL, { enemies: 0, groundTargets: 0 })
    const tick = (sec: number, hasBeenAirborne: boolean, landedSafely: boolean, at?: [number, number, number]) => {
      const r = t.evaluate({
        elapsedSec: sec, enemyKills: 0, groundKills: 0, enemiesRemaining: 0, groundRemaining: 0, playerEjected: false,
        playerKilled: false, startedOnRunway: true, hasBeenAirborne, landedSafely, playerPositionNED: at, nextTaskReady: true,
      })
      if (r.phaseToStart !== null) t.startPhase(r.phaseToStart, { enemies: 0, groundTargets: 0 }, { enemyKills: 0, groundKills: 0 })
      return r.outcome
    }
    expect(tick(0, false, false)).toBeNull()
    expect(t.currentPhaseIndex).toBe(0)
    for (let sec = 10; sec < 400 && t.currentPhaseIndex < 4; sec += 10) {
      const w = t.activeObjectives[0]!.waypoint
      expect(tick(sec, true, false, w && [w.north, w.east, -370])).toBeNull()
    }
    expect(t.currentPhaseIndex).toBe(4)
    expect(tick(500, true, false)).toBeNull()
    expect(tick(510, true, true)).toBe('success')
  })

  it.each(['fa18c', 'fa18e'])('%s starts on the deck, short of the first catapult, and can roll onto it', id => {
    const p = jet(id), s = p.state
    applyPlayerSpawn(p, CARRIER_QUAL)
    p.update(1 / 60, neutralControls({ throttle: 0 }), [])
    expect(s.onGround).toBe(true)
    expect(s.altitudeM).toBeGreaterThan(CARRIER.deckM + 1)
    expect(catapultInReach(s, noseGearM(id))).toBe(-1)
    expect(carrierLines(s, 130, KEYS)[0]).toContain('ARROW RIGHT')
    p.update(1 / 60, neutralControls({ throttle: 0, catapultAction: true }), [])
    let sec = 0
    // Taxi power until rolling at walking pace, then coast, as a careful pilot would.
    while (!s.deck!.cat && sec < 60) {
      p.update(1 / 60, neutralControls({ throttle: Math.hypot(...s.velocityNED) < 2.5 ? 0.35 : 0 }), [])
      sec += 1 / 60
    }
    expect(s.deck!.cat).toMatchObject({ index: 0 })
    expect(p.damage.structuralFailure).toBe(false)
  })

  it('can start a jet on any deck spot without hitting the ship or rolling away', () => {
    const p = jet('fa18e')
    for (let slot = 0; slot < 16; slot++) {
      applyPlayerSpawn(p, CARRIER_QUAL, false, slot)
      const [n, e] = p.state.positionNED
      for (let i = 0; i < 60; i++) p.update(1 / 60, neutralControls({ throttle: 0 }), [])
      expect(p.state.onGround, `spot ${slot}`).toBe(true)
      expect(p.damage.structuralFailure || p.state.gearCollapsed || p.state.ejected, `spot ${slot}`).toBe(false)
      expect(Math.hypot(p.state.positionNED[0] - n, p.state.positionNED[1] - e), `spot ${slot}`).toBeLessThan(3)
    }
  })

  it('starts Free Flight on final, pointing at the ship with gear and flaps down', () => {
    const p = jet('fa18c')
    applyPlayerSpawn(p, { ...FREE_FLIGHT, playerSpawn: carrierApproachStart(130) }, true)
    p.update(1 / 60, neutralControls({ throttle: 0.3 }), [])
    const s = p.state
    expect(s.headingDeg).toBeCloseTo(351, 0)
    expect(s).toMatchObject({ gearDown: true, flaps: 2 })
    expect(Math.abs(s.betaDeg)).toBeLessThan(2)
    expect(carrierFinal(s)!.errorDeg).toBeCloseTo(0, 1)
    expect(carrierLines(s, 130, KEYS)[0]).toMatch(/ON PATH {3}CENTER/)
    expect(carrierLines(s, 130, KEYS)[1]).toContain('HOOK UP: ENTER')
  })
})

describe('carrier approach', () => {
  const at = (highM: number): AircraftState => {
    const { positionNED: p, velocityNED: v } = carrierApproachStart(130)
    const t = 5000 / Math.hypot(v[0], v[1])
    return { positionNED: [p[0] + v[0] * t, p[1] + v[1] * t, p[2] + v[2] * t - highM], velocityNED: v, onGround: false, gearDown: true, gearPosition: 1, gearCollapsed: false } as AircraftState
  }
  it('tells high from low', () => {
    expect(carrierLines(at(20), 130, KEYS)[0]).toContain('20 M HIGH')
    expect(carrierLines(at(-15), 130, KEYS)[0]).toContain('15 M LOW')
  })

  it('keeps the ground warning quiet on the glide path but not far below it', () => {
    const warnings = (highM: number) => {
      const g = new GPWS(), out: string[] = []
      const s = at(highM)
      for (let i = 0; i < 180; i++) {
        s.positionNED = [s.positionNED[0] + s.velocityNED[0] / 60, s.positionNED[1] + s.velocityNED[1] / 60, s.positionNED[2] + s.velocityNED[2] / 60]
        g.update(s, 1 / 60, e => out.push(e))
      }
      return out.length
    }
    expect(warnings(0)).toBe(0)
    expect(warnings(-45)).toBeGreaterThan(0)
  })

  it('grades a trap by its wire, not by the nearest runway', () => {
    const r = new LandingRecord(), s = at(0)
    r.sample(s, 1 / 60)
    const cat = CATAPULTS[2]!
    const deck = { trappedWire: 3 } as AircraftState['deck']
    const down = { ...s, onGround: true, lastTouchdownSinkMS: 3.8, positionNED: [CARRIER.north + cat.fwd, CARRIER.east + cat.right, -24], deck } as AircraftState
    r.sample(down, 1 / 60)
    expect(r.last).toMatchObject({ carrier: true, wire: 3, gearIntact: true })
    expect(landingReview(r.last!)).toContain('Good trap')
    expect(safeTrap(down)).toBe(true)
    expect(safeTrap({ ...down, deck: { ...deck!, trappedWire: null } })).toBe(false)
    expect(alongLine(cat, down.positionNED[0], down.positionNED[1]).along).toBeCloseTo(0)
  })
})
