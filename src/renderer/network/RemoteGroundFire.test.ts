import { Group, Scene } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ExplosionManager } from '../scene/ExplosionEffect'
import type { Vec3 } from '../types/common'
import { nedToThree } from '../utils/MathUtils'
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
const frame = (...missiles: NetGroundMissile[]): NetGroundFire => ({ missiles, tracks: [] })

function field() {
  const scene = new Scene()
  const fire = new RemoteGroundFire(scene, () => [JET])
  const bursts = vi.spyOn(ExplosionManager.prototype, 'spawn')
  return {
    fire,
    bursts,
    apply: (next: NetGroundFire) => fire.apply(next, id => id),
    run: (ticks: number) => { for (let i = 0; i < ticks; i++) fire.update(DT) },
    /** Missile meshes in the scene. */
    drawn: () => scene.children.filter(child => child instanceof Group).length,
  }
}

afterEach(() => vi.restoreAllMocks())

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
