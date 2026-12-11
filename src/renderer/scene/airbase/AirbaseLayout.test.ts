import { describe, expect, it } from 'vitest'
import { buildAirbaseLayout, digitRects, papiWhite, parkingSpots, RWY_HALF_LEN, type Rect } from './AirbaseLayout'

const layout = buildAirbaseLayout()
/** The terrain is levelled out to here (TerrainHeight PAD_HALF_N / PAD_HALF_E). */
const PAD_N = RWY_HALF_LEN + 900
const PAD_E = 1500

const inside = (r: Rect, n: number, e: number, tol = 0) =>
  n >= r.n0 - tol && n <= r.n1 + tol && e >= r.e0 - tol && e <= r.e1 + tol
const touches = (a: Rect, b: Rect, tol = 0.5) =>
  a.n0 <= b.n1 + tol && b.n0 <= a.n1 + tol && a.e0 <= b.e1 + tol && b.e0 <= a.e1 + tol
const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.n1, b.n1) - Math.max(a.n0, b.n0)) * Math.max(0, Math.min(a.e1, b.e1) - Math.max(a.e0, b.e0))

describe('airbase layout', () => {
  it('keeps pavement, buildings and field lights on the levelled pad', () => {
    for (const p of layout.pavements) {
      expect(Math.max(Math.abs(p.n0), Math.abs(p.n1)), p.name).toBeLessThanOrEqual(PAD_N)
      expect(Math.max(Math.abs(p.e0), Math.abs(p.e1)), p.name).toBeLessThanOrEqual(PAD_E)
    }
    for (const s of layout.structures) {
      expect(Math.max(Math.abs(s.n0), Math.abs(s.n1)), s.kind).toBeLessThanOrEqual(PAD_N)
      expect(Math.max(Math.abs(s.e0), Math.abs(s.e1)), s.kind).toBeLessThanOrEqual(PAD_E)
    }
    // Approach lights run past the runway ends by design; nothing else may.
    for (const l of layout.lights) {
      if (Math.abs(l.n) > RWY_HALF_LEN + 2) expect(Math.abs(l.e)).toBeLessThanOrEqual(16)
      else expect(Math.abs(l.e)).toBeLessThanOrEqual(PAD_E)
    }
  })

  it('connects every piece of pavement to the runway', () => {
    const pav = layout.pavements
    const seen = new Set([pav.findIndex(p => p.kind === 'runway')])
    const queue = [...seen]
    while (queue.length) {
      const i = queue.shift()!
      pav.forEach((p, j) => {
        if (!seen.has(j) && touches(pav[i]!, p)) { seen.add(j); queue.push(j) }
      })
    }
    const unreached = pav.filter((_, j) => !seen.has(j)).map(p => p.name)
    expect(unreached).toEqual([])
  })

  it('puts no building on a runway or taxiway', () => {
    for (const s of layout.structures) {
      for (const p of layout.pavements) {
        if (p.kind === 'apron') continue
        expect(overlapArea(s, p), `${s.kind} on ${p.name}`).toBe(0)
      }
    }
  })

  it('paints markings only on pavement', () => {
    for (const m of layout.markings) {
      const cn = (m.n0 + m.n1) / 2, ce = (m.e0 + m.e1) / 2
      expect(layout.pavements.some(p => inside(p, cn, ce, 0.5))).toBe(true)
    }
  })

  it('parks every jet on pavement', () => {
    for (const spot of parkingSpots()) {
      expect(layout.pavements.some(p => inside(p, spot.n, spot.e)), spot.name).toBe(true)
    }
  })

  it('has the lights a pilot looks for', () => {
    const count = (pred: (l: (typeof layout.lights)[number]) => boolean) => layout.lights.filter(pred).length
    expect(count(l => l.kind === 'papi')).toBe(8)
    expect(count(l => l.kind === 'strobe')).toBeGreaterThan(10)
    expect(count(l => l.color === 'blue')).toBeGreaterThan(100)
    expect(count(l => l.color === 'red' && Math.abs(l.e - 74) < 0.01)).toBeGreaterThan(0)  // stop bars
  })
})

describe('PAPI', () => {
  const whites = (deg: number) => papiWhite(deg).filter(Boolean).length
  it('shows two white, two red on a 3° glide path', () => expect(whites(3)).toBe(2))
  it('all white when high, all red when low', () => {
    expect(whites(4)).toBe(4)
    expect(whites(2)).toBe(0)
  })
  it('the unit nearest the runway turns red first', () => {
    expect(papiWhite(3.3)).toEqual([false, true, true, true])
  })
})

describe('painted digits', () => {
  it('builds seven-segment strokes that grow away from the reader', () => {
    const one = digitRects('1', 0, 0, 'N', 18, 6, 1.5)
    expect(one).toHaveLength(2)
    for (const r of one) expect(r.n0).toBeGreaterThanOrEqual(0)
    const south = digitRects('8', 0, 0, 'S', 18, 6, 1.5)
    expect(south).toHaveLength(7)
    for (const r of south) expect(r.n1).toBeLessThanOrEqual(0)
  })
})
