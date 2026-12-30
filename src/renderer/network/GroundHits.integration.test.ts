import { Scene } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { GroundLedger } from '../../server/GroundLedger'
import { settle } from '../../test/casSession'
import { defenceGames, type Game } from '../../test/defenceGame'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent } from '../combat/CombatEvents'
import { createSeededRng } from '../combat/rng'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { CBU87, MK82 } from '../data/weapons/bombs'
import { HYDRA70_HE } from '../data/weapons/rockets'
import { SAM_IR } from '../data/weapons/samMissiles'
import { T90, URAL } from '../data/groundTargets/catalog'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { FlightSession } from '../FlightSession'
import { neutralControls } from '../input/neutralControls'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { spawnScenario } from '../mission/ScenarioSpawner'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { MissileSystem } from '../weapons/MissileSystem'
import type { AircraftSpec } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { BattlefieldSync } from './BattlefieldSync'
import { CombatBatcher } from './CombatBatcher'
import { WeaponFxBatcher } from './WeaponFxBatcher'
import type { MultiplayerClient } from './MultiplayerClient'
import type { GroundDelta, GroundHit } from './MultiplayerTypes'

const { startServer, joinClient } = multiplayerClients()
const field = defenceGames()
const UNITS = groundPlacements(GROUND_WAR)

function unitId(side: 'BLUE' | 'RED', unitType: string, nth = 0): string {
  return UNITS.filter(unit => unit.team === side && unit.unitType === unitType)[nth]!.id
}

const bombHit = (targetId: string, raw = 100): GroundHit => ({ targetId, kind: 'BOMB', raw, rounds: 1 })

/** Ground War, started by BLUE, who is flying as the host of a real session is. */
async function startGroundWar() {
  const server = await startServer()
  const blue = await joinClient(server.port, 'Blue', 'f16c', 'BLUE')
  const red = await joinClient(server.port, 'Red', 'f16c', 'RED')
  blue.setMatchConfig({ ...blue.getMatchConfig(), mode: 'TDM', scenarioId: GROUND_WAR.id })
  await waitFor(() => red.getMatchConfig().scenarioId === GROUND_WAR.id, 'the scenario did not reach the guest')
  blue.startMatch()
  await waitFor(() => [blue, red].every(c => c.getMatchState().phase === 'LIVE'), 'Ground War did not start')
  pushState(blue, [-15000, 0, -5000])
  await waitFor(() => blue.isSimulator(), 'the host never got the battlefield')
  return { server, blue, red }
}

function buildWorld(client: MultiplayerClient) {
  const scene = new Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  Object.assign(player.state, { positionNED: [0, 0, -5000], velocityNED: [250, 0, 0] })
  const manager = new EntityManager(scene, player)
  manager.setLocalTeam(client.getProfile().team!)
  spawnScenario(GROUND_WAR, manager, player, { multiplayer: true, suppressAI: !client.isHost() })
  const deaths: Array<{ id: string; killerId: string | null }> = []
  manager.combatEvents.on('DESTROYED', e => { deaths.push({ id: e.targetId, killerId: e.killerId }) })
  return { manager, player, deaths, sync: new BattlefieldSync(manager, LOCAL_PLAYER_SOURCE_ID) }
}

/** Everything the server has confirmed to this client so far. */
function inbox(client: MultiplayerClient) {
  const seen: GroundDelta[] = []
  return () => {
    seen.push(...client.consumeGroundDeltas())
    return seen
  }
}

it('a confirmed loss becomes a wreck for every player', async () => {
  const { blue, red } = await startGroundWar()
  const pilots = [blue, red].map(client => ({ client, world: buildWorld(client), read: inbox(client) }))
  const truck = unitId('RED', 'ural')
  try {
    blue.sendGroundManifest(UNITS)
    blue.sendCombatBatch({ ground: [bombHit(truck)] })
    await waitFor(() => pilots.every(p => p.read().length > 0), 'the server sent no ground change')

    for (const { client, world, read } of pilots) {
      expect(read()).toEqual([{ id: truck, hp: 0, destroyed: true, killerId: blue.getLocalPlayerId(), kind: 'BOMB' }])
      world.sync.sync(read(), client.getLocalPlayerId())
      world.manager.update(1 / 60, world.player)
      expect(world.manager.getGroundTargets().map(u => u.entityId)).not.toContain(truck)
      expect(world.manager.getGroundWrecks().map(w => w.entityId)).toEqual([truck])
    }
    const [own, other] = pilots.map(p => p.world)
    expect(other!.manager.getGroundWrecks()[0]!.positionNED).toEqual(own!.manager.getGroundWrecks()[0]!.positionNED)
    expect(own!.deaths).toEqual([{ id: truck, killerId: LOCAL_PLAYER_SOURCE_ID }])
    expect(other!.deaths).toEqual([{ id: truck, killerId: blue.getLocalPlayerId() }])
    expect(own!.manager.playerGroundKillCount).toBe(1)
    expect(other!.manager.playerGroundKillCount).toBe(0)
  } finally {
    for (const { world } of pilots) {
      world.manager.dispose()
      world.player.dispose()
    }
  }
})

it('accepts one unit list from the host and refuses the rest', async () => {
  const { blue, red } = await startGroundWar()
  const truck = unitId('RED', 'ural')
  const unlisted = unitId('RED', 'ural', 1)
  const marker = unitId('RED', 'ural', 2)
  const one = UNITS.find(unit => unit.id === truck)!
  const extra = (count: number) => Array.from({ length: count }, (_, i) => ({ ...one, id: `gt:ground_war:extra:${i}` }))
  const read = inbox(blue)

  // Each of these holds the truck: had any been taken, the hit below would count.
  blue.sendGroundManifest([{ ...one, unitType: 'battleship' }])
  blue.sendGroundManifest([{ ...one, unitType: 'toString' }])
  blue.sendGroundManifest([one, one])
  blue.sendGroundManifest([one, { ...one, id: 'gt:dogfight:main:0' }])
  blue.sendGroundManifest([one, ...extra(64)])
  red.sendGroundManifest([one])
  red.updateProfile({ callsign: 'Checked' })
  await waitFor(() => blue.getRemoteSnapshots()[0]?.profile.callsign === 'Checked', 'the guest was not heard')
  blue.sendCombatBatch({ ground: [bombHit(truck)] })

  blue.sendGroundManifest(UNITS.filter(unit => unit.id !== unlisted))
  blue.sendGroundManifest(UNITS)
  blue.sendCombatBatch({ ground: [bombHit(unlisted), bombHit(marker)] })
  await waitFor(() => read().length > 0, 'the server sent no ground change')
  expect(read().map(change => change.id)).toEqual([marker])
})

it('two hits on the same truck make one kill', async () => {
  const { server, blue, red } = await startGroundWar()
  const wingman = await joinClient(server.port, 'Blue 2', 'f16c', 'BLUE')
  const [truck, first, second, listed] = [0, 1, 2, 3].map(nth => unitId('RED', 'ural', nth)) as [string, string, string, string]
  pushState(wingman, [-15000, 200, -5000])
  const inboxes = [blue, wingman, red].map(inbox)
  blue.sendGroundManifest(UNITS)
  blue.sendCombatBatch({ ground: [bombHit(listed)] })
  await waitFor(() => inboxes.every(read => read().length === 1), 'the server took no unit list')

  // Each pilot's second entry shows that the server has handled his first.
  blue.sendCombatBatch({ ground: [bombHit(truck), bombHit(first)] })
  wingman.sendCombatBatch({ ground: [bombHit(truck), bombHit(second)] })
  await waitFor(() => inboxes.every(read => [first, second].every(id => read().some(c => c.id === id))),
    'the server did not handle both pilots')

  const kills = inboxes.map(read => read().filter(change => change.id === truck))
  expect(kills[0]).toHaveLength(1)
  expect([blue.getLocalPlayerId(), wingman.getLocalPlayerId()]).toContain(kills[0]![0]!.killerId)
  expect(kills[1]).toEqual(kills[0])
  expect(kills[2]).toEqual(kills[0])

  const ledger = new GroundLedger()
  ledger.load(UNITS)
  const near = (id: string) => ({ id, team: 'BLUE' as const, positionNED: UNITS.find(u => u.id === truck)!.positionNED })
  expect(ledger.applyHit(bombHit(truck), near('first'), false)).toMatchObject({ destroyed: true, killerId: 'first' })
  expect(ledger.applyHit(bombHit(truck), near('second'), false)).toBeNull()
  // A truck has 25 hit points; 250 rounds of 0.1 leave only rounding behind.
  const round: GroundHit = { targetId: listed, kind: 'GUN_HEI', raw: 0.1, rounds: 1 }
  const changes = Array.from({ length: 250 }, () => ledger.applyHit(round, near('gunner'), false))
  expect(changes.at(-1)).toMatchObject({ hp: 0, destroyed: true })
})

const DT = 1 / 60

/** One pilot's flight: the real weapons, event bus and session sync, with no screen. */
function fly(client: MultiplayerClient | null, spec: AircraftSpec = F16C) {
  const scene = new Scene()
  const player = new PlayerAircraft(spec, [], scene, true, false)
  Object.assign(player.state, { positionNED: [0, 0, -5000], velocityNED: [250, 0, 0] })
  const manager = new EntityManager(scene, player)
  const bus = new CombatEventBus(() => 0)
  player.setCombatEventBus(bus, LOCAL_PLAYER_SOURCE_ID)
  manager.setCombatEventBus(bus)
  if (client) manager.setLocalTeam(client.getProfile().team!)
  spawnScenario(GROUND_WAR, manager, player,
    client ? { multiplayer: true, suppressAI: !client.isHost() } : {})
  const batcher = new CombatBatcher()
  const session: FlightSession = Object.assign(Object.create(FlightSession.prototype), {
    multiplayer: client, multiplayerConfig: { mode: client ? 'join' : 'single' },
    localNetworkId: client?.getLocalPlayerId() ?? null, scenario: GROUND_WAR, player, entityManager: manager,
    combatBatcher: batcher, weaponFxBatcher: new WeaponFxBatcher(), trackedAIIds: new Set(), _aiIdSwap: new Set(), trackedRemoteIds: new Set(),
    aiSendAccumSec: 0, aiCmSync: new Map(), reportedAIDeaths: new Set(), aiLastDamageBy: new Map(),
    hud: {
      setLocalNetworkId() {}, setScoreboard() {}, notifyKill() {}, notifyKillScored() {}, setLinkQuality() {},
      setMatchStatus() {}, acknowledgeDamage() {}, setEjectionView() {},
    },
    // The kill confirmation: radio call, sound and replay mark.
    transmit() {}, audioManager: { play() {} }, replay: { mark() {} },
    // What the session needs to hand the pilot a new jet, at the scenario's start point.
    sceneManager: { scene }, cameraManager: { setOverrideFocus() {} }, seenInboundMissileIds: new Set(),
    multiplayerSpawnInput: () => null,
  })
  const hits: Array<Extract<CombatEvent, { kind: 'HIT' }>> = []
  bus.on('HIT', e => {
    hits.push(e)
    session['replicateLocalHit'](e)
  })
  const unit = (id: string) => manager.getGroundTargets().find(u => u.entityId === id)
  return {
    player, manager, batcher, hits, unit,
    respawn: () => session['completeRespawn'](),
    tick() {
      manager.update(DT, player)
      session['syncSessionEvents'](DT)
    },
    /** A real Mk-82, armed, a metre above the ground beside the unit. */
    bomb(id: string, offsetM: number): Vec3 {
      const [n, e] = unit(id)!.state.positionNED
      const at: Vec3 = [n + offsetM, e, -getTerrainHeightAtNED([n + offsetM, e, 0]) - 0.2]
      player.bombs.drop({ ...MK82, armingSec: 0 }, at, [0, 0, 30], [1, 0, 0, 0])
      player.bombs.update(DT, manager.getGroundTargets())
      return at
    },
    dispose() {
      manager.dispose()
      player.dispose()
    },
  }
}

/** Run both games until the predicate holds. */
async function flyUntil(games: ReadonlyArray<ReturnType<typeof fly>>, predicate: () => boolean, message: string) {
  await waitFor(() => {
    for (const game of games) game.tick()
    return predicate()
  }, message)
}

/** Raw Mk-82 splash damage at a horizontal distance from the unit. */
const splash = (distanceM: number) => MK82.damageAtCenter * (1 - distanceM / MK82.lethalRadiusM) * 0.85

const wrecks = (game: ReturnType<typeof fly>) => game.manager.getGroundWrecks().map(w => w.entityId)

it('a bombed truck becomes a wreck for every player', async () => {
  const { blue, red } = await startGroundWar()
  const games = [fly(blue), fly(red)] as const
  const truck = unitId('RED', 'ural')
  const sent = vi.spyOn(blue, 'sendCombatBatch')
  try {
    for (const game of games) game.tick()
    games[0].bomb(truck, 5)
    await flyUntil(games, () => games.every(game => wrecks(game).includes(truck)), 'no wreck in both games')

    const entry = sent.mock.calls.flatMap(([batch]) => batch.ground ?? []).find(hit => hit.targetId === truck)!
    expect(entry).toMatchObject({ kind: 'BOMB', rounds: 1 })
    expect(entry.raw).toBeCloseTo(splash(5), 6)
    expect(games[0].manager.playerGroundKillCount).toBe(1)
    expect(games[1].manager.playerGroundKillCount).toBe(0)
  } finally {
    for (const game of games) game.dispose()
  }
})

it('a unit keeps its health until the server confirms the hit', async () => {
  const { blue, red } = await startGroundWar()
  const games = [fly(blue), fly(red)] as const
  const tank = unitId('RED', 't90')
  // Far enough out to hurt the tank without killing it.
  const offsetM = MK82.lethalRadiusM * (1 - 50 / (MK82.damageAtCenter * 0.85))
  try {
    for (const game of games) game.tick()
    games[0].bomb(tank, offsetM)

    const own = games[0].unit(tank)!
    expect(own.state.hp).toBe(own.spec.hpMax)
    // The hit is announced at once, with the loss after armour, for the hit marker.
    const hit = games[0].hits.find(e => e.targetId === tank)!
    expect(hit.damage).toBeCloseTo(50, 6)
    await flyUntil(games, () => games.every(game => game.unit(tank)!.state.hp < own.spec.hpMax), 'no health change')
    for (const game of games) {
      expect(game.unit(tank)!.state.hp).toBeCloseTo(own.spec.hpMax - 50, 6)
      expect(wrecks(game)).not.toContain(tank)
    }
  } finally {
    for (const game of games) game.dispose()
  }
})

it('a cluster bomb reports every unit it hit', async () => {
  const { blue, red } = await startGroundWar()
  const games = [fly(blue), fly(red)] as const
  const trucks = [0, 1, 2, 3].map(nth => unitId('RED', 'ural', nth))
  const sent = vi.spyOn(blue, 'sendCombatBatch')
  try {
    for (const game of games) game.tick()
    // Parked together in the bomber's world, so one dispenser covers all four.
    const [n, e] = games[0].unit(trucks[0]!)!.state.positionNED
    trucks.forEach((id, i) => {
      const p = games[0].unit(id)!.state.positionNED
      games[0].unit(id)!.state.positionNED = [n + (i < 2 ? -12 : 12), e + (i % 2 ? -12 : 12), p[2]]
    })
    const { bombs } = games[0].player
    bombs.setRng(createSeededRng(7))
    // The bomblet disc is laid out along the direction of travel, so give it a little.
    bombs.drop({ ...CBU87, armingSec: 0 }, [n, e, -getTerrainHeightAtNED([n, e, 0]) - 440], [1, 0, 50], [1, 0, 0, 0])
    for (let t = 0; t < 40 && bombs.outstandingCount > 0; t += DT) bombs.update(DT, games[0].manager.getGroundTargets())
    const hurt = (game: ReturnType<typeof fly>, id: string) => (game.unit(id)?.state.hp ?? 0) < URAL.hpMax
    await flyUntil(games, () => games.every(game => trucks.every(id => hurt(game, id))), 'not every truck was hurt')
    // A loss confirmed in that last tick turns into its wreck on the next.
    for (const game of games) game.tick()

    const reported = sent.mock.calls.flatMap(([batch]) => batch.ground ?? [])
    expect(reported.map(hit => hit.targetId).sort()).toEqual([...trucks].sort())
    expect(reported.every(hit => hit.kind === 'CLUSTER' && hit.rounds === 1 && hit.raw > 0)).toBe(true)
    // A truck is soft: each loses its own reported damage times 1.5, in both games.
    for (const { targetId, raw } of reported) {
      const left = URAL.hpMax - raw * 1.5
      for (const game of games) {
        if (left <= 0) expect(wrecks(game)).toContain(targetId)
        else expect(game.unit(targetId)!.state.hp).toBeCloseTo(left, 6)
      }
    }
  } finally {
    for (const game of games) game.dispose()
  }
})

it('a bomb in single player still removes health at once', () => {
  const game = fly(null)
  const tank = game.manager.getGroundTargets().find(u => u.spec.id === 't90')!
  try {
    game.bomb(tank.entityId, MK82.lethalRadiusM * (1 - 50 / (MK82.damageAtCenter * 0.85)))
    expect(tank.state.hp).toBeCloseTo(tank.spec.hpMax - 50, 6)
    expect(game.batcher.flushNow()).toBeNull()
  } finally {
    game.dispose()
  }
})

/** The nose straight down, so that a burst falls on the unit below. */
const NOSE_DOWN: [number, number, number, number] = [Math.SQRT1_2, 0, -Math.SQRT1_2, 0]

/** Hold the real trigger above the unit until `rounds` have left the gun, then let them land. */
function strafe(game: ReturnType<typeof fly>, id: string, rounds: number): void {
  const [n, e, d] = game.unit(id)!.state.positionNED
  const { player, manager } = game
  Object.assign(player.state, { positionNED: [n, e, d - 200], velocityNED: [0, 0, 0], attitudeQuat: [...NOSE_DOWN] })
  player.gun.setRng(createSeededRng(3))
  const left = player.gun.roundsRemaining - rounds
  // Short steps, so that no step fires two rounds.
  while (player.gun.roundsRemaining > left) {
    player.gun.fire(player.state, player.spec)
    player.gun.update(1 / 600, [], manager.getGroundTargets())
  }
  while (player.gun.activeRoundCount > 0) player.gun.update(DT, [], manager.getGroundTargets())
}

it('a gun burst removes the same health on the server as in single player', async () => {
  const tank = unitId('RED', 't90')
  const solo = fly(null, A10C)
  const { blue, red } = await startGroundWar()
  const games = [fly(blue, A10C), fly(red)] as const
  const sent = vi.spyOn(blue, 'sendCombatBatch')
  try {
    strafe(solo, tank, 30)
    const left = solo.unit(tank)!.state.hp
    expect(left).toBeLessThan(T90.hpMax - 20)

    for (const game of games) game.tick()
    strafe(games[0], tank, 30)
    pushState(blue, games[0].player.state.positionNED)
    await flyUntil(games, () => games.every(game => Math.abs(game.unit(tank)!.state.hp - left) < 1e-6),
      'the server did not remove what single player removes')

    const reported = sent.mock.calls.flatMap(([batch]) => batch.ground ?? [])
    expect(reported.reduce((total, hit) => total + hit.rounds, 0)).toBe(30)
    expect(new Set(reported.map(hit => hit.kind))).toEqual(new Set(['GUN_API', 'GUN_HEI']))
  } finally {
    for (const game of [solo, ...games]) game.dispose()
  }
})

it('rockets destroy shared units for every player', async () => {
  const { blue, red } = await startGroundWar()
  const games = [fly(blue), fly(red)] as const
  const carriers = [0, 1].map(nth => unitId('RED', 'bmp2', nth))
  const sent = vi.spyOn(blue, 'sendCombatBatch')
  try {
    for (const game of games) game.tick()
    const { player, manager } = games[0]
    // Two rockets for each: one does not kill.
    for (const id of carriers) {
      const [n, e, d] = games[0].unit(id)!.state.positionNED
      for (let i = 0; i < 2; i++) player.rockets.fire(HYDRA70_HE, [n, e, d - 300], [0, 0, 0], [0, 0, 1])
    }
    for (let t = 0; t < 25 && player.rockets.getRockets().length > 0; t += DT) {
      player.rockets.update(DT, manager.getGroundTargets())
    }
    pushState(blue, [...games[0].unit(carriers[0]!)!.state.positionNED])
    await flyUntil(games, () => games.every(game => carriers.every(id => wrecks(game).includes(id))),
      'no wrecks in both games')

    const reported = sent.mock.calls.flatMap(([batch]) => batch.ground ?? [])
    expect(new Set(reported.map(hit => hit.targetId))).toEqual(new Set(carriers))
    expect(reported.every(hit => hit.kind === 'ROCKET')).toBe(true)
    expect(reported.reduce((total, hit) => total + hit.rounds, 0)).toBe(4)
  } finally {
    for (const game of games) game.dispose()
  }
})

/** A real Maverick from 1,500 m short of the unit, flown until it is spent. */
function maverick(game: ReturnType<typeof fly>, id: string): void {
  const target = game.unit(id)!
  const [n, e, d] = target.state.positionNED
  const { player, manager } = game
  const pitch = -Math.atan2(300, 1500)
  Object.assign(player.state, {
    positionNED: [n - 1500, e, d - 300], velocityNED: [250, 0, 0],
    attitudeQuat: [Math.cos(pitch / 2), 0, Math.sin(pitch / 2), 0],
  })
  player.missiles.launch('agm65', player.state, id, 'player', [n, e, d], [0, 0, 0])
  for (let t = 0; t < 30 && player.missiles.getMissiles().length > 0; t += DT) {
    player.missiles.update(DT, player.state, [], player, undefined, manager.getGroundTargets())
  }
}

it('a Maverick destroys a shared tank for every player', async () => {
  const tank = unitId('RED', 't90')
  const solo = fly(null)
  const { blue, red } = await startGroundWar()
  const games = [fly(blue), fly(red)] as const
  const sent = vi.spyOn(blue, 'sendCombatBatch')
  try {
    maverick(solo, tank)
    expect(solo.hits.filter(hit => hit.targetId === tank)).toHaveLength(1)
    expect(solo.unit(tank)!.state.destroyed).toBe(true)

    for (const game of games) game.tick()
    maverick(games[0], tank)
    pushState(blue, games[0].player.state.positionNED)
    await flyUntil(games, () => games.every(game => wrecks(game).includes(tank)), 'no wreck in both games')

    const reported = sent.mock.calls.flatMap(([batch]) => batch.ground ?? [])
    expect(reported).toEqual([expect.objectContaining({ targetId: tank, kind: 'AGM', rounds: 1 })])
    expect(games[0].manager.playerGroundKillCount).toBe(1)
  } finally {
    for (const game of [solo, ...games]) game.dispose()
  }
})

it('only the local pilot\'s hits are reported', async () => {
  const { blue } = await startGroundWar()
  const game = fly(blue)
  const sent = vi.spyOn(blue, 'sendCombatBatch')
  const ai = new MissileSystem(new Scene())
  ai.setCombatEventSink(e => game.manager.combatEvents.emit(e))
  /** Put a missile into the ground 3 m from a unit, past its arming time. */
  const land = (system: MissileSystem, weaponId: string, shooterId: string, id: string) => {
    const { player, manager } = game
    system.launch(weaponId, player.state, 'no_such_target', shooterId)
    const missile = system.getMissiles().at(-1)!
    const [n, e] = game.unit(id)!.state.positionNED
    Object.assign(missile, {
      ageSec: 1, burnActive: false, velocityNED: [0, 0, 30],
      positionNED: [n + 3, e, -getTerrainHeightAtNED([n + 3, e, 0]) - 0.2],
    })
    system.update(DT, player.state, [], player, undefined, manager.getGroundTargets())
  }
  try {
    game.tick()
    const [own, sam, wingman] = [0, 1, 2].map(nth => unitId('RED', 'ural', nth)) as [string, string, string]
    land(game.manager['samMissiles'], SAM_IR.id, 'sam_site_1', sam)
    land(ai, 'agm65', 'ai_1', wingman)
    land(game.player.missiles, 'agm65', 'player', own)
    for (let frame = 0; frame < 12; frame++) game.tick()

    expect(new Set(game.hits.map(hit => hit.shooterId))).toEqual(new Set(['sam_site_1', 'ai_1', 'player']))
    expect(sent.mock.calls.flatMap(([batch]) => batch.ground ?? []).map(hit => hit.targetId)).toEqual([own])
  } finally {
    game.dispose()
  }
})

it('a bomb still counts after its pilot was shot down', async () => {
  const { blue, red } = await startGroundWar()
  const games = [fly(blue), fly(red)] as const
  const [out, back] = [0, 1].map(nth => unitId('RED', 'ural', nth)) as [string, string]
  const { player, manager } = games[0]
  /** The jet's own update, as the session runs it every tick. */
  const fall = (sec: number) => {
    for (let t = 0; t < sec; t += DT) player.update(DT, neutralControls(), [], undefined, manager.getGroundTargets())
  }
  /** A Mk-82 from high enough that the fall outlasts the wait for a new jet, then the pilot is shot down. */
  const dropAndLoseTheJet = (id: string) => {
    const [n, e, d] = games[0].unit(id)!.state.positionNED
    player.bombs.drop({ ...MK82, armingSec: 0 }, [n, e, d - 2000], [0, 0, 0], [1, 0, 0, 0])
    player.eject(false)
    pushState(blue, [...player.state.positionNED], { ejected: true })
    fall(5)
  }
  const gone = (id: string) => games.every(game => wrecks(game).includes(id))
  try {
    for (const game of games) game.tick()
    // Lands while he is still out.
    dropAndLoseTheJet(out)
    fall(30)
    await flyUntil(games, () => gone(out), 'the bomb of a pilot under his parachute never counted')

    // Lands after he has his new jet.
    games[0].respawn()
    dropAndLoseTheJet(back)
    games[0].respawn()
    pushState(blue, [...player.state.positionNED])
    fall(30)
    await flyUntil(games, () => gone(back), 'the new jet took the falling bomb away')
    expect(manager.playerGroundKillCount).toBe(2)
  } finally {
    for (const game of games) game.dispose()
  }
})

describe('a guest who does not run the battlefield', () => {
  const WEAPONS = ['gun', 'bomb', 'rockets', 'maverick'] as const
  type Weapon = typeof WEAPONS[number]
  const KINDS: Record<Weapon, readonly string[]> = {
    gun: ['GUN_API', 'GUN_HEI'], bomb: ['BOMB'], rockets: ['ROCKET'], maverick: ['AGM'],
  }

  /** Let one real attack on the truck go; the trigger to hold, for the gun. */
  function attack({ player }: Game, weapon: Weapon, truckId: string, at: Vec3): (() => void) | null {
    const { state, spec } = player
    const [n, e, d] = at
    if (weapon === 'maverick') {
      player.missiles.launch('agm65', state, truckId, LOCAL_PLAYER_SOURCE_ID, [n, e, d], [0, 0, 0])
    } else if (weapon === 'bomb') {
      player.bombs.drop(MK82, state.positionNED, state.velocityNED, state.attitudeQuat)
    } else if (weapon === 'rockets') {
      for (let i = 0; i < 3; i++) player.rockets.fire(HYDRA70_HE, state.positionNED, state.velocityNED, [0, 0, 1])
    } else return () => player.gun.fire(state, spec)
    return null
  }

  /** The guest destroys one truck with each weapon, as the machine that runs the battlefield and a third pilot look on. */
  async function fourAttacks() {
    const { server, host, guest: third } = await field.groundWar()
    const guest = await field.game(await joinClient(server.port, 'Hog', 'a10c', 'BLUE'), A10C)
    const games = [host, guest, third]
    const guestId = guest.client.getLocalPlayerId()!
    const { player, manager } = guest
    player.setCombatEventBus(manager.combatEvents, LOCAL_PLAYER_SOURCE_ID)
    player.gun.setRng(createSeededRng(3))
    player.rockets.setRng(createSeededRng(3))
    // The defences are not part of this.
    vi.spyOn(host.manager.airDefence, 'tick').mockImplementation(() => {})
    const sent = games.map(game => vi.spyOn(game.client, 'sendCombatBatch'))
    const killers = games.map(game => {
      const by: Array<string | null> = []
      game.manager.combatEvents.on('DESTROYED', e => { by.push(e.killerId) })
      return by
    })
    // The server counts messages by the clock, which has to run with the games.
    let nowMs = Date.now()
    const now = vi.spyOn(Date, 'now').mockImplementation(() => nowMs)
    /** One step of every game, the shooter's weapons and the network. */
    const step = async () => {
      nowMs += 1000 * DT
      const units = manager.getGroundTargets()
      player.gun.update(DT, [], units)
      player.bombs.update(DT, units)
      player.rockets.update(DT, units)
      player.missiles.update(DT, player.state, [], player, undefined, units)
      for (const game of games) {
        game.tick()
        game.manager.update(DT, game.player)
      }
      await settle()
    }
    const copies = () => {
      const { remoteOrdnance } = host.manager
      const shooter = host.manager.getRemotePlayers().find(jet => jet.entityId === guestId)
      return remoteOrdnance.getRounds().length + remoteOrdnance.getCopies().length + (shooter?.getNetMissiles().length ?? 0)
    }
    const trucks = WEAPONS.map((_, nth) => unitId('RED', 'ural', nth))
    const drawn: Record<string, number> = {}
    for (const [i, weapon] of WEAPONS.entries()) {
      const at = manager.getGroundTargets().find(u => u.entityId === trucks[i])!.state.positionNED
      const [n, e, d] = at
      const pitch = -Math.atan2(300, 1500)
      Object.assign(player.state, weapon === 'maverick'
        ? { positionNED: [n - 1500, e, d - 300], velocityNED: [250, 0, 0], attitudeQuat: [Math.cos(pitch / 2), 0, Math.sin(pitch / 2), 0] }
        : { positionNED: [n, e, d - 300], velocityNED: [0, 0, 0], attitudeQuat: [...NOSE_DOWN] })
      // The session has to see him there first.
      for (let t = 0; t < 0.5; t += DT) await step()
      const trigger = attack(guest, weapon, trucks[i]!, at)
      drawn[weapon] = 0
      const lost = () => games.every(game => game.manager.getGroundWrecks().some(w => w.entityId === trucks[i]))
      for (let t = 0; t < 30 && !lost(); t += DT) {
        if (t < 0.5) trigger?.()
        await step()
        drawn[weapon] = Math.max(drawn[weapon]!, copies())
      }
      // Whatever was still in the air comes down.
      for (let t = 0; t < 2; t += DT) await step()
    }
    now.mockRestore()
    return { games, guestId, trucks, killers, drawn, entries: sent.map(s => s.mock.calls.flatMap(([batch]) => batch.ground ?? [])) }
  }

  it('a guest destroys shared units with the gun, bombs, rockets and Mavericks', async () => {
    const { games: [host, guest, third], guestId, trucks, killers, entries } = await fourAttacks()
    expect(host!.client.isSimulator()).toBe(true)
    for (const game of [host!, guest!, third!]) {
      expect(game.manager.getGroundWrecks().map(w => w.entityId).sort()).toEqual([...trucks].sort())
    }
    expect(killers).toEqual([guestId, LOCAL_PLAYER_SOURCE_ID, guestId].map(id => Array(4).fill(id)))
    expect(guest!.client.getScore(guestId)?.groundKills).toBe(4)
    // Each by its own weapon.
    for (const [i, weapon] of WEAPONS.entries()) {
      const kinds = new Set(entries[1]!.filter(hit => hit.targetId === trucks[i]).map(hit => hit.kind))
      expect(kinds.size).toBeGreaterThan(0)
      for (const kind of kinds) expect(KINDS[weapon]).toContain(kind)
    }
  })

  it('only the shooter\'s game reports the damage', async () => {
    const { drawn, entries, trucks } = await fourAttacks()
    // The machine that runs the battlefield drew all four attacks.
    for (const weapon of WEAPONS) expect(drawn[weapon], weapon).toBeGreaterThan(0)
    expect(entries.map(hits => hits.length > 0)).toEqual([false, true, false])
    const once = (kind: string, i: number) => entries[1]!.filter(hit => hit.kind === kind && hit.targetId === trucks[i])
    expect(once('BOMB', 1).map(hit => hit.rounds)).toEqual([1])
    expect(once('AGM', 3).map(hit => hit.rounds)).toEqual([1])
    expect(once('ROCKET', 2).reduce((sum, hit) => sum + hit.rounds, 0)).toBeLessThanOrEqual(3)
  })
})
