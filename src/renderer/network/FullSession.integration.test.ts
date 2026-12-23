/**
 * Whole sessions on one server with its default limits: the real client, server,
 * session code, batcher, BattlefieldSync and AirDefence. Only the renderer, the
 * screens and the sound are stubbed.
 */
import { Scene } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { storesForSelection } from '../data/hardpoints/presetStores'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { FlightSession } from '../FlightSession'
import { GROUND_WAR } from '../mission/groundWar'
import { applyPlayerSpawn } from '../mission/ScenarioSpawner'
import { CAP_WITH_WINGMAN, getMultiplayerScenario, HEAD_ON_BVR } from '../mission/scenarios'
import { SortieStats } from '../mission/SortieStats'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { isAirframeLost } from '../types/damage'
import type { Vec3 } from '../types/common'
import { MatchEndScreen } from '../ui/MatchEndScreen'
import { CombatBatcher } from './CombatBatcher'
import type { MultiplayerClient } from './MultiplayerClient'
import { DEFAULT_MATCH_SCENARIO_ID, type Team } from './MultiplayerTypes'

vi.mock('../ui/MatchEndScreen', () => ({
  MatchEndScreen: vi.fn(class {
    dispose = vi.fn()
  }),
}))
vi.mock('../ui/RespawnOverlay', () => ({
  RespawnOverlay: vi.fn(class {
    dispose = vi.fn()
  }),
}))

const { startServer, joinClient } = multiplayerClients()
const DT = 1 / 60
const STEP_TIMEOUT_MS = 10_000
/** The A-10C's lobby presets carry no air-to-ground stores yet. */
const A10_LOAD = { W1: 'aim9x', W4: 'mk82', E4: 'mk82' }

type Flight = Awaited<ReturnType<typeof fly>>

const flights: Flight[] = []

afterEach(() => {
  for (const flight of flights.splice(0)) flight.dispose()
  vi.restoreAllMocks()
})

/** One pilot's sortie in the session's mission, in the jet his profile names. */
async function fly(client: MultiplayerClient) {
  const scenario = getMultiplayerScenario(client.getMatchConfig().scenarioId)
  const spec = client.getProfile().aircraftId === 'a10c' ? A10C : F16C
  const scene = new Scene()
  const stores = spec === A10C ? storesForSelection(A10C, A10_LOAD) : []
  const player = new PlayerAircraft(spec, stores, scene, true, false)
  const manager = new EntityManager(scene, player)
  player.setCombatEventBus(manager.combatEvents, LOCAL_PLAYER_SOURCE_ID)
  applyPlayerSpawn(player, scenario)
  const gone = { dispose() {} }
  const hud = {
    setLocalNetworkId() {}, setScoreboard() {}, setLinkQuality() {}, setMatchStatus() {}, setEjectionView() {},
    acknowledgeDamage() {}, notifyKill: vi.fn(), notifyKillScored: vi.fn(), dispose() {},
  }
  let left = false
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    multiplayer: client, multiplayerConfig: { mode: 'join' }, scenario, player, entityManager: manager,
    combatEvents: manager.combatEvents, combatBatcher: new CombatBatcher(), sortieStats: new SortieStats(),
    hud, audioManager: { play() {}, dispose() {} }, replay: { mark() {} },
    cameraManager: { setOverrideFocus() {}, setPadlockTarget() {}, dispose() {} },
    sceneManager: { scene, dispose() {} },
    coopWaveTimerSec: FlightSession['COOP_WAVE_DELAY_SEC'],
    trackedAIIds: new Set(), _aiIdSwap: new Set(), trackedRemoteIds: new Set(), _remoteIdSwap: new Set(),
    aiSendAccumSec: 0, aiCmSync: new Map(), reportedAIDeaths: new Set(), aiLastDamageBy: new Map(),
    seenInboundMissileIds: new Set(), lastDamageSourceId: null, lastDamageAtMs: 0, sessionDeaths: 0,
    loop() {}, onVisibility() {}, openChecklist() {}, startBriefing() {}, watchForDisconnect() {},
    transmit() {}, exitPodControl() {},
  })
  session['wireHitReports']()
  const page = { addEventListener() {}, removeEventListener() {}, getElementById: () => null }
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', page)
  try {
    await session['startInternal']()
  } finally {
    vi.unstubAllGlobals()
  }
  const flight = {
    client, player, manager, session, hud,
    id: client.getLocalPlayerId()!,
    left: () => left,
    /** One frame of the sortie. The jet itself stays where the test puts it. */
    step() {
      manager.update(DT, player)
      session['syncMultiplayer'](DT)
      manager.updateMeshes()
    },
    /** Back to the lobby with the connection kept, through the session's own teardown. */
    leaveCockpit() {
      Object.assign(session, {
        desk: gone, inputManager: gone, combatFeedback: gone, debugOverlay: gone, debugVisuals: gone,
        flareEffect: gone, chaffEffect: gone, cockpit: gone, podCamera: gone, maverickCamera: gone,
        postFX: gone, lowFlight: gone, airfieldLife: gone, endTasking() {},
      })
      vi.stubGlobal('window', page)
      vi.stubGlobal('document', page)
      vi.stubGlobal('cancelAnimationFrame', () => {})
      try {
        session.dispose({ preserveMultiplayer: true })
        left = true
      } finally {
        vi.unstubAllGlobals()
      }
    },
    dispose() {
      if (left) return
      manager.dispose()
      player.dispose()
    },
  }
  flights.push(flight)
  return flight
}

function tickUntil(flying: Flight[], predicate: () => boolean, message: string): Promise<void> {
  return waitFor(() => {
    for (const flight of flying) flight.step()
    return predicate()
  }, message, STEP_TIMEOUT_MS)
}

/** The host sets the rules and starts; everyone is in the live match afterwards. */
async function begin(clients: MultiplayerClient[], scenarioId: string, scoreLimit: number): Promise<void> {
  const host = clients[0]!
  host.setMatchConfig({ ...host.getMatchConfig(), mode: 'TDM', scenarioId, scoreLimit })
  await waitFor(() => clients.every(c =>
    c.getMatchConfig().scenarioId === scenarioId && c.getMatchConfig().scoreLimit === scoreLimit),
  'the rules did not reach everyone', STEP_TIMEOUT_MS)
  host.startMatch()
  await waitFor(() => clients.every(c => c.getMatchState().phase === 'LIVE'), 'the match did not start',
    STEP_TIMEOUT_MS)
}

/** Everyone into the air, the host first so that his machine runs the battlefield. */
async function takeOff(clients: MultiplayerClient[]): Promise<Flight[]> {
  const flying: Flight[] = []
  for (const client of clients) flying.push(await fly(client))
  await tickUntil([flying[0]!], () => clients[0]!.isSimulator(), 'the host never got the battlefield')
  await tickUntil(flying, () => flying.every(a => flying.every(b =>
    a === b || a.manager.getAllAircraft().some(other => other.entityId === b.id))), 'not everyone is in the air')
  return flying
}

async function backToLobby(flying: Flight[]): Promise<void> {
  const clients = flying.map(f => f.client)
  for (const flight of flying.filter(f => !f.left())) flight.leaveCockpit()
  clients[0]!.requestRematch()
  await waitFor(() => clients.every(c => c.getMatchState().phase === 'LOBBY'), 'the lobby did not come back',
    STEP_TIMEOUT_MS)
}

/** An AIM-9X of this pilot's going off in the middle of the jet he sees. */
function shoot(shooter: Flight, targetId: string): void {
  const target = shooter.manager.getAllAircraft().find(a => a.entityId === targetId)!
  const { player } = shooter
  player.missiles.launch('aim9x', player.state, targetId, LOCAL_PLAYER_SOURCE_ID,
    [...target.state.positionNED] as Vec3, [...target.state.velocityNED] as Vec3)
  const missile = player.missiles.getMissiles().at(-1)!
  missile.positionNED = [...target.state.positionNED] as Vec3
  missile.velocityNED = [-1000, 0, 0]
  missile.ageSec = 2
  missile.burnActive = false
  player.missiles.update(DT, player.state, [target], undefined,
    id => id === targetId ? target.state : undefined)
}

/** The respawn countdown, run at once. */
function respawn(flight: Flight): void {
  vi.useFakeTimers()
  try {
    flight.session['handlePlayerDown']('killed')
    vi.advanceTimersByTime(FlightSession['RESPAWN_DELAY_SEC'] * 1000)
  } finally {
    vi.useRealTimers()
  }
}

/** Hold the jet in the air, this far north of a point and above its ground. */
function place(flight: Flight, site: Vec3, northM: number, aglM: number): void {
  const state = flight.player.state
  state.positionNED = [site[0] + northM, site[1], -(getTerrainHeightAtNED(site) + aglM)]
  state.velocityNED = [0, 0, 0]
  state.attitudeQuat = [1, 0, 0, 0]
  state.onGround = false
}

/** Until the first pilot's game shows the second where he now is. */
function arrive(watcher: Flight, mover: Flight): Promise<void> {
  const [n, e] = mover.player.state.positionNED
  return tickUntil([watcher, mover], () => {
    const shown = watcher.manager.getAllAircraft().find(a => a.entityId === mover.id)?.state.positionNED
    return shown !== undefined && Math.hypot(shown[0] - n, shown[1] - e) < 1
  }, `${mover.client.getProfile().callsign} did not arrive where he was put`)
}

/** Simulated time on the battlefield owner's machine alone, up to a minute, until `done`. */
function runDefences(owner: Flight, done: () => boolean): void {
  for (let frame = 0; frame < 3600 && !done(); frame++) owner.manager.update(DT, owner.player)
  expect(done(), 'the air defences never got there').toBe(true)
}

function score(client: MultiplayerClient, flight: Flight) {
  const { kills = 0, deaths = 0, groundKills = 0 } = client.getScore(flight.id) ?? {}
  return { kills, deaths, groundKills }
}

/** Everything a match can leave behind, as one machine has it. */
function leftovers(flight: Flight, everyone: Flight[]) {
  const { client, manager } = flight
  return {
    destroyed: manager.getGroundTargets().filter(u => u.state.destroyed).length,
    wrecks: manager.getGroundWrecks().length,
    ledger: client.getGroundSnapshot().filter(([, , destroyed]) => destroyed).length,
    ammo: client.getGroundAmmo().length,
    drawn: manager.remoteGroundFire.getMissiles().length + manager.remoteGroundFire.getRounds().length,
    teamScores: client.getMatchState().teamScores,
    scores: everyone.map(other => score(client, other)),
  }
}

const CLEAN = {
  destroyed: 0, wrecks: 0, ledger: 0, ammo: 0, drawn: 0,
  teamScores: { BLUE: 0, RED: 0 },
  scores: [{ kills: 0, deaths: 0, groundKills: 0 }, { kills: 0, deaths: 0, groundKills: 0 }],
}

async function playDogfight(clients: MultiplayerClient[]): Promise<void> {
  vi.mocked(MatchEndScreen).mockClear()
  await begin(clients, DEFAULT_MATCH_SCENARIO_ID, 2)
  const [alpha, bravo] = await takeOff(clients) as [Flight, Flight]

  shoot(bravo, alpha.id)
  await tickUntil([alpha, bravo], () => isAirframeLost(alpha.player.damage), 'the missile hit did not reach Alpha')
  respawn(alpha)
  expect(isAirframeLost(alpha.player.damage)).toBe(false)
  await tickUntil([alpha, bravo], () => clients.every(c => c.getMatchState().teamScores.RED === 1),
    'the first kill did not count')
  expect(score(alpha.client, bravo).kills).toBe(1)
  expect(score(bravo.client, alpha).deaths).toBe(1)

  // The server ignores a second death of one pilot within three seconds.
  const now = Date.now.bind(Date)
  vi.spyOn(Date, 'now').mockImplementation(() => now() + 4000)
  await tickUntil([alpha, bravo], () => {
    const shown = bravo.manager.getAllAircraft().find(a => a.entityId === alpha.id)
    return shown !== undefined && !shown.state.ejected
  }, 'the new jet did not show')
  shoot(bravo, alpha.id)
  await tickUntil([alpha, bravo], () => isAirframeLost(alpha.player.damage), 'the second hit did not reach Alpha')
  respawn(alpha)
  await tickUntil([alpha, bravo], () => clients.every(c => c.getMatchState().phase === 'ENDED'),
    'the Dogfight did not end at its score limit')
  for (const client of clients) expect(client.getMatchState().winner).toBe('RED')
  await tickUntil([alpha, bravo], () => vi.mocked(MatchEndScreen).mock.calls.length >= 2,
    'the end screens did not show')
  await backToLobby([alpha, bravo])
}

async function playGroundWar(clients: MultiplayerClient[]): Promise<void> {
  await begin(clients, GROUND_WAR.id, 40)
  const [alpha, bravo] = await takeOff(clients) as [Flight, Flight]
  await tickUntil([alpha, bravo], () => [alpha, bravo].every(f => f.manager.getGroundTargets().length === 30),
    'the field did not reach everyone')
  for (const flight of [alpha, bravo]) expect(leftovers(flight, [alpha, bravo])).toEqual(CLEAN)

  // Alpha's machine runs the air defences: let BLUE's guns and missiles see Bravo once.
  const units = bravo.manager.getGroundTargets()
  const targets = units.filter(u => u.team === 'BLUE')
  const home = [...bravo.player.state.positionNED] as Vec3
  const gun = targets.find(u => u.spec.id === 'zsu234')!.state.positionNED
  place(bravo, gun, 1200, 700)
  await arrive(alpha, bravo)
  runDefences(alpha, () => alpha.manager.airDefence.getRounds().length > 0)
  await tickUntil([alpha, bravo], () =>
    bravo.manager.remoteGroundFire.getRounds().length + bravo.manager.remoteGroundFire.getMissiles().length > 0,
  'the air defences did not fire on Bravo')

  // One Mk-82 off the A-10C's own station, the rest of the field from the same bomb system.
  const [first, ...others] = targets
  place(bravo, first!.state.positionNED, 0, 150)
  const store = bravo.player.state.loadedStores.find(s => s.weaponId === 'mk82' && s.remainingRounds > 0)!
  const rounds = store.remainingRounds
  expect(bravo.player['releaseAirToGround'](store, units)).toBeNull()
  expect(store.remainingRounds).toBe(rounds - 1)
  bravo.player.state.positionNED = home

  let waiting = others
  for (let pass = 0; pass < 4; pass++) {
    for (const unit of waiting) {
      const [n, e] = unit.state.positionNED
      const height = getTerrainHeightAtNED(unit.state.positionNED)
      bravo.player.bombs.drop(BOMB_SPECS['mk82']!, [n, e, -(height + 150)], [0, 0, 0], [1, 0, 0, 0],
        undefined, null)
    }
    for (let frame = 0; frame < 300; frame++) bravo.player.bombs.update(1 / 30, units)
    // Long enough for the batch to leave and the server's answer to come back.
    for (let frame = 0; frame < 12; frame++) bravo.step()
    await tickUntil([alpha, bravo], () => bravo.client.getMatchState().phase === 'ENDED' ||
      waiting.every(u => u.state.destroyed || u.state.damageTaken > 0), 'the bombs did not count')
    waiting = targets.filter(u => !u.state.destroyed)
    if (waiting.length === 0) break
  }
  await tickUntil([alpha, bravo], () => [alpha, bravo].every(f =>
    f.client.getMatchState().phase === 'ENDED' && f.manager.getGroundWrecks().length === 15),
  'the wipeout did not end the Ground War on both machines')

  for (const flight of [alpha, bravo]) {
    expect(flight.client.getMatchState().winner).toBe('RED')
    expect(flight.client.getMatchState().teamScores).toEqual({ BLUE: 0, RED: 31 })
    expect(score(flight.client, bravo).groundKills).toBe(15)
  }
  // The server hands the next owner each magazine: it holds counts for this match.
  alpha.leaveCockpit()
  await tickUntil([bravo], () => bravo.client.isSimulator() && bravo.client.getGroundAmmo().length > 0,
    'the server held no ammunition counts')
  await backToLobby([alpha, bravo])
}

async function pair(bravoSide: Team = 'RED') {
  const server = await startServer()
  const alpha = await joinClient(server.port, 'Alpha', 'f16c', 'BLUE')
  const bravo = await joinClient(server.port, 'Bravo', 'a10c', bravoSide)
  return { server, clients: [alpha, bravo] }
}

describe('a whole session on one server', () => {
  it('a Dogfight and a Ground War follow each other cleanly', async () => {
    const { clients } = await pair()
    await playDogfight(clients)
    await playGroundWar(clients)

    await begin(clients, DEFAULT_MATCH_SCENARIO_ID, 2)
    const [alpha, bravo] = await takeOff(clients) as [Flight, Flight]
    for (let frame = 0; frame < 30; frame++) {
      alpha.step()
      bravo.step()
    }
    for (const flight of [alpha, bravo]) {
      expect(flight.manager.getGroundTargets()).toEqual([])
      expect(flight.client.getGroundSnapshot()).toEqual([])
      expect(leftovers(flight, [alpha, bravo])).toEqual(CLEAN)
    }
  }, 60_000)

  it('an old version is refused while others play', async () => {
    const { server, clients } = await pair()
    await begin(clients, DEFAULT_MATCH_SCENARIO_ID, 25)
    const [alpha, bravo] = await takeOff(clients) as [Flight, Flight]
    const seen = () => clients.map(c => ({
      others: c.getRemoteSnapshots().map(p => p.playerId),
      match: c.getMatchState(),
      notice: c.getNotice(),
    }))
    const before = seen()

    const old = new WebSocket(`ws://127.0.0.1:${server.port}`)
    const reply = await new Promise<unknown>((resolve, reject) => {
      old.onerror = () => reject(new Error('the old client could not connect'))
      old.onmessage = event => resolve(JSON.parse(String(event.data)))
      old.onopen = () => old.send(JSON.stringify({
        type: 'join', profile: { aircraftId: 'f16c', callsign: 'Old', team: 'BLUE' }, protocolVersion: 2,
      }))
    })
    expect(reply).toMatchObject({ type: 'join-rejected', reason: 'version' })
    old.close()

    const moved: Vec3 = [alpha.player.state.positionNED[0] + 500, alpha.player.state.positionNED[1], -5000]
    alpha.player.state.positionNED = moved
    await tickUntil([alpha, bravo], () => {
      const shown = bravo.manager.getAllAircraft().find(a => a.entityId === alpha.id)?.state.positionNED
      return shown !== undefined && Math.abs(shown[0] - moved[0]) < 1
    }, 'the players no longer hear each other')
    expect(seen()).toEqual(before)
  }, 30_000)

  it('AI waves still arrive in the older co-op scenarios', async () => {
    for (const scenario of [HEAD_ON_BVR, CAP_WITH_WINGMAN]) {
      // The lobby puts a co-op guest on the host's side before he launches.
      const { clients } = await pair('BLUE')
      await begin(clients, scenario.id, 25)
      const [alpha, bravo] = await takeOff(clients) as [Flight, Flight]
      const bandits = (): string[] => alpha.manager.getSimulatedAI().filter(ai => ai.side !== 'WINGMAN').map(ai => ai.entityId)
      const shown = (): string[] => bravo.manager.getAllAircraft().map(a => a.entityId)
      await tickUntil([alpha, bravo], () => bandits().length > 0 && bandits().every(id => shown().includes(id)),
        `the opening AI of ${scenario.id} did not reach the guest`)
      const opening = bandits()

      for (const id of opening) {
        shoot(bravo, id)
        await tickUntil([alpha, bravo], () => !bandits().includes(id) && !shown().includes(id),
          `the guest's kill in ${scenario.id} did not count`)
      }
      await tickUntil([alpha, bravo], () => bravo.hud.notifyKillScored.mock.calls.length === opening.length,
        'the guest was not credited')

      alpha.session['updateCoopWaves'](FlightSession['COOP_WAVE_DELAY_SEC'] + 1)
      const next = bandits()
      expect(next.length).toBeGreaterThan(0)
      expect(next.some(id => opening.includes(id))).toBe(false)
      await tickUntil([alpha, bravo], () => next.every(id => shown().includes(id)),
        `the next wave of ${scenario.id} did not reach the guest`)
    }
  }, 30_000)
})
