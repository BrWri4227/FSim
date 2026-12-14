import { describe, expect, it } from 'vitest'
import { SERVICE_LOOP, pointOnLoop, runwayOccupied } from './AirfieldLife'
import { buildAirbaseLayout } from './airbase/AirbaseLayout'
import { RUNWAY_ELEV_M } from './TerrainHeight'

describe('airfield life', () => {
  it('keeps service vehicles off every runway and taxiway', () => {
    const paved = buildAirbaseLayout().pavements.filter(p => p.kind !== 'apron')
    for (let d = 0; d < 3000; d += 5) {
      const { n, e } = pointOnLoop(d)
      for (const p of paved) {
        const inside = n >= Math.min(p.n0, p.n1) - 3 && n <= Math.max(p.n0, p.n1) + 3 &&
          e >= Math.min(p.e0, p.e1) - 3 && e <= Math.max(p.e0, p.e1) + 3
        expect(inside, `${p.name} at ${n},${e}`).toBe(false)
      }
    }
    expect(SERVICE_LOOP.every(([, e]) => e >= 500)).toBe(true)
  })

  it('reports the runway occupied only for traffic on it, near the ground', () => {
    expect(runwayOccupied([[100, 5, -RUNWAY_ELEV_M]])).toBe(true)
    expect(runwayOccupied([[100, 5, -(RUNWAY_ELEV_M + 300)]])).toBe(false)
    expect(runwayOccupied([[100, 200, -RUNWAY_ELEV_M]])).toBe(false)
  })
})
