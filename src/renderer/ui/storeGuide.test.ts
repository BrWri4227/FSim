import { describe, expect, it } from 'vitest'
import { AIRCRAFT_ROSTER, getAircraftById } from '../data/aircraft/catalog'
import { BOMB_SPECS } from '../data/weapons/bombs'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { FUEL_TANK_SPECS } from '../data/weapons/fuelTanks'
import { A10_POD_ID } from '../data/weapons/groundStores'
import { ROCKET_SPECS } from '../data/weapons/rockets'
import { preferences } from '../input/PilotPreferences'
import { storeGuide, storeTooltip, type StoreGuideContext } from './storeGuide'

const context = (aircraftId: string, selections: string[], extra: Partial<StoreGuideContext> = {}): StoreGuideContext =>
  ({ spec: getAircraftById(aircraftId)!, selections, jtac: false, night: false, ...extra })
const unmet = (id: string, ctx: StoreGuideContext) => storeGuide(id, ctx)!.needs.filter(need => need.unmet)

describe('store guide', () => {
  it('describes every store in the catalogs, on every jet', () => {
    const ids = [MISSILE_SPECS, BOMB_SPECS, ROCKET_SPECS, FUEL_TANK_SPECS].flatMap(Object.keys).concat(A10_POD_ID)
    for (const spec of AIRCRAFT_ROSTER) {
      for (const id of ids) {
        const guide = storeGuide(id, context(spec.id, [id]))
        expect(guide?.summary, id).toBeTruthy()
        expect(guide!.needs.length, id).toBeGreaterThan(0)
        expect(storeTooltip(id, context(spec.id, [id]))).not.toMatch(/undefined|NaN/)
      }
    }
    expect(storeTooltip('none', context('f16c', []))).toBe('')
  })

  it('reads a racked store as the store itself', () => {
    const ctx = context('a10c', ['mk82*3'])
    expect(storeGuide('mk82*3', ctx)).toEqual(storeGuide('mk82', ctx))
  })

  it('flags guided stores on an A-10C with neither a pod nor a JTAC', () => {
    for (const id of ['gbu12', 'gbu38', 'agm65e']) {
      expect(unmet(id, context('a10c', [id])), id).toHaveLength(1)
      expect(unmet(id, context('a10c', [id, A10_POD_ID])), id).toHaveLength(0)
      expect(unmet(id, context('a10c', [id], { jtac: true })), id).toHaveLength(0)
      expect(unmet(id, context('f16c', [id])), id).toHaveLength(0)
    }
  })

  it('flags the TV Maverick at night only', () => {
    expect(unmet('agm65h', context('a10c', ['agm65h'], { night: true }))).toHaveLength(1)
    expect(unmet('agm65h', context('a10c', ['agm65h']))).toHaveLength(0)
    expect(unmet('agm65d', context('a10c', ['agm65d'], { night: true }))).toHaveLength(0)
  })

  it('asks for ground radar mode only when air-to-air missiles hide ground stores', () => {
    const asks = (ctx: StoreGuideContext) => storeTooltip('mk82', ctx).includes('ground mode')
    expect(asks(context('f16c', ['mk82', 'aim9x']))).toBe(true)
    expect(asks(context('f16c', ['mk82']))).toBe(false)
    expect(asks(context('a10c', ['mk82', 'aim9x*2']))).toBe(false)
  })

  it('names the key the pilot has bound', () => {
    const bound = preferences.keys.fireMissile
    preferences.keys.fireMissile = 'KeyQ'
    try {
      expect(storeTooltip('mk82', context('f16c', ['mk82']))).toContain('(Q)')
    } finally {
      preferences.keys.fireMissile = bound
    }
  })
})
