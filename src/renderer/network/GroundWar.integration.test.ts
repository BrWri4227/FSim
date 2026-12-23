import { Scene } from 'three'
import { expect, it, vi } from 'vitest'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import { armouredDamage } from '../combat/DamageTable'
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

it('a guest has the ground units without running AI', async () => {
  const { red } = await startGroundWar()
  const { manager, player } = buildWorld(red)
  const tickGroundDefence = vi.spyOn(manager['airDefence'], 'tick')
  try {
    expect(red.isHost()).toBe(false)
    expect(manager.getEnemyCount()).toBe(0)
    expect(manager.getWingmen()).toHaveLength(0)
    expect(manager.getGroundTargets()).toHaveLength(30)
    expect(manager.getGroundTargets().every(unit => unit.serverOwned)).toBe(true)
    manager.update(1 / 60, player)
    expect(tickGroundDefence).not.toHaveBeenCalled()
  } finally {
    tickGroundDefence.mockRestore()
    manager.dispose()
    player.dispose()
  }
})

it('a session unit reports its loss but keeps its health', async () => {
  const { blue } = await startGroundWar()
  const { manager, player } = buildWorld(blue)
  const tickGroundDefence = vi.spyOn(manager['airDefence'], 'tick')
  try {
    const tank = manager.getGroundTargets().find(unit => unit.spec.id === 't90')!
    expect(tank.serverOwned).toBe(true)
    const health = tank.state.hp
    expect(tank.applyDamage(10, 'ROCKET')).toBe(armouredDamage(10, 'ROCKET', tank.armour))
    expect(tank.applyDamage(health * 10, 'BOMB')).toBe(health)
    expect(tank.state.hp).toBe(health)
    expect(tank.state.destroyed).toBe(false)
    manager.update(1 / 60, player)
    expect(tickGroundDefence).not.toHaveBeenCalled()
    expect(manager.getGroundTargets()).toContain(tank)
  } finally {
    tickGroundDefence.mockRestore()
    manager.dispose()
    player.dispose()
  }
})
