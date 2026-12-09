import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { PathEmitter, getTrailFields, stepTrailFields, layMissileSmoke, disposeTrailFields } from './TrailSmoke'

describe('PathEmitter', () => {
  it('lays evenly spaced puffs regardless of frame length', () => {
    const em = new PathEmitter()
    const xs: number[] = []
    const collect = (n: number) => { for (let k = 0; k < n; k++) xs.push(em.out[k * 3]!) }
    collect(em.step(0, 0, 0, 2))
    // Uneven frames: 3 m, 0.5 m, 6.5 m.
    collect(em.step(3, 0, 0, 2))
    collect(em.step(3.5, 0, 0, 2))
    collect(em.step(10, 0, 0, 2))
    expect(xs.map(x => +x.toFixed(6))).toEqual([0, 2, 4, 6, 8, 10])
  })

  it('does not join a trail across a teleport or after reset', () => {
    const em = new PathEmitter()
    em.step(0, 0, 0, 2)
    expect(em.step(5000, 0, 0, 2)).toBe(0)
    em.reset()
    expect(em.step(9000, 0, 0, 2)).toBe(1)
    expect(em.out[0]).toBe(9000)
  })

  it('caps puffs on a very long frame and spreads them over the segment', () => {
    const em = new PathEmitter()
    em.step(0, 0, 0, 1)
    const n = em.step(1000, 0, 0, 1, 10)
    expect(n).toBe(10)
    expect(em.out[(n - 1) * 3]).toBeCloseTo(1000)
  })
})

describe('trail fields', () => {
  it('keep missile smoke alive after the emitter is gone and stop emitting while paused', () => {
    const scene = new THREE.Scene()
    const f = getTrailFields(scene)
    const em = new PathEmitter()
    layMissileSmoke(f, em, 0, 0, 0, 800, 0, 0)
    layMissileSmoke(f, em, 13, 0, 0, 800, 0, 0)
    stepTrailFields(scene, 1 / 60)
    const live = f.smoke.liveCount
    expect(live).toBeGreaterThan(3)
    // Paused frame: nothing new is laid.
    stepTrailFields(scene, 0)
    layMissileSmoke(f, em, 26, 0, 0, 800, 0, 0)
    expect(f.smoke.liveCount).toBe(live)
    // Smoke outlasts the missile by several seconds.
    stepTrailFields(scene, 5)
    expect(f.smoke.liveCount).toBe(live)
    disposeTrailFields(scene)
  })
})
