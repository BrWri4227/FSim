import { describe, expect, it } from 'vitest'
import {
  forestDensity,
  getRunwaySpawnNED,
  RUNWAY_ELEV_M,
  RUNWAY_HALF_LEN_M,
  sampleTerrainHeightCoarseM,
  sampleTerrainHeightM,
} from './TerrainHeight'

describe('procedural terrain height', () => {
  it('is deterministic', () => {
    expect(sampleTerrainHeightM(12345, -6789)).toBe(sampleTerrainHeightM(12345, -6789))
  })

  it('keeps the runway pad level at runway elevation', () => {
    for (let n = -RUNWAY_HALF_LEN_M; n <= RUNWAY_HALF_LEN_M; n += 250) {
      for (const e of [-400, 0, 400]) {
        expect(sampleTerrainHeightM(n, e)).toBeCloseTo(RUNWAY_ELEV_M, 6)
      }
    }
    expect(-getRunwaySpawnNED(0).positionNED[2]).toBeCloseTo(RUNWAY_ELEV_M, 6)
  })

  it('is finite and continuous (no cliffs between samples 20 m apart)', () => {
    let maxStep = 0
    for (let n = -120000; n <= 120000; n += 3731) {
      for (let e = -120000; e <= 120000; e += 2917) {
        const h = sampleTerrainHeightM(n, e)
        expect(Number.isFinite(h)).toBe(true)
        maxStep = Math.max(maxStep, Math.abs(sampleTerrainHeightM(n + 20, e) - h))
      }
    }
    // 20 m apart, steepest believable slope ~70° → < 60 m.
    expect(maxStep).toBeLessThan(60)
  })

  it('has real mountains and real sea within the play area', () => {
    let max = -Infinity
    let min = Infinity
    for (let n = -150000; n <= 150000; n += 2000) {
      for (let e = -150000; e <= 150000; e += 2000) {
        const h = sampleTerrainHeightM(n, e)
        max = Math.max(max, h)
        min = Math.min(min, h)
      }
    }
    expect(max).toBeGreaterThan(2500)
    expect(min).toBeLessThan(0)
  })

  it('coarse sampler tracks the full one', () => {
    for (let n = -90000; n <= 90000; n += 15013) {
      for (let e = -90000; e <= 90000; e += 13007) {
        expect(Math.abs(sampleTerrainHeightCoarseM(n, e) - sampleTerrainHeightM(n, e))).toBeLessThan(400)
      }
    }
  })

  it('grows no forest on the airfield', () => {
    for (let n = -RUNWAY_HALF_LEN_M; n <= RUNWAY_HALF_LEN_M; n += 500) {
      expect(forestDensity(n, 0, RUNWAY_ELEV_M, 0)).toBe(0)
    }
  })
})
