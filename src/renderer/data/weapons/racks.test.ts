import { describe, expect, it } from 'vitest'
import { A10C } from '../aircraft/a10c'
import { buildStationLoadout, encodeStationSelection, maxStationCount, stationStore } from './stationLoadout'
import { detachStore, reloadStore, spendStoreRound } from './racks'
import { decodeNetStores, netStores } from './netStores'
import { computeStoreDrag, computeTotalMass } from '../../physics/MassProperties'

describe('game racks', () => {
  it('loads multiple rounds as one station record with adapter mass and drag', () => {
    const single = stationStore(A10C, 'CL', 'mk82').store!
    const rack = stationStore(A10C, 'CL', 'mk82*3').store
    expect(rack).toMatchObject({ remainingRounds: 3 })
    expect(rack!.massKg).toBeGreaterThan(single.massKg * 3)
    expect(rack!.dragPenalty).toBeGreaterThan(single.dragPenalty * 3)
  })

  it('includes the empty mount until detachment and reloads the chosen rack capacity', () => {
    const single = stationStore(A10C, 'CL', 'mk82').store!
    const rack = stationStore(A10C, 'CL', 'mk82*3').store!
    const full = computeTotalMass(A10C, 0, [rack])
    const drag = computeStoreDrag([rack])
    spendStoreRound(rack)
    expect(computeTotalMass(A10C, 0, [rack])).toBeCloseTo(full - single.massKg)
    expect(computeStoreDrag([rack])).toBeCloseTo(drag - single.dragPenalty)
    spendStoreRound(rack)
    spendStoreRound(rack)
    expect(rack.remainingRounds).toBe(0)
    expect(computeTotalMass(A10C, 0, [rack])).toBeGreaterThan(A10C.mass.emptyMassKg)
    expect(computeStoreDrag([rack])).toBeGreaterThan(0)
    detachStore(rack)
    expect(computeTotalMass(A10C, 0, [rack])).toBe(A10C.mass.emptyMassKg)
    expect(computeStoreDrag([rack])).toBe(0)
    reloadStore(rack)
    expect(rack.remainingRounds).toBe(3)
    expect(computeTotalMass(A10C, 0, [rack])).toBeCloseTo(full)
    expect(computeStoreDrag([rack])).toBeCloseTo(drag)
  })

  it('accepts legacy single IDs and bounds rack counts to their virtual station', () => {
    expect(stationStore(A10C, 'W3', 'agm65').store?.remainingRounds).toBe(1)
    expect(maxStationCount(A10C, 'W1', 'aim9x')).toBe(2)
    expect(maxStationCount(A10C, 'W3', 'agm65d')).toBe(3)
    expect(maxStationCount(A10C, 'W4', 'agm65d')).toBe(1)
    expect(maxStationCount(A10C, 'W2', 'hydra70_wp')).toBe(1)
    const value = encodeStationSelection('aim9x', 2)
    expect(stationStore(A10C, 'W1', value).store?.remainingRounds).toBe(2)
    for (const invalid of ['aim9x*0', 'aim9x*NaN', 'aim9x*2.5', 'aim9x*3', 'aim9x*9999999999999999']) {
      expect(stationStore(A10C, 'W1', invalid).error).not.toBeNull()
    }
  })

  it('keeps the valid station weights visible when the combined load exceeds its cap', () => {
    const selection = Object.fromEntries(A10C.hardpoints.map(station => [
      station.id, station.compatibleTypes.includes('IR_MISSILE') ? 'aim9x*2'
        : station.id === 'W2' || station.id === 'E2' ? 'cbu87' : 'mk82*3',
    ]))
    const result = buildStationLoadout(A10C, selection)
    expect(result.stores).toHaveLength(11)
    expect(result.massKg).toBeGreaterThan(result.maxMassKg!)
    expect(result.errors).toEqual([expect.stringContaining('exceeds the')])
  })

  it('round-trips partial and empty mounts through legacy-shaped peer snapshots', () => {
    const rack = stationStore(A10C, 'W3', 'agm65h*3').store!
    const pod = stationStore(A10C, 'E2', 'hydra70_wp').store!
    spendStoreRound(rack)
    while (pod.remainingRounds > 0) spendStoreRound(pod)
    const snapshot = netStores([rack, pod])
    expect(snapshot.every(tuple => tuple.length === 3)).toBe(true)
    expect(decodeNetStores(A10C, snapshot)).toEqual([rack, pod])
    expect(decodeNetStores(A10C, [['W3', 'agm65', 'AGM_MISSILE'], ['W3', 'rounds:8/9', 'EMPTY']]))
      .toMatchObject([{ weaponId: 'agm65', remainingRounds: 1 }])
    detachStore(pod)
    expect(decodeNetStores(A10C, netStores([rack, pod]))).toEqual([rack])
  })
})
