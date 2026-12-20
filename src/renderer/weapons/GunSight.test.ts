import { expect, it } from 'vitest'
import { M61A1 } from '../data/weapons/m61a1'
import { gunTier } from './GunSight'

it('includes the exact PK and IN limits and drops a tier just beyond them', () => {
  const tier = (range: number, tof: number, speedFraction: number) => gunTier({
    aimPointNED: [range, 0, 0],
    slantRangeM: range,
    leadAngleDeg: 0,
    converged: true,
    timeOfFlightSec: tof,
    impactSpeedMS: M61A1.muzzleVelocityMS * speedFraction,
  }, M61A1)
  const pk = M61A1.maxRangeM * 0.4
  const limit = M61A1.maxRangeM
  expect(tier(pk, 0.95, 0.6)).toBe('PK')
  expect(tier(pk + 0.01, 0.95, 0.6)).toBe('IN')
  expect(tier(pk, 0.96, 0.6)).toBe('IN')
  expect(tier(pk, 0.95, 0.59)).toBe('IN')
  expect(tier(limit, 1.6, 0.45)).toBe('IN')
  expect(tier(limit + 0.01, 1.6, 0.45)).toBe('FAR')
  expect(tier(limit, 1.61, 0.45)).toBe('FAR')
  expect(tier(limit, 1.6, 0.44)).toBe('FAR')
})
