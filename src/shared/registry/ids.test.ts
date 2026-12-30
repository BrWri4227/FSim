import { describe, expect, it } from 'vitest'
import { AIRCRAFT_IDS, GROUND_TARGET_IDS, WEAPON_IDS, isAircraftId } from './ids'

describe('id registry', () => {
  it('lists the twelve roster aircraft in roster order', () => {
    expect([...AIRCRAFT_IDS]).toEqual([
      'f22', 'f35a', 'f16c', 'f15c', 'fa18c', 'fa18e', 'mig29', 'su57', 'su27', 'su35', 'a10c', 'b738',
    ])
  })

  it.each(AIRCRAFT_IDS)('isAircraftId accepts %s', id => {
    expect(isAircraftId(id)).toBe(true)
  })

  it.each([
    ['an id not in the registry', 'a10d'],
    ['an empty string', ''],
    ['a number', 16],
    ['null', null],
    ['undefined', undefined],
    ['the wrong case', 'F16C'],
    ['an id with padding', ' f16c'],
  ])('isAircraftId rejects %s', (_label, value) => {
    expect(isAircraftId(value)).toBe(false)
  })

  it.each([
    ['AIRCRAFT_IDS', AIRCRAFT_IDS],
    ['GROUND_TARGET_IDS', GROUND_TARGET_IDS],
    ['WEAPON_IDS', WEAPON_IDS],
  ] as const)('%s has no duplicates', (_name, ids) => {
    expect(new Set<string>(ids).size).toBe(ids.length)
  })
})
