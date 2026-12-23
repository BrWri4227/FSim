import { describe, expect, it } from 'vitest'
import { WEAPON_IDS, type WeaponId } from '../../../shared/registry/ids'
import { AIRCRAFT_ROSTER } from '../../data/aircraft/catalog'
import { WEAPON_FAMILIES, weaponFamily, type WeaponFamily } from './attackRules'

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
