import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { applyDamageParts, defaultDamageState, encodeDamageParts, engineSmokeLevel, MAX_PART_BITS } from '../types/damage'
import { damageViewFromParts, engineForNozzle, engineSmokeAmount, foldWingtipsIntoWings, setLostPartsVisible } from './DamageVisuals'
import { createPlaceholderAircraftMesh } from './PlaceholderMeshes'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { activeScorchCount, scorchFade, settleTimes, stepScorchMarks, layImpactResidue } from './ImpactResidue'

describe('damage looks the same in every view', () => {
  it('carries engine smoke to peers and replays, not just fire and lost parts', () => {
    for (const damage of [0, 0.2, 0.4, 0.5, 0.6, 0.64]) {
      const own = defaultDamageState(2)
      own.engines[0]!.damage = damage
      own.wingRightLost = true
      const mask = encodeDamageParts(own)
      expect(mask).toBeLessThanOrEqual(MAX_PART_BITS)
      const peer = defaultDamageState(2)
      applyDamageParts(peer, mask)
      expect(peer.wingRightLost).toBe(true)
      // The peer smokes in the same band the owner does.
      expect(engineSmokeLevel(peer.engines[0]!.damage)).toBe(engineSmokeLevel(damage))
      expect(engineSmokeAmount(peer.engines[0]!.damage, false, false) > 0).toBe(engineSmokeAmount(damage, false, false) > 0)
      const view = damageViewFromParts(mask)
      expect(view.lost.wingRight).toBe(true)
      expect(view.engines[0].smoke > 0).toBe(damage > 0.35)
    }
  })

  it('draws fire and the worse engine on a single nozzle', () => {
    const d = defaultDamageState(2)
    d.engines[1]!.onFire = true
    const view = damageViewFromParts(encodeDamageParts(d))
    expect(engineForNozzle(view, 0, 2).burning).toBe(false)
    expect(engineForNozzle(view, 1, 2)).toEqual({ smoke: 1, burning: true })
    expect(engineForNozzle(view, 0, 1).burning).toBe(true)
  })

  it('hides lost parts on a mesh with no damage model', () => {
    const jet = new THREE.Group()
    const left = new THREE.Object3D(); left.name = 'LeftWing'
    const fin = new THREE.Object3D(); fin.name = 'VerticalTail'
    jet.add(left, fin)
    setLostPartsVisible(jet, { wingLeft: true, wingRight: false, tail: false })
    expect(left.visible).toBe(false)
    expect(fin.visible).toBe(true)
    setLostPartsVisible(jet, { wingLeft: false, wingRight: false, tail: true })
    expect(left.visible).toBe(true)
    expect(fin.visible).toBe(false)
  })
})

describe('a lost wing takes everything outboard with it', () => {
  it.each(AIRCRAFT_ROSTER)('leaves nothing hanging off the $id wingtip', spec => {
    const jet = createPlaceholderAircraftMesh(spec.id, spec.nation)
    foldWingtipsIntoWings(jet)
    setLostPartsVisible(jet, { wingLeft: true, wingRight: true, tail: false })
    jet.updateMatrixWorld(true)
    const shown = (o: THREE.Object3D): boolean => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false
      return true
    }
    const hanging: string[] = []
    jet.traverse(o => {
      if (!(o instanceof THREE.Mesh) || !shown(o)) return
      const box = new THREE.Box3().setFromObject(o)
      // Well outboard of the stabilators: only the wing and its tip are out here.
      if (Math.min(Math.abs(box.min.x), Math.abs(box.max.x)) > spec.mass.wingspanM * 0.3 &&
          Math.sign(box.min.x) === Math.sign(box.max.x)) hanging.push(o.name)
    })
    expect(hanging).toEqual([])
  })
})

describe('impact residue settles on its own clock', () => {
  it('spray falls first, dust hangs, smoke lingers, scorch stays longest', () => {
    for (const family of ['cannon', 'missile', 'bomb'] as const) {
      const water = settleTimes(family, 'water')
      expect(water.spray).toBeGreaterThan(0)
      expect(water.dust + water.scorch).toBe(0)
      const soil = settleTimes(family, 'soil')
      expect(soil.spray).toBe(0)
      expect(soil.dust).toBeGreaterThan(water.spray)
      expect(soil.scorch).toBeGreaterThan(Math.max(soil.dust, soil.smoke))
      if (family !== 'cannon') expect(soil.smoke).toBeGreaterThan(soil.dust)
    }
    // Bigger charges leave more behind for longer.
    expect(settleTimes('bomb', 'soil').scorch).toBeGreaterThan(settleTimes('missile', 'soil').scorch)
    expect(settleTimes('missile', 'pavement').dust).toBeGreaterThan(settleTimes('cannon', 'pavement').dust)
    expect(settleTimes('missile', 'air')).toEqual({ spray: 0, dust: 0, smoke: 0, scorch: 0 })
  })

  it('fades a scorch mark out over the end of its life', () => {
    expect(scorchFade(10, 100)).toBe(1)
    expect(scorchFade(85, 100)).toBeCloseTo(0.5)
    expect(scorchFade(100, 100)).toBe(0)
  })

  it('leaves scorch on the ground, not on water, and clears it when it has settled', () => {
    const scene = new THREE.Scene()
    layImpactResidue(scene, new THREE.Vector3(), 'missile', 'water')
    expect(activeScorchCount(scene)).toBe(0)
    layImpactResidue(scene, new THREE.Vector3(), 'missile', 'soil')
    layImpactResidue(scene, new THREE.Vector3(5, 0, 5), 'cannon', 'pavement')
    expect(activeScorchCount(scene)).toBe(2)
    stepScorchMarks(scene, settleTimes('cannon', 'pavement').scorch * 1.2)
    expect(activeScorchCount(scene)).toBe(1)
    stepScorchMarks(scene, settleTimes('missile', 'soil').scorch * 1.2)
    expect(activeScorchCount(scene)).toBe(0)
  })
})
