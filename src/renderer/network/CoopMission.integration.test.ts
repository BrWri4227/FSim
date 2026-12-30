/** One mission flown by several pilots: real clients, a real server and the real session sync. */
import { afterEach, expect, it, vi } from 'vitest'
import { coopGame } from '../../test/coopGame'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import type { MultiplayerClient } from './MultiplayerClient'
import type { ScenarioDescriptor } from '../types/mission'
import { IRON_HAND, SEA_LANE, STRIKE_PACKAGE } from '../mission/scenarios'

const { startServer, joinClient } = multiplayerClients()
type Game = Awaited<ReturnType<typeof coopGame>>
const games: Game[] = []

afterEach(() => {
  for (const game of games.splice(0)) game.dispose()
})

/** Tick everybody until it holds. The legs have real breathers between them. */
const flyUntil = (flying: Game[], predicate: () => boolean, message: string) => waitFor(() => {
  for (const game of flying) {
    game.tick()
    game.mission()
  }
  return predicate()
}, message, 15_000)

async function takeOff(client: Parameters<typeof coopGame>[0]): Promise<Game> {
  const game = await coopGame(client)
  games.push(game)
  return game
}

/** `count` pilots in the air in a live match of this mission. The first runs the battlefield. */
async function flight(scenario: ScenarioDescriptor, count: number) {
  const server = await startServer()
  const clients: MultiplayerClient[] = []
  for (let i = 0; i < count; i++) clients.push(await joinClient(server.port, `Pilot${i}`))
  const host = clients[0]!
  host.setMatchConfig({ ...host.getMatchConfig(), scenarioId: scenario.id, timeLimitSec: 0 })
  await waitFor(() => clients.every(c => c.getMatchConfig().scenarioId === scenario.id), 'the mission was not picked')
  host.startMatch()
  await waitFor(() => clients.every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
  const flying: Game[] = []
  for (const client of clients) {
    flying.push(await takeOff(client))
    await flyUntil(flying, () => client.getRemoteSnapshots().length === count - 1 && host.isSimulator(), 'not flying')
  }
  await flyUntil(flying, () => clients.every(c => c.getRemoteSnapshots().every(p => p.state)), 'not everyone is flying')
  return { server, clients, flying }
}

/** Put the jet on the waypoint of the leg it is flying. */
function reachWaypoint(game: Game): void {
  const { waypoint } = game.tracker().activeObjectives.find(o => o.type === 'reach_waypoint')!
  const [, , down] = game.player.state.positionNED
  game.player.state.positionNED = [waypoint!.north, waypoint!.east, waypoint!.altitudeM ? -waypoint!.altitudeM : down]
}

const legOf = (game: Game) => game.tracker().currentPhase?.id
const units = (game: Game) => [...game.manager.getGroundTargets(), ...game.manager.getGroundWrecks()].map(u => u.entityId).sort()
const wrecks = (game: Game) => game.manager.getGroundWrecks().map(u => u.entityId).sort()

it('one pilot moves everyone on, another\'s kills count, and a late joiner finds the leg and the wrecks', async () => {
  const { server, flying } = await flight(IRON_HAND, 2)
  const [a, b] = flying as [Game, Game]
  expect(flying.map(units)).toEqual([[], []])
  reachWaypoint(a)
  await flyUntil(flying, () => flying.every(g => legOf(g) === 'sead'), 'not everyone moved on to the sites')
  const sites = units(a)
  expect(sites).toHaveLength(2)
  expect(units(b)).toEqual(sites)
  // Reached by one, met for both; a leg is announced once.
  expect(b.tracker().isLatched('ih_push')).toBe(true)
  expect(b.hud.notifyPhase.mock.calls.map(call => call[0])).toEqual([
    expect.stringContaining('PHASE 1/'), expect.stringContaining('PHASE 2/'),
  ])

  await waitFor(() => { b.tick(); return b.client.getRemoteSnapshots().every(p => p.state) }, 'b lost sight of a')
  b.client.sendCombatBatch({ ground: sites.map(targetId => ({ targetId, kind: 'BOMB', raw: 187, rounds: 1 })) })
  await flyUntil(flying, () => flying.every(g => legOf(g) === 'strike'), 'the kills did not count for the team')
  expect(a.tracker().isLatched('ih_sams')).toBe(true)

  const late = await takeOff(await joinClient(server.port, 'Late'))
  await flyUntil([...flying, late], () => wrecks(late).length === 2, 'the wrecks did not reach the late joiner')
  expect(legOf(late)).toBe('strike')
  expect(units(late)).toEqual(units(a))
  expect(wrecks(late)).toEqual(sites)
  expect(late.hud.notifyKill).not.toHaveBeenCalled()
  expect(late.hud.notifyPhase.mock.calls.map(call => call[0])).toEqual([expect.stringContaining('PHASE 3/')])
}, 40_000)

it('three pilots meet three bandits, and a new owner gets only those left', async () => {
  const { flying } = await flight(SEA_LANE, 3)
  const [a, b, c] = flying as [Game, Game, Game]
  expect(a.ai()).toEqual([])
  reachWaypoint(c)
  await flyUntil(flying, () => a.ai().length > 0 && [b, c].every(g => g.mirrored().length === a.ai().length),
    'the bandits did not reach everyone')
  expect(a.ai()).toHaveLength(3)
  expect([b.ai(), c.ai()]).toEqual([[], []])

  // One flies into the ground: nobody shot it, and it is still down.
  a.ai()[0]!.damage.structuralFailure = true
  await flyUntil(flying, () => b.client.getMatchState().mission?.airKills === 1, 'the crash did not count')

  a.leaveCockpit()
  a.client.returnToLobby()
  const left = [b, c]
  await flyUntil(left, () => left.some(g => g.ai().length > 0), 'nobody took over')
  await flyUntil(left, () => left.some(g => g.mirrored().length > 0), 'the others do not see them')
  expect(left.map(g => g.ai().length).sort()).toEqual([0, 2])

  const owner = left.find(g => g.ai().length > 0)!
  for (const bandit of owner.ai()) bandit.damage.structuralFailure = true
  await flyUntil(left, () => left.every(g => legOf(g) === 'antiship'), 'the fight did not end')
}, 40_000)

it('Strike Package sends no second wave', async () => {
  const { flying } = await flight(STRIKE_PACKAGE, 1)
  const [a] = flying as [Game]
  await flyUntil(flying, () => a.ai().length > 0, 'no bandit')
  expect(a.ai()).toHaveLength(1)
  a.ai()[0]!.damage.structuralFailure = true
  await flyUntil(flying, () => a.tracker().isLatched('kill_cap'), 'the bandit did not count')
  const spawn = vi.spyOn(a.manager, 'spawnEnemy')
  vi.spyOn(a.manager, 'getEnemyCount').mockReturnValue(0)
  for (let i = 0; i < 60; i++) {
    a.session['updateCoopWaves'](1)
    a.mission()
  }
  expect(spawn).not.toHaveBeenCalled()
})

it('a pilot who is down reports nothing', async () => {
  const { flying } = await flight(IRON_HAND, 1)
  const [a] = flying as [Game]
  const report = vi.spyOn(a.client, 'sendObjectiveMet')
  a.session['respawning'] = true
  reachWaypoint(a)
  a.mission()
  expect(report).not.toHaveBeenCalled()
  a.session['respawning'] = false
  a.mission()
  a.mission()
  expect(report.mock.calls).toEqual([[0, 'ih_push']])
})
