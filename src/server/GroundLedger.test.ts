import { describe, expect, it } from 'vitest'
import type { GroundDamageKind } from '../shared/combat/groundRules'
import type { GroundHit, GroundManifestUnit } from '../shared/network/MultiplayerTypes'
import { isValidCombatBatch } from '../shared/network/validation'
import { GroundLedger, type GroundShooter } from './GroundLedger'

function ledgerWith(unitType: string): GroundLedger {
  const unit: GroundManifestUnit = { id: 'unit', unitType, team: 'RED', positionNED: [0, 0, 0], phaseId: null }
  const ledger = new GroundLedger()
  ledger.load([unit])
  return ledger
}

const above: GroundShooter = { id: 'pilot', team: 'BLUE', positionNED: [0, 0, -5000] }
const hit = (kind: GroundDamageKind, raw: number, rounds = 1): GroundHit => ({ targetId: 'unit', kind, raw, rounds })

it('keeps the role and task of each unit', () => {
  const ledger = new GroundLedger()
  ledger.load([{ id: 'unit', unitType: 'ural', team: 'BLUE', positionNED: [0, 0, 0], phaseId: 'depot', role: 'FRIENDLY' }])
  expect(ledger.get('unit')).toMatchObject({ role: 'FRIENDLY', phaseId: 'depot' })
  expect(ledgerWith('ural').get('unit')).toMatchObject({ role: null, phaseId: null })
})

describe('GroundLedger limits', () => {
  it('cuts an impossible claim to what the weapon can do', () => {
    // A tank takes 0.3 of 30 mm armour-piercing fire; two rounds are at most 7.8 raw.
    expect(ledgerWith('t90').applyHit(hit('GUN_API', 1e9, 2), above, false)?.hp).toBeCloseTo(100 - 7.8 * 0.3, 9)
    // One 500 lb bomb is at most 187 raw, short of a shelter's 200.
    expect(ledgerWith('shelter').applyHit(hit('BOMB', 1e9), above, false)).toMatchObject({ destroyed: false })
    expect(ledgerWith('shelter').applyHit(hit('BOMB', 1e9), above, false)?.hp).toBeCloseTo(13, 9)
    // A claim within the limit is taken as sent.
    expect(ledgerWith('t90').applyHit(hit('GUN_API', 5, 2), above, false)?.hp).toBeCloseTo(98.5, 9)
    expect(isValidCombatBatch({ ground: [hit('GUN_API', 117, 30)] })).toBe(true)
    expect(isValidCombatBatch({ ground: [hit('GUN_API', 117, 31)] })).toBe(false)
  })

  it('accepts a ground hit at the range limit and refuses one just past it', () => {
    const limits: Record<GroundDamageKind, number> = {
      GUN_HEI: 4500, GUN_API: 4500, ROCKET: 10_500, BOMB: 40_500, CLUSTER: 40_500, AGM: 40_500, AAM_FRAG: 70_500,
    }
    for (const [kind, limit] of Object.entries(limits) as [GroundDamageKind, number][]) {
      // Height does not count towards the range.
      const at = (north: number): GroundShooter => ({ ...above, positionNED: [north, 0, -9000] })
      expect(ledgerWith('t90').applyHit(hit(kind, 1), at(limit), false), kind).not.toBeNull()
      expect(ledgerWith('t90').applyHit(hit(kind, 1), at(limit + 1), false), kind).toBeNull()
    }
  })

  it('refuses a pilot with no known position, and his own side only where the rules say so', () => {
    expect(ledgerWith('ural').applyHit(hit('BOMB', 1), { ...above, positionNED: null }, true)).toBeNull()
    const own: GroundShooter = { ...above, team: 'RED' }
    expect(ledgerWith('ural').applyHit(hit('BOMB', 1), own, false)).toBeNull()
    expect(ledgerWith('ural').applyHit(hit('BOMB', 1), own, true)).not.toBeNull()
  })
})

describe('GroundLedger forces', () => {
  it('counts the units each side had and still has', () => {
    const ledger = ledgerWith('ural')
    expect([ledger.hadUnits('RED'), ledger.aliveCount('RED')]).toEqual([true, 1])
    expect([ledger.hadUnits('BLUE'), ledger.aliveCount('BLUE')]).toEqual([false, 0])
    ledger.applyHit(hit('BOMB', 100), above, false)
    expect([ledger.hadUnits('RED'), ledger.aliveCount('RED')]).toEqual([true, 0])
    ledger.reset()
    expect(ledger.hadUnits('RED')).toBe(false)
  })
})

describe('GroundLedger snapshot', () => {
  it('lists every unit that is not at full health', () => {
    const ledger = new GroundLedger()
    ledger.load(['whole', 'hurt', 'lost'].map(id => ({ id, unitType: 'ural', team: 'RED' as const, positionNED: [0, 0, 0] as [number, number, number], phaseId: null })))
    expect(ledger.snapshot()).toEqual([])
    const hurt = ledger.applyHit({ ...hit('BOMB', 5), targetId: 'hurt' }, above, false)!
    ledger.applyHit({ ...hit('BOMB', 150), targetId: 'lost' }, above, false)
    expect(ledger.snapshot()).toEqual([['hurt', hurt.hp, false], ['lost', 0, true]])
  })
})

describe('GroundLedger ammunition', () => {
  const units: GroundManifestUnit[] = ['sa8', 'zu232', 'sa10'].map(unitType =>
    ({ id: unitType, unitType, team: 'RED', positionNED: [0, 0, 0], phaseId: null }))

  it('reported ammunition never goes up during a match', () => {
    const ledger = new GroundLedger()
    ledger.load(units)
    // More than the rules give a launcher, and a launcher without a limit: neither is kept.
    ledger.reportAmmo([{ unitId: 'sa8', sam: 7 }, { unitId: 'sa10', sam: 3 }, { unitId: 'nobody', sam: 0 }])
    expect(ledger.ammo()).toEqual([])

    ledger.reportAmmo([{ unitId: 'sa8', sam: 2 }, { unitId: 'zu232', gun: 300 }])
    ledger.reportAmmo([{ unitId: 'sa8', sam: 5 }, { unitId: 'zu232', gun: 100 }])
    expect(ledger.ammo()).toEqual([{ unitId: 'sa8', sam: 2 }, { unitId: 'zu232', gun: 100 }])
    ledger.reportAmmo([{ unitId: 'zu232', gun: 400 }])
    expect(ledger.ammo()).toEqual([{ unitId: 'sa8', sam: 2 }, { unitId: 'zu232', gun: 100 }])

    ledger.load(units)
    expect(ledger.ammo()).toEqual([])
  })
})
