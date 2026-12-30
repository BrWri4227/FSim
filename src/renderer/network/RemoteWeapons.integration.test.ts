/** Other players' weapons as this game shows them: two real games on one real server. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { coopGame } from '../../test/coopGame'
import { settle } from '../../test/casSession'
import { multiplayerClients } from '../../test/multiplayerClients'
import type { CombatEvent } from '../combat/CombatEvents'
import { createSeededRng } from '../combat/rng'
import { URAL } from '../data/groundTargets/catalog'
import { MK82, type BombSpec } from '../data/weapons/bombs'
import { HYDRA70_HE, type RocketSpec } from '../data/weapons/rockets'
import { LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { ExplosionManager } from '../scene/ExplosionEffect'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { Vec3 } from '../types/common'
import { quatRotateVec, v3add, v3dist, v3dot, v3norm, v3scale, v3sub } from '../utils/MathUtils'
import { predictBombImpact } from '../weapons/BombBallistics'
import { setNearMissListener } from '../weapons/NearMiss'

const DT = 1 / 60
const { startServer, joinClient } = multiplayerClients()
type Game = Awaited<ReturnType<typeof coopGame>>
const games: Game[] = []

afterEach(() => {
  for (const game of games.splice(0)) game.dispose()
  setNearMissListener(null)
  vi.restoreAllMocks()
})

/** Alpha and Bravo, on opposite sides, each seeing the other; Alpha level at 200 m/s, or nose down. */
async function twoGames(start: Vec3, noseDownDeg = 0) {
  // A test runs faster than the clock the server counts messages by.
  const server = await startServer({ msgRateLimit: 100_000 })
  const clients = [await joinClient(server.port, 'Alpha'), await joinClient(server.port, 'Bravo', 'f16c', 'RED')]
  for (const client of clients) games.push(await coopGame(client))
  const [alpha, bravo] = games as [Game, Game]
  const half = -noseDownDeg * Math.PI / 360
  const attitudeQuat: [number, number, number, number] = [Math.cos(half), 0, Math.sin(half), 0]
  const nose = quatRotateVec(attitudeQuat, [1, 0, 0])
  Object.assign(alpha.player.state, { positionNED: start, attitudeQuat, velocityNED: v3scale(nose, 200), onGround: false })

  /** One step of both games, with the network running alongside. */
  const step = async (fire = false) => {
    const { state, spec, gun } = alpha.player
    state.positionNED = v3add(state.positionNED, v3scale(state.velocityNED, DT)) as [number, number, number]
    if (fire) gun.fire(state, spec)
    // No targets: whatever Bravo suffers would be his own game's doing.
    gun.update(DT, [])
    for (const game of [alpha, bravo]) game.tick()
    await settle()
    bravo.manager.update(DT, bravo.player)
  }
  const run = async (seconds: number, fire = false, each = () => {}) => {
    for (let i = Math.round(seconds / DT); i > 0; i--) {
      await step(fire)
      each()
    }
  }
  const id = clients[0]!.getLocalPlayerId()!
  const heard = () => bravo.client.getRemoteSnapshots().some(p => p.playerId === id && p.state?.gunRounds === 0)
  for (let i = 0; i < 120 && !heard(); i++) await step()
  expect(heard()).toBe(true)
  await run(0.2)
  return { alpha, bravo, nose, run, spent: () => alpha.player.spec.gunSpec!.totalRounds - alpha.player.gun.getRoundsRemaining() }
}

it('another player sees the tracers of a gun burst', async () => {
  const { alpha, bravo, nose, run, spent } = await twoGames([0, 0, -6000])
  const seen = new Map<object, { positionNED: Vec3; velocityNED: Vec3; from: Vec3 }>()
  const look = () => {
    const { gun, state, spec } = alpha.player
    for (const r of bravo.manager.remoteOrdnance.getRounds()) {
      if (!seen.has(r)) seen.set(r, { positionNED: r.positionNED, velocityNED: r.velocityNED, from: gun.muzzlePosition(state, spec) })
    }
  }
  await run(0.5, true, look)
  await run(1, false, look)

  expect(spent()).toBeGreaterThan(40)
  expect(seen.size).toBe(spent())
  for (const { positionNED, velocityNED, from } of seen.values()) {
    // Alpha flies along his nose, so his muzzle's line is the same whenever the round left.
    const off = v3sub(positionNED, from)
    expect(v3dist(off, v3scale(nose, v3dot(off, nose)))).toBeLessThan(0.5)
    expect(v3dot(v3norm(velocityNED), nose)).toBeGreaterThan(0.999)
  }
  expect(alpha.manager.remoteOrdnance.getRounds()).toEqual([])

  // The replay has them too, as an enemy's, and they go when he does.
  const shots: string[] = []
  bravo.manager.visitShots(bravo.player, (_, kind, side) => { shots.push(`${side} ${kind}`) })
  expect(shots).toEqual(Array(spent()).fill('enemy round'))
  bravo.manager.removeRemotePlayer(alpha.client.getLocalPlayerId()!)
  expect(bravo.manager.remoteOrdnance.getRounds()).toEqual([])
})

it('remote rounds hurt nobody and raise no combat events', async () => {
  const { alpha, bravo, run } = await twoGames([0, 0, -6000])
  const events: CombatEvent[] = []
  bravo.manager.combatEvents.onAny(e => { events.push(e) })
  const nearMiss = vi.fn()
  setNearMissListener({ position: () => bravo.player.state.positionNED, onNearMiss: nearMiss })
  // Alpha's own rounds stay out of the way of that listener, which the two games share.
  vi.spyOn(alpha.player.gun, 'update').mockImplementation(() => {})
  const jet = bravo.player
  jet.state.positionNED = [alpha.player.state.positionNED[0] + 900, 0, -6000]
  const before = JSON.stringify(jet.damage)
  let closest = Infinity
  let fired = 0
  vi.spyOn(alpha.player.gun, 'getRoundsRemaining').mockImplementation(() => alpha.player.spec.gunSpec!.totalRounds - fired)
  await run(1.5, false, () => {
    if (fired < 60) fired += 2
    for (const r of bravo.manager.remoteOrdnance.getRounds()) closest = Math.min(closest, v3dist(r.positionNED, jet.state.positionNED))
  })

  expect(closest).toBeLessThan(15)
  expect(JSON.stringify(jet.damage)).toBe(before)
  expect(jet.state.ejected).toBe(false)
  expect(events.filter(e => ['HIT', 'IMPACT', 'DESTROYED'].includes(e.kind))).toEqual([])
  expect(nearMiss).not.toHaveBeenCalled()
})

it('remote rounds puff where they meet the ground', async () => {
  const at: Vec3 = [0, 20_000, 0]
  const spawn = vi.spyOn(ExplosionManager.prototype, 'spawn')
  const { alpha, bravo, run, spent } = await twoGames([at[0], at[1], -(getTerrainHeightAtNED(at) + 600)], 30)
  spawn.mockClear()
  await run(0.5, true)
  await run(2.5)

  const puffs = ({ manager }: Game) => spawn.mock.calls.filter((_, i) =>
    (spawn.mock.contexts[i] as unknown as { scene: unknown }).scene === manager['scene'])
  const centre = (game: Game): Vec3 => {
    const all = puffs(game)
    return v3scale(all.reduce<Vec3>((sum, [p]) => v3add(sum, [p.x, p.y, p.z]), [0, 0, 0]), 1 / all.length)
  }
  expect(puffs(bravo)).toHaveLength(spent())
  // As Alpha sees his own: the same kind, in the same place.
  expect(puffs(bravo).map(([, family, surface]) => [family, surface]))
    .toEqual(puffs(alpha).map(([, family, surface]) => [family, surface]))
  expect(puffs(bravo)[0]![1]).toBe('cannon')
  expect(v3dist(centre(bravo), centre(alpha))).toBeLessThan(10)
  expect(bravo.manager.remoteOrdnance.getRounds()).toEqual([])
})

describe('bombs and rockets', () => {
  /** Two games, with Alpha's bombs and rockets flying and reported as his session does. */
  async function range(heightM: number, noseDownDeg = 0) {
    const at: Vec3 = [0, 20_000, 0]
    const spawn = vi.spyOn(ExplosionManager.prototype, 'spawn')
    const games = await twoGames([at[0], at[1], -(getTerrainHeightAtNED(at) + heightM)], noseDownDeg)
    const { alpha, bravo } = games
    const { player, manager, session } = alpha
    Object.assign(session, { combatEvents: manager.combatEvents })
    player.setCombatEventBus(manager.combatEvents, LOCAL_PLAYER_SOURCE_ID)
    session['wireHitReports']()
    const offsetNED = () => quatRotateVec(player.state.attitudeQuat, [0, 3, 1])
    /** Where each store has been, by its release id. */
    const flown = new Map<string, Vec3[]>()
    const copied = new Map<string, Vec3[]>()
    const copies = ({ manager }: Game) => manager.remoteOrdnance.getCopies()
    const note = (tracks: Map<string, Vec3[]>, id: string, p: Vec3) => tracks.set(id, [...(tracks.get(id) ?? []), [...p]])
    const look = () => {
      for (const s of [...player.bombs.getBombs(), ...player.rockets.getRockets()]) note(flown, s.releaseId, s.positionNED)
      for (const s of copies(bravo)) note(copied, s.releaseId.split('|')[1]!, s.positionNED)
      expect(copies(alpha)).toEqual([])
    }
    const run = (seconds: number) => games.run(seconds, false, () => {
      player.bombs.update(DT, [])
      player.rockets.update(DT, [])
      look()
    })
    return {
      ...games, run, flown, copied, copies: () => copies(bravo),
      drop(spec: BombSpec = MK82) {
        player.bombs.drop(spec, player.state.positionNED, player.state.velocityNED, player.state.attitudeQuat, [0, 3, 1])
        look()
      },
      fire(spec: RocketSpec = HYDRA70_HE) {
        player.rockets.fire(spec, v3add(player.state.positionNED, offsetNED()), player.state.velocityNED, games.nose)
        look()
      },
      bursts: ({ manager }: Game) => spawn.mock.calls.flatMap(([p, family, surface], i) =>
        (spawn.mock.contexts[i] as unknown as { scene: unknown }).scene === manager['scene']
          ? [{ at: [p.x, p.y, p.z] as Vec3, family, surface }] : []),
    }
  }

  /** How far a point is from the nearest leg of a track. */
  function offTrack(p: Vec3, track: readonly Vec3[]): number {
    return Math.min(...track.slice(1).map((b, i) => {
      const a = track[i]!
      const leg = v3sub(b, a)
      const t = Math.min(1, Math.max(0, v3dot(v3sub(p, a), leg) / (v3dot(leg, leg) || 1)))
      return v3dist(p, v3add(a, v3scale(leg, t)))
    }))
  }

  it('another player sees the bomb leave the jet', async () => {
    const r = await range(1500)
    r.drop()
    await r.run(2)
    const [id] = [...r.flown.keys()]
    expect([...r.copied.keys()]).toEqual([id])
    const track = r.copied.get(id!)!
    // It is first seen at the jet, not where the bomb had got to.
    expect(v3dist(track[0]!, r.flown.get(id!)![0]!)).toBeLessThan(15)
    expect(track.length).toBeGreaterThan(60)
    for (const p of track) expect(offTrack(p, r.flown.get(id!)!)).toBeLessThan(0.5)
    expect(r.bravo.player.bombs.getBombs()).toEqual([])
  })

  it('another player sees every rocket of a salvo on its own path', async () => {
    const r = await range(1500, 20)
    r.alpha.player.rockets.setRng(createSeededRng(7))
    for (let i = 0; i < 7; i++) r.fire()
    await r.run(1.5)
    expect(r.flown.size).toBe(7)
    expect([...r.copied.keys()].sort()).toEqual([...r.flown.keys()].sort())
    for (const [id, track] of r.copied) for (const p of track) expect(offTrack(p, r.flown.get(id)!)).toBeLessThan(0.5)
    // Spread by the shooter's own scatter.
    const ends = [...r.copied.values()].map(t => t.at(-1)!)
    expect(v3dist(ends[0]!, ends[1]!)).toBeGreaterThan(0.5)
  })

  it('copies raise no combat events and hurt nothing', async () => {
    const r = await range(500, 20)
    const { bravo } = r
    const events: CombatEvent[] = []
    bravo.manager.combatEvents.onAny(e => { events.push(e) })
    const sent = [vi.spyOn(bravo.client, 'sendCombatBatch'), vi.spyOn(bravo.client, 'sendWeaponFx')]
    // A truck where the bomb will come down.
    const s = r.alpha.player.state
    const { impactNED } = predictBombImpact(MK82, s.positionNED, s.velocityNED, getTerrainHeightAtNED)!
    const truck = bravo.manager.spawnGroundTarget(URAL, impactNED)
    const { hp } = truck.state
    r.drop()
    for (let i = 0; i < 7; i++) r.fire()
    await r.run(10)

    expect(r.bursts(bravo)).toHaveLength(8)
    expect(Math.min(...r.bursts(bravo).map(b => v3dist(b.at, [impactNED[1], -impactNED[2], -impactNED[0]])))).toBeLessThan(20)
    expect(truck.state.hp).toBe(hp)
    expect(events).toEqual([])
    for (const send of sent) expect(send).not.toHaveBeenCalled()
  })

  it('one burst at the shooter\'s reported point', async () => {
    const r = await range(500, 20)
    r.drop()
    r.fire()
    await r.run(10)
    const [seen, own] = [r.bursts(r.bravo), r.bursts(r.alpha)]
    expect(own.map(b => b.family).sort()).toEqual(['bomb', 'missile'])
    expect(seen.map(b => [b.family, b.surface])).toEqual(own.map(b => [b.family, b.surface]))
    for (const [i, { at }] of own.entries()) expect(v3dist(seen[i]!.at, at)).toBeLessThan(0.1)
    expect(r.copies()).toEqual([])
  })

  it('a bomb still bursts for others after its pilot was shot down', async () => {
    const r = await range(500)
    r.drop()
    await r.run(1)
    Object.assign(r.alpha.player.state, { ejected: true })
    r.alpha.player.damage.structuralFailure = true
    await r.run(11)
    expect(r.bursts(r.bravo).map(b => b.family)).toEqual(['bomb'])
    expect(r.copied.size).toBe(1)
  })

  it('a bomb that did not arm shows no burst', async () => {
    const r = await range(40)
    r.drop()
    await r.run(5)
    // The puff of dirt the shooter sees, and no more.
    expect(r.bursts(r.alpha).map(b => b.family)).toEqual(['cannon'])
    expect(r.bursts(r.bravo).map(b => b.family)).toEqual(['cannon'])
  })
})
