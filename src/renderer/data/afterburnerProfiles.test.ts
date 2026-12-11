import { describe, expect, it } from 'vitest'
import { AIRCRAFT_ROSTER } from './aircraft/catalog'
import { AFTERBURNER_PROFILES } from './afterburnerProfiles'

describe('afterburner profiles', () => {
  it('every flyable jet has its own profile', () => {
    for (const spec of AIRCRAFT_ROSTER) expect(AFTERBURNER_PROFILES[spec.id], spec.id).toBeDefined()
  })

  it('profiles stay within plausible bounds', () => {
    for (const [id, p] of Object.entries(AFTERBURNER_PROFILES)) {
      expect(p.nozzleRadiusM, id).toBeGreaterThan(0.3)
      expect(p.nozzleRadiusM, id).toBeLessThan(0.8)
      expect(p.aspect, id).toBeGreaterThan(0)
      expect(p.aspect, id).toBeLessThanOrEqual(1)
      expect(p.diamonds, id).toBeGreaterThanOrEqual(0)
      for (const c of [p.coreBase, p.coreTip, p.outerBase, p.outerTip]) {
        for (const v of c) expect(v, id).toBeGreaterThanOrEqual(0)
      }
    }
  })
})
