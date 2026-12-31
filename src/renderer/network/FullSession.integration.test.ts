/**
 * Whole sessions on one server with its default limits: the real client, server,
 * session code, batcher, BattlefieldSync and AirDefence. Only the renderer, the
 * screens and the sound are stubbed.
 */
import { Scene } from 'three'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { WebSocket as ServerSocket } from 'ws'
import { CasMatch, FAILURE_HOLD_MS, SUCCESS_HOLD_MS } from '../../server/CasMatch'
import { CAS_DEVIATION_KINDS, type ServerMessage } from '../../shared/network/MultiplayerTypes'
import { MAX_MESSAGE_BYTES } from '../../shared/network/validation'
import { coopCasGames, type CoopPilot } from '../../test/coopCas'
import { droppableLink } from '../../test/droppableLink'
import { waitFor } from '../../test/multiplayerClients'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { storesForSelection } from '../data/hardpoints/presetStores'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { HYDRA70_HE } from '../data/weapons/rockets'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { FlightSession } from '../FlightSession'
import type { CasTask } from '../mission/cas/CasCatalog'
import { scoreTeam, toNetPass } from '../mission/cas/teamDebrief'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { applyPlayerSpawn } from '../mission/ScenarioSpawner'
import { CAP_WITH_WINGMAN, getMultiplayerScenario, HEAD_ON_BVR, TIMBER_EDGE } from '../mission/scenarios'
import { SortieStats } from '../mission/SortieStats'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { isAirframeLost } from '../types/damage'
import type { Vec3 } from '../types/common'
import type { FlightResult } from '../types/mission'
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

const { startServer, joinClient, launch, until: flyUntil } = coopCasGames()
const DT = 1 / 60
const STEP_TIMEOUT_MS = 10_000
/** The server's own limits: messages from one client in a second, and combat batches among them. */
const MESSAGES_PER_SEC = 150
const BATCHES_PER_SEC = 20
const NOTICE = 'Host left. Battlefield handed over.'
const UNITS = groundPlacements(GROUND_WAR)
const [TREELINE, COLUMN] = TIMBER_EDGE.cas!.tasks as [CasTask, CasTask]
/** The A-10C's lobby presets carry no air-to-ground stores yet. */
const A10_LOAD = { W1: 'aim9x', W4: 'mk82', E4: 'mk82' }

/** A pilot in his jet, whichever way his sortie was launched. */
interface Seat {
  client: MultiplayerClient
  player: PlayerAircraft
  manager: EntityManager
  session: FlightSession
  id: string
  left(): boolean
  step(): void
  leaveCockpit(): void
}

interface Flight extends Seat {
  hud: { notifyKillScored: Mock }
  dispose(): void
}

const flights: Flight[] = []
const links: Array<Awaited<ReturnType<typeof droppableLink>>> = []

afterEach(() => {
  for (const flight of flights.splice(0)) flight.dispose()
  for (const link of links.splice(0)) link.close()
  vi.restoreAllMocks()
  skewMs = 0
})

const wallClock = Date.now.bind(Date)
let skewMs = 0
/** The time of day jumps ahead, in the server and in every game. */
function skipAhead(ms: number): void {
  skewMs += ms
  vi.spyOn(Date, 'now').mockImplementation(() => wallClock() + skewMs)
}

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

async function backToLobby(flying: Seat[]): Promise<void> {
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
function place(flight: Pick<Seat, 'player'>, site: Vec3, northM: number, aglM: number): void {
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

function score(client: MultiplayerClient, flight: Pick<Seat, 'id'>) {
  const { kills = 0, deaths = 0, groundKills = 0 } = client.getScore(flight.id) ?? {}
  return { kills, deaths, groundKills }
}

/** A Mk-82 from this pilot's bomb system onto each of these units. */
function bomb(flight: Seat, ids: readonly string[]): void {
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
function leftovers({ client, manager, session }: Seat, everyone: Seat[]) {
  const { teamScores, mission } = client.getMatchState()
  return {
    destroyed: manager.getGroundTargets().filter(u => u.state.destroyed).length,
    wrecks: manager.getGroundWrecks().length,
    ledger: client.getGroundSnapshot().filter(([, , destroyed]) => destroyed).length,
    ammo: client.getGroundAmmo().length,
    drawn: manager.remoteGroundFire.getMissiles().length + manager.remoteGroundFire.getRounds().length,
    copies: manager.remoteOrdnance.getCopies().length + manager.remoteOrdnance.getRounds().length,
    teamScores,
    scores: everyone.map(other => score(client, other)),
    // The task, what is done of the mission and the mark.
    mission: mission ?? null,
    passes: session['attackAssessor']?.buildDebrief().passes.length ?? 0,
    untaken: untaken(client),
  }
}

/** What has come for this pilot of the others' weapons and passes, and waits for a flight to take it. */
const untaken = (client: MultiplayerClient) => ({
  weaponFx: client['inboundWeaponFx'].length, reports: client['inboundCasReports'].length,
  checkFire: client['inboundCasCheckFire'], result: client['inboundCasResult'],
})
const NOTHING_UNTAKEN = { weaponFx: 0, reports: 0, checkFire: false, result: null }

const CLEAN = {
  destroyed: 0, wrecks: 0, ledger: 0, ammo: 0, drawn: 0, copies: 0,
  teamScores: { BLUE: 0, RED: 0 },
  scores: [{ kills: 0, deaths: 0, groundKills: 0 }, { kills: 0, deaths: 0, groundKills: 0 }],
  mission: null, passes: 0, untaken: NOTHING_UNTAKEN,
}
/** A CAS mission at its first task. */
const CAS_CLEAN = {
  ...CLEAN, mission: { leg: 0, done: [], bandits: 0, airKills: 0, groundKills: 0, landed: [], landByMs: null },
}

/** The same of the server, which judges the mission. */
function serverLeftovers(cas: CasMatch) {
  const { leg, done, groundKills } = cas.progress
  return { leg, done, groundKills, mark: cas.markAt(Date.now()), passes: cas.resultPasses(), lostJets: cas.lostJets }
}

async function playDogfight(clients: MultiplayerClient[]): Promise<void> {
  vi.mocked(MatchEndScreen).mockClear()
  await begin(clients, DEFAULT_MATCH_SCENARIO_ID, 2)
  const [alpha, bravo] = await takeOff(clients) as [Flight, Flight]
  for (const flight of [alpha, bravo]) expect(leftovers(flight, [alpha, bravo])).toEqual(CLEAN)

  shoot(bravo, alpha.id)
  await tickUntil([alpha, bravo], () => isAirframeLost(alpha.player.damage), 'the missile hit did not reach Alpha')
  respawn(alpha)
  expect(isAirframeLost(alpha.player.damage)).toBe(false)
  await tickUntil([alpha, bravo], () => clients.every(c => c.getMatchState().teamScores.RED === 1),
    'the first kill did not count')
  expect(score(alpha.client, bravo).kills).toBe(1)
  expect(score(bravo.client, alpha).deaths).toBe(1)

  // The server ignores a second death of one pilot within three seconds.
  skipAhead(4000)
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

/** A pilot of a CAS sortie, for the helpers above. Every call he gets is heard out at once. */
const seat = (p: CoopPilot): Seat => ({
  client: p.client, player: p.player, manager: p.em, session: p.flight, id: p.id,
  left: () => p.flight.disposed,
  step() {
    p.radio.finish()
    p.flight.tick(DT)
  },
  leaveCockpit: p.leaveCockpit,
})

/** Timber Edge begins for these pilots. Their flights, and the server's side of the match. */
async function launchCas(clients: MultiplayerClient[]) {
  for (const client of clients) client.updateProfile({ aircraftId: 'a10c' })
  const load = vi.spyOn(CasMatch.prototype, 'load')
  load.mockClear()
  await begin(clients, TIMBER_EDGE.id, 25)
  for (const client of clients) expect(untaken(client)).toEqual(NOTHING_UNTAKEN)
  const pilots: CoopPilot[] = []
  for (const client of clients) {
    pilots.push(await launch(client, TIMBER_EDGE))
    // The brief is not heard out yet: a run that has it gets its mark.
    await flyUntil(pilots, () => clients[0]!.isSimulator(), 'the host never got the battlefield')
  }
  await flyUntil(pilots, () => load.mock.contexts.length > 0 && pilots.every(p => p.em.getRemotePlayers().length === 1),
    'not everyone is in the air')
  return { pilots, cas: load.mock.contexts[0] as CasMatch }
}

/** Everyone hears out what is on the air as time passes, until it holds. */
const casUntil = (pilots: readonly CoopPilot[], predicate: () => boolean, message: string) => flyUntil(pilots, () => {
  for (const pilot of pilots) pilot.radio.finish()
  return predicate()
}, message, STEP_TIMEOUT_MS)

const debriefed = (p: CoopPilot) => p.onComplete.mock.calls.length > 0
const debrief = (p: CoopPilot): FlightResult => p.onComplete.mock.calls[0]![0]
const gradeOf = (passes: ReturnType<typeof debrief>['cas'][], lostJets: number) =>
  scoreTeam(passes.flatMap(own => own!.passes.map(toNetPass)), TIMBER_EDGE.cas!.parUnits, 'success', lostJets)
/** He loses his jet and gets the next one, without the wait. */
async function loseJet(pilots: readonly CoopPilot[], pilot: CoopPilot): Promise<void> {
  pilot.player.state.ejected = true
  await casUntil(pilots, () => pilot.flight.respawning, 'his loss was not noticed')
  pilot.flight.completeRespawn()
  pilot.player.state.invincible = true
}

/** Timber Edge flown to its end by two pilots. `messy`: with a mistake, a lost jet and a bomb left in the air. */
async function playCas(clients: MultiplayerClient[], messy: boolean) {
  const { pilots, cas } = await launchCas(clients)
  const [alpha, bravo] = pilots as [CoopPilot, CoopPilot]
  const seats = pilots.map(seat)
  for (const p of pilots) expect(p.units()).toHaveLength(TREELINE.roster.length)
  for (const each of seats) expect(leftovers(each, seats)).toEqual(CAS_CLEAN)
  expect(serverLeftovers(cas)).toEqual({ leg: 0, done: [], groundKills: 0, mark: null, passes: [], lostJets: 0 })
  for (const p of pilots) expect(p.units().every(u => u.state.hp === u.spec.hpMax)).toBe(true)

  // Both start heading in, so the first mark of this match comes by itself.
  await casUntil(pilots, () => clients.every(c => c.getMatchState().mission!.mark), 'nobody got a mark')
  for (const client of clients) expect(client.getMatchState().mission!.mark!.seq).toBe(1)

  if (messy) {
    bomb(seats[1]!, [TREELINE.roster.find(u => u.role === 'NEUTRAL')!.id])
    await loseJet(pilots, bravo)
  }
  bomb(seats[0]!, TREELINE.targetIds)
  await casUntil(pilots, () => pilots.every(p => p.unit(COLUMN.targetIds[0]!)), 'the second task did not open')
  if (messy) {
    const [north, east, down] = bravo.player.state.positionNED
    bravo.player.bombs.drop(BOMB_SPECS['mk82']!, [north, east, down], [0, 0, 0], [1, 0, 0, 0])
    await casUntil(pilots, () => alpha.em.remoteOrdnance.getCopies().length > 0, 'the bomb did not show')
  }
  bomb(seats[1]!, COLUMN.targetIds)
  await casUntil(pilots, () => clients.every(c => c.getMatchState().mission!.done.length === 2), 'the mission was not won')
  skipAhead(SUCCESS_HOLD_MS)
  await casUntil(pilots, () => pilots.every(debriefed), 'not everybody got a debrief')
  const results = pilots.map(debrief)
  for (const result of results) expect(result).toMatchObject({ outcome: 'success', objectivesCompleted: 2 })
  await backToLobby(seats)
  return results
}

async function pair(bravoSide: Team = 'RED', options?: Parameters<typeof startServer>[0]) {
  const server = await startServer(options)
  const alpha = await joinClient(server.port, 'Alpha', 'f16c', 'BLUE')
  const bravo = await joinClient(server.port, 'Bravo', 'a10c', bravoSide)
  return { server, clients: [alpha, bravo] }
}

/** The CAS sorties run faster than the clock the server counts messages by. Its limits have a test of their own below. */
const FAST = { msgRateLimit: 100_000 }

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

  it('a CAS mission follows a Ground War and is flown again cleanly', async () => {
    const { clients } = await pair('RED', FAST)
    await playGroundWar(clients)
    const first = await playCas(clients, true)
    const second = await playCas(clients, false)

    for (const [results, lostJets] of [[first, 1], [second, 0]] as const) {
      const [alpha, bravo] = results.map(r => r.cas!)
      expect(alpha!.team!.score).toEqual(gradeOf([alpha, bravo], lostJets))
      expect(bravo!.team!.score).toEqual(alpha!.team!.score)
    }
    // The first run's mistake is not in the second's grade.
    expect(first[1]!.cas!.passes.flatMap(p => p.wrongIds)).toHaveLength(1)
    expect(first[0]!.cas!.team!.score!.collateral).toBeLessThan(100)
    expect(second[0]!.cas!.team!.score!.collateral).toBe(100)
  }, 60_000)

  it('sides can be chosen again after a CAS mission', async () => {
    const { clients } = await pair('RED', FAST)
    const [a, b] = clients as [MultiplayerClient, MultiplayerClient]
    const { pilots } = await launchCas(clients)
    const [alpha, bravo] = pilots as [CoopPilot, CoopPilot]
    expect([a, b].map(c => c.getProfile().team)).toEqual(['BLUE', 'BLUE'])
    // Alpha waits in the lobby while Bravo loses the mission: nobody takes what comes for him.
    alpha.leaveCockpit()
    const friendly = bravo.unit(TREELINE.roster.find(u => u.role === 'FRIENDLY')!.id)!
    const [north, east] = friendly.state.positionNED
    bravo.release().impact(north, east + 100)
    await casUntil(pilots, () => untaken(a).reports > 0 && untaken(a).checkFire, 'the team heard nothing of his pass')
    bomb(seat(bravo), [friendly.entityId])
    await casUntil(pilots, () => bravo.wrecks().includes(friendly.entityId), 'the friendly stands')
    skipAhead(FAILURE_HOLD_MS)
    await casUntil(pilots, () => debriefed(bravo) && untaken(a).result !== null, 'the mission was not lost')
    expect(debrief(bravo).outcome).toBe('failure')
    await backToLobby(pilots.map(seat))

    a.setMatchConfig({ ...a.getMatchConfig(), scenarioId: DEFAULT_MATCH_SCENARIO_ID })
    await waitFor(() => b.getMatchConfig().scenarioId === DEFAULT_MATCH_SCENARIO_ID, 'the mission did not change')
    // Back in the jet a single missile brings down.
    a.updateProfile({ aircraftId: 'f16c' })
    b.updateProfile({ team: 'RED' })
    await waitFor(() => a.getRemoteSnapshots()[0]!.profile.team === 'RED', 'Bravo cannot pick a side again')
    // Won by RED, from a kill of one side by the other.
    await playDogfight(clients)
    expect([a, b].map(c => c.getProfile().team)).toEqual(['BLUE', 'RED'])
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
  const uptime = performance.now.bind(performance)
  vi.spyOn(Date, 'now').mockImplementation(() => simMs)
  // A mark ages and a pilot's passes are told by this one.
  vi.spyOn(performance, 'now').mockImplementation(() => simMs)
  const received: Array<{ who: string; message: ServerMessage }> = []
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
      const message = JSON.parse(String(event.data)) as ServerMessage
      if (message.type === 'pong') pings.answered++
      else received.push({ who, message })
    })
    await settle()
  }

  async function frame(flying: Pick<Seat, 'client' | 'step'>[]): Promise<void> {
    simMs += 1000 / 60
    for (const flight of flying) flight.step()
    // Last in its second: a client over the limit would get no answer.
    if (++frames % 60 === 0) {
      for (const flight of flying) if (flight.client['send']({ type: 'ping', t: simMs })) pings.sent++
    }
    const deadline = uptime() + STEP_TIMEOUT_MS
    do {
      await new Promise(resolve => setImmediate(resolve))
    } while (!arrived() && uptime() < deadline)
    expect(arrived(), 'a message never arrived').toBe(true)
  }

  async function until(flying: Pick<Seat, 'client' | 'step'>[], predicate: () => boolean, message: string): Promise<void> {
    const deadline = uptime() + STEP_TIMEOUT_MS
    while (!predicate()) {
      if (uptime() > deadline) throw new Error(`timed out: ${message}`)
      await frame(flying)
    }
  }

  async function run(flying: Pick<Seat, 'client' | 'step'>[], seconds: number, each: () => void = () => {}): Promise<void> {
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

  return { sent, received, pings, settle, watch, frame, until, run, busiest }
}

/** The field and the score as one machine has them. */
function world(flight: Seat, pilots: Pick<Seat, 'id'>[]) {
  return {
    // Every unit of the match: standing with its health, or a wreck.
    units: [...flight.manager.getGroundTargets().map(u => `${u.entityId} ${u.state.hp}`),
      ...destroyed(flight).map(id => `${id} wreck`)].sort(),
    teamScores: flight.client.getMatchState().teamScores,
    scores: pilots.map(p => score(flight.client, p)),
  }
}

/** The units this machine shows as wrecks. */
const destroyed = (flight: Seat): string[] => flight.manager.getGroundWrecks().map(w => w.entityId).sort()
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

const FRIENDLY = TREELINE.roster.find(u => u.role === 'FRIENDLY')!.id
const NEUTRAL = TREELINE.roster.find(u => u.role === 'NEUTRAL')!.id
const GUN = TREELINE.roster.find(u => u.targetId === 'zsu234')!.id

/** From his jet over this unit, a Mk-82 that falls as he flies on. */
function dropOn(pilot: CoopPilot, id: string): void {
  const [north, east] = pilot.unit(id)!.state.positionNED
  pilot.over(north, east)
  pilot.player.bombs.drop(BOMB_SPECS['mk82']!, pilot.player.state.positionNED, [0, 0, 0], [1, 0, 0, 0])
}

/** The mission as this pilot's game has it. */
function casWorld(pilot: CoopPilot, pilots: CoopPilot[]) {
  const { mission } = pilot.client.getMatchState()
  return {
    ...world(seat(pilot), pilots),
    task: pilot.flight.casSync.task,
    open: mission!.leg, done: mission!.done, groundKills: mission!.groundKills,
    remaining: pilot.flight.casTeamDebrief(pilot.flight.casSync, 0).remaining,
    mark: mission!.mark && [mission!.mark.seq, mission!.mark.aimId],
    markedAt: pilot.flight.casMarks?.mark?.originNED ?? null,
  }
}

/**
 * Timber Edge into its second task: a mark, Alpha's mistakes and his lost jet, then
 * Charlie, who joins late. Alpha is the host and runs the battlefield.
 */
async function playToSecondTask() {
  const clock = meter()
  const server = await startServer()
  const pilots: CoopPilot[] = []
  const seats: Seat[] = []
  const moments: Array<{ moment: string; views: Array<ReturnType<typeof casWorld>> }> = []
  const look = (moment: string, present: CoopPilot[]) =>
    moments.push({ moment, views: present.map(p => casWorld(p, pilots)) })
  const join = async (callsign: string) => {
    const client = await joinClient(server.port, callsign, 'a10c')
    await clock.watch(client, callsign)
    return client
  }
  /** Held where he is put. His weapons fly and hit for real. */
  const takeSeat = async (client: MultiplayerClient) => {
    const pilot = await launch(client, TIMBER_EDGE)
    const { player } = pilot
    pilot.flew.mockImplementation((dt, controls, _enemies, _id, units = []) => {
      if (controls.fireGun) player.gun.fire(player.state, player.spec)
      player.gun.update(dt, [], units)
      player.bombs.update(dt, units)
      player.rockets.update(dt, units)
    })
    pilots.push(pilot)
    seats.push(seat(pilot))
    return pilot
  }

  const a = await join('Alpha')
  const b = await join('Bravo')
  await begin([a, b], TIMBER_EDGE.id, 25)
  const alpha = await takeSeat(a)
  await clock.until(seats, () => a.isSimulator(), 'Alpha never got the battlefield')
  const bravo = await takeSeat(b)
  await clock.until(seats, () => pilots.every(p => p.flight.casMarks.mark?.transitSec === 0), 'the mark did not show')
  look('after the mark', pilots)

  // Alpha has a bad pass: his bomb falls on a parked truck, and another goes off beside the friendlies.
  const [north, east] = alpha.unit(FRIENDLY)!.state.positionNED
  dropOn(alpha, NEUTRAL)
  alpha.release().impact(north, east + 100)
  // Then everything at once: the gun and rockets on the air defence gun, and a bomb on the first tank.
  const { player } = alpha
  const site = alpha.unit(GUN)!.state.positionNED
  place(seats[0]!, site, -700, 400)
  player.state.attitudeQuat = [Math.cos(0.26), 0, -Math.sin(0.26), 0]
  const nose: Vec3 = [Math.cos(0.52), 0, Math.sin(0.52)]
  const [tank, lastTank] = TREELINE.targetIds as [string, string]
  alpha.controls.fireGun = true
  await clock.run(seats, 1)
  // One every other step: more than the server would take, each in a message of its own.
  let steps = 0
  await clock.run(seats, 1, () => {
    if (++steps % 2 === 0) player.rockets.fire(HYDRA70_HE, player.state.positionNED, [0, 0, 0], nose)
  })
  alpha.controls.fireGun = false
  alpha.bomb([FRIENDLY], 5)
  dropOn(alpha, tank)
  await clock.until(seats, () => pilots.every(p => [NEUTRAL, GUN, tank].every(id => p.wrecks().includes(id)) &&
    p.unit(FRIENDLY)!.state.hp < p.unit(FRIENDLY)!.spec.hpMax), 'his weapons did not hit')

  player.state.ejected = true
  await clock.until(seats, () => alpha.flight.respawning, 'his loss was not noticed')
  await clock.run(seats, FlightSession['RESPAWN_DELAY_SEC'])
  // The wait runs on the real clock, which on a slow machine is over by now.
  if (alpha.flight.respawning) alpha.flight.completeRespawn()
  player.state.invincible = true
  await clock.run(seats, 1)
  look('after the respawn', pilots)

  dropOn(bravo, lastTank)
  await clock.until(seats, () => pilots.every(p => p.flight.casSync.task === 1), 'the second task did not open')
  dropOn(bravo, COLUMN.targetIds[0]!)
  await clock.until(seats, () => pilots.every(p => p.wrecks().includes(COLUMN.targetIds[0]!) && p.flight.casMarks.mark?.transitSec === 0),
    'the second task did not get going')
  const charlie = await takeSeat(await join('Charlie'))
  await clock.until(seats, () => charlie.flight.casMarks.mark?.transitSec === 0 && pilots.every(p => p.em.getRemotePlayers().length === 2),
    'Charlie did not see the field')
  look('after the late join', pilots)
  return { clock, server, pilots, seats, moments, look, alpha, bravo, charlie }
}

/** The same mission to its end: Alpha goes back to the lobby, and Bravo and Charlie finish it. */
async function playMission() {
  const flown = await playToSecondTask()
  const { clock, seats, look, alpha, bravo, charlie } = flown
  const epoch = bravo.client.getSimEpoch()
  const markBefore = bravo.client.getMatchState().mission!.mark!.seq
  alpha.leaveCockpit()
  const left = alpha.flight.attackAssessor.buildDebrief().passes
  const rest = [bravo, charlie]
  const flying = seats.slice(1)
  await clock.until(flying, () => bravo.client.isSimulator() && rest.every(p => p.client.getNotice() === NOTICE),
    'the battlefield was not handed over')
  await clock.run(flying, 0.5)
  look('after the handover', rest)
  const handover = {
    newEpoch: bravo.client.getSimEpoch() > epoch, runs: rest.map(p => p.client.isSimulator()),
    sameMark: bravo.client.getMatchState().mission!.mark!.seq === markBefore,
  }

  const [, truck, lastTruck] = COLUMN.targetIds as [string, string, string]
  dropOn(bravo, truck)
  dropOn(charlie, lastTruck)
  await clock.until(flying, () => rest.every(p => p.wrecks().includes(truck) && p.wrecks().includes(lastTruck)),
    'the last trucks did not fall')
  await clock.run(flying, SUCCESS_HOLD_MS / 1000)
  await clock.until(flying, () => rest.every(debriefed), 'not everybody got a debrief')
  look('at the end', rest)
  return { ...flown, left, handover, results: rest.map(debrief), connected: flown.pilots.map(p => p.client.isConnected()) }
}

describe('a CAS mission in which everything happens', () => {
  let played: ReturnType<typeof playMission> | undefined
  const play = () => (played ??= playMission())

  it('a mark, a respawn, a late pilot and a handover in one CAS mission', async () => {
    const { pilots, alpha, bravo, charlie, left, handover, results, clock } = await play()

    expect(handover).toEqual({ newEpoch: true, runs: [true, false], sameMark: true })
    // One result and one grade, with the passes of Alpha, who had left, and his lost jet in it.
    expect(left.flatMap((p: { deviations: { kind: string }[] }) => p.deviations.map(d => d.kind)))
      .toEqual(expect.arrayContaining(['WRONG_TARGET', 'DANGER_CLOSE']))
    const [b, c] = results.map(r => r.cas!)
    for (const result of results) expect(result).toMatchObject({ outcome: 'success', objectivesCompleted: 2, objectivesTotal: 2 })
    expect(b!.team!.score).toEqual(gradeOf([{ ...b!, passes: left }, b, c], 1))
    expect(c!.team!.score).toEqual(b!.team!.score)
    for (const p of [bravo, charlie]) expect(p.onComplete).toHaveBeenCalledTimes(1)
    expect(alpha.onComplete).not.toHaveBeenCalled()
    // Charlie came too late for the brief.
    expect(charlie.texts().filter(text => bravo.flight.briefing.lines.some((l: { text: string }) => l.text === text))).toEqual([])

    // Bravo's game was told nothing of what Alpha did wrong, then or at the end.
    const heard = clock.received.filter(m => m.who === 'Bravo').map(m => m.message)
    const atTheEnd = heard.filter(m => m.type === 'cas-result')
    expect(atTheEnd).toHaveLength(1)
    for (const p of pilots) expect(JSON.stringify(atTheEnd)).not.toContain(p.id)
    for (const message of heard) {
      const text = JSON.stringify(message)
      if (message.type !== 'cas-result') for (const kind of CAS_DEVIATION_KINDS) expect(text).not.toContain(kind)
      expect(message.type).not.toBe('cas-passes')
      if (message.type === 'cas-check-fire') expect(Object.keys(message).sort()).toEqual(['startedAtMs', 'type'])
      if (message.type === 'ground-delta' && [NEUTRAL, FRIENDLY].includes(message.id)) {
        expect(message).toMatchObject({ killerId: null, killerScore: null })
      }
    }
    expect(heard.map(m => m.type)).toEqual(expect.arrayContaining(['cas-report', 'cas-check-fire', 'ground-delta', 'weapon-fx']))
  }, 60_000)

  it('all pilots see the same CAS state at every moment', async () => {
    const { moments } = await play()

    expect(moments.map(m => [m.moment, m.views.length])).toEqual([
      ['after the mark', 2], ['after the respawn', 2], ['after the late join', 3], ['after the handover', 2], ['at the end', 2],
    ])
    for (const { moment, views } of moments) for (const view of views) expect(view, moment).toEqual(views[0])
    const [marked, respawned, joined, handedOver, over] = moments.map(m => m.views[0]!)
    expect(marked).toMatchObject({ task: 0, open: 0, mark: [1, expect.any(String)], markedAt: expect.any(Array) })
    expect(respawned!.scores[0]).toEqual({ kills: 0, deaths: 1, groundKills: 2 })
    expect(respawned!.units).toEqual(expect.arrayContaining([`${FRIENDLY} 17.5`, `${NEUTRAL} wreck`]))
    expect(joined).toMatchObject({ task: 1, open: 1, done: ['cas_timber_edge_treeline'], markedAt: expect.any(Array) })
    // A handover changes nothing of it but the battlefield's owner.
    expect({ ...handedOver, scores: null }).toEqual({ ...joined, scores: null })
    expect(over).toMatchObject({ open: 1, done: ['cas_timber_edge_treeline', 'cas_timber_edge_column'], remaining: [] })
  }, 60_000)

  it('nobody exceeds the message limits in a CAS mission', async () => {
    const { clock, connected } = await play()

    for (const who of ['Alpha', 'Bravo', 'Charlie']) {
      expect(clock.busiest(who), who).toBeGreaterThan(0)
      expect(clock.busiest(who), who).toBeLessThanOrEqual(MESSAGES_PER_SEC)
      for (const [type, limit] of Object.entries({ 'combat-batch': BATCHES_PER_SEC, 'weapon-fx': 20, 'cas-report': 2, 'cas-passes': 4 })) {
        expect(clock.busiest(who, type), `${who} ${type}`).toBeLessThanOrEqual(limit)
      }
    }
    // They were all in it.
    for (const type of ['weapon-fx', 'cas-mark-request', 'cas-report', 'cas-check-fire', 'cas-passes', 'combat-batch']) {
      expect(clock.busiest('Alpha', type), type).toBeGreaterThan(0)
    }
    expect(clock.sent.filter(m => m.bytes > MAX_MESSAGE_BYTES)).toEqual([])
    expect(clock.pings.sent).toBeGreaterThan(0)
    expect(clock.pings.answered).toBe(clock.pings.sent)
    // A message over the size limit closes the connection that sent it.
    expect(connected).toEqual([true, true, true])
  }, 60_000)

  it('a CAS mission stopped by the host ends incomplete for everyone', async () => {
    const { server, alpha, bravo, charlie } = await playToSecondTask()
    const rest = [bravo, charlie]
    const standing = rest.map(p => p.flight.casTeamDebrief(p.flight.casSync, 0))
    // As his game does it: out of the session, and the server with it.
    alpha.flight.dispose()
    // Back to the real clock, which the wait goes by.
    vi.restoreAllMocks()
    await server.close()
    await waitFor(() => rest.every(debriefed), 'not everybody got a debrief')
    for (const [i, pilot] of rest.entries()) {
      expect(pilot.onMultiplayerFailed).not.toHaveBeenCalled()
      expect(debrief(pilot)).toMatchObject({
        outcome: 'aborted', incomplete: true, sessionNotice: 'The host ended the session.',
        cas: { passes: standing[i]!.passes, remaining: standing[i]!.remaining, team: { score: null } },
      })
    }
    expect(standing[0]!.passes).toHaveLength(2)
    expect(standing[1]!.remaining).toEqual(standing[0]!.remaining)
  }, 60_000)
})
