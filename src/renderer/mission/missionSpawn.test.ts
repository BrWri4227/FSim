import { describe, expect, it } from 'vitest'
import { COOP_MISSIONS } from '../../shared/combat/coopMissions'
import { getTerrainHeightAtNED, RUNWAY_HALF_LEN_M } from '../scene/TerrainHeight'
import { groundPlacements } from './groundPlacement'
import { fightOrigin, freeRunwayPlace, legStart, runwayPlace } from './missionSpawn'
import { BARRIER_CAP, BASE_DEFENSE, getScenarioById, IRON_HAND, SEA_LANE, STRIKE_PACKAGE } from './scenarios'

const SLOTS = Array.from({ length: 16 }, (_, slot) => slot)
/** How far the solo start is from the south end. */
const START_FROM_THRESHOLD_M = 150
/** Base Defense's wingman, from the solo start. */
const WINGMAN = { forwardM: -120, rightM: 15 }

const distance = (a: { forwardM: number; rightM: number }, b: { forwardM: number; rightM: number }) =>
  Math.hypot(a.forwardM - b.forwardM, a.rightM - b.rightM)
const aglM = ({ positionNED }: { positionNED: [number, number, number] }) => -positionNED[2] - getTerrainHeightAtNED(positionNED)
const headingDeg = ([n, e]: readonly number[]) => Math.atan2(e!, n!) * 180 / Math.PI

describe('the runway', () => {
  it('has room for a full session, the wingman included', () => {
    const places = SLOTS.map(runwayPlace)
    for (const [i, place] of places.entries()) {
      for (const other of [...places.slice(i + 1), WINGMAN]) expect(distance(place, other)).toBeGreaterThanOrEqual(40)
      expect(Math.abs(place.rightM)).toBeLessThanOrEqual(15)
      expect(START_FROM_THRESHOLD_M + place.forwardM).toBeLessThan(RUNWAY_HALF_LEN_M * 2)
    }
  })

  it('gives the next place when a jet stands on a pilot\'s own', () => {
    const at = (slot: number): [number, number, number] => {
      const { forwardM, rightM } = runwayPlace(slot)
      return [-(RUNWAY_HALF_LEN_M - START_FROM_THRESHOLD_M) + forwardM, rightM, 0]
    }
    expect(freeRunwayPlace(1, [])).toBe(1)
    expect(freeRunwayPlace(1, [at(1), at(2)])).toBe(3)
    expect(freeRunwayPlace(15, [at(15)])).toBe(0)
    expect(freeRunwayPlace(3, SLOTS.map(at))).toBe(3)
  })
})

describe('coming back in a later leg', () => {
  it('starts low and short of the last waypoint, facing the targets', () => {
    const start = legStart(IRON_HAND, 1, 0, 230)
    const { north, east } = IRON_HAND.phases![0]!.objectives[0]!.waypoint!
    const [n, e] = start.positionNED
    expect(Math.hypot(n, e)).toBeCloseTo(Math.hypot(north, east) - 10_000, 0)
    expect(aglM(start)).toBeCloseTo(600, 0)
    const sites = groundPlacements(IRON_HAND).filter(u => u.phaseId === 'sead').map(u => u.positionNED)
    const middle = [(sites[0]![0] + sites[1]![0]) / 2 - n, (sites[0]![1] + sites[1]![1]) / 2 - e]
    expect(Math.abs(headingDeg(start.velocityNED) - headingDeg(middle))).toBeLessThan(5)
    expect(Math.hypot(...start.velocityNED)).toBeCloseTo(230)
  })

  it('starts high over the base for a raid on it', () => {
    const start = legStart(BASE_DEFENSE, 1, 0, 230)
    expect(Math.hypot(start.positionNED[0], start.positionNED[1])).toBeLessThan(1)
    expect(-start.positionNED[2]).toBeGreaterThanOrEqual(3000)
    expect(headingDeg(start.velocityNED)).toBeCloseTo(0)
  })

  it('keeps the height of a mission flown high', () => {
    expect(-legStart(BARRIER_CAP, 1, 0, 230).positionNED[2]).toBeGreaterThanOrEqual(6000)
  })

  it('never starts near the ground, or on top of another pilot', () => {
    for (const [id, legs] of Object.entries(COOP_MISSIONS)) {
      for (const leg of legs.keys()) {
        const starts = SLOTS.map(slot => legStart(getScenarioById(id)!, leg, slot, 170))
        for (const [slot, start] of starts.entries()) {
          expect(aglM(start), `${id} leg ${leg} slot ${slot}`).toBeGreaterThanOrEqual(599.9)
          for (const other of starts.slice(slot + 1)) {
            expect(Math.hypot(start.positionNED[0] - other.positionNED[0], start.positionNED[1] - other.positionNED[1])).toBeGreaterThan(700)
          }
        }
      }
    }
  })

  it('never starts heading into a hillside', () => {
    for (const [id, legs] of Object.entries(COOP_MISSIONS)) {
      for (const leg of legs.keys()) {
        for (const slot of SLOTS.slice(0, 8)) {
          const { positionNED: [n, e, d], velocityNED: [vn, ve] } = legStart(getScenarioById(id)!, leg, slot, 230)
          // Ten seconds to look round before anything has to be done.
          for (let t = 0; t <= 10; t += 0.5) {
            const at: [number, number, number] = [n + vn * t, e + ve * t, d]
            expect(aglM({ positionNED: at }), `${id} leg ${leg} slot ${slot} after ${t} s`).toBeGreaterThan(100)
          }
        }
      }
    }
  })
})

describe('where a fight is laid out', () => {
  const legIndex = (scenario: typeof IRON_HAND, id: string) => scenario.phases!.findIndex(p => p.id === id)

  it('is the waypoint the team has just reached, facing north', () => {
    for (const [scenario, id, label] of [
      [SEA_LANE, 'sweep', 'COAST'], [BARRIER_CAP, 'probe1', 'CAP-W'], [BARRIER_CAP, 'probe2', 'CAP-E'],
    ] as const) {
      const waypoint = scenario.objectives.map(o => o.waypoint).find(w => w?.label === label)!
      const { positionNED: [n, e, d], velocityNED: [vn, ve] } = fightOrigin(scenario, legIndex(scenario, id), [])
      expect([n, e, d], id).toEqual([waypoint.north, waypoint.east, scenario.playerSpawn.positionNED![2]])
      expect(vn).toBeGreaterThan(30)
      expect(ve).toBe(0)
    }
  })

  it('is over the targets the team has just destroyed', () => {
    for (const [scenario, id, targets] of [[SEA_LANE, 'response', 'antiship'], [IRON_HAND, 'alert', 'strike']] as const) {
      const [n, e] = fightOrigin(scenario, legIndex(scenario, id), []).positionNED
      const units = groundPlacements(scenario).filter(u => u.phaseId === targets)
      for (const { positionNED } of units) expect(Math.hypot(positionNED[0] - n, positionNED[1] - e), id).toBeLessThan(3000)
    }
  })

  it('is the scenario start for a mission of one leg', () => {
    expect(fightOrigin(STRIKE_PACKAGE, 0, []).positionNED).toEqual(STRIKE_PACKAGE.playerSpawn.positionNED)
  })

  it('moves north with the foremost pilot, but not after a stray', () => {
    const leg = legIndex(IRON_HAND, 'alert')
    const [north, east] = fightOrigin(IRON_HAND, leg, []).positionNED
    const origin = (...norths: number[]) =>
      fightOrigin(IRON_HAND, leg, norths.map((n): [number, number, number] => [n, 0, -3000])).positionNED
    expect(origin(-1500, north - 5000).slice(0, 2)).toEqual([north, east])
    expect(origin(-1500, north + 15_000).slice(0, 2)).toEqual([north + 15_000, east])
    expect(origin(north + 200_000).slice(0, 2)).toEqual([north + 40_000, east])
  })
})
