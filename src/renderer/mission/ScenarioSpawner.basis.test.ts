import { Scene } from 'three'
import { describe, expect, it } from 'vitest'
import { F22 } from '../data/aircraft/f22'
import { GROUND_TARGET_SPECS } from '../data/groundTargets/catalog'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { WATER_LEVEL_M, airfieldClearance, sampleTerrainHeightM } from '../scene/TerrainHeight'
import type { MissionPhase, ScenarioDescriptor } from '../types/mission'
import { applyPlayerSpawn, spawnPhase, spawnScenario } from './ScenarioSpawner'
import { DEEP_STRIKE, FREE_FLIGHT, SCENARIO_CATALOG } from './scenarios'

function session(scenario: ScenarioDescriptor) {
  const scene = new Scene()
  const player = new PlayerAircraft(F22, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  applyPlayerSpawn(player, scenario)
  return { player, manager }
}

/** Ground units park on slopes up to this. */
const MAX_SLOPE_DEG = 15

function slopeDeg(north: number, east: number): number {
  const rise = (n: number, e: number) => sampleTerrainHeightM(north + n, east + e) - sampleTerrainHeightM(north - n, east - e)
  return Math.atan(Math.hypot(rise(20, 0), rise(0, 20)) / 40) * 180 / Math.PI
}

/** The ground units of a scenario's opening spawn, or of one of its phases. */
function groundUnits(scenario: ScenarioDescriptor, phase?: MissionPhase) {
  const { player, manager } = session(scenario)
  if (phase) spawnPhase(phase, manager, player, scenario.id)
  else spawnScenario(scenario, manager, player)
  return manager.getGroundTargets()
}

describe('the scenario frame', () => {
  it.each([
    ['north', [200, 0, 0], [1000, 300]],
    ['east', [0, 200, 0], [-300, 1000]],
    ['south', [-200, 0, 0], [-1000, -300]],
  ] as const)('puts a positive right offset on the right of a player heading %s', (_name, velocity, [north, east]) => {
    const offsetM = { forward: 1000, right: 300 }
    const scenario: ScenarioDescriptor = {
      ...FREE_FLIGHT,
      playerSpawn: { positionNED: [0, 0, -5000], velocityNED: [...velocity] },
      groundTargets: [{ targetId: 't90', offsetM }],
      enemies: [{ aircraftId: 'mig29', behavior: 'BVR_ENGAGE', offsetM }],
      wingmen: [{ aircraftId: 'player_match', offsetM }],
    }
    const { player, manager } = session(scenario)
    spawnScenario(scenario, manager, player)
    const spawned = [...manager.getGroundTargets(), ...manager.getHostiles(), ...manager.getWingmen()]
    expect(spawned).toHaveLength(3)
    for (const unit of spawned) {
      expect(unit.state.positionNED[0]).toBeCloseTo(north, 6)
      expect(unit.state.positionNED[1]).toBeCloseTo(east, 6)
    }
  })
})

describe('authored positions', () => {
  it('puts the Long Reach depot about ten kilometres north of its IP', () => {
    const ip = DEEP_STRIKE.phases!.find(p => p.id === 'ingress')!.objectives[0]!.waypoint!
    const units = groundUnits(DEEP_STRIKE, DEEP_STRIKE.phases!.find(p => p.id === 'strike'))
    expect(units).toHaveLength(4)
    for (const { state: { positionNED: [north, east] } } of units) {
      expect(Math.abs(Math.hypot(north - ip.north, east - ip.east) - 10000)).toBeLessThan(2000)
      const bearing = Math.atan2(east - ip.east, north - ip.north) * 180 / Math.PI
      expect(Math.abs(bearing), `depot unit at east ${east}`).toBeLessThan(20)
    }
  })

  const layouts = SCENARIO_CATALOG.flatMap(s => [
    ...(s.groundTargets.length ? [[`${s.id}/main`, s, undefined] as const] : []),
    ...(s.phases ?? []).filter(p => p.groundTargets?.length).map(p => [`${s.id}/${p.id}`, s, p] as const),
  ])

  it.each(layouts)('%s stands on suitable terrain, clear of every airfield', (_id, scenario, phase) => {
    for (const unit of groundUnits(scenario, phase)) {
      const [north, east] = unit.state.positionNED
      const height = sampleTerrainHeightM(north, east)
      const where = `${unit.spec.id} at ${north}, ${east}, height ${height}`
      if (unit.spec.id === GROUND_TARGET_SPECS.frigate!.id) {
        expect(height, where).toBeLessThan(WATER_LEVEL_M)
      } else {
        expect(height, where).toBeGreaterThan(WATER_LEVEL_M)
        expect(slopeDeg(north, east), `${where}, slope`).toBeLessThan(MAX_SLOPE_DEG)
      }
      expect(airfieldClearance(north, east), where).toBe(1)
    }
  })
})
