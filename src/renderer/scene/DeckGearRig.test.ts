import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createDeckGearRig, updateDeckGearRig } from './DeckGearRig'
import { createPlaceholderAircraftMesh } from './PlaceholderMeshes'
import { getContactHull, groundContact } from './ContactHull'

describe('hook and launch bar on the model', () => {
  it.each(['fa18c', 'fa18e'])('%s lowers both to the deck and no further', id => {
    const mesh = createPlaceholderAircraftMesh(id, 'USA')
    const rig = createDeckGearRig(mesh)
    expect(rig.hook).toHaveLength(1)
    expect(rig.bar).toHaveLength(1)
    const lowest = (o: THREE.Object3D) => {
      mesh.updateMatrixWorld(true)
      return new THREE.Box3().setFromObject(o, true).min.y
    }
    const deck = -groundContact(getContactHull(id), [1, 0, 0, 0], 1, false).clearanceM
    updateDeckGearRig(rig, { hook: 0, bar: 0 }, true)
    expect(lowest(rig.hook[0]!)).toBeGreaterThan(-0.8)
    expect(lowest(rig.bar[0]!)).toBeGreaterThan(deck + 0.15)
    updateDeckGearRig(rig, { hook: 1, bar: 1 }, true)
    for (const o of [rig.hook[0]!, rig.bar[0]!]) {
      expect(lowest(o) - deck).toBeGreaterThan(-0.12)
      expect(lowest(o) - deck).toBeLessThan(0.15)
    }
    // Hanging free in the air it reaches below the wheels, to meet the wire first.
    updateDeckGearRig(rig, { hook: 1, bar: 0 }, false)
    expect(lowest(rig.hook[0]!)).toBeLessThan(deck - 0.5)
  })

  it('is on the Hornets alone', () => {
    const rig = createDeckGearRig(createPlaceholderAircraftMesh('f16c', 'USA'))
    expect([...rig.hook, ...rig.bar]).toEqual([])
  })
})
