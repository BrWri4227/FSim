import { Group, InstancedMesh, Scene } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { URAL, ZSU234 } from '../data/groundTargets/catalog'
import { GroundTarget } from '../entities/GroundTarget'
import { ExplosionManager } from '../scene/ExplosionEffect'
import type { Vec3 } from '../types/common'
import { nedToThree } from '../utils/MathUtils'
import { setNearMissListener, type NearMissEvent } from '../weapons/NearMiss'
import type { NetGroundFire, NetGroundMissile } from './MultiplayerTypes'
import { RemoteGroundFire } from './RemoteGroundFire'

const DT = 1 / 60
/** Three ticks, the rate the simulator sends at. */
const FRAME_TICKS = 3
const JET: Vec3 = [3000, 0, -2000]

const missile = (id: string, positionNED: Vec3, speedMS = 600): NetGroundMissile => ({
  id, shooterId: 'site', positionNED, velocityNED: [speedMS, 0, 0],
  targetEntityId: 'jet', active: true, weaponId: 'sam_radar',
})
const frame = (...missiles: NetGroundMissile[]): NetGroundFire => ({ missiles, tracks: [], bursts: [] })
const burst = (rounds: number, unitId = 'gun', direction: Vec3 = [0, 0, -1]): NetGroundFire =>
  ({ missiles: [], tracks: [], bursts: [{ unitId, direction, rounds }] })

function field() {
  const scene = new Scene()
  // The units' own models stay out of the scene the missiles are counted in.
  const world = new Scene()
  const units = new Map([
    ['gun', new GroundTarget(ZSU234, world, [0, 0, 0], 0, 'gun')],
    ['east', new GroundTarget(ZSU234, world, [0, 5000, 0], 0, 'east')],
    ['wreck', new GroundTarget(ZSU234, world, [0, 0, 0], 0, 'wreck')],
    ['truck', new GroundTarget(URAL, world, [0, 0, 0], 0, 'truck')],
  ])
  units.get('wreck')!.state.destroyed = true
  const fire = new RemoteGroundFire(scene, () => [JET], id => units.get(id))
  const bursts = vi.spyOn(ExplosionManager.prototype, 'spawn')
  return {
    fire,
    bursts,
    scene,
    units,
    apply: (next: NetGroundFire) => fire.apply(next, id => id),
    run: (ticks: number) => { for (let i = 0; i < ticks; i++) fire.update(DT) },
    /** Missile meshes in the scene. */
    drawn: () => scene.children.filter(child => child instanceof Group).length,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  setNearMissListener(null)
})

describe('RemoteGroundFire', () => {
  it('a replicated missile moves smoothly and explodes once', () => {
    const f = field()
    const north: number[] = []
    // From the unit at the origin to the jet, 600 m/s for five seconds.
    for (let tick = 0; tick < 300; tick++) {
      if (tick % FRAME_TICKS === 0) f.apply(frame(missile('m', [tick * 600 * DT, 0, -2000])))
      north.push(f.fire.getMissiles()[0]!.positionNED[0])
      f.run(1)
    }
    expect(north[0]).toBe(0)
    for (let i = 1; i < north.length; i++) expect(north[i]! - north[i - 1]!).toBeCloseTo(10)
    expect(f.bursts).not.toHaveBeenCalled()
    expect(f.drawn()).toBe(1)

    f.apply(frame())
    f.run(FRAME_TICKS)
    f.apply(frame())

    expect(f.bursts).toHaveBeenCalledTimes(1)
    expect(f.bursts.mock.calls[0]![0].distanceTo(nedToThree(JET))).toBeLessThan(60)
    expect(f.fire.getMissiles()).toEqual([])
    expect(f.drawn()).toBe(0)
  })

  it('a missile that burst between two frames is still seen to burst', () => {
    const f = field()
    // Last heard of short of the jet, and already drawn past it when the news comes.
    f.apply(frame(missile('m', [JET[0] - 80, 0, -2000], 1500)))
    f.run(6)
    f.apply(frame())

    expect(f.bursts).toHaveBeenCalledTimes(1)
    expect(f.bursts.mock.calls[0]![0].distanceTo(nedToThree(JET))).toBeLessThan(1)
  })

  it('a missile that ends far from every jet just vanishes', () => {
    const f = field()
    f.apply(frame(missile('m', [JET[0] - 200, 0, -2000])))
    f.run(FRAME_TICKS)
    f.apply(frame())

    expect(f.bursts).not.toHaveBeenCalled()
    expect(f.drawn()).toBe(0)
  })

  it('replicated missiles vanish when frames stop', () => {
    const f = field()
    f.apply({
      // One of them right at the jet.
      missiles: [missile('a', [0, 0, -2000]), missile('b', [...JET], 0)],
      tracks: [{ unitId: 'site', targetId: 'jet', engaging: false }],
      bursts: [],
    })
    f.run(59)
    expect(f.fire.getMissiles()).toHaveLength(2)
    expect(f.fire.getTracks()).toHaveLength(1)

    f.run(2)

    expect(f.fire.getMissiles()).toEqual([])
    expect(f.fire.getTracks()).toEqual([])
    expect(f.drawn()).toBe(0)
    expect(f.bursts).not.toHaveBeenCalled()
  })

  it('a frame that arrives in time keeps them for another second', () => {
    const f = field()
    f.apply(frame(missile('a', [0, 0, -2000])))
    f.run(59)
    f.apply(frame(missile('a', [600, 0, -2000])))
    f.run(59)
    expect(f.fire.getMissiles()).toHaveLength(1)
  })
})

describe('RemoteGroundFire gun rounds', () => {
  it('drawn rounds never exceed their pool', () => {
    const f = field()
    f.apply(burst(200, 'gun'))
    f.apply(burst(200, 'east'))
    f.apply(burst(112, 'east'))
    const fromFirstGun = () => f.fire.getRounds().filter(r => r.positionNED[1] < 2500).length
    expect(f.fire.getRounds()).toHaveLength(512)
    expect(fromFirstGun()).toBe(200)

    f.apply(burst(1, 'east'))

    expect(f.fire.getRounds()).toHaveLength(512)
    expect(fromFirstGun()).toBe(199)
    f.fire.updateMeshes()
    const mesh = f.scene.getObjectByName('round-renderer') as InstancedMesh
    expect(mesh.count).toBe(f.fire.getRounds().filter(r => r.tracer).length)
    expect(mesh.instanceMatrix.count).toBe(512)
  })

  it('every fourth round of this gun is a tracer, across bursts', () => {
    const f = field()
    f.apply(burst(9))
    f.apply(burst(4))
    expect(f.fire.getRounds().flatMap((r, i) => (r.tracer ? [i] : []))).toEqual([0, 4, 8, 12])
  })

  it('leaves the muzzle at the gun\'s speed, spread over the time between frames', () => {
    const f = field()
    f.apply(burst(5))
    const [n, e, down] = f.units.get('gun')!.state.positionNED
    const heights = f.fire.getRounds().map(r => down - 3 - r.positionNED[2])
    // 970 m/s over 0 to 40 ms.
    heights.forEach((height, i) => expect(height).toBeCloseTo(970 * 0.01 * i, -1))
    for (const r of f.fire.getRounds()) {
      expect(Math.hypot(...r.velocityNED)).toBeCloseTo(970, 0)
      expect(Math.hypot(r.positionNED[0] - n, r.positionNED[1] - e)).toBeLessThan(2)
    }
    // Spread, not one line.
    expect(new Set(f.fire.getRounds().map(r => r.velocityNED[0])).size).toBe(5)
  })

  it('drawn rounds burst at their self-destruct time and end at the ground', () => {
    const f = field()
    f.apply(burst(1))
    f.run(6.9 * 60)
    expect(f.fire.getRounds()).toHaveLength(1)
    f.run(12)
    expect(f.fire.getRounds()).toEqual([])

    f.apply(burst(1, 'gun', [0.8, 0, 0.6]))
    f.run(6)
    expect(f.fire.getRounds()).toEqual([])
  })

  it('a unit that is unknown, a wreck or without a gun fires nothing', () => {
    const f = field()
    for (const unitId of ['nobody', 'wreck', 'truck']) f.apply(burst(5, unitId))
    expect(f.fire.getRounds()).toEqual([])
  })

  it('a round that passes the pilot is reported once', () => {
    const f = field()
    const [n, e, down] = f.units.get('gun')!.state.positionNED
    const heard: NearMissEvent[] = []
    setNearMissListener({ position: () => [n + 10, e, down - 400], onNearMiss: event => { heard.push(event) } })
    f.apply(burst(1))
    f.run(120)
    expect(heard).toEqual([expect.objectContaining({ kind: 'round' })])
  })

  it('rounds in the air finish their flight when the guns stop', () => {
    const f = field()
    f.apply(burst(5))
    // The one empty frame, and then nothing for well over the silence limit.
    f.apply(frame())
    f.run(120)
    expect(f.fire.getRounds()).toHaveLength(5)

    f.fire.clear()

    expect(f.fire.getRounds()).toEqual([])
    f.fire.updateMeshes()
    expect((f.scene.getObjectByName('round-renderer') as InstancedMesh | undefined)?.count ?? 0).toBe(0)
  })
})
