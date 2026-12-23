/**
 * Ground air defence (battlefield/AirDefence): SAM and AAA engagement.
 *
 * SAMs:
 * - a site needs terrain line of sight and its reaction time before it shoots;
 *   inside engagement range it then launches exactly one round, tagged with
 *   its own entity id, and keeps one round in the air;
 * - between engagement and detection range a radar site only lights up the RWR;
 *   beyond detection it is silent; behind a ridge it is silent;
 * - envelope limits: minimum range and minimum altitude hold fire;
 * - IR sites launch without ever showing on the RWR;
 * - units of the player's own side never engage, launchers run dry;
 * - end to end through EntityManager.update, the launch reaches the session
 *   bus as a RELEASE with weaponClass SAM.
 * AAA:
 * - holds fire through the spawn delay and the reaction time;
 * - fires bursts of the published size, then pauses;
 * - hits a crossing target often up close, rarely near maximum range, never
 *   beyond it, and never through a ridge; hits are AAA HITs on the bus and
 *   damage the aircraft.
 *
 * Terrain is passed in (flat, or a ridge) so the geometry is exact, and the
 * random source is seeded.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { AirDefence, solveAaaLead, type AirTarget } from './AirDefence'
import { EntityManager } from '../entities/EntityManager'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { GroundTarget } from '../entities/GroundTarget'
import { MissileSystem } from '../weapons/MissileSystem'
import { F16C } from '../data/aircraft/f16c'
import { MANPADS, SA10, SA13, SA8, ZSU234, ZU232 } from '../data/groundTargets/catalog'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent } from '../combat/CombatEvents'
import { createSeededRng } from '../combat/rng'
import type { Vec3 } from '../types/common'
import type { GroundTargetSpec } from '../types/groundTarget'
import { HANDOVER_HOLD_FIRE_SEC, SPAWN_FIRE_DELAY_SEC } from '../mission/spawnRules'
import { dragCoefficient, stepProjectile } from '../physics/Ballistics'
import type { HeightAt } from './TerrainLOS'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'

const DT = 1 / 60
const SITE_POS: Vec3 = [0, 0, 0]
const ALT = -5000   // well above any terrain
/** Inside SA10's 50 km engagement range. */
const IN_ENGAGEMENT: Vec3 = [30_000, 0, ALT]
/** Inside SA10's 60 km detection range, outside its engagement range. */
const DETECT_ONLY: Vec3 = [55_000, 0, ALT]
/** Beyond SA10's detection range. */
const OUT_OF_RANGE: Vec3 = [70_000, 0, ALT]

/** The real terrain height under the site: the missile system flies over the real terrain. */
const BASE = getTerrainHeightAtNED([0, 0, 0])
const flat: HeightAt = () => BASE
/** A 600 m ridge running east-west, 2 km north of the site. */
const ridge: HeightAt = p => BASE + (Math.abs(p[0] - 2000) < 150 ? 600 : 0)
/** NED down coordinate for a height above the site's ground. */
const agl = (h: number): number => -(BASE + h)

function setup(playerPos: Vec3, spec: GroundTargetSpec = SA10, heightAt: HeightAt = flat, withSink = false) {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  player.state.positionNED = [...playerPos]
  player.state.velocityNED = [-250, 0, 0]
  player.state.attitudeQuat = [1, 0, 0, 0]
  player.state.onGround = false
  const samMissiles = new MissileSystem(scene)
  const events: CombatEvent[] = []
  const airDefence = new AirDefence(samMissiles, {
    rng: createSeededRng(7),
    heightAt,
    eventSink: withSink ? () => e => { events.push(e as CombatEvent) } : undefined,
  })
  const site = new GroundTarget(spec, scene, [...SITE_POS], 0, 'site_1')
  site.update(SPAWN_FIRE_DELAY_SEC)                // past the spawn hold-fire delay
  return { scene, player, samMissiles, airDefence, site, events }
}

/** The one pilot of a single-player sortie. */
const solo = (player: PlayerAircraft): AirTarget[] =>
  [{ entityId: player.entityId, side: 'BLUE', aircraft: player, isLocal: true }]

/** Tick until just short of `sec` of track, without letting the player move. */
function holdTrack(ad: AirDefence, player: PlayerAircraft, units: GroundTarget[], sec: number): void {
  const n = Math.floor(sec / DT) - 1
  for (let i = 0; i < n; i++) ad.tick(DT, solo(player), units)
}

const samThreats = (player: PlayerAircraft) => player.rwr.state.threats.filter(t => t.type === 'SAM')

describe('AirDefence SAM engagement', () => {
  it('lights the RWR while it builds a track, then launches exactly one round', () => {
    const { player, samMissiles, airDefence, site } = setup(IN_ENGAGEMENT)
    expect(site.samReadyToFire()).toBe(true)

    airDefence.tick(DT, solo(player), [site])
    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(samThreats(player)).toEqual([expect.objectContaining({ entityId: site.entityId, priority: 3 })])

    holdTrack(airDefence, player, [site], SA10.samReactionSec!)
    expect(samMissiles.getMissiles()).toHaveLength(0)
    player.rwr.state.threats = []
    airDefence.tick(DT, solo(player), [site])
    airDefence.tick(DT, solo(player), [site])

    const rounds = samMissiles.getMissiles()
    expect(rounds).toHaveLength(1)
    expect(rounds[0]!.shooterEntityId).toBe(site.entityId)
    expect(rounds[0]!.targetEntityId).toBe('player')
    expect(site.samReadyToFire()).toBe(false)           // reload started
    expect(samThreats(player).some(t => t.priority === 4)).toBe(true)
  })

  it('keeps one round in the air per site, even once reloaded', () => {
    const { player, samMissiles, airDefence, site } = setup(IN_ENGAGEMENT)
    holdTrack(airDefence, player, [site], SA10.samReactionSec! + 0.1)
    airDefence.tick(DT, solo(player), [site])
    expect(samMissiles.getMissiles()).toHaveLength(1)

    site.update(SA10.samReloadSec! + 1)
    expect(site.samReadyToFire()).toBe(true)
    player.rwr.state.threats = []
    airDefence.tick(DT, solo(player), [site])

    expect(samMissiles.getMissiles().filter(m => m.active)).toHaveLength(1)
    expect(samThreats(player)).toEqual([expect.objectContaining({ entityId: site.entityId, priority: 3 })])
  })

  it('only lights up the RWR between engagement and detection range', () => {
    const { player, samMissiles, airDefence, site } = setup(DETECT_ONLY)
    holdTrack(airDefence, player, [site], 10)
    player.rwr.state.threats = []
    airDefence.tick(DT, solo(player), [site])

    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(site.samReadyToFire()).toBe(true)
    expect(samThreats(player)).toEqual([expect.objectContaining({ entityId: site.entityId, priority: 3 })])
  })

  it('stays silent beyond detection range', () => {
    const { player, samMissiles, airDefence, site } = setup(OUT_OF_RANGE)
    holdTrack(airDefence, player, [site], 10)
    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(samThreats(player)).toHaveLength(0)
  })

  it('skips a destroyed site', () => {
    const { player, samMissiles, airDefence, site } = setup(IN_ENGAGEMENT)
    site.state.destroyed = true
    holdTrack(airDefence, player, [site], 10)
    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(samThreats(player)).toHaveLength(0)
  })

  it('cannot see or shoot an aircraft masked behind a ridge, and engages once it pops up', () => {
    // 6 km north at 200 m: the 600 m ridge at 2 km is in the way.
    const { player, samMissiles, airDefence, site } = setup([6000, 0, agl(200)], SA8, ridge)
    holdTrack(airDefence, player, [site], 20)
    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(samThreats(player)).toHaveLength(0)
    expect(airDefence.getTrackSec(site.entityId)).toBe(0)

    // Pop up to 2,500 m: clear of the ridge.
    player.state.positionNED = [6000, 0, agl(2500)]
    holdTrack(airDefence, player, [site], SA8.samReactionSec! + 0.5)
    airDefence.tick(DT, solo(player), [site])
    expect(samMissiles.getMissiles()).toHaveLength(1)
  })

  it('holds fire below its minimum altitude and inside its minimum range, but still tracks', () => {
    const low = setup([6000, 0, agl(15)], SA8)
    holdTrack(low.airDefence, low.player, [low.site], 15)
    expect(low.samMissiles.getMissiles()).toHaveLength(0)
    expect(samThreats(low.player).length).toBeGreaterThan(0)

    const close = setup([1000, 0, agl(500)], SA8)
    holdTrack(close.airDefence, close.player, [close.site], 15)
    expect(close.samMissiles.getMissiles()).toHaveLength(0)
  })

  it('launches an IR round from an IR site without ever showing on the RWR', () => {
    const { player, samMissiles, airDefence, site } = setup([3000, 0, agl(800)], SA13)
    holdTrack(airDefence, player, [site], SA13.samReactionSec! + 0.5)
    airDefence.tick(DT, solo(player), [site])
    const rounds = samMissiles.getMissiles()
    expect(rounds).toHaveLength(1)
    expect(rounds[0]!.spec.category).toBe('IR_MISSILE')
    expect(samThreats(player)).toHaveLength(0)
  })

  it("a unit of the player's own side never engages", () => {
    const { player, samMissiles, airDefence, site } = setup(IN_ENGAGEMENT)
    site.team = 'BLUE'
    holdTrack(airDefence, player, [site], 10)
    expect(samMissiles.getMissiles()).toHaveLength(0)
    expect(samThreats(player)).toHaveLength(0)
  })

  it('a MANPADS team fires its two rounds and then has nothing left', () => {
    const { player, samMissiles, airDefence, site } = setup([3000, 0, agl(500)], MANPADS)
    holdTrack(airDefence, player, [site], MANPADS.samReactionSec! + 0.5)
    airDefence.tick(DT, solo(player), [site])
    expect(samMissiles.getMissiles()).toHaveLength(1)
    for (const m of samMissiles.getMissiles()) m.active = false
    samMissiles.update(DT, player.state, [], undefined)
    site.update(MANPADS.samReloadSec! + 1)
    airDefence.tick(DT, solo(player), [site])
    expect(site.samRoundsRemaining).toBe(0)
    for (const m of samMissiles.getMissiles()) m.active = false
    samMissiles.update(DT, player.state, [], undefined)
    site.update(MANPADS.samReloadSec! + 1)
    expect(site.samReadyToFire()).toBe(false)
  })
})

describe('AirDefence through EntityManager.update', () => {
  it('a site spawned on the manager launches once and publishes a SAM RELEASE on the session bus', () => {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    player.state.positionNED = [...IN_ENGAGEMENT]
    player.state.velocityNED = [-250, 0, 0]
    player.state.attitudeQuat = [1, 0, 0, 0]
    player.state.onGround = false
    const em = new EntityManager(scene, player)
    const bus = new CombatEventBus(() => 0)
    em.setCombatEventBus(bus)
    const events: CombatEvent[] = []
    bus.onAny(e => { events.push(e) })
    const site = em.spawnGroundTarget(SA10, [...SITE_POS])
    site.update(SPAWN_FIRE_DELAY_SEC)                   // past the spawn hold-fire delay

    for (let i = 0; i < Math.ceil((SA10.samReactionSec! + 0.5) / DT); i++) {
      player.state.positionNED = [...IN_ENGAGEMENT]
      em.update(DT, player)
    }

    const releases = events.filter((e): e is Extract<CombatEvent, { kind: 'RELEASE' }> => e.kind === 'RELEASE')
    expect(releases).toHaveLength(1)
    expect(releases[0]).toMatchObject({ shooterId: site.entityId, weaponClass: 'SAM' })
    em.dispose()
  })
})

/**
 * Fly the player straight and level across the site's front at `rangeM`
 * north, eastbound at 150 m/s, for `sec`. Returns the rounds fired and the
 * AAA hits recorded.
 */
function crossingRun(spec: GroundTargetSpec, rangeM: number, altM: number, sec: number, heightAt: HeightAt = flat, seed = 3) {
  const scene = new THREE.Scene()
  const player = new PlayerAircraft(F16C, [], scene, true, false)
  player.state.invincible = true
  player.state.onGround = false
  player.state.attitudeQuat = [0.7071067811865476, 0, 0, 0.7071067811865475]   // heading east
  player.state.velocityNED = [0, 150, 0]
  const samMissiles = new MissileSystem(scene)
  const hits: CombatEvent[] = []
  const ad = new AirDefence(samMissiles, {
    rng: createSeededRng(seed), heightAt,
    eventSink: () => e => { hits.push(e as CombatEvent) },
  })
  const site = new GroundTarget(spec, scene, [0, 0, 0], 0, 'gun_1')
  site.update(SPAWN_FIRE_DELAY_SEC)
  const start = -150 * sec / 2
  let fired = 0
  let prevCount = 0
  for (let t = 0; t < sec; t += DT) {
    player.state.positionNED = [rangeM, start + 150 * t, agl(altM)]
    ad.tick(DT, solo(player), [site])
    const n = ad.getRounds().length
    if (n > prevCount) fired += n - prevCount
    prevCount = n
  }
  return { fired, hits: hits.filter(e => e.kind === 'HIT'), ad, player, site }
}

describe('AirDefence AAA', () => {
  it('holds fire through the spawn delay and its reaction time', () => {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    player.state.positionNED = [1500, 0, agl(300)]
    player.state.velocityNED = [0, 150, 0]
    player.state.onGround = false
    const ad = new AirDefence(new MissileSystem(scene), { rng: createSeededRng(1), heightAt: flat })
    const site = new GroundTarget(ZSU234, scene, [0, 0, 0], 0, 'zsu')
      // Spawn hold: the unit has not been stepped yet.
    for (let i = 0; i < 120; i++) ad.tick(DT, solo(player), [site])
    expect(ad.getRounds()).toHaveLength(0)
    site.update(SPAWN_FIRE_DELAY_SEC)
    const fresh = new AirDefence(new MissileSystem(scene), { rng: createSeededRng(1), heightAt: flat })
    holdTrack(fresh, player, [site], ZSU234.aaa!.reactionSec)
    expect(fresh.getRounds()).toHaveLength(0)
    fresh.tick(DT, solo(player), [site])
    fresh.tick(DT, solo(player), [site])
    expect(fresh.getRounds().length).toBeGreaterThan(0)
  })

  it('fires bursts of the published size, then pauses', () => {
    const { ad } = crossingRun(ZSU234, 1500, 300, 0)
    void ad
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    player.state.invincible = true
    player.state.onGround = false
    player.state.positionNED = [2000, 0, agl(400)]
    player.state.velocityNED = [0, 0, 0]
    const gun = new AirDefence(new MissileSystem(scene), { rng: createSeededRng(11), heightAt: flat })
    const site = new GroundTarget(ZSU234, scene, [0, 0, 0], 0, 'zsu')
      site.update(SPAWN_FIRE_DELAY_SEC)
    // Count shots per tick over 12 s and split them into bursts at gaps.
    const shotsPerTick: number[] = []
    let seen = 0
    let total = 0
    for (let i = 0; i < 12 / DT; i++) {
      gun.tick(DT, solo(player), [site])
      const n = gun.getRounds().length
      // Rounds leave the list on self-destruct; count only the newly fired ones.
      const fired = Math.max(0, n - seen)
      shotsPerTick.push(fired)
      total += fired
      seen = n
    }
    const bursts: number[] = []
    let cur = 0
    let gap = 0
    for (const s of shotsPerTick) {
      if (s > 0) { cur += s; gap = 0 } else if (cur > 0 && ++gap > 20) { bursts.push(cur); cur = 0 }
    }
    expect(total).toBeGreaterThan(0)
    expect(bursts.length).toBeGreaterThanOrEqual(2)
    const [lo, hi] = ZSU234.aaa!.burstRounds
    for (const b of bursts) {
      expect(b).toBeGreaterThanOrEqual(lo - 1)
      expect(b).toBeLessThanOrEqual(hi + 1)
    }
  })

  it('hits a crossing target often up close, rarely near maximum range, never beyond it', () => {
    const near = crossingRun(ZSU234, 1000, 300, 20)
    const far = crossingRun(ZSU234, 3300, 600, 20)
    const out = crossingRun(ZSU234, 4500, 600, 20)
    expect(near.fired).toBeGreaterThan(100)
    expect(near.hits.length).toBeGreaterThan(5)
    expect(far.hits.length).toBeLessThan(near.hits.length / 3)
    expect(out.fired).toBe(0)
    for (const h of near.hits) {
      expect(h).toMatchObject({ kind: 'HIT', shooterId: 'gun_1', targetId: 'player', targetKind: 'AIR', weaponClass: 'AAA' })
    }
  })

  it('optical AAA is less accurate than radar AAA at the same range', () => {
    let radar = 0
    let optical = 0
    for (const seed of [1, 2, 3]) {
      radar += crossingRun(ZSU234, 1200, 300, 15, flat, seed).hits.length
      optical += crossingRun({ ...ZU232, aaa: { ...ZU232.aaa!, rateOfFireRPM: ZSU234.aaa!.rateOfFireRPM, burstRounds: ZSU234.aaa!.burstRounds, burstPauseSec: ZSU234.aaa!.burstPauseSec } }, 1200, 300, 15, flat, seed).hits.length
    }
    expect(optical).toBeLessThan(radar)
  })

  it('does not fire through a ridge', () => {
    const masked = crossingRun(ZSU234, 2500, 150, 15, ridge)
    expect(masked.fired).toBe(0)
  })

  it('damages the aircraft it hits', () => {
    const run = crossingRun(ZSU234, 900, 250, 20)
    expect(run.hits.length).toBeGreaterThan(0)
    // The run's player was invincible; replay one hit on a live one.
    const scene = new THREE.Scene()
    const live = new PlayerAircraft(F16C, [], scene, true, false)
    const before = JSON.stringify(live.damage.zones)
    const h = run.hits[0]!
    if (h.kind === 'HIT' && h.zone) live.applyIncomingHit(h.zone, h.damage)
    expect(JSON.stringify(live.damage.zones) !== before || live.damage.engines.some(e => e.damage > 0)).toBe(true)
  })

  it('self-destructs its rounds after their fuse time', () => {
    const run = crossingRun(ZSU234, 2000, 1500, 6)
    const maxAge = Math.max(0, ...run.ad.getRounds().map(r => r.ageSec))
    expect(maxAge).toBeLessThanOrEqual(ZSU234.aaa!.selfDestructSec + DT)
  })
})

describe('solveAaaLead', () => {
  it('puts a round within a few metres of a constant-velocity crossing target', () => {
    const muzzle: Vec3 = [0, 0, -3]
    const target: Vec3 = [1500, -300, -400]
    const vel: Vec3 = [0, 200, 0]
    const aaa = ZSU234.aaa!
    const k = dragCoefficient(aaa)
    const sol = solveAaaLead(muzzle, target, vel, aaa.muzzleVelocityMS, k)
    let p: Vec3 = [...muzzle]
    let v: Vec3 = [sol.dir[0] * aaa.muzzleVelocityMS, sol.dir[1] * aaa.muzzleVelocityMS, sol.dir[2] * aaa.muzzleVelocityMS]
    let best = Infinity
    for (let t = 0; t < 4; t += 1 / 600) {
      const n = stepProjectile(p, v, k, 1 / 600)
      p = n.positionNED
      v = n.velocityNED
      const tp: Vec3 = [target[0] + vel[0] * (t + 1 / 600), target[1] + vel[1] * (t + 1 / 600), target[2] + vel[2] * (t + 1 / 600)]
      best = Math.min(best, Math.hypot(p[0] - tp[0], p[1] - tp[1], p[2] - tp[2]))
    }
    expect(best).toBeLessThan(2)
  })
})

describe('AirDefence after a handover', () => {
  const HOLD_TICKS = Math.round(HANDOVER_HOLD_FIRE_SEC / DT)
  const AAA_POS: Vec3 = [1200, 0, agl(600)]

  function ticks(n: number, ad: AirDefence, player: PlayerAircraft, units: GroundTarget[]): void {
    for (let i = 0; i < n; i++) ad.tick(DT, solo(player), units)
  }

  it('air defences hold fire for five seconds after a handover', () => {
    expect(HANDOVER_HOLD_FIRE_SEC).toBe(5)
    const sam = setup(IN_ENGAGEMENT)
    const gun = setup(AAA_POS, ZSU234)
    for (const s of [sam, gun]) {
      s.airDefence.holdFire(HANDOVER_HOLD_FIRE_SEC)
      ticks(HOLD_TICKS - 1, s.airDefence, s.player, [s.site])
    }
    expect(sam.samMissiles.getMissiles()).toHaveLength(0)
    expect(gun.airDefence.getRounds()).toHaveLength(0)
    // The track went on building, so both sites are ready as the pause ends.
    expect(sam.airDefence.getTrackSec(sam.site.entityId)).toBeGreaterThan(SA10.samReactionSec!)
    for (const s of [sam, gun]) ticks(1, s.airDefence, s.player, [s.site])
    expect(sam.samMissiles.getMissiles()).toHaveLength(1)
    expect(gun.airDefence.getRounds().length).toBeGreaterThan(0)

    // The pause does not stand in for a site's reaction time.
    const fresh = setup(IN_ENGAGEMENT)
    fresh.airDefence.holdFire(1)
    holdTrack(fresh.airDefence, fresh.player, [fresh.site], SA10.samReactionSec!)
    expect(SA10.samReactionSec!).toBeGreaterThan(1)
    expect(fresh.samMissiles.getMissiles()).toHaveLength(0)
  })

  it('rounds and missiles in the air disappear without doing damage', () => {
    const gun = setup(AAA_POS, ZSU234, flat, true)
    ticks(Math.round((ZSU234.aaa!.reactionSec + 0.2) / DT), gun.airDefence, gun.player, [gun.site])
    expect(gun.airDefence.getRounds().length).toBeGreaterThan(0)
    const damage = structuredClone(gun.player.damage)
    const hits = gun.events.length
    gun.airDefence.clearInFlight()
    expect(gun.airDefence.getRounds()).toHaveLength(0)
    gun.airDefence.holdFire(HANDOVER_HOLD_FIRE_SEC)
    ticks(HOLD_TICKS - 1, gun.airDefence, gun.player, [gun.site])
    expect(gun.airDefence.getRounds()).toHaveLength(0)
    expect(gun.player.damage).toEqual(damage)
    expect(gun.events).toHaveLength(hits)

    // Two rounds in the magazine: one is taken out of the air, one is left.
    const team = setup([3000, 0, agl(500)], MANPADS, flat, true)
    const empty = team.scene.children.length
    holdTrack(team.airDefence, team.player, [team.site], MANPADS.samReactionSec! + 0.5)
    ticks(2, team.airDefence, team.player, [team.site])
    expect(team.samMissiles.getMissiles()).toHaveLength(1)
    team.airDefence.clearInFlight()
    expect(team.samMissiles.getMissiles()).toHaveLength(0)
    expect(team.scene.children).toHaveLength(empty)
    expect(team.events).toEqual([])
    for (let shot = 0; shot < 2; shot++) {
      team.site.update(MANPADS.samReloadSec! + 1)
      ticks(1, team.airDefence, team.player, [team.site])
      expect(team.samMissiles.getMissiles()).toHaveLength(shot === 0 ? 1 : 0)
      team.airDefence.clearInFlight()
    }
  })

  it('restored sites still hold their fire for five seconds', () => {
    const sam = setup([3000, 0, agl(500)], MANPADS)
    const gun = setup(AAA_POS, ZSU234)
    const left = () => gun.airDefence['sites'].get(gun.site.entityId)!.aaa!.roundsLeft
    for (const s of [sam, gun]) s.airDefence.holdFire(HANDOVER_HOLD_FIRE_SEC)
    sam.site.samRoundsRemaining = 1
    gun.airDefence.limitGunRounds(gun.site, 200)
    for (const s of [sam, gun]) ticks(HOLD_TICKS - 1, s.airDefence, s.player, [s.site])
    expect(sam.samMissiles.getMissiles()).toHaveLength(0)
    expect(gun.airDefence.getRounds()).toHaveLength(0)
    expect([sam.site.samRoundsRemaining, left()]).toEqual([1, 200])

    for (const s of [sam, gun]) ticks(Math.round(3 / DT), s.airDefence, s.player, [s.site])
    expect(sam.site.samRoundsRemaining).toBe(0)
    expect(left()).toBeLessThan(200)
  })

  it('a second handover restarts the pause', () => {
    const { player, samMissiles, airDefence, site } = setup(IN_ENGAGEMENT)
    airDefence.holdFire(HANDOVER_HOLD_FIRE_SEC)
    ticks(Math.round(3 / DT), airDefence, player, [site])
    airDefence.holdFire(HANDOVER_HOLD_FIRE_SEC)
    ticks(HOLD_TICKS - 1, airDefence, player, [site])
    expect(samMissiles.getMissiles()).toHaveLength(0)
    ticks(1, airDefence, player, [site])
    expect(samMissiles.getMissiles()).toHaveLength(1)
  })
})
