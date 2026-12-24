import { describe, expect, it } from 'vitest'
import { WEAPON_IDS, type WeaponId } from '../../../shared/registry/ids'
import { AIRCRAFT_ROSTER } from '../../data/aircraft/catalog'
import type { AISkill } from '../../types/mission'
import {
  RELEASE_JUDGE_MAX_M, RUN_IN, WEAPON_FAMILIES, altitudeOutside, brokenRestrictions, headingOutside, insideSector,
  isRunningIn, releasedTowards, restrictionMargin, weaponFamily, type RunInPose, type WeaponFamily,
} from './attackRules'

const FAMILIES: Record<WeaponId, WeaponFamily> = {
  aim9x: 'aam', aim9m: 'aam', aim120b: 'aam', aim260: 'aam', r73: 'aam', r77: 'aam',
  agm65: 'maverick', agm65d: 'maverick', agm65h: 'maverick', agm65e: 'maverick',
  mk82: 'bomb', gbu12: 'lgb', gbu38: 'jdam', cbu87: 'cluster',
  hydra70_he: 'rocket', hydra70_wp: 'rocket_wp',
}

describe('weapon families', () => {
  it('every weapon id maps to a family', () => {
    for (const id of WEAPON_IDS) {
      expect([id, weaponFamily(id)]).toEqual([id, FAMILIES[id]])
      expect(WEAPON_FAMILIES).toContain(weaponFamily(id))
    }
  })

  it('knows every gun on the roster by its class', () => {
    const guns = AIRCRAFT_ROSTER.flatMap(spec => spec.gunSpec ? [spec.gunSpec.id] : [])
    expect(guns.length).toBeGreaterThan(0)
    for (const id of guns) expect(weaponFamily(id, 'GUN')).toBe('gun')
  })

  it('has no family for what it does not know', () => {
    for (const id of ['', 'targeting_pod', 'toString', 'mk84']) expect(weaponFamily(id)).toBeNull()
  })
})

const TIERS: [AISkill, number][] = [['ROOKIE', 20], ['REGULAR', 12], ['VETERAN', 5], ['ACE', 0]]
/** A window that crosses north, as Timber Edge's does. */
const NORTH = { from: 330, to: 30 }

describe('the final attack heading rule', () => {
  it('allows exactly the limit plus margin and rejects one degree more on every tier', () => {
    for (const [skill, degrees] of TIERS) {
      const { headingDeg } = restrictionMargin(skill)
      expect([skill, headingDeg]).toEqual([skill, degrees])
      const outside = (track: number) => [skill, track, headingOutside(track, NORTH, headingDeg)]
      for (const track of [330 - degrees, 0, 30 + degrees]) expect(outside(track)).toEqual([skill, track, false])
      for (const track of [330 - degrees - 1, 180, 30 + degrees + 1]) {
        expect(outside(track)).toEqual([skill, track, true])
      }
    }
    expect(restrictionMargin(undefined)).toBe(restrictionMargin('REGULAR'))
  })

  it('takes the track in whole degrees, halves up, with 360 read as 0', () => {
    expect([30.49, 30.5, 329.49, 329.5].map(track => headingOutside(track, NORTH, 0))).toEqual([false, true, true, false])
    const fromNorth = { from: 0, to: 10 }
    expect([359.4, 359.5, 10.4, 10.5].map(track => headingOutside(track, fromNorth, 0))).toEqual([true, false, false, true])
    expect([89, 90, 120, 121].map(track => headingOutside(track, { from: 90, to: 120 }, 0))).toEqual([true, false, false, true])
  })

  it('has nothing outside a window widened to the whole circle', () => {
    const wide = { from: 10, to: 0 }
    expect([0, 5, 180].map(track => headingOutside(track, wide, 5))).toEqual([false, false, false])
    expect(headingOutside(5, wide, 0)).toBe(true)
  })

  it('judges the ground track, and only a limit the tasking sets', () => {
    const flying = (north: number, east: number) => ({
      positionNED: [0, 0, -3000] as const, velocityNED: [north, east, -40] as const,
    })
    const margin = restrictionMargin('ACE')
    const window = { finalAttackHeadingDeg: NORTH }
    expect(brokenRestrictions(flying(150, 0), window, margin)).toEqual([])
    expect(brokenRestrictions(flying(0, 150), window, margin)).toEqual(['ATTACK_HEADING'])
    expect(brokenRestrictions(flying(0, 0), window, margin)).toEqual([])
    expect(brokenRestrictions(flying(0, 150), {}, margin)).toEqual([])
  })
})

describe('running in on the target', () => {
  const target = { north: 0, east: 0 }
  /** Level, south of the target, the track this far off the line to it. */
  const pose = (rangeM: number, offDeg = 0, change: Partial<RunInPose> = {}): RunInPose => ({
    positionNED: [-rangeM, 0, -900],
    velocityNED: [150 * Math.cos(offDeg * Math.PI / 180), 150 * Math.sin(offDeg * Math.PI / 180), 0],
    bankDeg: 0, airborne: true, ...change,
  })

  it('takes in the range, the track and the bank, and lets the track drift once running in', () => {
    const at = (p: RunInPose, was = false) => isRunningIn(p, target, was)
    expect([RUN_IN.minM - 1, RUN_IN.minM, RUN_IN.maxM, RUN_IN.maxM + 1].map(m => at(pose(m))))
      .toEqual([false, true, true, false])
    expect([19.9, -19.9, 20.1, -20.1].map(off => at(pose(2000, off)))).toEqual([true, true, false, false])
    expect([34.9, -34.9, 35.1].map(off => at(pose(2000, off), true))).toEqual([true, true, false])
    expect([29.9, -29.9, 30, -30].map(bankDeg => at(pose(2000, 0, { bankDeg })))).toEqual([true, true, false, false])
    expect(at(pose(2000, 0, { airborne: false }))).toBe(false)
    expect(at(pose(2000, 0, { velocityNED: [Number.NaN, 0, 0] }))).toBe(false)
  })

  it('counts a release flown at the target out to 12 km', () => {
    expect([releasedTowards(pose(RELEASE_JUDGE_MAX_M), target), releasedTowards(pose(RELEASE_JUDGE_MAX_M + 1), target)])
      .toEqual([true, false])
    expect([releasedTowards(pose(2000, 19.9), target), releasedTowards(pose(2000, 20.1), target)]).toEqual([true, false])
  })
})

describe('the altitude limit rule', () => {
  const limits = { floor: 6000, ceiling: 15000 }

  it('allows exactly the altitude margin and rejects one 10 ft step more on every tier', () => {
    const tiers: [AISkill, number][] = [['ROOKIE', 500], ['REGULAR', 300], ['VETERAN', 150], ['ACE', 0]]
    for (const [skill, feet] of tiers) {
      const { altitudeFt: margin } = restrictionMargin(skill)
      expect([skill, margin]).toEqual([skill, feet])
      const at = (ft: number) => altitudeOutside(ft, limits, margin)
      expect([at(6000 - feet), at(10_000), at(15000 + feet)]).toEqual([null, null, null])
      expect([at(6000 - feet - 10), at(15000 + feet + 10)]).toEqual(['MIN_ALTITUDE', 'MAX_ALTITUDE'])
    }
  })

  it('takes the altitude to the nearest 10 ft, halves up', () => {
    expect([5994.9, 5995, 15004.9, 15005].map(ft => altitudeOutside(ft, limits, 0)))
      .toEqual(['MIN_ALTITUDE', null, null, 'MAX_ALTITUDE'])
  })

  it('reads feet above sea level from the flight, and nothing from a pose it cannot trust', () => {
    const flying = (altitudeFt: number, north = 0) => ({
      positionNED: [north, 0, -altitudeFt / 3.28084] as const, velocityNED: [150, 0, 0] as const,
    })
    const margin = restrictionMargin('ACE')
    const brief = { altitudeLimitsFt: limits, finalAttackHeadingDeg: { from: 90, to: 100 } }
    expect(brokenRestrictions(flying(5000), brief, margin)).toEqual(['ATTACK_HEADING', 'MIN_ALTITUDE'])
    expect(brokenRestrictions(flying(16_000), { altitudeLimitsFt: limits }, margin)).toEqual(['MAX_ALTITUDE'])
    expect(brokenRestrictions(flying(5000), {}, margin)).toEqual([])
    expect(brokenRestrictions(flying(Infinity), brief, margin)).toEqual([])
    expect(brokenRestrictions(flying(5000, Number.NaN), brief, margin)).toEqual([])
  })
})

describe('the restricted sector', () => {
  const target = { north: 1000, east: 2000 }
  const sector = { fromDeg: 340, toDeg: 20, radiusM: 1500 }
  const at = (bearing: number, rangeM: number): [number, number, number] => [
    target.north + rangeM * Math.cos(bearing * Math.PI / 180),
    target.east + rangeM * Math.sin(bearing * Math.PI / 180), -500,
  ]

  it('takes a sector across north, out to its radius', () => {
    for (const bearing of [341, 0, 19]) expect([bearing, insideSector(at(bearing, 1499), target, sector)]).toEqual([bearing, true])
    for (const bearing of [339, 21, 180]) expect([bearing, insideSector(at(bearing, 1499), target, sector)]).toEqual([bearing, false])
    expect(insideSector(at(0, 1501), target, sector)).toBe(false)
  })
})
