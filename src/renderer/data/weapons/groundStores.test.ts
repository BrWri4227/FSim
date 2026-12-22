import { describe, expect, it } from 'vitest'
import { A10C } from '../aircraft/a10c'
import { F16C } from '../aircraft/f16c'
import { A10_POD_ID, getLoadoutStore, hasTargetingPod } from './groundStores'
import { stationStore } from './stationLoadout'
import { fuelTankFor } from './fuelTanks'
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

describe('game station fitting', () => {
  it('requires the removable pod at its virtual station on the A-10', () => {
    expect(hasTargetingPod(A10C, [])).toBe(false)
    expect(stationStore(A10C, 'E2', A10_POD_ID).error).toContain('does not fit')
    const pod = stationStore(A10C, 'W2', A10_POD_ID).store!
    expect(hasTargetingPod(A10C, [pod])).toBe(true)
    expect(hasTargetingPod(F16C, [])).toBe(F16C.sensors?.targetingPod === true)
  })

  it('preserves legacy fighter tank construction and refuses unknown saved IDs', () => {
    const station = F16C.hardpoints.find(point => point.compatibleTypes.includes('FUEL_TANK'))!
    const tank = fuelTankFor(F16C.nation)
    expect(stationStore(F16C, station.id, tank.id).store).toMatchObject({
      category: 'FUEL_TANK', fuelKg: tank.fuelKg, remainingRounds: 1,
    })
    expect(stationStore(A10C, 'W3', '__proto__').error).toContain('Unknown store')
    expect(stationStore(A10C, 'W3', 'constructor').error).toContain('Unknown store')
    expect(stationStore(A10C, 'W3', 'r73').error).toContain('does not fit')
  })
})
