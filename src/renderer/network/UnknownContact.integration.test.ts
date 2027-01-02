/** Scramble: Unknown Contact with several pilots: real clients, a real server and the real session sync. */
import { afterEach, expect, it, vi } from 'vitest'
import { coopGame } from '../../test/coopGame'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import { F16C } from '../data/aircraft/f16c'
import { FlightSession } from '../FlightSession'
import { UNKNOWN_CONTACT } from '../mission/scenarios'
import type { Checklist } from '../mission/Checklist'
import type { MultiplayerClient } from './MultiplayerClient'

// The breathers between the legs are real seconds, and not what is tested here.
vi.mock('../../shared/combat/coopMissions', async load => {
  const real = await load<typeof import('../../shared/combat/coopMissions')>()
  return {
    ...real,
    COOP_MISSIONS: { ...real.COOP_MISSIONS, unknown_contact: real.COOP_MISSIONS['unknown_contact']!.map(l => ({ ...l, delaySec: 0.3 })) },
  }
})

const panels: { checklist: Checklist; dispose: ReturnType<typeof vi.fn> }[] = []
vi.mock('../ui/PreflightChecklist', () => ({
  PreflightChecklist: vi.fn(class {
    dispose = vi.fn()
    constructor(readonly checklist: Checklist) { panels.push(this) }
  }),
}))

const { startServer, joinClient } = multiplayerClients()
type Game = Awaited<ReturnType<typeof coopGame>>
const games: Game[] = []
afterEach(() => {
  for (const game of games.splice(0)) game.dispose()
  panels.length = 0
})

const flyUntil = (flying: Game[], predicate: () => boolean, message: string) => waitFor(() => {
  for (const game of flying) {
    game.tick()
    // Mirrored jets move as they are drawn.
    for (const jet of game.manager.getRemotePlayers()) jet.updateMesh(1 / 60)
    game.mission()
  }
  return predicate()
}, message, 15_000)

async function enter(client: MultiplayerClient): Promise<Game> {
  const game = await coopGame(client, F16C)
  games.push(game)
  return game
}

async function flight(count: number) {
  const server = await startServer()
  const clients: MultiplayerClient[] = []
  for (let i = 0; i < count; i++) clients.push(await joinClient(server.port, `Pilot${i}`))
  const host = clients[0]!
  host.setMatchConfig({ ...host.getMatchConfig(), scenarioId: UNKNOWN_CONTACT.id, timeLimitSec: 0 })
  await waitFor(() => clients.every(c => c.getMatchConfig().scenarioId === UNKNOWN_CONTACT.id), 'the mission was not picked')
  host.startMatch()
  await waitFor(() => clients.every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
  const flying: Game[] = []
  for (const client of clients) {
    flying.push(await enter(client))
    await flyUntil(flying, () => client.getRemoteSnapshots().length === count - 1 && host.isSimulator(), 'not flying')
  }
  await flyUntil(flying, () => clients.every(c => c.getRemoteSnapshots().every(p => p.state)), 'not everyone is flying')
  return { server, flying }
}

const legOf = (game: Game) => game.tracker().currentPhase?.id
const unknown = (game: Game) => game.session['unknownAircraft']()
const allOn = (flying: Game[], leg: string) => flyUntil(flying, () => flying.every(g => legOf(g) === leg), `not everyone is on ${leg}`)
const apart = (a: readonly number[], b: readonly number[]) => Math.hypot(...[0, 1, 2].map(i => a[i]! - b[i]!))

async function airborne(flying: Game[], by: Game) {
  by.client.sendObjectiveMet(0, 'uc_takeoff')
  await allOn(flying, 'intercept')
  await flyUntil(flying, () => flying.every(unknown), 'the unknown did not reach everyone')
}

/** Fly alongside, and stay there. */
function alongside(game: Game, metres = 200) {
  const [n, e, d] = unknown(game)!.state.positionNED
  game.player.state.positionNED = [n, e, d - metres]
}

/** The three attempts at contact, each by another pilot. */
async function contact(flying: Game[], [a, b]: [Game, Game]) {
  alongside(b, 4000)
  await allOn(flying, 'hail')
  alongside(a)
  const began = Date.now()
  await flyUntil(flying, () => {
    for (let i = 0; i < 20; i++) a.mission()
    return flying.every(g => legOf(g) === 'signal')
  }, 'the call was not made')
  expect(Date.now() - began).toBeGreaterThan(300)
  alongside(b)
  for (const roll of [30, -30, 30]) {
    b.player.state.rollDeg = roll
    b.mission()
  }
  await allOn(flying, 'warning')
  alongside(a)
  a.mission()
  a.player.cmds.flareCount -= 2
  a.mission()
}

it('two pilots fly it from a cold start to the shot', async () => {
  const { server, flying } = await flight(2)
  const [a, b] = flying as [Game, Game]
  for (const { player: { state } } of flying) expect(state).toMatchObject({ onGround: true, velocityNED: [0, 0, 0] })
  expect(apart(a.player.state.positionNED, b.player.state.positionNED)).toBeGreaterThan(40)
  expect(flying.map(unknown)).toEqual([null, null])
  expect(flying.every(g => g.player.weaponsSafe)).toBe(true)

  await airborne(flying, b)
  expect([a.ai().length, b.ai().length]).toEqual([1, 0])
  expect(a.ai()[0]!.behavior).toBe('UNKNOWN_LOITER')
  // At the base, before it is first drawn, it is not in sight of the jets there.
  expect(a.client.getMatchState().mission?.done).toEqual(['uc_takeoff'])

  // Lost in a collision before anyone may fire, another takes its place and nothing counts.
  a.ai()[0]!.damage.structuralFailure = true
  a.manager.update(1 / 60, a.player)
  expect(a.ai()).toHaveLength(0)
  await flyUntil(flying, () => a.ai().length === 1 && b.mirrored().length === 1, 'nothing took its place')
  expect(legOf(a)).toBe('intercept')

  await contact(flying, [a, b])
  await flyUntil(flying, () => a.ai()[0]!.behavior === 'UNKNOWN_RUN', 'it does not run')
  await allOn(flying, 'engage')
  await flyUntil(flying, () => flying.every(g => !g.player.weaponsSafe), 'not everyone may fire')
  expect(a.client.getMatchState().mission?.bandits).toBe(1)

  // A late joiner is in the air near it, free to fire.
  const late = await enter(await joinClient(server.port, 'Late'))
  const all = [...flying, late]
  await flyUntil(all, () => unknown(late) !== null, 'the late joiner does not see it')
  expect(late.player.state.onGround).toBe(false)
  expect(late.player.weaponsSafe).toBe(false)

  a.ai()[0]!.damage.structuralFailure = true
  const spawn = vi.spyOn(a.manager, 'spawnEnemy')
  await flyUntil(all, () => {
    a.manager.update(1 / 60, a.player)
    return all.every(g => legOf(g) === 'recover')
  }, 'the kill did not count')
  expect(spawn).not.toHaveBeenCalled()
  expect(a.ai()).toHaveLength(0)
}, 40_000)

it('a new owner flies the same unknown on from where it was', async () => {
  const { flying } = await flight(2)
  const [a, b] = flying as [Game, Game]
  await airborne(flying, a)
  await contact(flying, [a, b])
  await allOn(flying, 'engage')
  Object.assign(a.ai()[0]!.state, { positionNED: [70_000, 60_000, -900] })
  await flyUntil(flying, () => apart(unknown(b)!.state.positionNED, [70_000, 60_000, -900]) < 2000, 'b did not see it move')
  a.leaveCockpit()
  a.client.returnToLobby()
  await flyUntil([b], () => b.ai().length === 1, 'nobody took over')
  expect(b.ai()[0]!.behavior).toBe('UNKNOWN_RUN')
  expect(apart(b.ai()[0]!.state.positionNED, [70_000, 60_000, -900])).toBeLessThan(3000)
  // The server takes word of its loss only once it has heard of it.
  const before = Date.now()
  await flyUntil([b], () => Date.now() - before > 400, 'no time passed')
  expect(b.ai()).toHaveLength(1)
  b.ai()[0]!.damage.structuralFailure = true
  await flyUntil([b], () => {
    b.manager.update(1 / 60, b.player)
    return legOf(b) === 'recover'
  }, 'the kill did not count')
}, 40_000)

it('everyone starts cold, and again when lost before takeoff, but not in the air', async () => {
  const { flying } = await flight(2)
  const [, b] = flying as [Game, Game]
  const { session, player } = b
  // The harness leaves the checklist out.
  Object.assign(session, {
    clearPilotOut() {}, openChecklist: FlightSession.prototype['openChecklist'], inputManager: { setThrottle: vi.fn() },
  })
  session['openChecklist']()
  expect(player.enginesStarted).toBe(false)
  panels.at(-1)!.checklist.skip()
  expect(player.enginesStarted).toBe(true)

  session['completeRespawn']()
  expect(player.state.onGround).toBe(true)
  expect(player.enginesStarted).toBe(false)
  expect(panels[0]!.dispose).toHaveBeenCalled()

  await airborne(flying, b)
  session['completeRespawn']()
  expect(player.state.onGround).toBe(false)
  expect(player.enginesStarted).toBe(true)
  expect(panels).toHaveLength(2)
  const toUnknown = apart(player.state.positionNED, unknown(b)!.state.positionNED)
  expect(toUnknown).toBeGreaterThan(8000)
  expect(toUnknown).toBeLessThan(13_000)
}, 40_000)
