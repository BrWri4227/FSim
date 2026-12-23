import { connect, createServer, type AddressInfo, type Socket } from 'node:net'
import { Scene } from 'three'
import { expect, it, vi } from 'vitest'
import { groundGame } from '../../test/groundGame'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { armouredDamage } from '../combat/DamageTable'
import { F16C } from '../data/aircraft/f16c'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { initialSpawn, spawnSlot } from '../mission/multiplayerSpawn'
import { spawnScenario } from '../mission/ScenarioSpawner'
import { getMultiplayerScenario } from '../mission/scenarios'
import { WRECK_BURN_SEC } from '../scene/GroundWrecks'
import type { MultiplayerClient } from './MultiplayerClient'
import type { GroundDelta, GroundHit } from './MultiplayerTypes'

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

const UNITS = groundPlacements(GROUND_WAR)

function unitId(side: 'BLUE' | 'RED', unitType: string, nth = 0): string {
  return UNITS.filter(unit => unit.team === side && unit.unitType === unitType)[nth]!.id
}

const bombHit = (targetId: string, raw = 150): GroundHit => ({ targetId, kind: 'BOMB', raw, rounds: 1 })

/** A live Ground War with the unit list on the server and both pilots in the air. */
async function liveField(through: (port: number) => number = port => port) {
  const server = await startServer()
  const blue = await joinClient(server.port, 'Blue', 'f16c', 'BLUE')
  const red = await joinClient(through(server.port), 'Red', 'f16c', 'RED')
  blue.setMatchConfig({ ...blue.getMatchConfig(), mode: 'TDM', scenarioId: GROUND_WAR.id, scoreLimit: 500 })
  await waitFor(() => red.getMatchConfig().scoreLimit === 500, 'the rules did not reach the guest')
  blue.startMatch()
  await waitFor(() => [blue, red].every(c => c.getMatchState().phase === 'LIVE'), 'Ground War did not start')
  pushState(blue, [-15000, 0, -5000])
  pushState(red, [15000, 0, -5000])
  blue.sendGroundManifest(UNITS)
  // Sent behind the list, so the list has been handled once the guest hears it.
  blue.updateProfile({ ready: true })
  await waitFor(() => red.getRemoteSnapshots().some(p => p.profile.ready), 'the unit list did not reach the server')
  return { server, blue, red }
}

/** Sends the hits and returns the server's word on each, as `listener` heard it. */
async function hit(shooter: MultiplayerClient, listener: MultiplayerClient, ...hits: GroundHit[]) {
  listener.consumeGroundDeltas()
  shooter.sendCombatBatch({ ground: hits })
  const heard: GroundDelta[] = []
  await waitFor(() => {
    heard.push(...listener.consumeGroundDeltas())
    return heard.length >= hits.length
  }, 'the server did not confirm the hits')
  return heard
}

type Game = ReturnType<typeof groundGame>

const hpOf = (game: Game) => Object.fromEntries(game.manager.getGroundTargets().map(u => [u.entityId, u.state.hp]))

/** The field a game shows must be the whole one, with these units lost and these hurt. */
function expectField(game: Game, lost: string[], hurt: GroundDelta[]) {
  expect(game.wrecks().sort()).toEqual([...lost].sort())
  expect(game.manager.getGroundTargets()).toHaveLength(UNITS.length - lost.length)
  for (const unit of game.manager.getGroundTargets()) {
    const change = hurt.find(c => c.id === unit.entityId)
    expect(unit.state.hp, unit.entityId).toBe(change ? change.hp : unit.spec.hpMax)
  }
}

/** Nothing about losses that are already history: no line, sound, call, mark or count. */
function expectSilent(game: Game) {
  expect(game.destroyed).toEqual([])
  expect(game.hud.notifyKill).not.toHaveBeenCalled()
  expect(game.hud.notifyKillScored).not.toHaveBeenCalled()
  expect(game.audio.play).not.toHaveBeenCalled()
  expect(game.transmit).not.toHaveBeenCalled()
  expect(game.replay.mark).not.toHaveBeenCalled()
  expect(game.manager.groundKillCount).toBe(0)
  expect(game.manager.playerGroundKillCount).toBe(0)
}

it('a late joiner sees wrecks and damage without any announcement', async () => {
  const { server, blue } = await liveField()
  const lost = [unitId('RED', 'ural'), unitId('RED', 't90')]
  const hurt = unitId('RED', 'ural', 1)
  const changes = await hit(blue, blue, ...lost.map(id => bombHit(id)), bombHit(hurt, 5))
  expect(changes.map(c => c.destroyed)).toEqual([true, true, false])

  const late = await joinClient(server.port, 'Late', 'f16c', 'RED')
  const game = groundGame(late)
  try {
    game.tick()
    game.tick()
    expectField(game, lost, [changes[2]!])
    expect(game.manager.getGroundWrecks().every(w => w.ageSec >= WRECK_BURN_SEC)).toBe(true)
    expectSilent(game)
  } finally {
    game.dispose()
  }
})

/** Passes a connection through so that a test can cut it, as a dropped link would. */
async function droppableLink() {
  const sockets: Socket[] = []
  let target = 0
  const proxy = createServer(from => {
    const to = connect(target, '127.0.0.1')
    for (const socket of [from, to]) socket.on('error', () => {})
    from.pipe(to).pipe(from)
    sockets.push(from, to)
  })
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve))
  const drop = () => { for (const socket of sockets.splice(0)) socket.destroy() }
  return {
    to(port: number) {
      target = port
      return (proxy.address() as AddressInfo).port
    },
    drop,
    close() {
      drop()
      proxy.close()
    },
  }
}

it('a reconnecting pilot sees the current field', async () => {
  const link = await droppableLink()
  try {
    const { server, blue, red } = await liveField(link.to)
    const redId = red.getLocalPlayerId()!
    const own = unitId('BLUE', 'ural')
    await hit(red, red, bombHit(own))
    link.drop()
    await waitFor(() => !red.isConnected() && blue.getRemoteSnapshots().length === 0, 'the link did not drop')
    const theirs = unitId('RED', 'ural')
    const hurt = unitId('RED', 'ural', 1)
    const changes = await hit(blue, blue, bombHit(theirs), bombHit(hurt, 5))

    const back = await joinClient(link.to(server.port), 'Red', 'f16c', 'RED')
    expect(back.getLocalPlayerId()).toBe(redId)
    expect(back.getScore(redId).groundKills).toBe(1)
    const game = groundGame(back)
    try {
      game.tick()
      game.tick()
      expectField(game, [own, theirs], [changes[1]!])
      expectSilent(game)
    } finally {
      game.dispose()
    }
  } finally {
    link.close()
  }
})

it('a pilot who flies again from the lobby sees the current field', async () => {
  const { blue, red } = await liveField()
  const blueId = blue.getLocalPlayerId()!
  const [first, second] = [unitId('RED', 'ural'), unitId('RED', 't90')]
  const hurt = unitId('RED', 'ural', 1)

  const sortie = groundGame(red)
  await hit(blue, blue, bombHit(first))
  await waitFor(() => {
    sortie.tick()
    return sortie.wrecks().includes(first)
  }, 'the first sortie did not see the loss')
  sortie.dispose()
  red.returnToLobby()

  const changes = await hit(blue, blue, bombHit(hurt, 5), bombHit(second))
  await waitFor(() => red.getScore(blueId).groundKills === 2, 'the pilot in the lobby did not hear of the loss')

  // Same connection, no new welcome: the next sortie builds a world with everything standing.
  const game = groundGame(red)
  try {
    game.tick()
    game.tick()
    expectField(game, [first, second], [changes[0]!])
    expectSilent(game)
  } finally {
    game.dispose()
  }
})

/** The host sends everyone back to the lobby and starts the next match. */
async function rematch(blue: MultiplayerClient, others: MultiplayerClient[], between: () => Promise<void> = async () => {}) {
  const all = [blue, ...others]
  blue.requestRematch()
  await waitFor(() => all.every(c => c.getMatchState().phase === 'LOBBY'), 'the rematch did not reach everyone')
  await between()
  blue.startMatch()
  await waitFor(() => all.every(c => c.getMatchState().phase === 'LIVE'), 'the next match did not start')
}

it('a rematch starts with every unit alive and no points', async () => {
  const { server, blue, red } = await liveField()
  const ids = [blue.getLocalPlayerId()!, red.getLocalPlayerId()!]
  const games = [groundGame(blue), groundGame(red)]
  const tickUntil = (predicate: () => boolean, message: string) => waitFor(() => {
    for (const game of games) game.tick()
    return predicate()
  }, message)
  try {
    const [theirs, own] = [unitId('RED', 'ural'), unitId('BLUE', 'ural')]
    const hurt = unitId('RED', 'ural', 1)
    for (const game of games) game.tick()
    blue.sendCombatBatch({ ground: [bombHit(theirs), bombHit(hurt, 5)] })
    red.sendCombatBatch({ ground: [bombHit(own)] })
    await tickUntil(() => games.every(g => g.wrecks().length === 2), 'the first match left no wrecks')

    const manifests = vi.spyOn(blue, 'sendGroundManifest')
    await rematch(blue, [red], async () => {
      const between = await joinClient(server.port, 'Between', 'f16c', 'RED')
      expect(between.getGroundSnapshot()).toEqual([])
      const joined = groundGame(between)
      games.push(joined)
      joined.tick()
      expectField(joined, [], [])
    })
    for (const game of games) {
      game.destroyed.length = 0
      game.hud.notifyKill.mockClear()
      game.tick()
      game.tick()
      expectField(game, [], [])
      expect(game.destroyed).toEqual([])
      expect(game.hud.notifyKill).not.toHaveBeenCalled()
      expect(game.client.getMatchState().teamScores).toEqual({ BLUE: 0, RED: 0 })
      for (const id of ids) expect(game.client.getScore(id).groundKills).toBe(0)
    }
    expect(manifests).toHaveBeenCalledOnce()

    // The new field is live: the same unit can be lost again, and is announced once.
    blue.sendCombatBatch({ ground: [bombHit(theirs)] })
    await tickUntil(() => games.every(g => g.wrecks().includes(theirs)), 'no loss in the next match')
    for (const game of games) {
      expectField(game, [theirs], [])
      expect(game.hud.notifyKill).toHaveBeenCalledOnce()
    }
  } finally {
    for (const game of games) game.dispose()
  }
})

it('a change from the previous match is ignored', async () => {
  const { blue, red } = await liveField()
  const blueId = blue.getLocalPlayerId()!
  const truck = unitId('RED', 'ural')
  const previous = red.getMatchState().startedAtMs
  const game = groundGame(red)
  /** A change that was still on its way, as the server stamped it. */
  const arrive = (startedAtMs: number) => red['ws']!.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({
    type: 'ground-delta', startedAtMs, id: truck, hp: 0, destroyed: true, killerId: blueId, kind: 'BOMB',
    killerScore: { kills: 0, deaths: 0, groundKills: 7 },
  }) }))
  try {
    game.tick()
    await rematch(blue, [red])
    game.tick()
    arrive(previous)
    game.tick()
    game.tick()
    expectField(game, [], [])
    expectSilent(game)
    expect(red.getScore(blueId).groundKills).toBe(0)
    expect(red.getGroundSnapshot()).toEqual([])

    arrive(red.getMatchState().startedAtMs)
    game.tick()
    game.tick()
    expectField(game, [truck], [])
  } finally {
    game.dispose()
  }
})

it('a rematch clears every pilot\'s score on every client', async () => {
  const { blue, red } = await liveField()
  const clients = [blue, red]
  const [blueId, redId] = clients.map(c => c.getLocalPlayerId()!) as [string, string]
  await hit(blue, blue, bombHit(unitId('RED', 'ural')))
  red.sendDeath(blueId)
  const scores = () => clients.flatMap(c => [c.getScore(blueId), c.getScore(redId)])
  await waitFor(() => scores().every((s, i) => (i % 2 ? s.deaths : s.kills) === 1), 'the first match was not scored')

  blue.requestRematch()
  const zero = { kills: 0, deaths: 0, groundKills: 0 }
  await waitFor(() => clients.every(c => c.getMatchState().phase === 'LOBBY'), 'the rematch did not reach everyone')
  expect(scores()).toEqual([zero, zero, zero, zero])

  // Pilots still score in the lobby; the next match starts level again.
  blue.sendDeath(redId)
  await waitFor(() => clients.every(c => c.getScore(blueId).deaths === 1), 'the lobby loss was not counted')
  blue.startMatch()
  await waitFor(() => clients.every(c => c.getMatchState().phase === 'LIVE'), 'the next match did not start')
  expect(scores()).toEqual([zero, zero, zero, zero])
})
