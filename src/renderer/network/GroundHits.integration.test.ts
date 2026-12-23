import { Scene } from 'three'
import { expect, it, vi } from 'vitest'
import { GroundLedger } from '../../server/GroundLedger'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent } from '../combat/CombatEvents'
import { createSeededRng } from '../combat/rng'
import { F16C } from '../data/aircraft/f16c'
import { CBU87, MK82 } from '../data/weapons/bombs'
import { URAL } from '../data/groundTargets/catalog'
import { EntityManager, LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { FlightSession } from '../FlightSession'
import { groundPlacements } from '../mission/groundPlacement'
import { GROUND_WAR } from '../mission/groundWar'
import { spawnScenario } from '../mission/ScenarioSpawner'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { Vec3 } from '../types/common'
import { BattlefieldSync } from './BattlefieldSync'
import { CombatBatcher } from './CombatBatcher'
import type { MultiplayerClient } from './MultiplayerClient'
import type { GroundDelta, GroundHit } from './MultiplayerTypes'

const { startServer, joinClient } = multiplayerClients()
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
  expect(ledger.applyHit(bombHit(truck), 'first')).toMatchObject({ destroyed: true, killerId: 'first' })
  expect(ledger.applyHit(bombHit(truck), 'second')).toBeNull()
  // A truck has 25 hit points; 250 rounds of 0.1 leave only rounding behind.
  const round: GroundHit = { targetId: listed, kind: 'GUN_HEI', raw: 0.1, rounds: 1 }
  const changes = Array.from({ length: 250 }, () => ledger.applyHit(round, 'gunner'))
  expect(changes.at(-1)).toMatchObject({ hp: 0, destroyed: true })
})

const DT = 1 / 60

/** One pilot's flight: the real weapons, event bus and session sync, with no screen. */
function fly(client: MultiplayerClient | null) {
  const scene = new Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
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
    combatBatcher: batcher, trackedAIIds: new Set(), _aiIdSwap: new Set(), trackedRemoteIds: new Set(),
    aiSendAccumSec: 0, aiCmSync: new Map(), reportedAIDeaths: new Set(), aiLastDamageBy: new Map(),
    hud: {
      setLocalNetworkId() {}, setScoreboard() {}, notifyKill() {}, setLinkQuality() {}, setMatchStatus() {},
    },
  })
  const hits: Array<Extract<CombatEvent, { kind: 'HIT' }>> = []
  bus.on('HIT', e => {
    hits.push(e)
    session['replicateLocalHit'](e)
  })
  const unit = (id: string) => manager.getGroundTargets().find(u => u.entityId === id)
  return {
    player, manager, batcher, hits, unit,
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
