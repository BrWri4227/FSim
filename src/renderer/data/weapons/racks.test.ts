import { describe, expect, it } from 'vitest'
import { A10C } from '../aircraft/a10c'
import { stationStore } from './stationLoadout'

describe('game racks', () => {
  it('loads multiple rounds as one station record with adapter mass and drag', () => {
    const single = stationStore(A10C, 'CL', 'mk82').store!
    const rack = stationStore(A10C, 'CL', 'mk82*3').store
    expect(rack).toMatchObject({ remainingRounds: 3 })
    expect(rack!.massKg).toBeGreaterThan(single.massKg * 3)
    expect(rack!.dragPenalty).toBeGreaterThan(single.dragPenalty * 3)
  })
})
