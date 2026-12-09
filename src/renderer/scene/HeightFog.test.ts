import { describe, expect, it } from 'vitest'
import { densityForVisibility, fogFactor, opticalDepth } from './HeightFog'

describe('HeightFog', () => {
  it('leaves 2 % contrast at the visibility distance along the ground', () => {
    const vis = 20000
    const d0 = densityForVisibility(vis)
    expect(fogFactor(d0, 2000, 0, 0, vis)).toBeCloseTo(0.98, 3)
  })

  it('is symmetric: looking up and looking down the same line agree', () => {
    const d0 = densityForVisibility(60000)
    const up = opticalDepth(d0, 2000, 0, 5000, 20000)
    const down = opticalDepth(d0, 2000, 5000, 0, 20000)
    expect(up).toBeCloseTo(down, 9)
  })

  it('thins out with altitude so the ground below a high jet stays readable', () => {
    const d0 = densityForVisibility(90000)
    const slant = 20000
    const fromAltitude = fogFactor(d0, 1800, 5000, 0, slant)
    const alongGround = fogFactor(d0, 1800, 0, 0, slant)
    expect(fromAltitude).toBeLessThan(alongGround)
    expect(fromAltitude).toBeLessThan(0.5)
  })

  it('treats terrain below sea level as sea level instead of blowing up', () => {
    const d0 = densityForVisibility(10000)
    const f = fogFactor(d0, 2000, -50, -80, 1000)
    expect(f).toBeGreaterThan(0)
    expect(f).toBeLessThan(1)
  })
})
