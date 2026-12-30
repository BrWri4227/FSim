/** Other players' weapons as this game shows them: two real games on one real server. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { coopGame } from '../../test/coopGame'
import { settle } from '../../test/casSession'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import type { CombatEvent } from '../combat/CombatEvents'
import { createSeededRng } from '../combat/rng'
import { URAL } from '../data/groundTargets/catalog'
import { CBU87, GBU12, GBU38, MK82, type BombSpec } from '../data/weapons/bombs'
import { HYDRA70_HE, HYDRA70_WP, type RocketSpec } from '../data/weapons/rockets'
import { LOCAL_PLAYER_SOURCE_ID } from '../entities/EntityManager'
import { ExplosionManager } from '../scene/ExplosionEffect'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import type { Vec3 } from '../types/common'
import { quatRotateVec, v3add, v3dist, v3dot, v3norm, v3scale, v3sub } from '../utils/MathUtils'
import { predictBombImpact } from '../weapons/BombBallistics'
import type { SpotSeeker } from '../weapons/BombSystem'
import { setNearMissListener } from '../weapons/NearMiss'
import { WP_MARK_SEC } from '../weapons/RocketSystem'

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
async function twoGames(start: Vec3, noseDownDeg = 0, before = async (_port: number) => {}) {
  // A test runs faster than the clock the server counts messages by.
  const server = await startServer({ msgRateLimit: 100_000 })
  await before(server.port)
  const clients = [await joinClient(server.port, 'Alpha'), await joinClient(server.port, 'Bravo', 'f16c', 'RED')]
  for (const client of clients) games.push(await coopGame(client))
  const [alpha, bravo] = games.slice(-2) as [Game, Game]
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
  async function range(heightM: number, noseDownDeg = 0, before?: (port: number) => Promise<void>) {
    const at: Vec3 = [0, 20_000, 0]
    const spawn = vi.spyOn(ExplosionManager.prototype, 'spawn')
    const games = await twoGames([at[0], at[1], -(getTerrainHeightAtNED(at) + heightM)], noseDownDeg, before)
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
    const run = (seconds: number, seeker?: SpotSeeker) => games.run(seconds, false, () => {
      player.bombs.update(DT, [], seeker)
      player.rockets.update(DT, [])
      look()
    })
    return {
      ...games, games, run, flown, copied, copies: () => copies(bravo),
      drop(spec: BombSpec = MK82, aimNED: Vec3 | null = null) {
        player.bombs.drop(spec, player.state.positionNED, player.state.velocityNED, player.state.attitudeQuat, [0, 3, 1], aimNED)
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

  /** Each game's smoke, his own and the copies'. */
  const marks = ({ player, manager }: Game) =>
    [...player.rockets.getMarks(), ...manager.remoteOrdnance['systems']?.rockets.getMarks() ?? []]

  /** Alpha's Mk-82 would land here; `off` metres to the side of it. */
  function landing({ alpha }: { alpha: Game }, off: number): Vec3 {
    const s = alpha.player.state
    const [n, e] = predictBombImpact(MK82, s.positionNED, s.velocityNED, getTerrainHeightAtNED)!.impactNED
    return [n, e + off, -getTerrainHeightAtNED([n, e + off, 0])]
  }

  it('guided copies burst where the shooter\'s bombs did', async () => {
    for (const spec of [GBU38, GBU12]) {
      const r = await range(1000)
      const aim = landing(r, 150)
      r.drop(spec, spec.gpsGuided ? aim : null)
      // Only Alpha's own game knows his laser.
      await r.run(18, () => aim)
      const [own, seen] = [r.bursts(r.alpha), r.bursts(r.bravo)]
      expect(own.map(b => b.family)).toEqual(['bomb'])
      expect(v3dist(own[0]!.at, [aim[1], -aim[2], -aim[0]])).toBeLessThan(15)
      expect(seen.map(b => [b.family, b.surface])).toEqual(own.map(b => [b.family, b.surface]))
      expect(v3dist(seen[0]!.at, own[0]!.at)).toBeLessThan(0.1)
      const [id] = [...r.flown.keys()]
      const off = Math.max(...r.copied.get(id!)!.map(p => offTrack(p, r.flown.get(id!)!)))
      // A copy flies to the coordinates it left with. Without the laser it falls straight on.
      if (spec.gpsGuided) expect(off).toBeLessThan(3)
      else expect(off).toBeGreaterThan(20)
      expect(r.copies()).toEqual([])
      vi.restoreAllMocks()
    }
  })

  it('a cluster bomb opens once in every game', async () => {
    const r = await range(1000)
    r.drop(CBU87)
    await r.run(20)
    const [own, seen] = [r.bursts(r.alpha), r.bursts(r.bravo)]
    expect(own.length).toBeGreaterThan(20)
    expect(seen).toHaveLength(own.length)
    expect(new Set(seen.map(b => b.family))).toEqual(new Set(['cannon']))
    const centre = (all: typeof own) => v3scale(all.reduce<Vec3>((sum, b) => v3add(sum, b.at), [0, 0, 0]), 1 / all.length)
    expect(v3dist(centre(seen), centre(own))).toBeLessThan(30)
    expect(r.copies()).toEqual([])
  })

  it('white phosphorus smoke stands at the same point for every player', async () => {
    const r = await range(500, 20)
    r.fire(HYDRA70_WP)
    for (let i = 0; i < 20 && marks(r.bravo).length === 0; i++) await r.run(0.5)
    const [[own], [seen]] = [marks(r.alpha), marks(r.bravo)]
    expect(v3dist(seen!.p, own!.p)).toBeLessThan(0.1)
    expect(r.bursts(r.bravo)).toEqual([])
    for (const [game, step] of [
      [r.alpha, () => r.alpha.player.rockets.update(DT, [])],
      [r.bravo, () => r.bravo.manager.remoteOrdnance.update(DT)],
    ] as const) {
      const leftSec = WP_MARK_SEC - marks(game)[0]!.ageSec
      for (let t = 0; t < leftSec - 0.5; t += DT) step()
      expect(marks(game)).toHaveLength(1)
      for (let t = 0; t < 1; t += DT) step()
      expect(marks(game)).toEqual([])
    }
  })

  it('another player sees a Maverick from launch to burst, once', async () => {
    const r = await range(800, 20)
    const { alpha: { player, manager }, bravo } = r
    const sent = vi.spyOn(r.alpha.client, 'sendWeaponFx')
    const at = landing(r, 0)
    const truck = manager.spawnGroundTarget(URAL, at)
    player.missiles.launch('agm65', player.state, truck.entityId, LOCAL_PLAYER_SOURCE_ID, at, [0, 0, 0])
    const from = player.state.positionNED
    const seen: Vec3[] = []
    for (let i = 0; i < 30 / DT && (player.missiles.getMissiles().length > 0 || i < 30); i++) {
      await r.run(DT)
      player.missiles.update(DT, player.state, [], player, undefined, [truck])
      bravo.manager.updateMeshes()
      const shown = bravo.manager.getRemotePlayers()[0]!.getNetMissiles()
      expect(shown.length).toBeLessThanOrEqual(1)
      for (const m of shown) {
        expect(m.weaponId).toBe('agm65')
        seen.push(m.positionNED)
      }
    }
    await r.run(1)
    expect(truck.state.destroyed).toBe(true)
    expect(v3dist(seen[0]!, from)).toBeLessThan(60)
    // It covers 20 m between two states, and a slow machine can miss the last few.
    expect(v3dist(seen.at(-1)!, at)).toBeLessThan(120)
    expect(r.bursts(bravo)).toHaveLength(1)
    expect(v3dist(r.bursts(bravo)[0]!.at, [at[1], -at[2], -at[0]])).toBeLessThan(60)
    // By that one way only.
    expect(sent).not.toHaveBeenCalled()
    expect(r.copied.size).toBe(0)
  })

  /** All of Alpha's weapons at once on Bravo's screen: rounds, bombs, open bomblets, a rocket and smoke. */
  async function busySky(r: Awaited<ReturnType<typeof range>>) {
    r.drop(CBU87)
    r.fire(HYDRA70_WP)
    for (let i = 0; i < 20 && marks(r.bravo).length === 0; i++) await r.run(0.5)
    const { bombs } = r.bravo.manager.remoteOrdnance['systems']!
    for (let i = 0; i < 40 && bombs['pendingClusters'].length === 0; i++) await r.run(0.25)
    r.drop()
    r.fire()
    await r.games.run(0.4, true)
    expect(r.copies()).toHaveLength(2)
    expect(r.bravo.manager.remoteOrdnance.getRounds().length).toBeGreaterThan(5)
    expect(bombs['pendingClusters']).toHaveLength(1)
    expect(marks(r.bravo)).toHaveLength(1)
    return {
      bombs,
      empty() {
        expect(r.copies()).toEqual([])
        expect(r.bravo.manager.remoteOrdnance.getRounds()).toEqual([])
        expect(bombs['pendingClusters']).toEqual([])
        expect(marks(r.bravo)).toEqual([])
      },
    }
  }

  it('a player who leaves takes his weapons with him', async () => {
    for (const leave of ['disconnect', 'returnToLobby'] as const) {
      const r = await range(900, 10)
      const { bravo, alpha } = r
      const sky = await busySky(r)
      const before = r.bursts(bravo).length
      // His last word, on its way as he goes.
      alpha.client.sendWeaponFx({ impact: [{ id: [...r.copied.keys()].at(-1)!, weaponId: 'hydra70_he', positionNED: [0, 20_000, 0] }] })
      alpha.client[leave]()
      for (let i = 0; i < 100 && bravo.manager.getRemotePlayers().length > 0; i++) {
        bravo.tick()
        await settle()
      }
      expect(bravo.manager.getRemotePlayers()).toEqual([])
      sky.empty()
      for (let t = 0; t < 20; t += DT) bravo.manager.update(DT, bravo.player)
      expect(r.bursts(bravo)).toHaveLength(before)
      vi.restoreAllMocks()
    }
  })

  it('a new match starts with an empty sky', async () => {
    const r = await range(900, 10)
    const { alpha, bravo } = r
    const sky = await busySky(r)
    const late = (id: string) => ({ impact: [{ id, weaponId: 'mk82', positionNED: [0, 20_000, 0] as Vec3 }] })
    const live = () => [alpha, bravo].every(g => g.client.getMatchState().phase === 'LIVE')
    await r.run(0.3)
    const before = r.bursts(bravo).length
    // One reaches Bravo before the news of the match, one leaves Alpha before he has heard it.
    alpha.client.sendWeaponFx(late('early'))
    alpha.client.startMatch()
    alpha.client.sendWeaponFx(late('late'))
    // This one waits for its message.
    alpha.session['weaponFxBatcher'].add({
      kind: 'IMPACT', t: 0, shooterId: LOCAL_PLAYER_SOURCE_ID, weaponId: 'mk82', weaponClass: 'BOMB', releaseId: 'queued', impactNED: [0, 20_000, 0],
    }, [])
    for (let i = 0; i < 200 && !live(); i++) await settle()
    expect(live()).toBe(true)
    await r.run(DT)
    sky.empty()
    // Alpha's bomb and rocket still come down in his own game.
    expect(r.alpha.player.bombs.outstandingCount).toBeGreaterThan(0)
    await r.run(15)
    expect(alpha.player.bombs.outstandingCount).toBe(0)
    expect(r.bursts(bravo)).toHaveLength(before)
    // The new match has weapons of its own.
    alpha.player.state.positionNED = [0, 20_000, -(getTerrainHeightAtNED([0, 20_000, 0]) + 500)]
    await r.run(0.2)
    r.drop()
    await r.run(12)
    expect(r.bursts(bravo).slice(before).map(b => b.family)).toEqual(['bomb'])
  })

  it('a handover of the battlefield changes no copy', async () => {
    let charlie!: Awaited<ReturnType<typeof joinClient>>
    const r = await range(1500, 0, async port => {
      charlie = await joinClient(port, 'Charlie')
      pushState(charlie, [0, 0, -5000])
      await waitFor(() => charlie.isSimulator(), 'the first pilot to fly did not get the battlefield')
    })
    r.drop()
    await r.run(1)
    const { client } = r.bravo
    const epoch = client.getSimEpoch()
    const [copy] = r.copies()
    charlie.disconnect()
    for (let i = 0; i < 100 && client.getSimEpoch() === epoch; i++) await r.run(DT)
    expect(client.getSimEpoch()).not.toBe(epoch)
    await r.run(0.2)
    expect(r.copies()).toEqual([copy])
    expect(r.copies()[0]).toBe(copy)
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
