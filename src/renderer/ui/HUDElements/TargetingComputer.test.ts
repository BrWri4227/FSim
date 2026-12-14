import { describe, it, expect } from 'vitest'
import { MISSILE_SPECS } from '../../data/weapons/catalog'
import {
  computeLARInfo,
  computeMissileLeadSolution,
  solveInterceptTime,
  selectedAAMissileSpec,
} from './TargetingComputer'
import type { OwnState, TargetState } from './TargetingComputer'
import type { LoadedStore } from '../../types/weapons'

const AIM120 = MISSILE_SPECS.aim120b!

const own = (over: Partial<OwnState> = {}): OwnState => ({
  positionNED: [0, 0, -8000],
  velocityNED: [300, 0, 0],
  attitudeQuat: [1, 0, 0, 0],
  ...over,
})

const tgt = (over: Partial<TargetState> = {}): TargetState => ({
  positionNED: [20000, 0, -8000],
  velocityNED: [-250, 0, 0],
  ...over,
})

describe('computeLARInfo', () => {
  it('orders Rmin < Rne < Rmax', () => {
    const lar = computeLARInfo(AIM120, own(), tgt())!
    expect(lar).not.toBeNull()
    expect(lar.rMinM).toBeLessThan(lar.rNeM)
    expect(lar.rNeM).toBeLessThan(lar.rMaxM)
  })

  it('flags a co-alt closing target at 20 km as in-range', () => {
    const lar = computeLARInfo(AIM120, own(), tgt({ positionNED: [20000, 0, -8000] }))!
    expect(lar.inRange).toBe(true)
  })

  it('flags a very close target as inside Rmin (not in range)', () => {
    const lar = computeLARInfo(AIM120, own(), tgt({ positionNED: [800, 0, -8000] }))!
    expect(lar.rangeM).toBeLessThan(lar.rMinM)
    expect(lar.inRange).toBe(false)
  })

  it('NEZ is a subset of the in-range band', () => {
    const lar = computeLARInfo(AIM120, own(), tgt())!
    if (lar.inNoEscapeZone) expect(lar.inRange).toBe(true)
  })
})

describe('solveInterceptTime', () => {
  it('is positive for a closing geometry', () => {
    const t = solveInterceptTime([2000, 0, 0], [-400, 0, 0], 900)
    expect(t).not.toBeNull()
    expect(t!).toBeGreaterThan(0)
  })
})

describe('computeMissileLeadSolution', () => {
  it('is ~0° off-boresight for a target dead ahead and co-altitude', () => {
    const sol = computeMissileLeadSolution(AIM120, own(), tgt({ velocityNED: [0, 0, 0] }))!
    expect(sol).not.toBeNull()
    expect(sol.interceptTimeSec).toBeGreaterThan(0)
    expect(sol.offBoresightDeg).toBeLessThan(2)
  })

  it('needs meaningful lead for a fast crossing target', () => {
    const sol = computeMissileLeadSolution(AIM120, own(), tgt({ velocityNED: [0, 300, 0] }))!
    expect(sol.offBoresightDeg).toBeGreaterThan(5)
  })
})

describe('selectedAAMissileSpec', () => {
  const mk = (weaponId: string, category: LoadedStore['category'], remainingRounds: number): LoadedStore => ({
    hardpointId: `hp-${weaponId}`, weaponId, category, massKg: 150, dragPenalty: 0.001, remainingRounds,
  })
  const stores: LoadedStore[] = [
    mk('aim120b', 'ARH_MISSILE', 2),
    mk('aim9x', 'IR_MISSILE', 0),
  ]

  it('returns the spec for a selected loaded missile', () => {
    expect(selectedAAMissileSpec(stores, 'AIM120B')?.id).toBe(AIM120.id)
  })
  it('returns null when the selection is a gun', () => {
    expect(selectedAAMissileSpec(stores, 'GUN')).toBeNull()
  })
  it('returns null when the selected missile is out of rounds', () => {
    expect(selectedAAMissileSpec(stores, 'aim9x')).toBeNull()
  })
})

describe('estimateBombTTI', () => {
  const flat = () => 0

  it('matches free fall from rest', async () => {
    const { estimateBombTTI } = await import('./TargetingComputer')
    // h = 1000 m from rest: t = sqrt(2h/g) ≈ 14.28 s
    expect(estimateBombTTI([0, 0, -1000], [200, 0, 0], flat)).toBeCloseTo(Math.sqrt(2000 / 9.80665), 2)
  })

  it('is shorter when already falling and zero once down', async () => {
    const { estimateBombTTI } = await import('./TargetingComputer')
    const fromRest = estimateBombTTI([0, 0, -1000], [200, 0, 0], flat)!
    expect(estimateBombTTI([0, 0, -1000], [200, 0, 60], flat)!).toBeLessThan(fromRest)
    expect(estimateBombTTI([0, 0, 0.5], [200, 0, 10], flat)).toBe(0)
  })

  it('times the fall to the terrain at the impact point, not sea level', async () => {
    const { estimateBombTTI } = await import('./TargetingComputer')
    const hill = (n: number) => (n > 1000 ? 500 : 0)
    // Released 1000 m up heading north at 200 m/s: lands well past 1 km north, on the 500 m hill.
    expect(estimateBombTTI([0, 0, -1000], [200, 0, 0], hill)!).toBeCloseTo(Math.sqrt(1000 / 9.80665), 1)
  })
})

describe('collectWeaponTTI', () => {
  it('lists bombs alongside missiles, soonest first, with their mode', async () => {
    const { collectWeaponTTI } = await import('./TargetingComputer')
    const out = collectWeaponTTI(
      [],
      [
        { positionNED: [0, 0, -2000], velocityNED: [200, 0, 0], guided: true },
        { positionNED: [0, 0, -500], velocityNED: [200, 0, 0], guided: false },
      ],
      () => null,
      () => 0,
    )
    expect(out.map(e => `${e.symbol}${e.mode}`)).toEqual(['BBAL', 'BLGB'])
    expect(out[0]!.timeToImpactSec!).toBeLessThan(out[1]!.timeToImpactSec!)
  })
})
