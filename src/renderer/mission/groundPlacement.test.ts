import { Scene } from 'three'
import { expect, it } from 'vitest'
import { groundUnitId } from '../battlefield/groundIds'
import { F16C } from '../data/aircraft/f16c'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { Vec3 } from '../types/common'
import type { MissionPhase, ScenarioDescriptor, ScenarioGroundSpawn } from '../types/mission'
import { groundPlacements } from './groundPlacement'
import { applyPlayerSpawn, spawnPhase, spawnScenario } from './ScenarioSpawner'
import { COOP_MISSIONS } from '../../shared/combat/coopMissions'
import { DEPOT_RIDGE, FREE_FLIGHT, getScenarioById, getMultiplayerScenario, OPEN_FIELD, SOLO_SCENARIOS, TIMBER_EDGE } from './scenarios'

it('uses the scenario heading and keeps stable ids for opening and phase units', () => {
  const unit: ScenarioGroundSpawn = { targetId: 'ural', team: 'BLUE', group: 'test-column', offsetM: { forward: 300, right: 200 } }
  const scenario: ScenarioDescriptor = {
    ...FREE_FLIGHT,
    id: 'ground_frame_test',
    playerSpawn: { positionNED: [1000, -2000, -5000], velocityNED: [0, 250, -40] },
    groundTargets: [{ ...unit, targetId: 'unknown' }, unit],
    phases: [{ id: 'second', name: 'Second', message: '', objectives: [], groundTargets: [{ ...unit, headingDeg: 42 }] }],
  }
  const positionNED: Vec3 = [800, -1700, 0]
  positionNED[2] = -getTerrainHeightAtNED(positionNED)
  const placements = groundPlacements(scenario)
  expect(placements).toEqual([
    { id: groundUnitId(scenario.id, 'main', 1), unitType: 'ural', team: 'BLUE', groupId: 'test-column', positionNED, headingDeg: 90, phaseId: null },
    { id: groundUnitId(scenario.id, 'second', 0), unitType: 'ural', team: 'BLUE', groupId: 'test-column', positionNED, headingDeg: 42, phaseId: 'second' },
  ])
})

/** Baseline from the solo spawner before introducing the shared scenario frame. */
function expectedSoloPlacements(scenario: ScenarioDescriptor, player: PlayerAircraft, phase?: MissionPhase) {
  const [playerNorth, playerEast] = player.state.positionNED
  const [vn, ve, vd] = player.state.velocityNED
  const world = phase?.anchor === 'world'
  const [north, east] = world ? [0, 0] : [playerNorth, playerEast]
  const [forwardN, forwardE, vertical] = phase && (world || Math.hypot(vn, ve) <= 30) ? [250, 0, 0] : [vn, ve, vd]
  const speed = Math.hypot(forwardN, forwardE, vertical) || 250
  const spawns = phase ? phase.groundTargets ?? [] : scenario.groundTargets

  return spawns.map(({ targetId, headingDeg, offsetM, team, group }, index) => {
    const position: Vec3 = [
      north + forwardN / speed * offsetM.forward - forwardE / speed * offsetM.right,
      east + forwardE / speed * offsetM.forward + forwardN / speed * offsetM.right,
      0,
    ]
    position[2] = -getTerrainHeightAtNED(position)
    return {
      id: groundUnitId(scenario.id, phase?.id ?? 'main', index), targetId,
      position, heading: headingDeg ?? Math.atan2(forwardE / speed, forwardN / speed) * (180 / Math.PI),
      team: team ?? 'RED', group: group ?? null, serverOwned: false,
    }
  })
}

it('a co-op mission has its ground units where they are solo', () => {
  for (const id of Object.keys(COOP_MISSIONS)) {
    const scenario = getScenarioById(id)!
    const scene = new Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    try {
      applyPlayerSpawn(player, scenario)
      const solo = scenario.phases
        ? scenario.phases.flatMap(phase => expectedSoloPlacements(scenario, player, phase))
        : expectedSoloPlacements(scenario, player)
      const shared = groundPlacements(scenario)
      expect(shared.map(u => [u.id, u.unitType])).toEqual(solo.map(u => [u.id, u.targetId]))
      for (const [i, { positionNED }] of shared.entries()) {
        expect(Math.hypot(positionNED[0] - solo[i]!.position[0], positionNED[1] - solo[i]!.position[1]), solo[i]!.id).toBeLessThan(1)
      }
    } finally {
      player.dispose()
    }
  }
})

it('single-player ground units have not moved', () => {
  for (const scenario of SOLO_SCENARIOS) {
    const scene = new Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    const manager = new EntityManager(scene, player)
    const snapshot = (since = 0) => manager.getGroundTargets().slice(since).map(unit => ({
      id: unit.entityId, targetId: unit.spec.id, position: unit.state.positionNED, heading: unit.state.headingDeg,
      team: unit.team, group: unit.groupId, serverOwned: unit.serverOwned,
    }))
    try {
      applyPlayerSpawn(player, scenario)
      const opening = scenario.phases?.[0]
      const expected = expectedSoloPlacements(scenario, player, opening)
      spawnScenario(scenario, manager, player)
      expect(snapshot(), scenario.id).toEqual(expected)
      for (const phase of scenario.phases?.slice(1) ?? []) {
        const since = manager.getGroundTargetCount()
        const expectedPhase = expectedSoloPlacements(scenario, player, phase)
        spawnPhase(phase, manager, player, scenario.id)
        expect(snapshot(since), `${scenario.id}/${phase.id}`).toEqual(expectedPhase)
      }
    } finally {
      manager.dispose()
      player.dispose()
    }
  }
})

const CAS = [OPEN_FIELD, TIMBER_EDGE, DEPOT_RIDGE]

it('every CAS unit stands at its briefed coordinates in a session', () => {
  for (const scenario of CAS) {
    const briefed = scenario.cas!.tasks.flatMap(task => task.roster.map(({ id, targetId, team, positionNED }) =>
      ({ id, targetId, team, north: positionNED[0], east: positionNED[1], phaseId: task.id })))
    expect(groundPlacements(scenario).map(({ id, unitType, team, positionNED, phaseId }) =>
      ({ id, targetId: unitType, team, north: positionNED[0], east: positionNED[1], phaseId }))).toEqual(briefed)
  }
})

it('a CAS placement carries its role and other placements carry none', () => {
  for (const scenario of CAS) {
    expect(groundPlacements(scenario).map(u => u.role)).toEqual(scenario.cas!.tasks.flatMap(t => t.roster.map(u => u.role)))
  }
  for (const unit of groundPlacements(getMultiplayerScenario('ground_war'))) expect(unit).not.toHaveProperty('role')
})
