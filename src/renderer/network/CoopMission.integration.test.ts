/** One mission flown by several pilots: real clients, a real server and the real session sync. */
import { afterEach, expect, it, vi } from 'vitest'
import { coopGame } from '../../test/coopGame'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import type { MultiplayerClient } from './MultiplayerClient'
import type { AircraftSpec } from '../types/aircraft'
import type { ScenarioDescriptor } from '../types/mission'
import { A10C } from '../data/aircraft/a10c'
import { legStart } from '../mission/missionSpawn'
import {
  BARRIER_CAP, BASE_DEFENSE, DEEP_STRIKE, DOGFIGHT, getMultiplayerScenario, IRON_HAND, SEA_LANE, STRIKE_PACKAGE, VALLEY_SHIELD,
} from '../mission/scenarios'
import { MatchEndScreen } from '../ui/MatchEndScreen'

vi.mock('../ui/MatchEndScreen', () => ({
  MatchEndScreen: vi.fn(class {
    dispose = vi.fn()
  }),
}))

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

async function takeOff(client: Parameters<typeof coopGame>[0], spec?: AircraftSpec): Promise<Game> {
  const game = await coopGame(client, spec)
  games.push(game)
  return game
}

/** `count` pilots in the air in a live match of this mission. The first runs the battlefield. */
async function flight(scenario: ScenarioDescriptor, count: number, spec?: AircraftSpec) {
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
    flying.push(await takeOff(client, spec))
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

/** Metres over the ground between the jet and where a pilot of this leg starts. */
function fromLegStart(game: Game, scenario: ScenarioDescriptor, leg: number, slot: number): number {
  const [n, e] = legStart(scenario, leg, slot, 230).positionNED
  const [north, east] = game.player.state.positionNED
  return Math.hypot(north - n, east - e)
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

  // Shot down now, he comes back to this leg, in the air and cleaned up.
  Object.assign(b.session, { clearPilotOut() {} })
  b.session['completeRespawn']()
  expect(fromLegStart(b, IRON_HAND, 2, 1)).toBeLessThan(1)
  expect(b.player.state).toMatchObject({ onGround: false, gearDown: false })

  const late = await takeOff(await joinClient(server.port, 'Late'))
  expect(fromLegStart(late, IRON_HAND, 2, 2)).toBeLessThan(1)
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

it('the bandits come at the team, not at an owner who is rearming at base', async () => {
  const { flying } = await flight(SEA_LANE, 2)
  const [a, b] = flying as [Game, Game]
  Object.assign(a.player.state, { positionNED: [-1000, 0, -20], velocityNED: [0, 0, 0], onGround: true })
  reachWaypoint(b)
  const [north, east] = b.player.state.positionNED
  await flyUntil(flying, () => a.ai().length > 0, 'no bandits')
  for (const { state: { positionNED, velocityNED } } of a.ai()) {
    expect(positionNED[0] - north).toBeCloseTo(40_000, 0)
    expect(Math.abs(positionNED[1] - east)).toBeLessThan(5000)
    expect(-positionNED[2]).toBeGreaterThanOrEqual(5000)
    expect(velocityNED[0]).toBeLessThan(0)
  }
}, 40_000)

it('Strike Package\'s bandit is where it is solo, whichever way its new owner faces', async () => {
  const { flying } = await flight(STRIKE_PACKAGE, 1)
  const [a] = flying as [Game]
  await flyUntil(flying, () => a.ai().length > 0, 'no bandit')
  const spawn = vi.spyOn(a.manager, 'spawnEnemy')
  Object.assign(a.player.state, { positionNED: [-1000, 5000, -20], velocityNED: [-200, 0, 0] })
  const { mission, startedAtMs } = a.client.getMatchState()
  a.session['spawnLegBandits'](mission!, startedAtMs + 1)
  const [n, e, d] = spawn.mock.calls[0]![3]
  expect([n, e, d]).toEqual([40_000, 0, -4000])
})

it.each([DEEP_STRIKE, BASE_DEFENSE])('$name: bandits with a fixed place come in high, with their owner on the runway', async scenario => {
  const { flying } = await flight(scenario, 1)
  const [a] = flying as [Game]
  expect(a.player.state.onGround).toBe(true)
  const spawn = vi.spyOn(a.manager, 'spawnEnemy')
  const { mission, startedAtMs } = a.client.getMatchState()
  const legs = scenario.phases!.map((phase, leg) => ({ leg, enemies: phase.enemies ?? [] })).filter(l => l.enemies.length > 0)
  for (const { leg, enemies } of legs) {
    const spawned = (match: number) => {
      spawn.mockClear()
      a.session['spawnLegBandits']({ ...mission!, leg, bandits: enemies.length, airKills: 0 }, match)
      return spawn.mock.calls.map(call => ({ positionNED: call[3], velocityNED: call[4] }))
    }
    a.player.state.positionNED = [-1000, 0, -20]
    const bandits = spawned(startedAtMs + 1)
    expect(bandits).toHaveLength(enemies.length)
    bandits.forEach(({ positionNED: [n, e, d], velocityNED }, i) => {
      const { forward, right, up = 0 } = enemies[i]!.offsetM
      expect([n, e]).toEqual([forward, right])
      expect(-d).toBeGreaterThanOrEqual(3000 - up)
      expect(velocityNED[0]).toBeLessThan(0)
      expect(velocityNED[1]).toBeCloseTo(0)
    })
    a.player.state.positionNED = [30_000, 8000, -9000]
    expect(spawned(startedAtMs + 2)).toEqual(bandits)
  }
})

it.each([
  DOGFIGHT, ...['ground_war', 'head_on_bvr', 'cap_wingman'].map(getMultiplayerScenario),
])('$name: a slow jet starts and comes back at its own speed', async scenario => {
  const { flying } = await flight(scenario, 1, A10C)
  const [a] = flying as [Game]
  const speed = () => Math.hypot(...a.player.state.velocityNED)
  expect(speed(), 'first start').toBeCloseTo(170)
  Object.assign(a.session, { clearPilotOut() {} })
  a.session['completeRespawn']()
  expect(speed(), 'respawn').toBeCloseTo(170)
})

it('a slow jet starts a mission at its own speed', async () => {
  const { flying } = await flight(SEA_LANE, 1, A10C)
  const [vn, ve] = flying[0]!.player.state.velocityNED
  expect(vn).toBeCloseTo(170)
  expect(ve).toBeCloseTo(0)
})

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

it('a runway mission starts everyone on the ground at a place of their own', async () => {
  const { server, flying } = await flight(DEEP_STRIKE, 2)
  const [a, b] = flying as [Game, Game]
  for (const { player: { state } } of flying) expect(state).toMatchObject({ onGround: true, gearDown: true, velocityNED: [0, 0, 0] })
  const apart = Math.hypot(...[0, 1].map(i => a.player.state.positionNED[i]! - b.player.state.positionNED[i]!))
  expect(apart).toBeGreaterThan(40)

  // Lost on the takeoff leg: back on the runway, clear of the jet that now stands on his place.
  const place = [...b.player.state.positionNED]
  a.player.state.positionNED = [...b.player.state.positionNED]
  await flyUntil(flying, () => b.client.getRemoteSnapshots()[0]!.state!.positionNED[0] === place[0], 'a did not move')
  Object.assign(b.session, { clearPilotOut() {} })
  b.session['completeRespawn']()
  expect(b.player.state.onGround).toBe(true)
  expect(Math.hypot(b.player.state.positionNED[0] - place[0]!, b.player.state.positionNED[1] - place[1]!)).toBeGreaterThan(40)

  // Too late for the takeoff: he starts in the air.
  a.client.sendObjectiveMet(0, 'lr_takeoff')
  await flyUntil(flying, () => legOf(a) === 'ingress', 'the takeoff did not count')
  const late = await takeOff(await joinClient(server.port, 'Late'))
  expect(late.player.state).toMatchObject({ onGround: false, gearDown: false, flaps: 0 })
  expect(-late.player.state.positionNED[2]).toBeGreaterThanOrEqual(3000)
}, 40_000)

it('ends for everyone at once, and each logbook has the same result', async () => {
  vi.mocked(MatchEndScreen).mockClear()
  const { flying } = await flight(VALLEY_SHIELD, 2)
  const [a, b] = flying as [Game, Game]
  reachWaypoint(a)
  await flyUntil(flying, () => legOf(a) === 'attack', 'the IP did not count')
  const vehicles = units(a).slice(0, 5)
  b.client.sendCombatBatch({ ground: vehicles.map(targetId => ({ targetId, kind: 'CLUSTER', raw: 8000, rounds: 1 })) })
  await flyUntil(flying, () => legOf(b) === 'egress', 'the vehicles did not count')
  reachWaypoint(b)
  await flyUntil(flying, () => vi.mocked(MatchEndScreen).mock.calls.length === 2, 'the mission did not end for both')

  // Either pilot may hear of the end first.
  for (const [options, actions] of vi.mocked(MatchEndScreen).mock.calls) {
    expect(options).toMatchObject({
      match: { outcome: 'success' }, groundScoring: true,
      objectives: VALLEY_SHIELD.objectives.map(o => `[x] ${o.description}`),
    })
    actions.onLeave()
  }
  for (const { onComplete } of flying) {
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      outcome: 'success', fromMatchEnd: true, objectivesCompleted: 3, objectivesTotal: 3,
    }))
  }
}, 40_000)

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

it('counts every bandit, whenever in the send clock it is lost', async () => {
  const { flying } = await flight(SEA_LANE, 3)
  const [a] = flying as [Game, Game, Game]
  reachWaypoint(a)
  await flyUntil(flying, () => flying[1]!.mirrored().length === 3, 'no bandits')
  // The world removes a dead bandit in the step after its death, whether or not a frame was due.
  for (const [lost, clock] of [0, 1 / 60, 2 / 60].entries()) {
    a.session['aiSendAccumSec'] = clock
    a.ai()[0]!.damage.structuralFailure = true
    a.tick()
    a.manager.update(1 / 60, a.player)
    expect(a.ai()).toHaveLength(2 - lost)
  }
  await waitFor(() => a.client.getMatchState().mission!.airKills === 3, 'a lost bandit did not count')
}, 40_000)

it('a pilot still on the last result goes to the lobby when the mission starts again', async () => {
  vi.mocked(MatchEndScreen).mockClear()
  const { clients, flying } = await flight(STRIKE_PACKAGE, 2)
  const [a, b] = flying as [Game, Game]
  await flyUntil(flying, () => a.ai().length > 0, 'no bandit')
  expect(b.session['leaveOtherMission']()).toBe(false)
  b.client.sendCombatBatch({ ground: units(b).map(targetId => ({ targetId, kind: 'BOMB', raw: 8000, rounds: 1 })) })
  a.ai()[0]!.damage.structuralFailure = true
  await flyUntil(flying, () => vi.mocked(MatchEndScreen).mock.calls.length === 2, 'the mission did not end')
  expect(b.session['leaveOtherMission']()).toBe(false)

  const before = b.client.getMatchState().startedAtMs
  vi.mocked(MatchEndScreen).mock.calls[0]![1].onRematch()
  a.client.returnToLobby()
  clients[0]!.startMatch()
  await waitFor(() => {
    const { phase, startedAtMs } = b.client.getMatchState()
    return phase === 'LIVE' && startedAtMs !== before
  }, 'no rematch')
  expect(b.session['leaveOtherMission']()).toBe(true)
  expect(b.onComplete).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'success', fromMatchEnd: true }))
}, 40_000)

/** Two pilots, one of them back in the lobby when the other ends the mission. */
async function endedWithoutHim() {
  vi.mocked(MatchEndScreen).mockClear()
  const { clients, flying } = await flight(STRIKE_PACKAGE, 2)
  const [a, b] = flying as [Game, Game]
  await flyUntil(flying, () => a.ai().length > 0, 'no bandit')
  b.leaveCockpit()
  a.client.sendCombatBatch({ ground: units(a).map(targetId => ({ targetId, kind: 'BOMB', raw: 8000, rounds: 1 })) })
  a.ai()[0]!.damage.structuralFailure = true
  await flyUntil([a], () => clients.every(c => c.getMatchState().phase === 'ENDED'), 'the mission did not end')
  a.tick()
  expect(MatchEndScreen).toHaveBeenCalledTimes(1)
  return { host: clients[0]!, him: clients[1]! }
}

it('the end of a match missed in the lobby does not end the next flight', async () => {
  const { host, him } = await endedWithoutHim()
  host.requestRematch()
  await waitFor(() => him.getMatchState().phase === 'LOBBY', 'the room did not go back')
  host.startMatch()
  await waitFor(() => him.getMatchState().phase === 'LIVE', 'no new match')
  const next = await takeOff(him)
  next.tick()
  expect(MatchEndScreen).toHaveBeenCalledTimes(1)
  expect(next.player.weaponsSafe).toBe(false)
}, 40_000)

it('a flight that starts as the match ends still shows the result', async () => {
  const { him } = await endedWithoutHim()
  const late = await takeOff(him)
  late.tick()
  expect(MatchEndScreen).toHaveBeenCalledTimes(2)
}, 40_000)

it('a jet already parked at base does not start the wait for the last landings', async () => {
  const { flying } = await flight(BARRIER_CAP, 2)
  const [a, b] = flying as [Game, Game]
  const last = BARRIER_CAP.phases!.length - 1
  const land = BARRIER_CAP.phases![last]!.objectives.find(o => o.type === 'land')!
  const mission = { ...a.client.getMatchState().mission!, leg: last }
  a.tracker().setShared(last, [])
  const report = vi.spyOn(a.client, 'sendObjectiveMet').mockImplementation(() => {})
  const reported = () => {
    a.session['reportObjectives'](mission, 1)
    return report.mock.calls.some(call => call[1] === land.id)
  }
  // Rearming on the runway when the last leg began.
  Object.assign(a.session, { hasBeenAirborne: true, landedSafely: true, flownThisLeg: false })
  expect(b.player.state.onGround).toBe(false)
  expect(reported()).toBe(false)
  // Somebody else is down: now this pilot is only waited for.
  mission.landed = ['peer_2']
  expect(reported()).toBe(true)

  // A landing flown on this leg counts at once.
  report.mockClear()
  a.session['objectivesReported'].clear()
  mission.landed = []
  a.session['flownThisLeg'] = true
  expect(reported()).toBe(true)

  // Nobody is in the air: there is nobody to wait for.
  report.mockClear()
  a.session['objectivesReported'].clear()
  a.session['flownThisLeg'] = false
  vi.spyOn(a.client, 'getRemoteSnapshots').mockReturnValue([])
  expect(reported()).toBe(true)
}, 40_000)
