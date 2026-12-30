/**
 * Whole sessions on one server with its default limits: the real client, server,
 * session code, batcher, BattlefieldSync and AirDefence. Only the renderer, the
 * screens and the sound are stubbed.
 */
import { Scene } from 'three'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { WebSocket as ServerSocket } from 'ws'
import { MAX_MESSAGE_BYTES } from '../../shared/network/validation'
import { droppableLink } from '../../test/droppableLink'
import { multiplayerClients, waitFor } from '../../test/multiplayerClients'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { storesForSelection } from '../data/hardpoints/presetStores'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { FlightSession } from '../FlightSession'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { applyPlayerSpawn } from '../mission/ScenarioSpawner'
import { CAP_WITH_WINGMAN, getMultiplayerScenario, HEAD_ON_BVR } from '../mission/scenarios'
import { SortieStats } from '../mission/SortieStats'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { isAirframeLost } from '../types/damage'
import type { Vec3 } from '../types/common'
import { MatchEndScreen } from '../ui/MatchEndScreen'
import { CombatBatcher } from './CombatBatcher'
import { WeaponFxBatcher } from './WeaponFxBatcher'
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
/** The server's own limits: messages from one client in a second, and combat batches among them. */
const MESSAGES_PER_SEC = 150
const BATCHES_PER_SEC = 20
const NOTICE = 'Host left. Battlefield handed over.'
const UNITS = groundPlacements(GROUND_WAR)
/** The A-10C's lobby presets carry no air-to-ground stores yet. */
const A10_LOAD = { W1: 'aim9x', W4: 'mk82', E4: 'mk82' }

interface Flight {
  client: MultiplayerClient
  player: PlayerAircraft
  manager: EntityManager
  session: FlightSession
  hud: { notifyKillScored: Mock }
  id: string
  left(): boolean
  step(): void
  leaveCockpit(): void
  dispose(): void
}

const flights: Flight[] = []
const links: Array<Awaited<ReturnType<typeof droppableLink>>> = []

afterEach(() => {
  for (const flight of flights.splice(0)) flight.dispose()
  for (const link of links.splice(0)) link.close()
  vi.restoreAllMocks()
})

/** One pilot's sortie in the session's mission, in the jet his profile names. */
async function fly(client: MultiplayerClient): Promise<Flight> {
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
    combatEvents: manager.combatEvents, combatBatcher: new CombatBatcher(), weaponFxBatcher: new WeaponFxBatcher(), sortieStats: new SortieStats(),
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
  const flight: Flight = {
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

/** A Mk-82 from this pilot's bomb system onto each of these units. */
function bomb(flight: Flight, ids: readonly string[]): void {
  const units = flight.manager.getGroundTargets()
  for (const id of ids) {
    const unit = units.find(u => u.entityId === id)!
    const [n, e] = unit.state.positionNED
    const height = getTerrainHeightAtNED(unit.state.positionNED)
    flight.player.bombs.drop(BOMB_SPECS['mk82']!, [n, e, -(height + 150)], [0, 0, 0], [1, 0, 0, 0], undefined, null)
  }
  for (let frame = 0; frame < 300; frame++) flight.player.bombs.update(1 / 30, units)
}

function unitId(side: Team, unitType: string): string {
  return UNITS.find(u => u.team === side && u.unitType === unitType)!.id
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

  bomb(bravo, others.map(u => u.entityId))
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
      const bandits = () => alpha.manager.getSimulatedAI().filter(ai => ai.side !== 'WINGMAN').map(ai => ai.entityId)
      const shown = () => bravo.manager.getAllAircraft().map(a => a.entityId)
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

/**
 * A simulated clock for a session: the server's windows and every client's
 * messages run on it and a frame is a sixtieth of it. Each frame waits until
 * what was sent has arrived, both ways, so that no machine falls behind it.
 */
function meter() {
  let simMs = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => simMs)
  const sent: Array<{ who: string; atMs: number; bytes: number; type: string }> = []
  const pings = { sent: 0, answered: 0 }
  /** Messages the server took in, sent out, and that the pilots' clients took in. */
  const count = { atServer: 0, out: 0, atClients: 0 }
  /** What of those is not the test's to wait for: joins and messages lost with a link. */
  const not = { atServer: 0, out: 0 }
  let frames = 0
  const emit = ServerSocket.prototype.emit
  vi.spyOn(ServerSocket.prototype, 'emit').mockImplementation(function (this: ServerSocket, event, ...args) {
    const handled = emit.call(this, event, ...args)
    if (event === 'message') count.atServer++
    return handled
  })
  const send = ServerSocket.prototype.send as (...args: unknown[]) => void
  vi.spyOn(ServerSocket.prototype, 'send').mockImplementation(function (this: ServerSocket, ...args: unknown[]) {
    count.out++
    send.apply(this, args)
  })
  const arrived = () => count.atServer - not.atServer >= sent.length && count.atClients >= count.out - not.out

  /** Once the line is quiet, count from here. */
  async function settle(): Promise<void> {
    for (let before = ''; before !== JSON.stringify(count);) {
      before = JSON.stringify(count)
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    not.atServer = count.atServer - sent.length
    not.out = count.out - count.atClients
  }

  async function watch(client: MultiplayerClient, who: string): Promise<void> {
    // Pings go by the simulated clock instead, one a second.
    client['stopPinging']()
    const socket = client['ws']!
    const write = socket.send.bind(socket)
    socket.send = data => {
      const text = String(data)
      sent.push({ who, atMs: simMs, bytes: Buffer.byteLength(text), type: JSON.parse(text).type })
      write(text)
    }
    socket.addEventListener('message', event => {
      count.atClients++
      if (JSON.parse(String(event.data)).type === 'pong') pings.answered++
    })
    await settle()
  }

  async function frame(flying: Flight[]): Promise<void> {
    simMs += 1000 / 60
    for (const flight of flying) flight.step()
    // Last in its second: a client over the limit would get no answer.
    if (++frames % 60 === 0) {
      for (const flight of flying) if (flight.client['send']({ type: 'ping', t: simMs })) pings.sent++
    }
    const deadline = performance.now() + STEP_TIMEOUT_MS
    do {
      await new Promise(resolve => setImmediate(resolve))
    } while (!arrived() && performance.now() < deadline)
    expect(arrived(), 'a message never arrived').toBe(true)
  }

  async function until(flying: Flight[], predicate: () => boolean, message: string): Promise<void> {
    const deadline = performance.now() + STEP_TIMEOUT_MS
    while (!predicate()) {
      if (performance.now() > deadline) throw new Error(`timed out: ${message}`)
      await frame(flying)
    }
  }

  async function run(flying: Flight[], seconds: number, each: () => void = () => {}): Promise<void> {
    for (let step = 0; step < seconds * 60; step++) {
      await frame(flying)
      each()
    }
  }

  /** The most messages of one client within any second, and of one kind if given. */
  function busiest(who: string, type?: string): number {
    const times = sent.filter(m => m.who === who && (!type || m.type === type)).map(m => m.atMs)
    let most = 0
    for (let from = 0, to = 0; to < times.length; to++) {
      while (times[to]! - times[from]! >= 1000) from++
      most = Math.max(most, to - from + 1)
    }
    return most
  }

  return { sent, pings, settle, watch, frame, until, run, busiest }
}

/** The field and the score as one machine has them. */
function world(flight: Flight, pilots: Flight[]) {
  return {
    // Every unit of the match: standing with its health, or a wreck.
    units: [...flight.manager.getGroundTargets().map(u => `${u.entityId} ${u.state.hp}`),
      ...destroyed(flight).map(id => `${id} wreck`)].sort(),
    teamScores: flight.client.getMatchState().teamScores,
    scores: pilots.map(p => score(flight.client, p)),
  }
}

/** The units this machine shows as wrecks. */
const destroyed = (flight: Flight): string[] => flight.manager.getGroundWrecks().map(w => w.entityId).sort()
const drawn = (flight: Flight): number =>
  flight.manager.remoteGroundFire.getMissiles().length + flight.manager.remoteGroundFire.getRounds().length
const flying = (flight: Flight): number =>
  flight.manager.airDefence.getRounds().length + flight.manager['samMissiles'].getMissiles().length

/**
 * One Ground War: Alpha runs the battlefield, Charlie joins late, Alpha's link
 * drops and Bravo takes over, Alpha comes back and the match is decided.
 */
async function playHandover() {
  const clock = meter()
  const link = await droppableLink()
  links.push(link)
  const server = await startServer()
  const a = await joinClient(link.to(server.port), 'Alpha', 'f16c', 'BLUE')
  const b = await joinClient(server.port, 'Bravo', 'a10c', 'RED')
  await clock.watch(a, 'Alpha')
  await clock.watch(b, 'Bravo')
  await begin([a, b], GROUND_WAR.id, 6)
  const moments: Array<{ moment: string; views: Array<ReturnType<typeof world>> }> = []

  const alpha = await fly(a)
  await clock.until([alpha], () => a.isSimulator(), 'Alpha never got the battlefield')
  const bravo = await fly(b)
  await clock.until([alpha, bravo], () => [alpha, bravo].every(f => f.manager.getGroundTargets().length === 30),
    'the field did not reach everyone')
  // Held where they are put and never brought down, so the defences keep firing.
  for (const flight of [alpha, bravo]) flight.player.state.invincible = true

  const wrecks = [unitId('RED', 'ural'), unitId('RED', 't90'), unitId('BLUE', 'ural')].sort()
  bomb(alpha, [unitId('RED', 'ural'), unitId('RED', 't90')])
  bomb(bravo, [unitId('BLUE', 'ural')])
  await clock.until([alpha, bravo], () => [alpha, bravo].every(f => destroyed(f).length === 3),
    'three units were not lost')

  const site = (side: Team, type: string): Vec3 =>
    alpha.manager.getGroundTargets().find(u => u.entityId === unitId(side, type))!.state.positionNED
  place(alpha, site('RED', 'sa8'), -2500, 900)
  place(bravo, site('BLUE', 'sa8'), 2500, 900)
  const firing = () => [...new Set(alpha.manager.airDefence.getRounds().map(r => r.side))].sort()
  await clock.until([alpha, bravo], () => firing().length === 2 && drawn(bravo) > 0, 'not both sides fired')
  const sidesFiring = firing()

  const c = await joinClient(server.port, 'Charlie', 'f16c', 'BLUE')
  await clock.watch(c, 'Charlie')
  const charlie = await fly(c)
  charlie.player.state.invincible = true
  place(charlie, site('RED', 'sa8'), -3000, 900)
  const everyone = [alpha, bravo, charlie]
  const look = (moment: string, present: Flight[]) =>
    moments.push({ moment, views: present.map(f => world(f, everyone)) })

  await clock.until(everyone, () => destroyed(charlie).length === 3 && drawn(charlie) > 0 && drawn(bravo) > 0,
    'Charlie did not see the field')
  const seenByJoiner = destroyed(charlie)
  look('after the late join', everyone)

  const epoch = b.getSimEpoch()
  const airborne = { bravo: drawn(bravo), charlie: drawn(charlie) }
  link.drop()
  // The server notices the dead link by itself; nothing sent to it arrives.
  await waitFor(() => b.isSimulator() && !a.isConnected(), 'the server did not notice the drop')
  await clock.settle()
  const rest = [bravo, charlie]
  await clock.until(rest, () => b.isSimulator() && b.getNotice() === NOTICE && c.getNotice() === NOTICE,
    'the battlefield was not handed over')
  await clock.frame(rest)
  const handover = {
    airborne, wrecks: rest.map(destroyed), newEpoch: b.getSimEpoch() > epoch, charlieRuns: c.isSimulator(),
    left: [drawn(bravo), drawn(charlie), flying(bravo)], firedInPause: 0,
  }
  look('after the handover', rest)
  await clock.run(rest, 4.5, () => { handover.firedInPause += drawn(charlie) + drawn(bravo) + flying(bravo) })
  await clock.until(rest, () => flying(bravo) > 0 && drawn(charlie) > 0, 'the defences did not fire again')

  const back = await joinClient(link.to(server.port), 'Alpha', 'f16c', 'BLUE')
  await clock.watch(back, 'Alpha')
  const returned = await fly(back)
  returned.player.state.invincible = true
  place(returned, site('RED', 'sa8'), -2500, 900)
  const all = [returned, bravo, charlie]
  await clock.until(all, () => destroyed(returned).length === 3, 'Alpha did not get the field back')
  await clock.run(all, 2)
  const onReturn = { sameSeat: returned.id === alpha.id, runs: all.map(f => f.client.isSimulator()),
    score: score(back, returned) }
  look('after the return', all)

  bomb(returned, [unitId('RED', 'sa8')])
  await clock.until(all, () => all.every(f => f.client.getMatchState().phase === 'ENDED' && destroyed(f).length === 4),
    'the match did not end')
  await clock.run(all, 1)
  look('at the end', all)
  const winners = all.map(f => f.client.getMatchState().winner)

  return { wrecks, sidesFiring, seenByJoiner, handover, onReturn, winners, moments, clock,
    connected: all.map(f => f.client.isConnected()) }
}

describe('a Ground War that loses its host', () => {
  let played: ReturnType<typeof playHandover> | undefined
  const play = () => (played ??= playHandover())

  it('a late joiner, a handover and a return in one Ground War', async () => {
    const { wrecks, sidesFiring, seenByJoiner, handover, onReturn, winners } = await play()

    expect(sidesFiring).toEqual(['BLUE', 'RED'])
    expect(seenByJoiner).toEqual(wrecks)
    expect(handover.airborne.bravo).toBeGreaterThan(0)
    expect(handover.airborne.charlie).toBeGreaterThan(0)
    expect(handover.newEpoch).toBe(true)
    expect(handover.charlieRuns).toBe(false)
    expect(handover.wrecks).toEqual([wrecks, wrecks])
    expect(handover.left).toEqual([0, 0, 0])
    expect(handover.firedInPause).toBe(0)
    expect(onReturn).toEqual({
      sameSeat: true, runs: [false, true, false], score: { kills: 0, deaths: 0, groundKills: 2 },
    })
    expect(winners).toEqual(['BLUE', 'BLUE', 'BLUE'])
  }, 60_000)

  it('all players see the same field and score at every moment', async () => {
    const { moments } = await play()

    expect(moments.map(m => [m.moment, m.views.length])).toEqual([
      ['after the late join', 3], ['after the handover', 2], ['after the return', 3], ['at the end', 3],
    ])
    for (const { moment, views } of moments) {
      expect(views[0]!.units).toHaveLength(30)
      for (const view of views) expect(view, moment).toEqual(views[0])
    }
    expect(moments.at(-1)!.views[0]!.teamScores).toEqual({ BLUE: 6, RED: 1 })
    expect(moments.at(-1)!.views[0]!.scores.map(s => s.groundKills)).toEqual([3, 1, 0])
  }, 60_000)

  it('nobody exceeds the message limits in a full session', async () => {
    const { clock, connected } = await play()

    for (const who of ['Alpha', 'Bravo', 'Charlie']) {
      expect(clock.busiest(who), who).toBeGreaterThan(0)
      expect(clock.busiest(who), who).toBeLessThanOrEqual(MESSAGES_PER_SEC)
      expect(clock.busiest(who, 'combat-batch'), who).toBeLessThanOrEqual(BATCHES_PER_SEC)
    }
    expect(clock.sent.filter(m => m.bytes > MAX_MESSAGE_BYTES)).toEqual([])
    expect(clock.pings.sent).toBeGreaterThan(0)
    expect(clock.pings.answered).toBe(clock.pings.sent)
    // A message over the size limit closes the connection that sent it.
    expect(connected).toEqual([true, true, true])
  }, 60_000)
})
