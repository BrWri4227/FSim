import { expect, it } from 'vitest'
import { Scene } from 'three'
import { hittableFromAircraft } from '../combat/Hittable'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { EntityManager } from '../entities/EntityManager'
import { spawnPhase, spawnScenario } from '../mission/ScenarioSpawner'
import { FREE_FLIGHT, SCENARIO_CATALOG } from '../mission/scenarios'
import type { AircraftSpec } from './aircraft'
import type { ScenarioDescriptor, ScenarioEnemySpawn, ScenarioGroundSpawn } from './mission'

it('preserves roster defaults and accepts an aircraft-specific volume', () => {
  const scene = new Scene()
  for (const spec of AIRCRAFT_ROSTER) {
    // The A-10C is the one combat airframe that sets any of these: its engines are a
    // high-bypass turbofan, which the thrust lapse reads, and it declares that it
    // has no search radar, which the menus and mission text read; since Phase 9
    // it also sets its armoured-airframe resilience. The airliner has
    // high-bypass engines too, and a hit sphere to suit its size. The rest stay unset.
    const expected = spec.id === 'a10c' ? ['engineClass', 'sensors', 'damageResilience']
      : spec.id === 'b738' ? ['engineClass', 'hitVolume', 'damageResilience'] : []
    for (const key of ['sensors', 'fbw', 'engineClass', 'hitVolume', 'damageResilience']) {
      if (expected.includes(key)) expect(spec).toHaveProperty(key)
      else expect(spec).not.toHaveProperty(key)
    }
    const player = new PlayerAircraft(spec, [], scene, true, false)
    expect(hittableFromAircraft(player).volume).toEqual(spec.hitVolume ?? { shape: 'SPHERE', radiusM: 5 })
  }
  const spec: AircraftSpec = {
    ...AIRCRAFT_ROSTER[0]!, sensors: { radar: true }, fbw: { kind: 'FLY_BY_WIRE' },
    engineClass: 'AFTERBURNING_TURBOFAN', hitVolume: { shape: 'SPHERE', radiusM: 9 }, damageResilience: 1,
  }
  expect(hittableFromAircraft(new PlayerAircraft(spec, [], scene, true, false)).volume).toEqual(spec.hitVolume)
})

it('preserves enemy and ground spawn counts in authored missions', () => {
  for (const scenario of SCENARIO_CATALOG) {
    expect(scenario.objectiveBriefing).toBeUndefined()
    const scene = new Scene()
    const player = new PlayerAircraft(AIRCRAFT_ROSTER[0]!, [], scene, true, false)
    const manager = new EntityManager(scene, player)
    const groups = scenario.phases?.length ? scenario.phases : [scenario]
    for (const [index, group] of groups.entries()) {
      const enemies = group.enemies ?? []
      const ground = group.groundTargets ?? []
      for (const spawn of enemies) expect(spawn.skill).toBeUndefined()
      // CAS missions author a role on every unit; the rest leave it unset.
      for (const spawn of ground) expect(spawn.role === undefined).toBe(!scenario.cas)
      const beforeEnemies = manager.getHostiles().length
      const beforeGround = manager.getGroundTargets().length
      if (index === 0) spawnScenario(scenario, manager, player)
      else spawnPhase(scenario.phases![index]!, manager, player, scenario.id)
      expect(manager.getHostiles().length - beforeEnemies).toBe(enemies.length)
      expect(manager.getGroundTargets().length - beforeGround).toBe(ground.length)
    }
  }
})

it('accepts optional spawn metadata', () => {
  const skill: Pick<ScenarioEnemySpawn, 'skill'> = { skill: 'ROOKIE' }
  const role: Pick<ScenarioGroundSpawn, 'role'> = { role: 'NEUTRAL' }
  expect([skill.skill, role.role]).toEqual(['ROOKIE', 'NEUTRAL'])
})

it('can brief a fictional waypoint objective alongside the existing briefing', () => {
  const scenario: ScenarioDescriptor = {
    ...FREE_FLIGHT,
    briefing: 'Fly the lantern festival route.',
    objectives: [{
      id: 'lantern-arch', type: 'reach_waypoint', description: 'Visit the lantern arch',
      waypoint: { north: 100, east: 200, label: 'Arch' },
    }],
    objectiveBriefing: {
      title: 'Lantern festival',
      entries: [{ objectiveId: 'lantern-arch', cue: 'Look for the floating lanterns.' }],
    },
  }
  expect(scenario.objectiveBriefing?.entries.map(entry => entry.objectiveId))
    .toEqual(scenario.objectives.map(objective => objective.id))
})
