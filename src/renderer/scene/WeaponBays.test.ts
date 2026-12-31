import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { getAircraftById } from '../data/aircraft/catalog'
import { WEAPON_BAYS } from '../data/weaponBays'
import { createExterior, createPlaceholderAircraftMesh } from './PlaceholderMeshes'
import { WeaponBayRig } from './WeaponBays'

/** First part seen looking straight up at an airframe point (+X starboard, −Z forward). */
function seenFromBelow(jet: THREE.Object3D, x: number, z: number): { name: string; y: number } {
  jet.updateMatrixWorld(true)
  const hit = new THREE.Raycaster(new THREE.Vector3(x, -5, z), new THREE.Vector3(0, 1, 0)).intersectObject(jet, true)[0]!
  return { name: hit.object.name, y: hit.point.y }
}

describe.each(['f22', 'f35a', 'su57'] as const)('%s weapon bays', id => {
  const main = WEAPON_BAYS[id]![0]!
  // Off the middle, where the two doors meet.
  const x = main.across[0] + (main.across[1] - main.across[0]) * 0.3, z = (main.along[0] + main.along[1]) / 2 + 0.07

  it('shut flush with the skin, and open on the inside', () => {
    const jet = createPlaceholderAircraftMesh(id, 'USA'), plain = createExterior(id)
    const shut = seenFromBelow(jet, x, z)
    expect(shut.name).toBe('WeaponBayDoorSkin')
    expect(shut.y).toBeCloseTo(seenFromBelow(plain, x, z).y, 3)

    new WeaponBayRig(jet).pose(WEAPON_BAYS[id]!.map(() => 1))
    const open = seenFromBelow(jet, x, z)
    expect(open.name).toMatch(/WeaponBay(Recess|Frames)/)
    expect(open.y).toBeGreaterThan(shut.y + 0.3)
  })

  it('swings every door outwards', () => {
    const jet = createPlaceholderAircraftMesh(id, 'USA'), rig = new WeaponBayRig(jet)
    const doors: THREE.Object3D[] = []
    jet.traverse(o => { if (o.name === 'WeaponBayDoor') doors.push(o) })
    expect(doors).toHaveLength(WEAPON_BAYS[id]!.length * 2)
    const reach = () => { jet.updateMatrixWorld(true); return doors.map(d => { const f = d.parent!; return new THREE.Box3().setFromObject(d).applyMatrix4(f.matrixWorld.clone().invert()).max.y }) }
    const before = reach()
    rig.pose(WEAPON_BAYS[id]!.map(() => 1))
    reach().forEach((y, i) => expect(y).toBeGreaterThan(before[i]! + 0.08))
  })

  it('holds its missiles inside the opening', () => {
    const spec = getAircraftById(id)!
    for (const bay of WEAPON_BAYS[id]!) for (const station of bay.stations) {
      const [fwd, right, down] = spec.hardpoints.find(h => h.id === station)!.posBodyM
      expect(-fwd).toBeGreaterThan(bay.along[0])
      expect(-fwd).toBeLessThan(bay.along[1])
      const at = bay.facing === 'DOWN' ? right : -down
      expect(at).toBeGreaterThan(bay.across[0])
      expect(at).toBeLessThan(bay.across[1])
    }
  })
})

it('types without bays have no doors', () => {
  expect(createPlaceholderAircraftMesh('f16c', 'USA').getObjectByName('WeaponBayDoor')).toBeUndefined()
})
