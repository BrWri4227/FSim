import { describe, expect, it } from 'vitest'
import { AIRCRAFT_ROSTER } from './catalog'
import { handlingSummary, measureHandling } from './handling'

describe('measured handling card', () => {
  const roster = AIRCRAFT_ROSTER.map(measureHandling)

  it('produces plausible numbers for every airframe', () => {
    for (const m of roster) {
      expect(m.rollTo90Sec).toBeGreaterThan(0.2)
      expect(m.rollTo90Sec).toBeLessThan(5)
      expect(m.turnRateDegS).toBeGreaterThan(3)
      expect(m.approachKts).toBeGreaterThan(90)
      expect(m.approachKts).toBeLessThan(220)
      expect(m.turnTrack.length).toBeGreaterThan(10)
    }
  })

  it('separates the airframes the way the sim flies them', () => {
    const f22 = measureHandling(AIRCRAFT_ROSTER.find(s => s.id === 'f22')!)
    const fa18 = measureHandling(AIRCRAFT_ROSTER.find(s => s.id === 'fa18c')!)
    expect(f22.turnRateDegS).toBeGreaterThan(fa18.turnRateDegS)
    expect(handlingSummary(f22, roster)).toMatch(/roll/)
  })
})
