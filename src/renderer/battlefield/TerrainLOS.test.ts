import { describe, expect, it } from 'vitest'
import { hasTerrainLOS, LosCache, type HeightAt } from './TerrainLOS'
import type { Vec3 } from '../types/common'

const flat: HeightAt = () => 0
/** A 300 m ridge, 200 m thick, 3 km north. */
const ridge: HeightAt = p => (Math.abs(p[0] - 3000) < 100 ? 300 : 0)
const site: Vec3 = [0, 0, -3]

describe('hasTerrainLOS', () => {
  it('sees anything above flat ground', () => {
    expect(hasTerrainLOS(site, [8000, 500, -50], flat)).toBe(true)
  })

  it('a ridge masks a low aircraft behind it, not a high one or one in front of it', () => {
    expect(hasTerrainLOS(site, [6000, 0, -150], ridge)).toBe(false)
    expect(hasTerrainLOS(site, [6000, 0, -1500], ridge)).toBe(true)
    expect(hasTerrainLOS(site, [2500, 0, -50], ridge)).toBe(true)
  })

  it('the earth curves a far, low aircraft below the radar horizon', () => {
    // 4/3-earth horizon for a 3 m sensor and a 100 m target is about 48 km.
    expect(hasTerrainLOS(site, [40_000, 0, -100], flat)).toBe(true)
    expect(hasTerrainLOS(site, [60_000, 0, -100], flat)).toBe(false)
    expect(hasTerrainLOS(site, [60_000, 0, -5000], flat)).toBe(true)
  })
})

describe('LosCache', () => {
  it('recomputes on its period, not every tick, with staggered phases', () => {
    let calls = 0
    const c = new LosCache(0.2, 0)
    for (let i = 0; i < 60; i++) c.step(1 / 60, () => { calls++; return true })
    expect(calls).toBeGreaterThanOrEqual(5)
    expect(calls).toBeLessThanOrEqual(6)

    const firstTick = (phase: number) => {
      const k = new LosCache(0.2, phase)
      for (let i = 0; i < 60; i++) {
        let hit = false
        k.step(1 / 60, () => { hit = true; return true })
        if (hit) return i
      }
      return -1
    }
    expect(firstTick(0)).not.toBe(firstTick(0.5))
  })
})
