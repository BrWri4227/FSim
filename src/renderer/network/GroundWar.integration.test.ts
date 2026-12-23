import { Scene } from 'three'
import { expect, it } from 'vitest'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import { F16C } from '../data/aircraft/f16c'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { initialSpawn, spawnSlot } from '../mission/multiplayerSpawn'
import { spawnScenario } from '../mission/ScenarioSpawner'
import { getMultiplayerScenario } from '../mission/scenarios'
import type { MultiplayerClient } from './MultiplayerClient'

const { startServer, joinClient } = multiplayerClients()

function buildWorld(client: MultiplayerClient) {
  const scenario = getMultiplayerScenario(client.getMatchConfig().scenarioId)
  const team = client.getProfile().team!
  const scene = new Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  const teammates = client.getRemoteSnapshots().filter(peer => peer.profile.team === team).map(peer => peer.playerId)
  const pose = initialSpawn({
    kind: 'versus', team, slot: spawnSlot(client.getLocalPlayerId()!, teammates),
    scenarioPositionNED: scenario.playerSpawn.positionNED!, scenarioVelocityNED: scenario.playerSpawn.velocityNED!,
  })
  Object.assign(player.state, pose)
  const options = { multiplayer: true, suppressAI: !client.isHost() }
  spawnScenario(scenario, manager, player, options)
  return { manager, player }
}

function placements(manager: EntityManager) {
  return manager.getGroundTargets().map(unit => ({
    id: unit.entityId, type: unit.spec.id, side: unit.team,
    position: unit.state.positionNED, heading: unit.state.headingDeg,
  }))
}

async function startGroundWar() {
  const server = await startServer()
  const blue = await joinClient(server.port, 'Blue', 'f16c', 'BLUE')
  const red = await joinClient(server.port, 'Red', 'f16c', 'RED')
  blue.setMatchConfig({ ...blue.getMatchConfig(), mode: 'TDM', scenarioId: 'ground_war' })
  await waitFor(() => red.getMatchConfig().scenarioId === 'ground_war', 'the scenario did not reach the guest')
  blue.startMatch()
  await waitFor(() => red.getMatchState().phase === 'LIVE', 'Ground War did not start')
  return { server, blue, red }
}

it('both sides see the same units in the same places whichever line they start from', async () => {
  const { server, blue, red } = await startGroundWar()
  const earlier = [buildWorld(blue), buildWorld(red)] as const
  const late = await joinClient(server.port, 'Late', 'f16c', 'RED')
  const later = buildWorld(late)
  try {
    expect(late.getMatchState().phase).toBe('LIVE')
    expect(earlier[0].player.state.positionNED[0]).toBeLessThan(0)
    expect(earlier[1].player.state.positionNED[0]).toBeGreaterThan(0)
    expect(later.player.state.positionNED[1]).not.toBe(earlier[1].player.state.positionNED[1])
    const ground = placements(earlier[0].manager)
    expect(ground).toHaveLength(30)
    expect(placements(earlier[1].manager)).toEqual(ground)
    expect(placements(later.manager)).toEqual(ground)
  } finally {
    for (const { manager, player } of [...earlier, later]) {
      manager.dispose()
      player.dispose()
    }
  }
})
