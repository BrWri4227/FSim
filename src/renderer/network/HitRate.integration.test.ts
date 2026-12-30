import { expect, it, vi } from 'vitest'
import { quantizeGroundFire } from '../../shared/network/serialization'
import {
  isValidGroundFire, MAX_MESSAGE_BYTES, MAX_NET_BURST_ROUNDS, MAX_NET_GROUND_AMMO, MAX_NET_GROUND_BURSTS,
  MAX_NET_GROUND_MISSILES,
  MAX_NET_GROUND_TRACKS,
} from '../../shared/network/validation'
import { DT, defenceGames } from '../../test/defenceGame'
import { multiplayerClients, playerState, pushState, waitFor } from '../../test/multiplayerClients'
import { A10C } from '../data/aircraft/a10c'
import { F16C } from '../data/aircraft/f16c'
import { ZSU234 } from '../data/groundTargets/catalog'
import { MK82 } from '../data/weapons/bombs'
import { GSH301 } from '../data/weapons/gsh301'
import { M61A1 } from '../data/weapons/m61a1'
import { HYDRA70_HE } from '../data/weapons/rockets'
import { LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { GROUND_WAR } from '../mission/groundWar'
import { respawnSharedGroundTargets } from '../mission/ScenarioSpawner'
import type { AircraftSpec } from '../types/aircraft'
import type { ScenarioDescriptor } from '../types/mission'
import { CombatBatcher } from './CombatBatcher'
import type { MultiplayerClient } from './MultiplayerClient'
import type { ClientMessage, HitEvent, NetAIEntity, ServerMessage } from './MultiplayerTypes'

vi.mock('../ui/RespawnOverlay', () => ({
  RespawnOverlay: vi.fn(class {
    dispose = vi.fn()
  }),
}))

const { startServer, joinClient } = multiplayerClients()
const field = defenceGames()
const TICKS_PER_SECOND = 60
const SECONDS = 3
/** Well past a lost pong, and past the pauses of a computer that is busy with other work. */
const PING_LIMIT_MS = 10_000
// Three pings a client, each allowed that long.
vi.setConfig({ testTimeout: 70_000 })
const dt = 1 / TICKS_PER_SECOND
const shooterPosition: [number, number, number] = [0, 0, -5000]
const victimPosition: [number, number, number] = [400, 0, -5000]

async function ping(client: MultiplayerClient): Promise<void> {
  const socket = client['ws']!
  const t = Date.now()
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.removeEventListener('message', onMessage)
      reject(new Error('The session did not acknowledge its ping'))
    }, PING_LIMIT_MS)
    function onMessage(event: MessageEvent): void {
      const message = JSON.parse(String(event.data)) as ServerMessage
      if (message.type !== 'pong' || message.t !== t) return
      clearTimeout(timeout)
      socket.removeEventListener('message', onMessage)
      resolve()
    }
    socket.addEventListener('message', onMessage)
    client['send']({ type: 'ping', t })
  })
}

function busiestSecond(ticks: readonly number[]): number {
  let peak = 0
  let start = 0
  for (const [end, tick] of ticks.entries()) {
    while (tick - ticks[start]! >= TICKS_PER_SECOND) start++
    peak = Math.max(peak, end - start + 1)
  }
  return peak
}

async function exerciseHitRate(options: { withAI?: boolean; singleHitBatches?: boolean } = {}) {
  const epoch = Date.now()
  const now = vi.spyOn(Date, 'now').mockReturnValue(epoch)
  try {
    const server = await startServer()
    const shooter = await joinClient(server.port, 'Shooter', 'f16c', 'BLUE')
    const victim = await joinClient(server.port, 'Victim', 'f16c', 'RED')
    shooter['stopPinging']()
    victim['stopPinging']()
    const sourceId = shooter.getLocalPlayerId()!
    const targetId = victim.getLocalPlayerId()!
    const ai: NetAIEntity[] = options.withAI ? ['ai_1', 'ai_2'].map(id => ({
      id, aircraftId: 'mig29', label: id, team: 'BLUE', state: playerState(shooterPosition),
    })) : []
    pushState(shooter, shooterPosition)
    pushState(victim, victimPosition)
    await waitFor(() => shooter.isSimulator(), 'the shooter never got the battlefield')
    if (options.withAI) shooter.sendAIState(ai)
    await waitFor(() => shooter.getRemoteSnapshots()[0]?.state?.positionNED[0] === 400 &&
      victim.getRemoteSnapshots()[0]?.state?.positionNED[0] === 0 && victim.getRemoteAI().length === ai.length,
    'flight states were not ready for the rate test')

    const sources = [{ id: sourceId, rpm: M61A1.rateOfFireRPM }, ...ai.map(aircraft => ({
      id: aircraft.id, rpm: GSH301.rateOfFireRPM,
    }))]
    const batcher = new CombatBatcher()
    const sent: Array<{ tick: number; type: ClientMessage['type'] }> = []
    const counts = new Map<string, number>()
    let tick = 0
    const socket = shooter['ws']!
    const send = socket.send.bind(socket)
    const recordSend = vi.spyOn(socket, 'send').mockImplementation(frame => {
      sent.push({ tick, type: (JSON.parse(String(frame)) as ClientMessage).type })
      send(frame)
    })
    try {
      for (let second = 0; second < SECONDS; second++) {
        now.mockReturnValue(epoch + 1000 * second)
        for (let frame = 0; frame < TICKS_PER_SECOND; frame++) {
          tick = second * TICKS_PER_SECOND + frame
          shooter.queueState(playerState(shooterPosition, { structuralFailure: second === 1 }))
          shooter.flushStateSend(dt)
          if (options.withAI && frame % 3 === 2) {
            shooter.sendAIState(ai)
            // Its air defences are busy too: ground fire goes out with the AI.
            shooter.sendGroundFire({ missiles: [], tracks: [], bursts: [] })
          }
          for (const source of sources) {
            const roundsPerTick = source.rpm / 60 / TICKS_PER_SECOND
            const hits = Math.floor((frame + 1) * roundsPerTick) - Math.floor(frame * roundsPerTick)
            const hit: HitEvent = { sourceId: source.id, targetId, weapon: 'GUN', zone: 'FUSELAGE', severity: 0.03 }
            for (let round = 0; round < hits; round++) {
              if (options.singleHitBatches) {
                shooter.sendCombatBatch({ air: [{ sourceId: source.id, targetId, weapon: 'GUN', parts: [['FUSELAGE', 0.03, 1]] }] })
              } else batcher.add(hit)
            }
          }
          const batch = batcher.flush(dt)
          if (batch) shooter.sendCombatBatch(batch)
        }
        // The sender's pong follows its last batch through the server. The
        // victim's pong then follows that batch through the victim's socket.
        await ping(shooter)
        await ping(victim)
        for (const entry of victim.consumeInboundHits()) {
          const repeats = entry.parts.reduce((sum, [, , count]) => sum + count, 0)
          counts.set(entry.sourceId, (counts.get(entry.sourceId) ?? 0) + repeats)
        }
      }
    } finally {
      recordSend.mockRestore()
    }
    return {
      counts,
      sourceId,
      peakMessages: busiestSecond(sent.map(message => message.tick)),
      peakHitMessages: busiestSecond(sent.filter(message => message.type === 'combat-batch').map(message => message.tick)),
      hitMessages: sent.filter(message => message.type === 'combat-batch').length,
    }
  } finally {
    now.mockRestore()
  }
}

it('three seconds of continuous hits all arrive under the default message limit', async () => {
  const result = await exerciseHitRate()
  expect(result.counts.get(result.sourceId)).toBe(300)
  expect(result.hitMessages).toBe(30)
  expect(result.peakHitMessages).toBeLessThanOrEqual(10)
  expect(result.peakMessages).toBeLessThanOrEqual(60)
})

it('a host with two firing AI stays under the default message limit', async () => {
  const result = await exerciseHitRate({ withAI: true })
  expect(result.counts.get(result.sourceId)).toBe(300)
  expect(result.counts.get('ai_1')).toBe(90)
  expect(result.counts.get('ai_2')).toBe(90)
  expect(result.peakHitMessages).toBeLessThanOrEqual(10)
  expect(result.peakMessages).toBeLessThanOrEqual(90)
})

it('the same load loses hits when each one is sent as its own batch', async () => {
  const result = await exerciseHitRate({ singleHitBatches: true })
  expect(result.hitMessages).toBe(300)
  expect(result.counts.get(result.sourceId)).toBeGreaterThan(0)
  expect(result.counts.get(result.sourceId)).toBeLessThan(300)
})

/** Ground War with every unit a RED gun, eight of them with a SAM too, packed into one field. */
const THIRTY_GUNS: ScenarioDescriptor = {
  ...GROUND_WAR,
  groundTargets: GROUND_WAR.groundTargets.map((spawn, i) => ({
    ...spawn, targetId: i < 8 ? 'sa8' : 'zsu234', team: 'RED' as const,
    offsetM: { forward: 12000 + Math.floor(i / 6) * 60, right: (i % 6) * 60 },
  })),
}

/** Long enough for the SAMs in the air to arrive and the next ones to leave. */
const FIELD_SECONDS = 6

/**
 * A RED host runs that field, two AI wingmen and his own gun; a BLUE guest is
 * under the whole of it. The guns are aimed without error: the most hits that
 * this many of them can land.
 */
async function thirtyGuns(spec: AircraftSpec = F16C) {
  const server = await field.startServer()
  const red = await field.joinClient(server.port, 'Host', spec.id, 'RED')
  const blue = await field.joinClient(server.port, 'Guest', 'f16c', 'BLUE')
  red.setMatchConfig({ ...red.getMatchConfig(), mode: 'TDM', scenarioId: GROUND_WAR.id, scoreLimit: 500 })
  await waitFor(() => blue.getMatchConfig().scoreLimit === 500, 'the rules did not reach the guest')
  red.startMatch()
  await waitFor(() => [red, blue].every(c => c.getMatchState().phase === 'LIVE'), 'Ground War did not start')
  const host = await field.game(red, spec)
  Object.assign(host.session, { scenario: THIRTY_GUNS })
  respawnSharedGroundTargets(THIRTY_GUNS, host.manager)
  const units = host.manager.getGroundTargets()
  for (const unit of units) {
    // Every gun fires without a pause, and a launch does not hold up the gun beside it.
    Object.assign(unit, { spec: { ...unit.spec, samReloadSec: 0, aaa: { ...ZSU234.aaa!, burstPauseSec: [0, 0] } } })
  }
  await field.tickUntil([host], () => red.isSimulator(), 'the host never got the battlefield')
  const guest = await field.game(blue)
  field.place(guest, units[0]!, -1700, 500)
  field.place(host, units[0]!, -2200, 600)
  const wingmen = [-100, 100].map(east => {
    const [n, e, d] = host.player.state.positionNED
    return host.manager.spawnWingman(F16C, [], [n, e + east, d], [0, 0, 0])
  })
  await field.arrive(host, guest)
  Object.assign(host.manager.airDefence, { rng: () => 0.25 })
  red['stopPinging']()
  blue['stopPinging']()
  return { host, guest, units, wingmen }
}

/** Messages this game sends, with the tick they left on. */
function record(client: MultiplayerClient, clock: { tick: number }) {
  const sent: Array<{ tick: number; bytes: number; message: ClientMessage }> = []
  const socket = client['ws']!
  const send = socket.send.bind(socket)
  vi.spyOn(socket, 'send').mockImplementation(frame => {
    const text = String(frame)
    sent.push({ tick: clock.tick, bytes: Buffer.byteLength(text), message: JSON.parse(text) as ClientMessage })
    send(frame)
  })
  return sent
}

const groundFire = (sent: ReturnType<typeof record>) =>
  sent.flatMap(({ message }) => (message.type === 'ground-fire' ? [message] : []))

it('thirty firing units stay under the message and size limits', async () => {
  const { host, guest, units, wingmen } = await thirtyGuns()
  const guestId = guest.client.getLocalPlayerId()!
  const samMissiles = () => host.manager['samMissiles'].getMissiles()
  field.engage(host, () => samMissiles().length === 8, 20)
  expect(samMissiles()).toHaveLength(8)
  // What the warm-up left unsent belongs to no second.
  const batcher = new CombatBatcher()
  Object.assign(host.session, { combatBatcher: batcher })
  host.manager.takeGroundFire()

  const queued = new Map<string, number>()
  const add = batcher.add.bind(batcher)
  vi.spyOn(batcher, 'add').mockImplementation((hit, extra = []) => {
    queued.set(hit.sourceId, (queued.get(hit.sourceId) ?? 0) + 1 + extra.length)
    add(hit, extra)
  })
  const arrived = new Map<string, number>()
  const weapons = new Set<string>()
  guest.client['ws']!.addEventListener('message', event => {
    const message = JSON.parse(String(event.data)) as ServerMessage
    if (message.type !== 'combat-hits') return
    for (const hit of message.hits) {
      weapons.add(hit.weapon)
      arrived.set(hit.sourceId, (arrived.get(hit.sourceId) ?? 0) + hit.parts.reduce((sum, [, , n]) => sum + n, 0))
    }
  })
  const clock = { tick: 0 }
  const sent = record(host.client, clock)
  const guns = [{ rpm: M61A1.rateOfFireRPM, shoot: () => host.manager.combatEvents.emit({
    kind: 'HIT', shooterId: LOCAL_PLAYER_SOURCE_ID, targetId: guestId, targetKind: 'AIR',
    weaponId: M61A1.id, weaponClass: 'GUN', zone: 'FUSELAGE', damage: 0.03, impactNED: [0, 0, 0],
  }) }, ...wingmen.map(ai => ({ rpm: GSH301.rateOfFireRPM, shoot: () =>
    host.manager.onAIHitRemotePlayer!(ai.entityId, guestId, 'FUSELAGE', 0.03, 'GUN') }))]
  const epoch = Date.now()
  const now = vi.spyOn(Date, 'now').mockReturnValue(epoch)
  let backlog = 0
  async function second(index: number, firing: boolean): Promise<void> {
    // From a second ahead, so that the setup's messages are not counted against the first.
    now.mockReturnValue(epoch + 1000 * (index + 1))
    for (let frame = 0; frame < TICKS_PER_SECOND; frame++) {
      clock.tick = index * TICKS_PER_SECOND + frame
      if (firing) {
        for (const gun of guns) {
          const perTick = gun.rpm / 60 / TICKS_PER_SECOND
          for (let i = Math.floor(frame * perTick); i < Math.floor((frame + 1) * perTick); i++) gun.shoot()
        }
        host.manager.update(DT, host.player)
      }
      host.tick()
      backlog = Math.max(backlog, batcher['pending'].length)
      // Let the traffic flow as it is sent: a second of it in one lump can stall the socket.
      await new Promise(resolve => setImmediate(resolve))
    }
    await ping(host.client)
    await ping(guest.client)
  }
  for (let i = 0; i < FIELD_SECONDS; i++) await second(i, true)
  const fired = sent.length
  // The guns stop, and whatever is still queued goes out.
  await second(FIELD_SECONDS, false)

  const frames = groundFire(sent.slice(0, fired))
  expect(new Set(frames.flatMap(f => f.bursts.map(b => b.unitId)))).toEqual(new Set(units.map(u => u.entityId)))
  expect(Math.max(...frames.map(f => f.bursts.length))).toBe(30)
  expect(Math.max(...frames.map(f => f.missiles.length))).toBe(8)
  const peakMessages = busiestSecond(sent.map(m => m.tick))
  const largestBytes = Math.max(...sent.map(m => m.bytes))
  expect(peakMessages).toBeLessThan(100)
  expect(largestBytes).toBeLessThan(MAX_MESSAGE_BYTES)
  // All thirty units, the player's gun and both AI landed, and nothing was refused or left waiting.
  expect(queued.size).toBe(units.length + 1 + wingmen.length)
  expect([...weapons].sort()).toEqual(['AAA', 'GUN', 'SAM'])
  expect(arrived).toEqual(queued)
  expect(backlog).toBeLessThanOrEqual(2)

  // No frame the server would accept can pass the limit either.
  const id = 'x'.repeat(96)
  const far: [number, number, number] = [-123456.7, -123456.7, -123456.7]
  const full = <T>(length: number, entry: T) => Array.from({ length }, () => entry)
  const worst = quantizeGroundFire({
    missiles: full(MAX_NET_GROUND_MISSILES, {
      id, shooterId: id, targetEntityId: id, positionNED: far, velocityNED: far, active: true, weaponId: 'x'.repeat(32),
    }),
    tracks: full(MAX_NET_GROUND_TRACKS, { unitId: id, targetId: id, engaging: false }),
    bursts: full(MAX_NET_GROUND_BURSTS, {
      unitId: id, direction: [-0.5774, -0.5774, -0.5774], rounds: MAX_NET_BURST_ROUNDS,
    }),
    ammo: full(MAX_NET_GROUND_AMMO, { unitId: id, sam: Number.MAX_SAFE_INTEGER, gun: Number.MAX_SAFE_INTEGER }),
  })
  expect(isValidGroundFire(worst)).toBe(true)
  expect(Buffer.byteLength(JSON.stringify({ type: 'ground-fire', epoch: Number.MAX_SAFE_INTEGER, ...worst })))
    .toBeLessThan(MAX_MESSAGE_BYTES)
}, 30_000)

it('every weapon firing at once stays under the message limit', async () => {
  const { host, guest, units, wingmen } = await thirtyGuns(A10C)
  const { player, manager } = host
  const guestId = guest.client.getLocalPlayerId()!
  player.setCombatEventBus(manager.combatEvents, LOCAL_PLAYER_SOURCE_ID)
  field.engage(host, () => manager['samMissiles'].getMissiles().length === 8, 20)
  const events = { RELEASE: 0, IMPACT: 0 }
  for (const kind of ['RELEASE', 'IMPACT'] as const) {
    manager.combatEvents.on(kind, e => {
      if (e.shooterId === LOCAL_PLAYER_SOURCE_ID && e.weaponClass !== 'GUN') events[kind]++
    })
  }
  const heard = { release: 0, impact: 0 }
  guest.client['ws']!.addEventListener('message', event => {
    const message = JSON.parse(String(event.data)) as ServerMessage
    if (message.type !== 'weapon-fx') return
    heard.release += message.release?.length ?? 0
    heard.impact += message.impact?.length ?? 0
  })
  const clock = { tick: 0 }
  const sent = record(host.client, clock)
  const epoch = Date.now()
  const now = vi.spyOn(Date, 'now').mockReturnValue(epoch)
  const [n, e, d] = player.state.positionNED
  const perTick = (rpm: number, frame: number) =>
    Math.floor((frame + 1) * rpm / 60 / TICKS_PER_SECOND) - Math.floor(frame * rpm / 60 / TICKS_PER_SECOND)
  let shots = 0
  async function second(index: number, firing: boolean): Promise<void> {
    now.mockReturnValue(epoch + 1000 * (index + 1))
    for (let frame = 0; frame < TICKS_PER_SECOND; frame++) {
      clock.tick = index * TICKS_PER_SECOND + frame
      if (firing) {
        player.gun.fire(player.state, player.spec)
        // Every round of his and of his wingmen's finds the other pilot.
        for (let i = perTick(A10C.gunSpec!.rateOfFireRPM, frame); i > 0; i--) {
          manager.combatEvents.emit({
            kind: 'HIT', shooterId: LOCAL_PLAYER_SOURCE_ID, targetId: guestId, targetKind: 'AIR',
            weaponId: A10C.gunSpec!.id, weaponClass: 'GUN', zone: 'FUSELAGE', damage: 0.03, impactNED: [0, 0, 0],
          })
        }
        for (const ai of wingmen) {
          for (let i = perTick(GSH301.rateOfFireRPM, frame); i > 0; i--) manager.onAIHitRemotePlayer!(ai.entityId, guestId, 'FUSELAGE', 0.03, 'GUN')
        }
        // One press of the release is one store, and a press needs a tick down and a tick up.
        if (frame % 2 === 0) {
          if (shots++ % 2) player.bombs.drop(MK82, [n, e, d], [0, 0, 0], [1, 0, 0, 0])
          else player.rockets.fire(HYDRA70_HE, [n, e, d], [0, 0, 0], [0, 0, 1])
        }
        manager.update(DT, player)
      }
      // No targets: the thirty units keep firing.
      player.gun.update(DT, [])
      player.bombs.update(DT, [])
      player.rockets.update(DT, [])
      host.tick()
      await new Promise(resolve => setImmediate(resolve))
    }
    await ping(host.client)
    await ping(guest.client)
  }
  const seconds = 16
  for (let i = 0; i < seconds; i++) await second(i, true)
  // What is still in the air comes down.
  for (let i = 0; i < 14; i++) await second(seconds + i, false)

  const firing = sent.filter(m => m.tick < seconds * TICKS_PER_SECOND)
  const peak = (type?: ClientMessage['type']) =>
    busiestSecond(firing.filter(m => !type || m.message.type === type).map(m => m.tick))
  const peaks = Object.fromEntries([...new Set(firing.map(m => m.message.type))].map(type => [type, peak(type)]))
  const largestBytes = Math.max(...sent.map(m => m.bytes))
  expect(peak()).toBeLessThan(100)
  expect(peaks['weapon-fx']).toBe(10)
  expect(largestBytes).toBeLessThan(MAX_MESSAGE_BYTES)
  // The whole field was firing, and not one store was lost on the way.
  expect(new Set(groundFire(firing).flatMap(f => f.bursts.map(b => b.unitId)))).toEqual(new Set(units.map(u => u.entityId)))
  expect(events).toEqual({ RELEASE: 30 * seconds, IMPACT: 30 * seconds })
  expect(heard).toEqual({ release: events.RELEASE, impact: events.IMPACT })
}, 60_000)

it('a quiet battlefield sends no ground fire', async () => {
  const { host, guest } = await field.groundWar()
  const gun = field.unit(host, 'RED', 'zu232')
  const clock = { tick: 0 }
  const sent = record(host.client, clock)
  const run = (seconds: number) => {
    for (let step = 0; step < seconds / DT; step++, clock.tick++) {
      host.manager.update(DT, host.player)
      host.tick()
    }
  }
  // No unit on the field at all: its radar sites would see the pilots from their start line.
  field.onlyUnits(host)
  run(2)
  expect(groundFire(sent)).toEqual([])

  field.onlyUnits(host, gun)
  field.place(guest, gun, -700, 400)
  await field.arrive(host, guest)
  const firing = () => (groundFire(sent).at(-1)?.bursts.length ?? 0) > 0
  for (let step = 0; step < 20 / DT && !firing(); step++) run(DT)
  expect(firing()).toBe(true)

  // The gun goes in the middle of a burst.
  field.onlyUnits(host)
  const before = groundFire(sent).length
  run(3)
  const after = groundFire(sent).slice(before)

  expect(after.map(f => [f.missiles, f.tracks, f.bursts].map(list => list.length))).toEqual([[0, 0, 0]])
}, 30_000)
