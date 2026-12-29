import { describe, expect, it } from 'vitest'
import {
  alongLine, CARRIER, carrierApproachStart, CATAPULTS, DECK_OUTLINE, DECK_SPOTS, deckSpot, freeDeckSpot, GLIDE_DEG, HOOK_AIM_M, LANDING_AREA,
  LANDING_HALF_WIDTH_M, onLine, overDeck, PATH_HEIGHT_M, WIRES_M, type DeckLine,
} from './Carrier'
import { ISLAND } from './structures/carrier'
import { FIELDS } from './Fields'
import { getTerrainHeightAtNED, sampleTerrainHeightM, WATER_LEVEL_M } from './TerrainHeight'

const at = (right: number, fwd: number, altM: number) =>
  getTerrainHeightAtNED([CARRIER.north + fwd, CARRIER.east + right, -altM])
const lineOverDeck = (line: DeckLine, along: number, off: number) => {
  const p = onLine(line, along, off)
  return overDeck(CARRIER.north + p.fwd, CARRIER.east + p.right)
}

describe('carrier deck', () => {
  it('is the ground for whatever is above it, and nothing else', () => {
    expect(at(0, 0, CARRIER.deckM + 1.5)).toBe(CARRIER.deckM)
    expect(at(0, 0, 3000)).toBe(CARRIER.deckM)
    // Level with the hull or below the deck edge: still the sea, so no snap up.
    expect(at(0, 0, CARRIER.deckM - 1)).toBe(WATER_LEVEL_M)
    expect(at(0, 0, 0)).toBe(WATER_LEVEL_M)
    // Off each side.
    for (const [r, f] of [[60, 0], [-60, 0], [0, 180], [0, -180], [-40, 140]] as const) {
      expect(at(r, f, CARRIER.deckM + 2)).toBe(WATER_LEVEL_M)
    }
  })

  it('holds every catapult, wire and the whole landing area', () => {
    for (const cat of CATAPULTS) {
      // Main gear is 1.6 m either side, well behind the shuttle.
      for (const along of [-14, 0, cat.lengthM]) for (const off of [-1.7, 1.7]) expect(lineOverDeck(cat, along, off)).toBe(true)
    }
    for (const w of WIRES_M) for (const off of [-LANDING_HALF_WIDTH_M, LANDING_HALF_WIDTH_M]) {
      expect(lineOverDeck(LANDING_AREA, w, off)).toBe(true)
    }
    for (let a = 2; a < LANDING_AREA.lengthM; a += 5) expect(lineOverDeck(LANDING_AREA, a, 0)).toBe(true)
    // A jet stopped by the last wire has not reached the end.
    expect(WIRES_M[3] + 100).toBeLessThan(LANDING_AREA.lengthM - 20)
  })

  it('floats in deep water, clear of land on the approach and climb-out and of every airfield', () => {
    for (let f = -8000; f <= 5000; f += 250) for (const r of [-800, 0, 1200]) {
      expect(sampleTerrainHeightM(CARRIER.north + f, CARRIER.east + r)).toBeLessThan(-5)
    }
    expect(DECK_OUTLINE.every(([r, f]) => sampleTerrainHeightM(CARRIER.north + f, CARRIER.east + r) < -10)).toBe(true)
    for (const f of FIELDS) expect(Math.hypot(f.north - CARRIER.north, f.east - CARRIER.east)).toBeGreaterThan(9000)
  })

  it('starts an approach on the glide path, aimed at the wires', () => {
    const { positionNED: p, velocityNED: v } = carrierApproachStart(140)
    const { along, off } = alongLine(LANDING_AREA, p[0], p[1])
    expect(off).toBeCloseTo(0, 5)
    const height = -p[2] - CARRIER.deckM
    expect(Math.atan2(height, HOOK_AIM_M - along) * 180 / Math.PI).toBeCloseTo(GLIDE_DEG, 1)
    const t = (HOOK_AIM_M - along) / Math.hypot(v[0], v[1])
    const end = alongLine(LANDING_AREA, p[0] + v[0] * t, p[1] + v[1] * t)
    expect(end.off).toBeCloseTo(0, 3)
    expect(height - v[2] * t).toBeCloseTo(PATH_HEIGHT_M, 3)
  })
})

describe('deck spots', () => {
  it('has one for every pilot, on the deck, apart, and clear of the landing area and the island', () => {
    expect(DECK_SPOTS).toHaveLength(16)
    const jets = DECK_SPOTS.map((_, i) => deckSpot(6, i))
    // Nose, tail and wingtips of a Super Hornet, from its centre.
    const corners = jets.map(j => [[9, 0], [-9.3, 3], [-9.3, -3], [-2, 6.9], [-2, -6.9]].map(([f, r]) => ({ n: j.north + f!, e: j.east + r! })))
    corners.forEach((points, i) => {
      for (const { n, e } of points) {
        expect(overDeck(n, e), `spot ${i} on deck`).toBe(true)
        if (i !== 1) expect(Math.abs(alongLine(LANDING_AREA, n, e).off), `spot ${i} landing area`).toBeGreaterThan(LANDING_HALF_WIDTH_M)
        const f = n - CARRIER.north - ISLAND.fwd, r = e - CARRIER.east - ISLAND.right
        expect(Math.abs(f) < ISLAND.length / 2 && Math.abs(r) < ISLAND.width / 2, `spot ${i} island`).toBe(false)
      }
      jets.forEach((other, k) => {
        if (k > i) expect(Math.hypot(other.north - jets[i]!.north, other.east - jets[i]!.east), `${i}-${k}`).toBeGreaterThan(14.5)
      })
    })
  })

  it('gives a pilot the next spot when theirs is taken', () => {
    const at = (i: number) => { const s = deckSpot(6, i); return [s.north, s.east, -24] as const }
    expect(freeDeckSpot(0, [], 6)).toBe(0)
    expect(freeDeckSpot(0, [at(0), at(1)], 6)).toBe(2)
    expect(freeDeckSpot(15, [at(15)], 6)).toBe(0)
  })
})
