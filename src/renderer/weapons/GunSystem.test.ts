import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GunSystem, gunHitZoneFromBodyOffset } from './GunSystem'
import { PlayerAircraft } from '../entities/PlayerAircraft'
import { F16C } from '../data/aircraft/f16c'
import { MIG29 } from '../data/aircraft/mig29'
import { M61A1 } from '../data/weapons/m61a1'
import { GAU8 } from '../data/weapons/gau8'
import { GSH301 } from '../data/weapons/gsh301'
import { isAirframeLost } from '../types/damage'
import { neutralControls } from '../input/neutralControls'
import { CombatEventBus } from '../combat/CombatEventBus'
import type { CombatEvent } from '../combat/CombatEvents'
import { GroundTarget } from '../entities/GroundTarget'
import { T90 } from '../data/groundTargets/catalog'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { getTrailFields } from '../scene/TrailSmoke'
import type { GunSpec } from '../types/aircraft'
import type { Vec3 } from '../types/common'
import { F22 } from '../data/aircraft/f22'
import { quatRotateVec, v3dot, v3scale, v3sub } from '../utils/MathUtils'

const DT = 1 / 60

function roundsFiredInOneSecond(gun: GunSystem, shooter: PlayerAircraft): number {
  const start = gun.getRoundsRemaining()
  for (let i = 0; i < 60; i++) {
    gun.fire(shooter.state, shooter.spec)
    gun.update(DT, [])
  }
  return start - gun.getRoundsRemaining()
}

describe('GunSystem rate of fire', () => {
  it('fires the M61 at its rated 6000 rpm, not the 3600 rpm tick cap', () => {
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    const n = roundsFiredInOneSecond(new GunSystem(M61A1, scene), shooter)
    expect(n).toBeGreaterThanOrEqual(99)
    expect(n).toBeLessThanOrEqual(101)
  })

  it('fires the GSh-30-1 at its rated 1800 rpm', () => {
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(MIG29, [], scene, true, false)
    const n = roundsFiredInOneSecond(new GunSystem(GSH301, scene), shooter)
    expect(n).toBeGreaterThanOrEqual(29)
    expect(n).toBeLessThanOrEqual(31)
  })

  it('does not bank time while the trigger is released', () => {
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    const gun = new GunSystem(M61A1, scene)
    gun.fire(shooter.state, shooter.spec)
    gun.update(DT, [])
    for (let i = 0; i < 120; i++) gun.update(DT, [])      // two seconds released
    const before = gun.getRoundsRemaining()
    gun.fire(shooter.state, shooter.spec)
    gun.update(DT, [])
    expect(before - gun.getRoundsRemaining()).toBeLessThanOrEqual(2)
  })
})

describe('gunHitZoneFromBodyOffset', () => {
  it('reads zones in the target body frame', () => {
    expect(gunHitZoneFromBodyOffset([4, 0, 0])).toBe('COCKPIT')
    expect(gunHitZoneFromBodyOffset([-2.5, 0, 0])).toBe('ENGINE')
    expect(gunHitZoneFromBodyOffset([-4.8, 0, 0])).toBe('TAIL')
    expect(gunHitZoneFromBodyOffset([0, -3, 0])).toBe('WING_LEFT')
    expect(gunHitZoneFromBodyOffset([0, 3, 0])).toBe('WING_RIGHT')
    expect(gunHitZoneFromBodyOffset([0, 0, 1.5])).toBe('FUSELAGE')
  })

  it('hits the right wing of a target flying east when the round passes south of it', () => {
    // Target heading east (yaw +90°): its right wing points south (−N).
    const scene = new THREE.Scene()
    const target = new PlayerAircraft(MIG29, [], scene, true, false)
    const half = Math.PI / 4
    target.state.attitudeQuat = [Math.cos(half), 0, 0, Math.sin(half)]
    target.state.positionNED = [0, 0, -5000]
    const hits: string[] = []
    const gun = new GunSystem(M61A1, scene)
    gun.setOnTargetHit((_t, zone) => hits.push(zone))
    // A shooter 600 m west-southwest, firing east along N = −3.
    const shooter = new PlayerAircraft(F16C, [], scene, true, false)
    shooter.state.positionNED = [-3, -600, -5000]
    shooter.state.velocityNED = [0, 0, 0]
    shooter.state.attitudeQuat = [Math.cos(half), 0, 0, Math.sin(half)]
    gun.fire(shooter.state, { ...shooter.spec, gunMuzzleBodyM: [0, 0, 0] })
    for (let i = 0; i < 60 && hits.length === 0; i++) gun.update(DT, [target])
    expect(hits[0]).toBe('WING_RIGHT')
  })
})

describe('weapons safe', () => {
  it('holds fire on gun and missiles when master arm is off', () => {
    const scene = new THREE.Scene()
    const player = new PlayerAircraft(F16C, [], scene, true, false)
    player.weaponsSafe = true
    const rounds = player.gun.getRoundsRemaining()
    const bandit = new PlayerAircraft(MIG29, [], scene, true, false)
    bandit.state.positionNED = [2000, 0, -5000]
    const trigger = neutralControls({ throttle: 0.8, fireGun: true, fireMissile: true })
    player.update(DT, trigger, [bandit])
    player.update(DT, trigger, [bandit])
    expect(player.gun.getRoundsRemaining()).toBe(rounds)
    expect(player.missiles.getMissiles()).toHaveLength(0)
  })
})

it('damages a fighter with a snapshot and defeats it during a sustained M61 burst', () => {
  const scene = new THREE.Scene()
  const shooter = new PlayerAircraft(F16C, [], scene, true, false)
  const target = new PlayerAircraft(MIG29, [], scene, true, false)
  shooter.state.positionNED = [0, 0, -5000]
  shooter.state.velocityNED = [0, 0, 0]
  shooter.state.attitudeQuat = [1, 0, 0, 0]
  target.state.positionNED = [20, 0, -5000]
  target.state.velocityNED = [0, 0, 0]
  target.state.attitudeQuat = [1, 0, 0, 0]
  const gun = new GunSystem(M61A1, scene)
  const spec = { ...shooter.spec, gunMuzzleBodyM: [0, 0, 0] as [number, number, number] }
  let tick = 0
  while (tick < 90 && !isAirframeLost(target.damage)) {
    gun.fire(shooter.state, spec)
    gun.update(DT, [target])
    tick++
    if (tick === 12) {
      expect(target.damage.zones.FUSELAGE).toBeGreaterThan(0)
      expect(isAirframeLost(target.damage)).toBe(false)
    }
  }
  expect(isAirframeLost(target.damage)).toBe(true)
  expect(tick * DT).toBeGreaterThanOrEqual(1)
  expect(tick * DT).toBeLessThanOrEqual(1.5)
})

// ── Burst events ────────────────────────────────────────────────────────────

/** 30° nose down, heading north. */
const DIVE_QUAT: [number, number, number, number] = [Math.cos(Math.PI / 12), 0, -Math.sin(Math.PI / 12), 0]
const DIVE_DIR: Vec3 = [Math.cos(Math.PI / 6), 0, Math.sin(Math.PI / 6)]
const AIM_N = 0
const AIM_E = 0

/** A shooter wired to a real bus, stepped one sim tick at a time. */
function burstRig(gunSpec?: GunSpec, shooterId = 'player') {
  let now = 0
  const bus = new CombatEventBus(() => now)
  const events: CombatEvent[] = []
  bus.onAny(e => { events.push(e) })
  const scene = new THREE.Scene()
  const shooter = new PlayerAircraft(F16C, [], scene, true, false)
  const gun = gunSpec ? new GunSystem(gunSpec, scene) : shooter.gun
  if (gunSpec) gun.setCombatEventSink(e => bus.emit(e), shooterId)
  else shooter.setCombatEventBus(bus, shooterId)
  // cos(2π · 0.25) = 0, so no round is dispersed off the boresight.
  gun.setRng(() => 0.25)
  const spec = { ...shooter.spec, gunMuzzleBodyM: [0, 0, 0] as Vec3 }

  /** One tick, with the trigger held or released. */
  function tick(held: boolean, enemies: PlayerAircraft[] = [], grounds: GroundTarget[] = []): void {
    now += DT
    if (held) gun.fire(shooter.state, spec)
    gun.update(DT, enemies, grounds)
  }

  /** Release the trigger and fly every round out. */
  function drain(enemies: PlayerAircraft[] = [], grounds: GroundTarget[] = []): void {
    for (let i = 0; i < 400 && gun.activeRoundCount > 0; i++) tick(false, enemies, grounds)
  }

  /** A strafing pass: `rangeM` short of the ground aim point along a 30° dive. */
  function aimAtGround(rangeM = 400): void {
    const height = getTerrainHeightAtNED([AIM_N, AIM_E, 0])
    shooter.state.positionNED = [
      AIM_N - DIVE_DIR[0] * rangeM,
      AIM_E,
      -height - DIVE_DIR[2] * rangeM,
    ]
    shooter.state.velocityNED = [DIVE_DIR[0] * 200, 0, DIVE_DIR[2] * 200]
    shooter.state.attitudeQuat = [...DIVE_QUAT]
  }

  /** Level flight far above everything. */
  function aimAtSky(): void {
    shooter.state.positionNED = [0, 0, -5000]
    shooter.state.velocityNED = [200, 0, 0]
    shooter.state.attitudeQuat = [1, 0, 0, 0]
  }

  const of = <K extends CombatEvent['kind']>(kind: K) =>
    events.filter((e): e is Extract<CombatEvent, { kind: K }> => e.kind === kind)

  return { bus, events, of, scene, shooter, gun, spec, tick, drain, aimAtGround, aimAtSky }
}

describe('GunSystem burst events', () => {
  it('terrain-only burst activity', () => {
    const rig = burstRig()
    rig.aimAtGround()
    for (let i = 0; i < 12; i++) rig.tick(true)
    expect(rig.gun.activeRoundCount).toBeGreaterThan(0)
    rig.drain()

    expect(rig.gun.activeRoundCount).toBe(0)
    expect(rig.of('HIT')).toHaveLength(0)
    const releases = rig.of('RELEASE')
    expect(releases).toHaveLength(1)
    expect(releases[0]).toMatchObject({ shooterId: 'player', weaponId: M61A1.id, weaponClass: 'GUN' })
    expect(rig.events[0]!.kind).toBe('RELEASE')

    const impacts = rig.of('IMPACT')
    expect(impacts.length).toBeGreaterThan(1)
    for (const impact of impacts) {
      expect(impact).toMatchObject({ shooterId: 'player', weaponId: M61A1.id, weaponClass: 'GUN' })
      expect(impact.impactNED[2]).toBe(-getTerrainHeightAtNED(impact.impactNED))
    }
    // The last contact is timed after the trigger was let go.
    expect(impacts.at(-1)!.t).toBeGreaterThan(12 * DT)
  })

  it('reports a burst that lasts a single tick', () => {
    const rig = burstRig()
    rig.aimAtGround()
    rig.tick(true)
    expect(rig.of('RELEASE')).toHaveLength(1)
    expect(rig.gun.activeRoundCount).toBeGreaterThan(0)
    rig.drain()
    expect(rig.of('IMPACT').length).toBeGreaterThan(0)
    expect(rig.gun.activeRoundCount).toBe(0)
  })

  it('reports two separate bursts twice', () => {
    const rig = burstRig()
    rig.aimAtSky()
    for (let i = 0; i < 3; i++) rig.tick(true)
    rig.tick(false)
    for (let i = 0; i < 3; i++) rig.tick(true)
    expect(rig.of('RELEASE')).toHaveLength(2)
  })

  it('reports one release for a held trigger on a gun slower than the tick', () => {
    const rig = burstRig(GSH301)
    rig.aimAtSky()
    for (let i = 0; i < 20; i++) rig.tick(true)
    expect(rig.of('RELEASE')).toHaveLength(1)
  })

  it('snapshots the shooter by value on the first round', () => {
    const rig = burstRig()
    rig.aimAtSky()
    rig.tick(true)
    rig.shooter.state.positionNED[0] = 999
    rig.shooter.state.velocityNED[0] = 999
    expect(rig.of('RELEASE')[0]!.shooterState).toEqual({
      positionNED: [0, 0, -5000],
      velocityNED: [200, 0, 0],
    })
  })

  it('says nothing for a dry trigger', () => {
    const rig = burstRig({ ...M61A1, totalRounds: 0 })
    rig.aimAtGround()
    for (let i = 0; i < 5; i++) rig.tick(true)
    expect(rig.events).toHaveLength(0)
    expect(rig.gun.activeRoundCount).toBe(0)
  })

  it('starts a new burst after a refill', () => {
    const rig = burstRig({ ...M61A1, totalRounds: 1 })
    rig.aimAtSky()
    rig.tick(true)
    // Reloaded before any tick ran with the trigger released.
    rig.gun.refill()
    rig.tick(true)
    expect(rig.of('RELEASE')).toHaveLength(2)
    // Run dry, then reload: the dry ticks add nothing.
    for (let i = 0; i < 3; i++) rig.tick(true)
    expect(rig.of('RELEASE')).toHaveLength(2)
    rig.gun.refill()
    rig.tick(true)
    expect(rig.of('RELEASE')).toHaveLength(3)
  })

  it('reports no contact for rounds that expire in the air', () => {
    const rig = burstRig()
    rig.aimAtSky()
    for (let i = 0; i < 6; i++) rig.tick(true)
    rig.drain()
    expect(rig.gun.activeRoundCount).toBe(0)
    expect(rig.events.map(e => e.kind)).toEqual(['RELEASE'])
  })

  it('reports an air hit as HIT, with no IMPACT', () => {
    const rig = burstRig()
    rig.aimAtSky()
    rig.shooter.state.velocityNED = [0, 0, 0]
    const target = new PlayerAircraft(MIG29, [], rig.scene, true, false)
    target.state.positionNED = [20, 0, -5000]
    target.state.velocityNED = [0, 0, 0]
    target.state.attitudeQuat = [1, 0, 0, 0]
    rig.tick(true, [target])
    rig.drain([target])
    expect(rig.of('HIT').length).toBeGreaterThan(0)
    expect(rig.of('IMPACT')).toHaveLength(0)
    expect(rig.gun.activeRoundCount).toBe(0)
  })

  it('reports a ground hit as HIT, with no IMPACT', () => {
    const rig = burstRig()
    rig.aimAtGround()
    const tank = new GroundTarget(T90, rig.scene, [AIM_N, AIM_E, 0], 0, 'tank_1')
    rig.tick(true, [], [tank])
    const fired = rig.gun.activeRoundCount
    rig.drain([], [tank])
    expect(rig.of('HIT')).toHaveLength(fired)
    expect(rig.of('HIT')[0]).toMatchObject({ targetId: 'tank_1', targetKind: 'GROUND' })
    expect(rig.of('IMPACT')).toHaveLength(0)
  })

  it('credits each impact to the shooter and weapon of the round that made it', () => {
    const rig = burstRig(GSH301, 'aircraft_7')
    rig.aimAtGround()
    for (let i = 0; i < 4; i++) rig.tick(true)
    // The gun changes owner while its rounds are still in the air.
    rig.gun.setCombatEventSink(e => rig.bus.emit(e), 'aircraft_8')
    rig.drain()
    expect(rig.of('RELEASE').map(e => e.shooterId)).toEqual(['aircraft_7'])
    const impacts = rig.of('IMPACT')
    expect(impacts.length).toBeGreaterThan(0)
    for (const impact of impacts) {
      expect(impact).toMatchObject({ shooterId: 'aircraft_7', weaponId: GSH301.id, weaponClass: 'GUN' })
    }
  })

  it('reports at most one impact per shooter in a tick', () => {
    // Ten rounds a tick, so several strike the ground on the same tick.
    const rig = burstRig({ ...M61A1, rateOfFireRPM: 36000 })
    rig.aimAtGround()
    let crowdedTicks = 0
    for (let i = 0; i < 90; i++) {
      const live = rig.gun.activeRoundCount
      const before = rig.of('IMPACT').length
      rig.tick(i < 6)
      const added = rig.of('IMPACT').length - before
      expect(added).toBeLessThanOrEqual(1)
      if (i >= 6 && live - rig.gun.activeRoundCount > 1) {
        expect(added).toBe(1)
        crowdedTicks++
      }
    }
    expect(crowdedTicks).toBeGreaterThan(0)
    expect(rig.gun.activeRoundCount).toBe(0)
  })
})

describe('GunSystem burst identity', () => {
  const ids = (events: ReadonlyArray<{ releaseId?: string }>) => events.map(e => e.releaseId).join()
  const distinct = (events: ReadonlyArray<{ releaseId?: string }>) => [...new Set(events.map(e => e.releaseId))].join()

  it('late rounds retain the first burst ID after a second burst starts', () => {
    const rig = burstRig()
    rig.aimAtGround(900)
    for (let i = 0; i < 3; i++) rig.tick(true)
    rig.tick(false)
    rig.aimAtGround(200)
    for (let i = 0; i < 3; i++) rig.tick(true)
    // Both bursts are still in the air.
    expect(rig.of('IMPACT')).toHaveLength(0)
    rig.drain()

    expect(ids(rig.of('RELEASE'))).toBe('player:GUN:1,player:GUN:2')
    // The second, nearer burst lands first and the first one still answers to its own ID.
    expect(distinct(rig.of('IMPACT'))).toBe('player:GUN:2,player:GUN:1')
  })

  it('gives late hits the ID of the burst that fired them', () => {
    const rig = burstRig()
    const farTank = new GroundTarget(T90, rig.scene, [AIM_N, AIM_E, 0], 0, 'tank_far')
    const nearTank = new GroundTarget(T90, rig.scene, [AIM_N, AIM_E + 200, 0], 0, 'tank_near')
    const tanks = [farTank, nearTank]
    rig.aimAtGround(600)
    for (let i = 0; i < 3; i++) rig.tick(true, [], tanks)
    rig.tick(false, [], tanks)
    rig.aimAtGround(150)
    rig.shooter.state.positionNED[1] += 200
    for (let i = 0; i < 3; i++) rig.tick(true, [], tanks)
    rig.drain([], tanks)

    const hitsOn = (targetId: string) => rig.of('HIT').filter(e => e.targetId === targetId)
    expect(rig.of('HIT')[0]!.targetId).toBe('tank_near')
    expect(distinct(hitsOn('tank_far'))).toBe('player:GUN:1')
    expect(distinct(hitsOn('tank_near'))).toBe('player:GUN:2')
  })

  it('coalesces ground contacts within a burst and never across two', () => {
    // Ten rounds a tick, and two bursts timed to be landing together.
    const rig = burstRig({ ...M61A1, rateOfFireRPM: 36000 })
    const perTick: string[][] = []
    const tick = (held: boolean) => {
      const before = rig.of('IMPACT').length
      rig.tick(held)
      perTick.push(rig.of('IMPACT').slice(before).map(e => String(e.releaseId)))
    }
    rig.aimAtGround(600)
    for (let i = 0; i < 6; i++) tick(true)
    tick(false)
    rig.aimAtGround(440)
    for (let i = 0; i < 6; i++) tick(true)
    for (let i = 0; i < 400 && rig.gun.activeRoundCount > 0; i++) tick(false)

    for (const landed of perTick) expect(new Set(landed).size).toBe(landed.length)
    const shared = perTick.filter(landed => landed.length === 2)
    expect(shared.length).toBeGreaterThan(0)
    expect([...shared[0]!].sort().join()).toBe('player:GUN:1,player:GUN:2')
  })

  it('keeps a burst unresolved until the trigger is up and its last round is gone', () => {
    // One round a second, so the trigger can be held with nothing in the air.
    const rig = burstRig({ ...M61A1, rateOfFireRPM: 60 })
    const state = () => `${rig.gun.openReleaseId}|${rig.gun.unresolvedReleaseIds?.join()}`
    rig.aimAtGround(200)
    expect(state()).toBe('null|')

    rig.tick(true)
    expect(state()).toBe('player:GUN:1|player:GUN:1')
    for (let i = 0; i < 30; i++) rig.tick(true)
    expect(rig.gun.activeRoundCount).toBe(0)
    expect(state()).toBe('player:GUN:1|player:GUN:1')
    rig.tick(false)
    expect(state()).toBe('null|')
  })

  it('holds each identity through a rearm and a clean expiry, and drops them on disposal', () => {
    const rig = burstRig()
    const unresolved = () => rig.gun.unresolvedReleaseIds?.join()
    rig.aimAtSky()
    for (let i = 0; i < 3; i++) rig.tick(true)
    rig.tick(false)
    expect(rig.gun.openReleaseId).toBeNull()
    expect(unresolved()).toBe('player:GUN:1')

    rig.gun.refill()
    rig.tick(true)
    expect(unresolved()).toBe('player:GUN:1,player:GUN:2')

    rig.drain()
    expect(unresolved()).toBe('')
    expect(rig.events.map(e => e.kind)).toEqual(['RELEASE', 'RELEASE'])

    rig.tick(true)
    expect(unresolved()).toBe('player:GUN:3')
    rig.gun.dispose()
    expect(rig.gun.openReleaseId).toBeNull()
    expect(unresolved()).toBe('')
  })
})

describe('rounds leave the gun port', () => {
  /** How far ahead of the muzzle, and off the bore line, a point is. */
  const fromMuzzle = (gun: GunSystem, jet: PlayerAircraft, p: Vec3) => {
    const m = gun.muzzlePosition(jet.state, jet.spec)
    const d = v3sub(p, m), bore = quatRotateVec(jet.state.attitudeQuat, [1, 0, 0])
    const ahead = v3dot(d, bore)
    return { ahead, off: Math.hypot(...v3sub(d, v3scale(bore, ahead))) }
  }

  it('has a round just fired where the time since it was due puts it', () => {
    const scene = new THREE.Scene()
    const jet = new PlayerAircraft(F22, [], scene, true, false)
    const gun = new GunSystem({ ...M61A1, dispersionMrad: 0 }, scene, jet.mesh)
    gun.fire(jet.state, jet.spec)
    gun.update(DT, [])
    // Due during this step, so less than one step of muzzle velocity ahead.
    const rounds = gun.getRounds().map(r => fromMuzzle(gun, jet, r.positionNED))
    expect(rounds.length).toBeGreaterThan(0)
    for (const { ahead, off } of rounds) {
      expect(ahead).toBeGreaterThan(-0.1)
      expect(ahead).toBeLessThan(M61A1.muzzleVelocityMS * DT + 0.1)
      expect(off).toBeLessThan(0.1)
    }
    expect(Math.min(...rounds.map(r => r.ahead))).toBeLessThan(M61A1.muzzleVelocityMS * 60 / M61A1.rateOfFireRPM)
  })

  it('never draws a streak behind the muzzle', () => {
    const scene = new THREE.Scene()
    const jet = new PlayerAircraft(F22, [], scene, true, false)
    const gun = new GunSystem(M61A1, scene, jet.mesh)
    const mesh = scene.children.filter((o): o is THREE.InstancedMesh => o.name === 'round-renderer').at(-1)!
    const m = new THREE.Matrix4()
    let drawn = 0
    for (let i = 0; i < 10; i++) {
      gun.fire(jet.state, jet.spec)
      gun.update(DT, [])
      gun.updateMeshes()
      for (let j = 0; j < mesh.count; j++) {
        mesh.getMatrixAt(j, m)
        const tail = new THREE.Vector3(0, -1, 0).applyMatrix4(m)
        expect(fromMuzzle(gun, jet, [-tail.z, tail.x, -tail.y]).ahead).toBeGreaterThan(-0.01)
        drawn++
      }
    }
    expect(drawn).toBeGreaterThan(10)
  })
})

describe('self-destructing shells', () => {
  /** Fire one second at 3,000 m, then list when each burst showed. */
  function bursts(spec: GunSpec, altitudeM = 3000) {
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(MIG29, [], scene, true, false)
    shooter.state.positionNED = [0, 0, -altitudeM]
    const gun = new GunSystem(spec, scene)
    const { fire } = getTrailFields(scene)
    const times: number[] = []
    for (let i = 0; i < 17 * 60; i++) {
      if (i < 60) gun.fire(shooter.state, shooter.spec)
      const before = fire.liveCount
      gun.update(DT, [])
      for (let k = before; k < fire.liveCount; k++) times.push(i * DT)
    }
    return { times, gun }
  }

  it('bursts every missed GSh-30-1 shell 7.5 to 14.5 s after firing', () => {
    const { times, gun } = bursts(GSH301)
    expect(times).toHaveLength(GSH301.totalRounds - gun.roundsRemaining)
    expect(Math.min(...times)).toBeGreaterThanOrEqual(7.4)
    expect(Math.max(...times)).toBeLessThanOrEqual(15.6)
    expect(gun.activeRoundCount).toBe(0)
  })

  it('leaves the Vulcan and GAU-8 without bursts', () => {
    expect(bursts(M61A1).times).toEqual([])
    expect(bursts(GAU8).times).toEqual([])
  })

  it('does not burst shells that reached the ground first', () => {
    expect(bursts(GSH301, getTerrainHeightAtNED([0, 0, 0]) + 60).times).toEqual([])
  })

  it('cannot hit anything once spent', () => {
    const scene = new THREE.Scene()
    const shooter = new PlayerAircraft(MIG29, [], scene, true, false)
    shooter.state.positionNED = [0, 0, -3000]
    const gun = new GunSystem(GSH301, scene)
    gun.fire(shooter.state, shooter.spec)
    gun.update(DT, [])
    const round = gun.getRounds()[0]!
    for (let i = 0; i < 6 * 60; i++) gun.update(DT, [])
    const target = new PlayerAircraft(F16C, [], scene, true, false)
    const hits: unknown[] = []
    gun.setOnTargetHit((...hit) => hits.push(hit))
    for (let i = 0; i < 60; i++) {
      target.state.positionNED = [...round.positionNED]
      gun.update(DT, [target])
    }
    expect(hits).toEqual([])
  })
})
