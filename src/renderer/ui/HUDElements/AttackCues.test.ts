import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { computeAttackCues } from './AttackCues'
import { PlayerAircraft } from '../../entities/PlayerAircraft'
import { A10C } from '../../data/aircraft/a10c'
import { getLoadoutStore } from '../../data/weapons/groundStores'
import { getTerrainHeightAtNED } from '../../scene/TerrainHeight'
import type { LoadedStore } from '../../types/weapons'

function hog(weaponId: string | null, altM: number, pitchRad = 0): PlayerAircraft {
  const stores: LoadedStore[] = []
  if (weaponId) {
    const s = getLoadoutStore(weaponId)!
    stores.push({ hardpointId: 'W3', weaponId, category: s.category, massKg: s.massKg, dragPenalty: s.dragPenalty, remainingRounds: s.rounds })
  }
  const a = new PlayerAircraft(A10C, stores, new THREE.Scene(), true, false)
  const h = getTerrainHeightAtNED([0, 0, 0]) + altM
  a.state.positionNED = [0, 0, -h]
  a.state.velocityNED = [160 * Math.cos(pitchRad), 0, -160 * Math.sin(pitchRad)]
  a.state.attitudeQuat = [Math.cos(pitchRad / 2), 0, Math.sin(pitchRad / 2), 0]
  a.state.onGround = false
  // The pilot has stepped the weapon selector to the store.
  if (weaponId) (a as unknown as { selectedWeaponId: string }).selectedWeaponId = weaponId
  return a
}

describe('A-10 attack cues', () => {
  it('shows a gun cross always and a gun pipper once the ground is in range', () => {
    const level = computeAttackCues(hog(null, 1500), getTerrainHeightAtNED)
    expect(level.gunCrossNED).not.toBeNull()
    expect(level.gunImpact).toBeNull()
    const diving = computeAttackCues(hog(null, 800, -0.6), getTerrainHeightAtNED)
    expect(diving.gunImpact).not.toBeNull()
    expect(diving.gunImpact!.rangeM).toBeLessThan(A10C.gunSpec!.maxRangeM)
  })

  it('a bomb pipper warns when the bomb would land before its fuze arms', () => {
    const high = computeAttackCues(hog('mk82', 1500), getTerrainHeightAtNED)
    expect(high.bombImpact?.armed).toBe(true)
    const low = computeAttackCues(hog('mk82', 40), getTerrainHeightAtNED)
    expect(low.bombImpact?.armed).toBe(false)
  })

  it('designating a point turns the bomb cue into CCRP', () => {
    const a = hog('mk82', 1500)
    a.targetingPod.state.active = true
    a.targetingPod.state.designatedNED = [6000, 200, -getTerrainHeightAtNED([6000, 200, 0])]
    const cues = computeAttackCues(a, getTerrainHeightAtNED)
    expect(cues.ccrp).not.toBeNull()
    expect(cues.ccrp!.alongTrackM).toBeGreaterThan(0)
    expect(cues.ccrp!.crossTrackM).toBeGreaterThan(0)
  })

  it('a rocket pod gives a rocket pipper in a dive', () => {
    const cues = computeAttackCues(hog('hydra70_he', 900, -0.35), getTerrainHeightAtNED)
    expect(cues.rocketImpact).not.toBeNull()
  })
})
