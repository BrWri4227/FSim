/** The battlefield changes hands: real clients, a real server and the real session sync. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { coopCasGames, type CoopPilot } from '../../test/coopCas'
import { coopGame } from '../../test/coopGame'
import { defenceGames, type Game as Defender } from '../../test/defenceGame'
import { droppableLink } from '../../test/droppableLink'
import { groundGame } from '../../test/groundGame'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { briefLines } from '../mission/cas/Brief'
import type { CasTask } from '../mission/cas/CasCatalog'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { spawnEnemies } from '../mission/ScenarioSpawner'
import { CAP_WITH_WINGMAN, HEAD_ON_BVR, TIMBER_EDGE } from '../mission/scenarios'
import type { Vec3 } from '../types/common'
import { MatchEndScreen } from '../ui/MatchEndScreen'
import type { NetworkAircraft } from '../entities/NetworkAircraft'
import { CombatBatcher } from './CombatBatcher'
import type { MultiplayerClient } from './MultiplayerClient'
import type { GroundHit } from './MultiplayerTypes'

vi.mock('../ui/MatchEndScreen', () => ({
  MatchEndScreen: vi.fn(class {
    dispose = vi.fn()
  }),
}))

vi.mock('../scene/ExplosionEffect', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/ExplosionEffect')>(),
  stepExplosionPool: vi.fn(),
}))
vi.mock('../scene/AircraftExplosion', async importOriginal => ({
  ...await importOriginal<typeof import('../scene/AircraftExplosion')>(),
  stepAircraftExplosions: vi.fn(),
}))
vi.mock('../ui/BriefKneeboard', () => ({
  BriefKneeboard: class {
    update = vi.fn()
    toggle = vi.fn()
    setSuppressed = vi.fn()
    dispose = vi.fn()
  },
}))

const { startServer, joinClient } = multiplayerClients()
const defences = defenceGames()
const UNITS = groundPlacements(GROUND_WAR)
const NOTICE = 'Host left. Battlefield handed over.'
const BLUE_LINE: Vec3 = [-15000, 0, -5000]
const RED_LINE: Vec3 = [15000, 0, -5000]

type Game = ReturnType<typeof groundGame>

const games: Array<{ dispose(): void }> = []
const links: Array<Awaited<ReturnType<typeof droppableLink>>> = []

afterEach(() => {
  for (const game of games.splice(0)) game.dispose()
  for (const link of links.splice(0)) link.close()
})

function unitId(side: 'BLUE' | 'RED', unitType: string): string {
  return UNITS.find(unit => unit.team === side && unit.unitType === unitType)!.id
}

const bombHit = (targetId: string): GroundHit => ({ targetId, kind: 'BOMB', raw: 150, rounds: 1 })

const tickUntil = (flying: Array<{ tick(): void }>, predicate: () => boolean, message: string) => waitFor(() => {
  for (const game of flying) game.tick()
  return predicate()
}, message)

const aircraftIds = (game: Game) => game.manager.getAllAircraft().map(a => a.entityId)

/**
 * Three pilots in a live Ground War on a server of its own. The first runs the
 * battlefield, has destroyed two units and has two bandits in the air.
 */
async function battle() {
  const link = await droppableLink()
  links.push(link)
  const server = await startServer()
  const a = await joinClient(link.to(server.port), 'Alpha', 'f16c', 'BLUE')
  const b = await joinClient(server.port, 'Bravo', 'f16c', 'RED')
  const c = await joinClient(server.port, 'Charlie', 'f16c', 'BLUE')
  const pilots = [a, b, c]
  a.setMatchConfig({ ...a.getMatchConfig(), mode: 'TDM', scenarioId: GROUND_WAR.id, scoreLimit: 500 })
  await waitFor(() => pilots.every(p => p.getMatchConfig().scoreLimit === 500), 'the rules did not reach everyone')
  a.startMatch()
  await waitFor(() => pilots.every(p => p.getMatchState().phase === 'LIVE'), 'Ground War did not start')
  const flying = pilots.map(client => groundGame(client))
  games.push(...flying)

  pushState(a, BLUE_LINE)
  await waitFor(() => a.isSimulator(), 'the first pilot to fly did not get the battlefield')
  pushState(b, RED_LINE)
  pushState(c, BLUE_LINE)
  await waitFor(() => b.getRemoteSnapshots().every(p => p.state), 'not everyone is flying')

  const lost = [unitId('RED', 'ural'), unitId('RED', 't90')].sort()
  flying[0]!.tick()
  a.sendCombatBatch({ ground: lost.map(bombHit) })
  await tickUntil(flying, () => flying.every(g => g.wrecks().length === 2), 'the two units were not lost')

  spawnEnemies(HEAD_ON_BVR, flying[0]!.manager, [0, 0, -5000], [250, 0, 0])
  const bandits = flying[0]!.manager.getSimulatedAI().map(ai => ai.entityId)
  expect(bandits.length).toBeGreaterThan(0)
  await tickUntil(flying, () => flying.every(g => bandits.every(id => aircraftIds(g).includes(id))),
    'the bandits did not reach everyone')
  return { link, server, a, b, c, flying, lost, bandits }
}

/** What a handover must leave as it was, as one remaining pilot sees it. */
function standing(client: MultiplayerClient, pilots: MultiplayerClient[]) {
  const { phase, startedAtMs, teamScores } = client.getMatchState()
  return { phase, startedAtMs, teamScores, scores: pilots.map(p => client.getScore(p.getLocalPlayerId()!)) }
}

it('another pilot takes over when the owner\'s connection drops', async () => {
  const { link, b, c, flying: [, bravo, charlie], lost, bandits } = await battle()
  const epoch = b.getSimEpoch()
  const before = [standing(b, [b, c]), standing(c, [b, c])]
  const manifest = vi.spyOn(b, 'sendGroundManifest')

  link.drop()
  await tickUntil([bravo!, charlie!], () => b.isSimulator() && b.getNotice() === NOTICE && c.getNotice() === NOTICE,
    'the battlefield was not handed over')

  expect(c.isSimulator()).toBe(false)
  expect(b.getSimEpoch()).toBeGreaterThan(epoch)
  expect(c.getSimEpoch()).toBe(b.getSimEpoch())
  for (const game of [bravo!, charlie!]) {
    game.tick()
    expect(game.wrecks().sort()).toEqual(lost)
    expect(aircraftIds(game).filter(id => bandits.includes(id))).toEqual([])
  }
  expect([standing(b, [b, c]), standing(c, [b, c])]).toEqual(before)
  expect(manifest).toHaveBeenCalledOnce()
})

it('a returning owner does not take the battlefield back', async () => {
  const { link, server, a, b } = await battle()
  const aId = a.getLocalPlayerId()!
  link.drop()
  await waitFor(() => !a.isConnected() && b.isSimulator(), 'the battlefield was not handed over')
  const epoch = b.getSimEpoch()

  const back = await joinClient(link.to(server.port), 'Alpha', 'f16c', 'BLUE')
  expect(back.getLocalPlayerId()).toBe(aId)
  expect(back.getScore(aId).groundKills).toBe(2)
  expect(back.getSimEpoch()).toBe(epoch)
  pushState(back, BLUE_LINE)
  back.updateProfile({ ready: true })
  await waitFor(() => b.getRemoteSnapshots().some(p => p.playerId === aId && p.profile.ready),
    'the returning pilot was not heard')

  expect(b.isSimulator()).toBe(true)
  expect(back.isSimulator()).toBe(false)
  expect([b.getSimEpoch(), back.getSimEpoch()]).toEqual([epoch, epoch])
})

it('a pilot who flies again from the lobby does not take the battlefield back', async () => {
  const { a, b, c } = await battle()
  a.returnToLobby()
  await waitFor(() => b.isSimulator() && a.getNotice() === NOTICE && c.getNotice() === NOTICE,
    'the battlefield was not handed over')
  expect(a.isSimulator()).toBe(false)
  const epoch = b.getSimEpoch()

  pushState(a, BLUE_LINE)
  a.updateProfile({ ready: true })
  await waitFor(() => b.getRemoteSnapshots().some(p => p.profile.ready && p.state), 'the pilot did not fly again')

  expect(b.isSimulator()).toBe(true)
  expect(a.isSimulator()).toBe(false)
  expect([a.getSimEpoch(), b.getSimEpoch()]).toEqual([epoch, epoch])
})

it('with nobody flying the battlefield waits unchanged', async () => {
  const { server, a, b, c, lost } = await battle()
  b.returnToLobby()
  c.returnToLobby()
  await waitFor(() => a.getRemoteSnapshots().every(p => !p.state), 'the others did not leave the air')
  const epoch = a.getSimEpoch()
  a.returnToLobby()
  await waitFor(() => [a, b, c].every(p => p.getSimEpoch() > epoch), 'the battlefield was not released')
  expect([a, b, c].map(p => p.isSimulator())).toEqual([false, false, false])
  expect([a, b, c].map(p => p.getNotice())).toEqual(['', '', ''])

  const late = await joinClient(server.port, 'Late', 'f16c', 'RED')
  expect(late.isSimulator()).toBe(false)
  expect(late.getGroundSnapshot().filter(([, , destroyed]) => destroyed).map(([id]) => id).sort()).toEqual(lost)

  pushState(b, RED_LINE)
  await waitFor(() => b.isSimulator(), 'the next pilot to fly did not get the battlefield')
  b.updateProfile({ ready: true })
  await waitFor(() => c.getRemoteSnapshots().some(p => p.profile.ready), 'the pilot was not heard')
  expect([a, b, c, late].map(p => p.getNotice())).toEqual(['', '', '', ''])
  const next = groundGame(b)
  games.push(next)
  next.tick()
  expect(next.wrecks().sort()).toEqual(lost)
})

it('a takeover does not repeat the opening AI', async () => {
  const server = await startServer()
  const a = await joinClient(server.port, 'Alpha')
  const b = await joinClient(server.port, 'Bravo')
  a.setMatchConfig({ ...a.getMatchConfig(), mode: 'TDM', scenarioId: CAP_WITH_WINGMAN.id })
  await waitFor(() => b.getMatchConfig().scenarioId === CAP_WITH_WINGMAN.id, 'the mission did not reach the guest')
  a.startMatch()
  await waitFor(() => b.getMatchState().phase === 'LIVE', 'the mission did not start')
  const [alpha, bravo] = [await coopGame(a), await coopGame(b)]
  try {
    alpha.tick()
    await waitFor(() => a.isSimulator(), 'the first pilot to fly did not get the battlefield')
    await waitFor(() => {
      alpha.tick()
      bravo.tick()
      return bravo.mirrored().length === 3
    }, 'the opening AI did not reach the second pilot')

    a.returnToLobby()
    await waitFor(() => b.isSimulator(), 'the battlefield was not handed over')
    for (let tick = 0; tick < 10; tick++) bravo.tick()

    expect(bravo.ai()).toEqual([])
    expect(bravo.mirrored()).toEqual([])
    expect(bravo.manager.getAllAircraft().filter(x => x !== bravo.player)).toEqual([])
  } finally {
    alpha.dispose()
    bravo.dispose()
  }
})

/**
 * A live co-op mission with everyone in the air. The first pilot is the host and
 * runs the battlefield, and the others show his opening AI.
 */
async function coopMission(...callsigns: string[]) {
  const server = await startServer()
  const pilots: MultiplayerClient[] = []
  for (const callsign of callsigns) pilots.push(await joinClient(server.port, callsign))
  const host = pilots[0]!
  host.setMatchConfig({ ...host.getMatchConfig(), mode: 'TDM', scenarioId: CAP_WITH_WINGMAN.id })
  await waitFor(() => pilots.every(p => p.getMatchConfig().scenarioId === CAP_WITH_WINGMAN.id), 'the mission did not reach everyone')
  host.startMatch()
  await waitFor(() => pilots.every(p => p.getMatchState().phase === 'LIVE'), 'the mission did not start')
  const flights: Array<Awaited<ReturnType<typeof coopGame>>> = []
  for (const pilot of pilots) flights.push(await coopGame(pilot))
  games.push(...flights)
  flights[0]!.tick()
  await waitFor(() => host.isSimulator(), 'the first pilot to fly did not get the battlefield')
  await tickUntil(flights, () => flights.slice(1).every(f => f.mirrored().length === 3), 'the opening AI did not reach everyone')
  return { server, pilots, flights }
}

const idsOf = (aircraft: Array<{ entityId: string }>) => aircraft.map(a => a.entityId).sort()

it('the host keeps the lobby controls after handing over the battlefield', async () => {
  const server = await startServer()
  const a = await joinClient(server.port, 'Alpha', 'f16c', 'BLUE')
  const b = await joinClient(server.port, 'Bravo', 'f16c', 'RED')
  const rules = { ...a.getMatchConfig(), mode: 'TDM' as const, scenarioId: GROUND_WAR.id, scoreLimit: 1 }
  a.setMatchConfig(rules)
  await waitFor(() => b.getMatchConfig().scoreLimit === 1, 'the rules did not reach the second pilot')
  a.startMatch()
  await waitFor(() => b.getMatchState().phase === 'LIVE', 'Ground War did not start')
  const bravo = groundGame(b)
  games.push(bravo)
  pushState(a, BLUE_LINE)
  await waitFor(() => a.isSimulator(), 'the host did not get the battlefield')
  pushState(b, RED_LINE)
  await waitFor(() => a.getRemoteSnapshots().every(p => p.state), 'the second pilot is not flying')

  a.returnToLobby()
  await waitFor(() => b.isSimulator() && b.getNotice() === NOTICE, 'the battlefield was not handed over')
  expect([a.isHost(), b.isHost()]).toEqual([true, false])
  expect([a.getMatchState().phase, b.getMatchState().phase]).toEqual(['LIVE', 'LIVE'])

  b.sendDeath(a.getLocalPlayerId())
  await tickUntil([bravo], () => vi.mocked(MatchEndScreen).mock.calls.length > 0, 'the match did not end')
  expect(vi.mocked(MatchEndScreen).mock.calls[0]![0]).toMatchObject({ isHost: false })

  a.setMatchConfig({ ...rules, scoreLimit: 5 })
  await waitFor(() => b.getMatchConfig().scoreLimit === 5, 'the host could not change the rules')
  a.startMatch()
  await waitFor(() => b.getMatchState().phase === 'LIVE', 'the host could not start the next match')
})

it('leaving the cockpit for the lobby hands the battlefield over at once', async () => {
  const { pilots: [a, b], flights: [alpha] } = await coopMission('Alpha', 'Bravo')
  alpha!.leaveCockpit()
  await waitFor(() => b!.isSimulator() && b!.getNotice() === NOTICE, 'the battlefield waited for the lobby screen')
  expect(a!.isHost()).toBe(true)
})

it('a host who relaunches joins the battlefield another pilot runs', async () => {
  const { pilots: [a, b], flights: [alpha, bravo] } = await coopMission('Alpha', 'Bravo')
  alpha!.leaveCockpit()
  await waitFor(() => b!.isSimulator(), 'the battlefield was not handed over')
  const epoch = b!.getSimEpoch()
  bravo!.tick()
  bravo!.session['updateCoopWaves'](16)
  const wave = idsOf(bravo!.ai())
  expect(wave.length).toBeGreaterThan(0)

  const again = await coopGame(a!)
  games.push(again)
  await tickUntil([bravo!, again], () => again.mirrored().join() === wave.join(), 'the host did not receive the AI')

  expect(again.ai()).toEqual([])
  expect([a!.isSimulator(), b!.isSimulator()]).toEqual([false, true])
  expect([a!.getSimEpoch(), b!.getSimEpoch()]).toEqual([epoch, epoch])
})

type Flight = Awaited<ReturnType<typeof coopGame>>

/** Missiles this game shows on the AI it has on another pilot's word. */
const shownMissiles = (game: Flight) => game.manager.getAllAircraft()
  .filter(a => game.mirrored().includes(a.entityId))
  .flatMap(a => (a as NetworkAircraft).getNetMissiles())

it('the new owner brings a fresh AI wave for everyone', async () => {
  const { pilots: [a, b], flights: [, bravo, charlie] } = await coopMission('Alpha', 'Bravo', 'Charlie')
  // Left over from an earlier turn at the role: a takeover starts the wait afresh.
  bravo!.session['coopWaveTimerSec'] = 1
  a!.returnToLobby()
  await waitFor(() => b!.isSimulator(), 'the battlefield was not handed over')
  bravo!.tick()
  expect(bravo!.ai()).toEqual([])

  bravo!.session['updateCoopWaves'](14.9)
  expect(bravo!.ai()).toEqual([])
  bravo!.session['updateCoopWaves'](0.2)
  const wave = idsOf(bravo!.ai())
  expect(wave.length).toBeGreaterThan(0)

  await tickUntil([bravo!, charlie!], () => charlie!.mirrored().join() === wave.join(), 'the wave did not reach everyone')
})

it('losing the role removes the local AI at once', async () => {
  const { pilots: [a, b], flights: [alpha, bravo, charlie] } = await coopMission('Alpha', 'Bravo', 'Charlie')
  const own = alpha!.ai()
  const bandit = own[0]!
  bandit.missiles.launch('aim120b', bandit.state, 'player', bandit.entityId)
  await tickUntil([alpha!, bravo!, charlie!], () => shownMissiles(charlie!).length === 1, 'the missile was not shown')

  a!.returnToLobby()
  await waitFor(() => !a!.isSimulator() && b!.isSimulator(), 'the battlefield was not handed over')
  alpha!.tick()

  expect(alpha!.ai()).toEqual([])
  expect(own.map(ai => ai.mesh.parent)).toEqual(own.map(() => null))
  expect(own.flatMap(ai => ai.missiles.getMissiles())).toEqual([])
  await tickUntil([bravo!, charlie!], () => charlie!.mirrored().length === 0, 'the old AI stayed up')
  expect(shownMissiles(charlie!)).toEqual([])

  bravo!.tick()
  bravo!.session['updateCoopWaves'](16)
  const wave = idsOf(bravo!.ai())
  await tickUntil([alpha!, bravo!, charlie!], () => alpha!.mirrored().join() === wave.join(), 'the old owner did not get the wave')
  // One set of bandits: nothing of his own left beside it.
  expect(idsOf(alpha!.manager.getAllAircraft()).filter(id => !id.startsWith('peer_'))).toEqual(wave)
})

it('removing AI at a handover credits nobody', async () => {
  const { pilots, flights } = await coopMission('Alpha', 'Bravo')
  const [a, b] = pilots
  const [alpha, bravo] = flights
  const destroyed: string[] = []
  for (const game of flights) game.manager.combatEvents.on('DESTROYED', e => { destroyed.push(e.targetId) })
  // A fresh hit of his own: a removal taken for a death would be credited to him.
  for (const ai of alpha!.ai()) alpha!.manager.recordHit(ai.entityId, 'player')

  a!.returnToLobby()
  await waitFor(() => b!.isSimulator(), 'the battlefield was not handed over')
  await tickUntil(flights, () => flights.every(g => g.ai().length === 0 && g.mirrored().length === 0), 'the old AI stayed up')
  for (let tick = 0; tick < 10; tick++) for (const game of flights) game.tick()

  expect(destroyed).toEqual([])
  expect([alpha!, bravo!].map(g => [g.manager.killCount, g.manager.enemiesDestroyed])).toEqual([[0, 0], [0, 0]])
  expect([alpha!, bravo!].flatMap(g => g.hud.notifyKill.mock.calls)).toEqual([])
  expect(pilots.map(p => p.getScore(a!.getLocalPlayerId()!).kills)).toEqual([0, 0])
})

type Unit = ReturnType<typeof defences.unit>

/** What a unit has left in this game. A gun nobody has run here still holds its magazine. */
const samLeft = (game: Defender, type: string) => defences.unit(game, 'RED', type).samRoundsRemaining
function gunLeft(game: Defender, type: string): number {
  const gun = defences.unit(game, 'RED', type)
  return game.manager.airDefence['sites'].get(gun.entityId)?.aaa?.roundsLeft ?? gun.spec.aaa!.magazine
}

/** Where the target is held, north of the unit and above its ground, for each type to engage him. */
const UNDER = { sa8: [-6000, 2500], sa13: [-3000, 1500], zu232: [-700, 400] } as const

/** Run `step` with every other unit taken out of this game's field for the while. */
function alone(game: Defender, site: Unit, step: () => void): void {
  const all = [...game.manager.getGroundTargets()]
  // The battlefield forgets the sites of units that are gone, magazines and all.
  const sites = game.manager.airDefence['sites']
  const kept = [...sites]
  defences.onlyUnits(game, site)
  step()
  defences.onlyUnits(game, ...all)
  for (const [id, state] of kept) if (!sites.has(id)) sites.set(id, state)
}

/**
 * The owner's battlefield runs this one unit against a jet until `done`. His
 * hits are not sent, and nothing is synced: the next frame reports the rounds.
 */
async function fire(owner: Defender, target: Defender, type: keyof typeof UNDER, done: (site: Unit) => boolean) {
  const site = defences.unit(owner, 'RED', type)
  const [northM, aglM] = UNDER[type]
  defences.place(target, site, northM, aglM)
  if (owner !== target) await defences.arrive(owner, target)
  alone(owner, site, () => { defences.engage(owner, () => done(site), 400) })
  Object.assign(owner.session, { combatBatcher: new CombatBatcher() })
  expect(done(site), `${type} did not fire enough`).toBe(true)
}

const halfSpent = (site: Unit, game: Defender) =>
  (game.manager.airDefence['sites'].get(site.entityId)?.aaa?.roundsLeft ?? Infinity) <= site.spec.aaa!.magazine / 2

/** Another BLUE pilot, in the air as far as the running machine knows. */
async function joinInFlight(port: number, host: Defender, others: Defender[]): Promise<Defender> {
  const late = await defences.game(await defences.joinClient(port, 'Late', 'f16c', 'BLUE'))
  const id = late.client.getLocalPlayerId()
  await defences.tickUntil([host, ...others, late],
    () => host.client.getRemoteSnapshots().some(p => p.playerId === id && p.state), 'the late pilot is not flying')
  return late
}

/** The named pilot gets the role, and his game takes it up on its next step. */
async function takesOver(next: Defender): Promise<void> {
  await waitFor(() => next.client.isSimulator(), 'the battlefield was not handed over')
  next.tick()
}

it('a new owner continues with the ammunition that was left', async () => {
  const { server, host, guest } = await defences.groundWar()
  await fire(host, guest, 'sa8', site => site.samRoundsRemaining === 3)
  const late = await joinInFlight(server.port, host, [guest])
  await fire(host, guest, 'zu232', site => halfSpent(site, host))
  const left = gunLeft(host, 'zu232')

  // Nothing has been synced since the last rounds: they go out as the host leaves the cockpit.
  host.leaveCockpit()
  await takesOver(guest)
  expect([samLeft(guest, 'sa8'), gunLeft(guest, 'zu232')]).toEqual([3, left])

  // The one who joined a moment ago has the same numbers as the one who watched.
  guest.leaveCockpit()
  await takesOver(late)
  expect([samLeft(late, 'sa8'), gunLeft(late, 'zu232')]).toEqual([3, left])

  // With nobody flying the field waits, and a flight launched from the lobby takes it up.
  late.leaveCockpit()
  await waitFor(() => !late.client.isSimulator(), 'the battlefield was not released')
  const again = await defences.game(host.client)
  await defences.tickUntil([again], () => host.client.isSimulator(), 'the next flight did not get the battlefield')
  again.tick()
  expect([samLeft(again, 'sa8'), gunLeft(again, 'zu232')]).toEqual([3, left])
})

it('an empty site stays empty after a handover', async () => {
  const { server, host, guest } = await defences.groundWar()
  await fire(host, guest, 'sa13', site => site.samRoundsRemaining === 0)
  await fire(host, guest, 'zu232', () => gunLeft(host, 'zu232') === 0)
  // One missile left.
  await fire(host, guest, 'sa8', site => site.samRoundsRemaining === 1)
  const late = await joinInFlight(server.port, host, [guest])

  host.leaveCockpit()
  await takesOver(guest)
  expect([samLeft(guest, 'sa13'), gunLeft(guest, 'zu232'), samLeft(guest, 'sa8')]).toEqual([0, 0, 1])

  // The empty units have a jet in reach and do nothing; the last missile goes once.
  const fired = () => guest.manager['samMissiles'].getMissiles()
  for (const type of ['sa13', 'zu232'] as const) {
    const site = defences.unit(guest, 'RED', type)
    const [northM, aglM] = UNDER[type]
    defences.place(guest, site, northM, aglM)
    alone(guest, site, () => { defences.engage(guest, () => false, 30) })
    expect([fired(), guest.manager.airDefence.getRounds()]).toEqual([[], []])
  }
  await fire(guest, guest, 'sa8', site => site.samRoundsRemaining === 0)

  guest.leaveCockpit()
  await takesOver(late)
  expect([samLeft(late, 'sa13'), gunLeft(late, 'zu232'), samLeft(late, 'sa8')]).toEqual([0, 0, 0])
})

it('a match starts with full magazines', async () => {
  const { host, guest } = await defences.groundWar()
  const full = (game: Defender) => [samLeft(game, 'sa8'), samLeft(game, 'sa13'), gunLeft(game, 'zu232')]
  const magazines = [6, 4, defences.unit(host, 'RED', 'zu232').spec.aaa!.magazine]
  expect(full(host)).toEqual(magazines)
  await fire(host, guest, 'sa8', site => site.samRoundsRemaining === 5)
  // The server hears of it before the rematch.
  for (let step = 0; step < 6; step++) host.tick()

  // The guest hears of the rematch but takes no step until the role is his.
  const old = defences.unit(host, 'RED', 'sa13')
  const first = host.client.getMatchState().startedAtMs
  host.client.requestRematch()
  host.client.startMatch()
  await defences.tickUntil([host], () => host.client.getMatchState().startedAtMs > first &&
    defences.unit(host, 'RED', 'sa13') !== old, 'the next match did not start')
  expect(full(host)).toEqual(magazines)
  await fire(host, guest, 'sa13', site => site.samRoundsRemaining === 2)

  host.leaveCockpit()
  await waitFor(() => guest.client.isSimulator(), 'the battlefield was not handed over')
  guest.tick()
  // His field is rebuilt for the new match on the very step he takes over.
  expect(full(guest)).toEqual([6, 2, magazines[2]])
})

it('a count goes out though its unit is lost and the first frame did not leave', async () => {
  const { host, guest } = await defences.groundWar()
  const site = defences.unit(host, 'RED', 'sa8')
  await fire(host, guest, 'sa8', s => s.samRoundsRemaining === 5)
  const send = vi.spyOn(host.client, 'sendGroundFire').mockReturnValue(false)
  for (let step = 0; step < 6; step++) host.tick()
  expect(send).toHaveBeenCalled()
  send.mockRestore()

  // The unit goes and nothing is left in the air: the count is all there is to say.
  site.state.destroyed = true
  host.manager.airDefence.clearInFlight()
  host.manager.update(1 / 60, host.player)
  expect(host.manager.getGroundTargets().map(u => u.entityId)).not.toContain(site.entityId)
  for (let step = 0; step < 6; step++) host.tick()
  expect(host.manager.takeGroundFire().ammo).toEqual([])
  host.client.returnToLobby()
  await waitFor(() => guest.client.isSimulator(), 'the battlefield was not handed over')
  expect(guest.client.getGroundAmmo()).toEqual([{ unitId: site.entityId, sam: 5 }])

  // A new owner who has lost the unit leaves it be.
  const copy = defences.unit(guest, 'RED', 'sa8')
  copy.state.destroyed = true
  guest.tick()
  expect(copy.samRoundsRemaining).toBe(6)
})

/** What the warning step last told this pilot is inbound. */
function inboundOf(pilot: Defender) {
  const pictured = vi.fn<(missiles: Array<{ id: string }>) => void>()
  Object.assign(pilot.session, {
    hud: { ...pilot.session['hud'], setInboundPicture: pictured },
    seenInboundMissileIds: new Set<string>(), transmit() {}, sortieStats: { onIncomingMissile() {} },
  })
  return () => pictured.mock.lastCall?.[0] ?? []
}

/** The parts of the session's fixed step that matter here, in its order; nobody's jet moves. */
function step(pilot: Defender): void {
  pilot.player.rwr.update(pilot.manager.getHostiles(), pilot.player.state)
  pilot.player.cmds.update(1 / 60)
  pilot.tick()
  pilot.manager.update(1 / 60, pilot.player)
  pilot.manager.updateMeshes()
  pilot.session['updateThreatWarnings']()
}

const copies = (pilot: Defender) =>
  [pilot.manager.remoteGroundFire.getMissiles().length, pilot.manager.remoteGroundFire.getRounds().length]

/** A missile and gun rounds of the RED host's units on their way to the BLUE guest, drawn for him and a bystander. */
async function ablaze() {
  const { server, host, guest } = await defences.groundWar()
  const third = await defences.game(await defences.joinClient(server.port, 'Wing', 'f16c', 'RED'))
  const gun = defences.unit(host, 'RED', 'zu232')
  defences.onlyUnits(host, gun, defences.unit(host, 'RED', 'sa8'))
  defences.place(guest, gun, -2000, 1000)
  defences.place(third, gun, 3000, 800)
  await defences.arrive(host, guest)
  const inbound = inboundOf(guest)
  inboundOf(host)
  inboundOf(third)
  const missiles = () => host.manager['samMissiles'].getMissiles()
  defences.engage(host, () => missiles().length > 0 && host.manager.airDefence.getRounds().length > 0)
  await waitFor(() => {
    for (const pilot of [host, guest, third]) step(pilot)
    return [guest, third].every(p => copies(p).every(n => n > 0)) && inbound().length > 0
  }, 'the fire was not drawn')
  return { host, guest, third, inbound, missiles }
}

it('all drawn ground fire vanishes at a handover', async () => {
  const { host, guest, third, inbound, missiles } = await ablaze()
  // Frames the others have not yet taken in when the role moves.
  for (let i = 0; i < 6; i++) step(host)

  host.client.returnToLobby()
  await waitFor(() => guest.client.isSimulator() && third.client.getSimEpoch() === guest.client.getSimEpoch(),
    'the battlefield did not change hands')
  for (const pilot of [host, guest, third]) step(pilot)

  expect([missiles(), host.manager.airDefence.getRounds()]).toEqual([[], []])
  expect([guest, third].map(copies)).toEqual([[0, 0], [0, 0]])
  expect(guest.manager['samMissiles'].getMissiles()).toEqual([])
  expect(inbound()).toEqual([])
  expect(guest.player.rwr.state.threats.filter(t => t.type === 'MISSILE')).toEqual([])
})

it('a new match takes the drawn ground fire with it', async () => {
  const { host, guest } = await ablaze()
  host.client.requestRematch()
  await waitFor(() => guest.client.getMatchState().phase === 'LOBBY', 'the rematch was not heard')
  guest.tick()
  expect(copies(guest)).toEqual([0, 0])
})

describe('a CAS mission', () => {
  const cas = coopCasGames()
  afterEach(() => { vi.unstubAllGlobals() })
  const [treeline, column] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]
  const friendly = treeline.roster.find(u => u.role === 'FRIENDLY')!.id
  const opening = briefLines(column.brief)[0]!.text
  const openings = (p: CoopPilot) => p.texts().filter(text => text === opening).length
  const listen = (pilots: CoopPilot[], predicate: () => boolean, message: string) => cas.until(pilots, () => {
    for (const p of pilots) p.radio.finish()
    return predicate()
  }, message)

  /** Both in the second task, briefed, with one of its targets gone and a friendly damaged. Alpha runs the battlefield. */
  async function secondTask() {
    const game = await cas.coopCas(TIMBER_EDGE)
    const [alpha, bravo] = game.pilots as [CoopPilot, CoopPilot]
    alpha.bomb(treeline.targetIds)
    await listen(game.pilots, () => game.pilots.every(p => p.texts().includes(briefLines(column.brief)[8]!.text)),
      'the second brief was not read')
    alpha.bomb([column.targetIds[0]!])
    bravo.bomb([friendly], 5)
    await cas.until(game.pilots, () => bravo.wrecks().length === treeline.targetIds.length + 1 &&
      bravo.unit(friendly)!.state.hp < bravo.unit(friendly)!.spec.hpMax, 'the hits did not land')
    expect(game.host.isSimulator()).toBe(true)
    return { ...game, alpha, bravo }
  }

  const stands = (p: CoopPilot) => {
    const { phase, startedAtMs, mission } = p.client.getMatchState()
    return {
      phase, startedAtMs, mission, brief: p.flight.briefing.brief, wrecks: p.wrecks(),
      units: p.units().map(u => [u.entityId, u.state.hp]).sort(), openings: openings(p),
    }
  }

  it.each(['goes to the lobby', 'loses his connection'])(
    'a handover keeps the task, the targets and the friendlies\' status: the host %s', async how => {
      const { alpha, bravo } = await secondTask()
      const before = stands(bravo)
      const clockSec = bravo.client.matchSeconds()
      expect(before).toMatchObject({ mission: { leg: 1 }, brief: column.brief, openings: 1 })
      if (how === 'goes to the lobby') alpha.leaveCockpit()
      else {
        alpha.flight.disposed = true // His own game stops with the link; only the others are looked at.
        ;(alpha.client['ws'] as unknown as { close(code: number): void }).close(4000)
      }
      await cas.until([bravo], () => bravo.client.isSimulator(), 'the battlefield was not handed over')
      await cas.step([bravo], 5)
      expect(stands(bravo)).toEqual(before)
      expect(bravo.client.matchSeconds()).toBeGreaterThanOrEqual(clockSec)

      bravo.bomb(column.targetIds.slice(1))
      await cas.until([bravo], () => bravo.client.getMatchState().mission!.done.length === 2, 'he could not finish alone')
      if (how !== 'goes to the lobby') return
      await cas.until([bravo], () => bravo.onComplete.mock.calls.length > 0, 'the mission did not end', 20_000)
      expect(bravo.onComplete.mock.calls[0]![0]).toMatchObject({ outcome: 'success', objectivesCompleted: 2 })
    }, 40_000)

  it('a pilot who relaunches gets the current task', async () => {
    const { alpha, bravo } = await secondTask()
    alpha.leaveCockpit()
    await cas.until([bravo], () => bravo.client.isSimulator(), 'the battlefield was not handed over')
    const again = await cas.launch(alpha.client, TIMBER_EDGE)
    expect(again.flight.briefing.brief).toBe(column.brief)
    expect(again.flight.briefing.delivered).toHaveLength(9)
    await cas.step([bravo, again], 3)
    expect(stands(again)).toEqual({ ...stands(bravo), openings: 0 })
    expect(bravo.client.isSimulator()).toBe(true)
  }, 20_000)

  it('a CAS flight ends with its match', async () => {
    const { alpha, bravo, host } = await secondTask()
    alpha.leaveCockpit()
    await cas.until([bravo], () => bravo.client.isSimulator(), 'the battlefield was not handed over')
    bravo.onComplete.mockImplementation(() => bravo.leaveCockpit())
    host.requestRematch()
    host.startMatch()
    await cas.until([bravo], () => bravo.flight.disposed, 'he flew on')
    expect(bravo.onComplete).toHaveBeenCalledOnce()
    expect(bravo.onComplete.mock.calls[0]![0]).toMatchObject({ fromMatchEnd: true })

    await waitFor(() => bravo.client.getMatchState().phase === 'LIVE', 'the next match did not start')
    const next = await cas.launch(bravo.client, TIMBER_EDGE)
    await cas.step([next], 0.5)
    expect(next.flight.briefing.brief).toBe(treeline.brief)
    expect(next.wrecks()).toEqual([])
    expect(next.client.getMatchState().mission).toMatchObject({ leg: 0, done: [] })
  }, 20_000)
})
