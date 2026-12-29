import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { M61A1 } from '../data/weapons/m61a1'
import { getAircraftById } from '../data/aircraft/catalog'
import { GunSystem } from '../weapons/GunSystem'
import { Aircraft } from '../entities/Aircraft'
import { createExterior, createPlaceholderAircraftMesh } from './PlaceholderMeshes'
import { GunDoor } from './GunPorts'

/** Name of the first part seen looking straight down at an airframe point. */
function seenFromAbove(jet: THREE.Object3D, x: number, z: number): { name: string; y: number } {
  jet.updateMatrixWorld(true)
  const hit = new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0)).intersectObject(jet, true)[0]!
  return { name: hit.object.name, y: hit.point.y }
}

describe('F-22 gun door', () => {
  it('shuts flush with the skin and shows the recess when open', () => {
    const jet = createPlaceholderAircraftMesh('f22', 'USA'), plain = createExterior('f22')
    const shut = seenFromAbove(jet, 1.35, -1)
    expect(shut.name).toBe('GunDoorSkin')
    expect(shut.y).toBeCloseTo(seenFromAbove(plain, 1.35, -1).y, 3)

    const door = new GunDoor(jet)
    door.update(true, 0.1)
    expect(door.openFraction).toBe(1)
    const open = seenFromAbove(jet, 1.4, -1.1)
    expect(open.name).toMatch(/GunPort|GunBarrels/)
    expect(open.y).toBeLessThan(shut.y - 0.03)
    // Swings up, not into the body.
    expect(new THREE.Box3().setFromObject(jet.getObjectByName('GunDoor')!).max.y).toBeGreaterThan(shut.y + 0.2)
  })

  it('stays open just after the last round, then shuts', () => {
    const door = new GunDoor(createPlaceholderAircraftMesh('f22', 'USA'))
    door.update(true, 0.1)
    door.update(false, 0.2)
    expect(door.openFraction).toBe(1)
    for (let i = 0; i < 20; i++) door.update(false, 0.02)
    expect(door.openFraction).toBe(0)
  })

  it('leaves the skin around the opening whole', () => {
    const jet = createPlaceholderAircraftMesh('f22', 'USA'), plain = createExterior('f22')
    for (const [x, z] of [[1.15, -1], [1.53, -1], [1.35, -1.5], [1.35, -0.5], [1.22, -1.38], [1.48, -0.62]] as const) {
      expect(seenFromAbove(jet, x, z).y).toBeCloseTo(seenFromAbove(plain, x, z).y, 4)
    }
  })
})

describe.each(['fa18c', 'fa18e'])('%s gun port', id => {
  it('is a recess with no door', () => {
    const jet = createPlaceholderAircraftMesh(id, 'USA')
    expect(jet.getObjectByName('GunDoor')).toBeUndefined()
    const box = new THREE.Box3().setFromObject(jet.getObjectByName('GunPort')!)
    const z = box.max.z - 0.15
    const inside = seenFromAbove(jet, 0, z)
    expect(inside.name).toMatch(/GunPort|GunBarrels/)
    expect(inside.y).toBeLessThan(seenFromAbove(createExterior(id as 'fa18c'), 0, z).y - 0.04)
  })
})

it.each(['f22', 'fa18c', 'fa18e'])('puts the %s muzzle at the front of its opening', id => {
  const jet = createPlaceholderAircraftMesh(id, 'USA')
  jet.updateMatrixWorld(true)
  const muzzle = jet.getObjectByName('cannon-muzzle')!.getWorldPosition(new THREE.Vector3())
  const port = new THREE.Box3().setFromObject(jet.getObjectByName('GunPort')!)
  expect(muzzle.z).toBeCloseTo(port.min.z, 3)
  expect(muzzle.x).toBeCloseTo((port.min.x + port.max.x) / 2, 3)
  expect(muzzle.y - port.max.y).toBeLessThan(0.05)
})

it('the gun counts as firing only while rounds leave it', () => {
  const spec = getAircraftById('f22')!
  const state = new Aircraft(spec, [], new THREE.Scene()).state
  const gun = new GunSystem({ ...M61A1, totalRounds: 5 }, new THREE.Scene())
  expect(gun.firing).toBe(false)
  gun.fire(state, spec)
  gun.update(1 / 60, [])
  expect(gun.firing).toBe(true)
  gun.update(1 / 60, [])
  expect(gun.firing).toBe(false)
  for (let i = 0; i < 10; i++) { gun.fire(state, spec); gun.update(1 / 60, []) }
  expect(gun.getRoundsRemaining()).toBe(0)
  expect(gun.firing).toBe(false)
})
