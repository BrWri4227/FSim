import { describe, expect, it } from 'vitest'
import { getLoadoutStore } from './groundStores'
import { summariseStores } from '../hardpoints/presets'

describe('getLoadoutStore', () => {
  it('resolves the air-to-ground stores the loadout screen offers', () => {
    expect(getLoadoutStore('agm65')?.category).toBe('AGM_MISSILE')
    expect(getLoadoutStore('mk82')?.category).toBe('BOMB')
    expect(getLoadoutStore('gbu12')?.category).toBe('LGB')
  })

  it('keeps air-to-air missiles resolvable and rejects unknown ids', () => {
    expect(getLoadoutStore('aim9x')?.category).toBe('IR_MISSILE')
    expect(getLoadoutStore('nope')).toBeUndefined()
  })

  it('counts bombs in the loadout summary', () => {
    const s = summariseStores({ W2: 'mk82', E2: 'gbu12' })
    expect(s.count).toBe(2)
    expect(s.massKg).toBeGreaterThan(400)
  })
})
