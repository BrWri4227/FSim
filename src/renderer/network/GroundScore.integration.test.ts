import { Scene } from 'three'
import { expect, it, vi } from 'vitest'
import { matchConfigForScenario } from '../../shared/combat/groundRules'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { radioCalls } from '../audio/RadioVoice'
import { F16C } from '../data/aircraft/f16c'
import { T90, URAL } from '../data/groundTargets/catalog'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { FlightSession } from '../FlightSession'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { spawnScenario } from '../mission/ScenarioSpawner'
import { createCombatFeedback } from '../ui/combatFeedback'
import { CombatBatcher } from './CombatBatcher'
import type { MultiplayerClient } from './MultiplayerClient'
import type { GroundHit, MatchConfig, NetScore, TeamScores } from './MultiplayerTypes'

const { startServer, joinClient } = multiplayerClients()
const UNITS = groundPlacements(GROUND_WAR)

function unitId(side: 'BLUE' | 'RED', unitType: string, nth = 0): string {
  return UNITS.filter(unit => unit.team === side && unit.unitType === unitType)[nth]!.id
}

/** One bomb, enough to destroy a truck, a tank or an air-defence vehicle. */
const bombHit = (targetId: string, raw = 150): GroundHit => ({ targetId, kind: 'BOMB', raw, rounds: 1 })

async function startLive(scenarioId: string, limits: Partial<MatchConfig> = {}, log: string[] = []) {
  const server = await startServer({ onEvent: line => { log.push(line) } })
  const blue = await joinClient(server.port, 'Blue', 'f16c', 'BLUE')
  const red = await joinClient(server.port, 'Red', 'f16c', 'RED')
  const config = { ...matchConfigForScenario(blue.getMatchConfig(), scenarioId), ...limits }
  blue.setMatchConfig(config)
  await waitFor(() => {
    const seen = red.getMatchConfig()
    return seen.scenarioId === scenarioId && seen.scoreLimit === config.scoreLimit &&
      seen.timeLimitSec === config.timeLimitSec
  }, 'the rules did not reach the guest')
  blue.startMatch()
  await waitFor(() => [blue, red].every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start')
  pushState(blue, [-15000, 0, -5000])
  pushState(red, [15000, 0, -5000])
  return { server, blue, red, blueId: blue.getLocalPlayerId()!, redId: red.getLocalPlayerId()! }
}

async function teamScores(clients: MultiplayerClient[], expected: TeamScores): Promise<void> {
  await waitFor(() => clients.every(client => {
    const { BLUE, RED } = client.getMatchState().teamScores
    return BLUE === expected.BLUE && RED === expected.RED
  }), `the team score never read ${expected.BLUE} to ${expected.RED}`)
}

/** The host's unit list cut down to these, so that a side can be cleared. */
const only = (...ids: string[]) => UNITS.filter(unit => ids.includes(unit.id))

/**
 * Returns once the server has handled everything this pilot sent before, and
 * every client has heard the result. The target must be standing in a live match.
 */
async function settle(pilot: MultiplayerClient, clients: MultiplayerClient[], standing: string): Promise<void> {
  for (const client of clients) client.consumeGroundDeltas()
  pilot.sendCombatBatch({ ground: [bombHit(standing, 0.1)] })
  const heard = new Set<MultiplayerClient>()
  await waitFor(() => {
    for (const client of clients) {
      if (client.consumeGroundDeltas().some(change => change.id === standing)) heard.add(client)
    }
    return heard.size === clients.length
  }, 'the server did not take the next hit')
}

async function matchEnd(clients: MultiplayerClient[], timeoutMs?: number) {
  await waitFor(() => clients.every(c => c.getMatchState().phase === 'ENDED'), 'the match did not end', timeoutMs)
  return clients[0]!.getMatchState()
}

const score = (kills: number, deaths: number, groundKills: number): NetScore => ({ kills, deaths, groundKills })

it('ground units and aircraft score their points in Ground War', async () => {
  const { blue, red, blueId, redId } = await startLive('ground_war')
  blue.sendGroundManifest(UNITS)
  blue.sendCombatBatch({ ground: [
    bombHit(unitId('RED', 'ural')), bombHit(unitId('RED', 't90')), bombHit(unitId('RED', 'sa8')),
    // Damage that destroys nothing is worth nothing.
    bombHit(unitId('RED', 'ural', 1), 1),
  ] })
  await teamScores([blue, red], { BLUE: 6, RED: 0 })
  for (const client of [blue, red]) expect(client.getScore(blueId)).toEqual(score(0, 0, 3))

  red.sendDeath(blueId)
  await teamScores([blue, red], { BLUE: 9, RED: 0 })
  for (const client of [blue, red]) {
    expect(client.getScore(blueId)).toEqual(score(1, 0, 3))
    expect(client.getScore(redId)).toEqual(score(0, 1, 0))
  }
})

it('Dogfight still scores one point per aircraft', async () => {
  const { blue, red, blueId } = await startLive('dogfight')
  red.sendDeath(blueId)
  await teamScores([blue, red], { BLUE: 1, RED: 0 })
  for (const client of [blue, red]) expect(client.getScore(blueId)).toEqual(score(1, 0, 0))
})

it('a crash gives nobody points', async () => {
  const { blue, red, redId } = await startLive('ground_war')
  blue.sendGroundManifest(UNITS)
  red.sendDeath(null)
  await waitFor(() => [blue, red].every(c => c.getScore(redId).deaths === 1), 'the loss was not counted')
  // The truck's point arrives after the crash, so it would show anything the crash added.
  blue.sendCombatBatch({ ground: [bombHit(unitId('RED', 'ural'))] })
  await teamScores([blue, red], { BLUE: 1, RED: 0 })
})

it('losing the last ground unit loses the match at once', async () => {
  const { blue, red } = await startLive('ground_war', { scoreLimit: 500 })
  const redTruck = unitId('RED', 'ural')
  const blueTanks = [unitId('BLUE', 't90'), unitId('BLUE', 't90', 1)]
  blue.sendGroundManifest(only(redTruck, ...blueTanks))
  await settle(blue, [blue, red], redTruck)
  red.sendCombatBatch({ ground: [bombHit(blueTanks[0]!)] })
  await teamScores([blue, red], { BLUE: 0, RED: 2 })

  blue.sendCombatBatch({ ground: [bombHit(redTruck)] })
  expect(await matchEnd([blue, red])).toMatchObject({ winner: 'BLUE', teamScores: { BLUE: 1, RED: 2 } })
})

it('the match ends at the score limit and not one point below', async () => {
  const { blue, red, blueId } = await startLive('ground_war', { scoreLimit: 6 })
  // Only RED has units: a side that never had one is not a cleared field.
  const [tank, sam, truck, spare] = [
    unitId('RED', 't90'), unitId('RED', 'sa8'), unitId('RED', 'ural'), unitId('RED', 'ural', 1),
  ] as const
  blue.sendGroundManifest(only(tank, sam, truck, spare))
  blue.sendCombatBatch({ ground: [bombHit(tank), bombHit(sam)] })
  await teamScores([blue, red], { BLUE: 5, RED: 0 })
  await settle(blue, [blue, red], spare)
  expect(blue.getMatchState().phase).toBe('LIVE')

  // The entry behind the deciding one does not count.
  blue.sendCombatBatch({ ground: [bombHit(truck), bombHit(spare)] })
  expect(await matchEnd([blue, red])).toMatchObject({ winner: 'BLUE', teamScores: { BLUE: 6, RED: 0 } })
  expect(red.consumeGroundDeltas().map(change => change.id)).toEqual([truck])
  expect(red.getScore(blueId).groundKills).toBe(3)
})

it('one deciding kill ends the match once', async () => {
  const log: string[] = []
  const { blue, red, blueId } = await startLive('ground_war', { scoreLimit: 4 }, log)
  const [truck, sam] = [unitId('RED', 'ural'), unitId('RED', 'sa8')] as const
  blue.sendGroundManifest(only(truck, sam))
  // The second kill reaches the limit and clears the field at the same moment.
  blue.sendCombatBatch({ ground: [bombHit(truck), bombHit(sam)] })
  expect(await matchEnd([blue, red])).toMatchObject({ winner: 'BLUE', teamScores: { BLUE: 4, RED: 0 } })

  // Nothing scores afterwards. The crash shows when the server has got that far.
  blue.sendCombatBatch({ ground: [bombHit(sam)] })
  red.sendDeath(blueId)
  await waitFor(() => red.consumeInboundDeaths().length === 1, 'the late loss was not reported')
  expect(red.getMatchState().teamScores).toEqual({ BLUE: 4, RED: 0 })
  expect(red.getScore(blueId)).toEqual(score(0, 0, 2))
  expect(log.filter(line => line.startsWith('Match over'))).toEqual(['Match over — BLUE wins'])
})

it('time runs out and the side with more points wins', async () => {
  const ahead = await startLive('ground_war', { timeLimitSec: 1 })
  ahead.blue.sendGroundManifest(UNITS)
  ahead.blue.sendCombatBatch({ ground: [bombHit(unitId('RED', 'ural'))] })
  const level = await startLive('ground_war', { timeLimitSec: 1 })
  level.blue.sendGroundManifest(UNITS)
  level.blue.sendCombatBatch({ ground: [bombHit(unitId('RED', 'ural'))] })
  await teamScores([level.blue, level.red], { BLUE: 1, RED: 0 })
  level.red.sendCombatBatch({ ground: [bombHit(unitId('BLUE', 'ural'))] })

  expect(await matchEnd([ahead.blue, ahead.red], 3000))
    .toMatchObject({ winner: 'BLUE', teamScores: { BLUE: 1, RED: 0 } })
  expect(await matchEnd([level.blue, level.red], 3000))
    .toMatchObject({ winner: null, teamScores: { BLUE: 1, RED: 1 } })
})

/** One pilot's game: the real session sync and combat feedback, with what he sees and hears recorded. */
function game(client: MultiplayerClient) {
  const scene = new Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  const manager = new EntityManager(scene, player)
  manager.setLocalTeam(client.getProfile().team!)
  spawnScenario(GROUND_WAR, manager, player, { multiplayer: true, suppressAI: !client.isHost() })
  const hud = {
    notifyKill: vi.fn(), notifyKillScored: vi.fn(),
    setLocalNetworkId() {}, setScoreboard() {}, setLinkQuality() {}, setMatchStatus() {},
  }
  const audio = { play: vi.fn() }
  const replay = { mark: vi.fn(), recording: () => null, landing: null, snapshot: () => null, marks: () => [] }
  const transmit = vi.fn()
  const onComplete = vi.fn()
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    multiplayer: client, multiplayerConfig: { mode: 'join' }, localNetworkId: client.getLocalPlayerId(),
    scenario: GROUND_WAR, player, entityManager: manager, hud, audioManager: audio, replay, transmit, onComplete,
    combatBatcher: new CombatBatcher(), trackedAIIds: new Set(), _aiIdSwap: new Set(), trackedRemoteIds: new Set(),
    aiSendAccumSec: 0, aiCmSync: new Map(), reportedAIDeaths: new Set(), aiLastDamageBy: new Map(),
    // What the end of a sortie reads.
    simTimeSec: 0, sessionDeaths: 0, missionTracker: null, sortieStats: { finalize: () => ({}) },
    landingRecord: { goArounds: 0, last: null }, nav: { distance: 0 }, exitPodControl() {}, endTasking() {},
  })
  createCombatFeedback(manager.combatEvents, {
    hud, audio, replay,
    stats: { onWeaponHit() {}, onMissileLaunch() {} },
    localShooterId: LOCAL_PLAYER_SOURCE_ID,
    localDisplayName: () => client.getProfile().callsign!,
    announceSplash: transmit,
    killerName: id => id,
    isMultiplayerLive: () => session['isMultiplayerLive'](),
    slots: {},
  })
  return {
    client, hud, audio, replay, transmit, onComplete, manager, session,
    wrecks: () => manager.getGroundWrecks().map(w => w.entityId),
    tick() {
      manager.update(1 / 60, player)
      session['syncSessionEvents'](1 / 60)
    },
    dispose() {
      manager.dispose()
      player.dispose()
    },
  }
}

/** A live Ground War with two BLUE pilots and one RED, each in his own game. */
async function threeGames() {
  const { server, blue, red } = await startLive('ground_war')
  const wingman = await joinClient(server.port, 'Wingman', 'f16c', 'BLUE')
  pushState(wingman, [-15000, 200, -5000])
  const games = [game(blue), game(wingman), game(red)] as const
  // The host's session lists the units for the server.
  for (const each of games) each.tick()
  const fly = async (...lost: string[]) => {
    await waitFor(() => {
      for (const each of games) each.tick()
      return games.every(each => lost.every(id => each.wrecks().includes(id)))
    }, 'not every game saw the wrecks')
  }
  const dispose = () => games.forEach(each => each.dispose())
  return { games, fly, dispose }
}

it('every player sees one feed line for a ground kill', async () => {
  const { games, fly, dispose } = await threeGames()
  const [blue] = games
  try {
    const truck = unitId('RED', 'ural')
    blue.client.sendCombatBatch({ ground: [bombHit(truck)] })
    await fly(truck)
    blue.client.sendCombatBatch({ ground: [bombHit(truck)] })
    for (const each of games) each.tick()
    for (const each of games) {
      expect(each.hud.notifyKill.mock.calls).toEqual([['Blue', URAL.displayName, each === blue, false]])
    }
  } finally {
    dispose()
  }
})

it('only the pilot who made the kill gets the confirmation', async () => {
  const { games, fly, dispose } = await threeGames()
  const [blue, wingman, red] = games
  try {
    const tank = unitId('RED', 't90')
    blue.client.sendCombatBatch({ ground: [bombHit(tank)] })
    await fly(tank)
    expect(blue.hud.notifyKillScored).toHaveBeenCalledOnce()
    expect(blue.audio.play.mock.calls).toEqual([['KILL_CONFIRMED']])
    expect(blue.transmit.mock.calls).toEqual([[radioCalls.playerSplashOne('Blue')]])
    expect(blue.replay.mark).toHaveBeenCalledOnce()
    // RED owned the tank: he reads the line and hears nothing.
    for (const other of [wingman, red]) {
      expect(other.hud.notifyKill.mock.calls).toEqual([['Blue', T90.displayName, false, false]])
      expect(other.hud.notifyKillScored).not.toHaveBeenCalled()
      expect(other.audio.play).not.toHaveBeenCalled()
      expect(other.transmit).not.toHaveBeenCalled()
      expect(other.replay.mark).not.toHaveBeenCalled()
    }

    // A unit of his own side is nothing to celebrate, even for the one who destroyed it.
    const own = unitId('BLUE', 'ural')
    vi.spyOn(blue.client, 'consumeGroundDeltas').mockReturnValueOnce(
      [{ id: own, hp: 0, destroyed: true, killerId: blue.client.getLocalPlayerId(), kind: 'BOMB' }])
    blue.tick()
    expect(blue.hud.notifyKill.mock.calls.at(-1)).toEqual(['Blue', URAL.displayName, false, false])
    expect(blue.hud.notifyKillScored).toHaveBeenCalledOnce()
    expect(blue.audio.play).toHaveBeenCalledOnce()
  } finally {
    dispose()
  }
})

it('the debrief counts only the pilot\'s own confirmed ground kills', async () => {
  const { games, fly, dispose } = await threeGames()
  const [blue, wingman, red] = games
  try {
    const [mine, theirs] = [unitId('RED', 'ural'), unitId('RED', 'ural', 1)] as const
    const ours = unitId('BLUE', 'ural')
    blue.client.sendCombatBatch({ ground: [bombHit(mine)] })
    // Once a wreck shows, the server has the host's unit list, which the others' hits need.
    await fly(mine)
    wingman.client.sendCombatBatch({ ground: [bombHit(theirs)] })
    red.client.sendCombatBatch({ ground: [bombHit(ours)] })
    await fly(mine, theirs, ours)
    blue.session['finishMission']('aborted', true)
    expect(blue.onComplete.mock.calls[0]![0]).toMatchObject({ groundKills: 1 })
  } finally {
    dispose()
  }
})
