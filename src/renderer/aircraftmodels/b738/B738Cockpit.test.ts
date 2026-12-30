import { expect, it } from 'vitest'
import { Raycaster, Vector3 } from 'three'
import { prepareCockpitForSim } from '../core/CockpitSimAdapter'
import { B738Cockpit } from './B738Cockpit'

it('keeps the captain sightline clear and exposes both pedestal displays', () => {
  const deck = prepareCockpitForSim('b738', new B738Cockpit())
  deck.updateMatrixWorld()
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1))
  expect(ray.intersectObject(deck)).toHaveLength(0)
  for (const name of ['Screen_flight', 'Screen_nav', 'Screen_engine', 'mfd_left', 'mfd_right']) {
    const face = deck.getObjectByName(name)!
    ray.ray.direction.copy(face.getWorldPosition(new Vector3())).normalize()
    expect(ray.intersectObject(deck)[0]?.object.name).toBe(name)
  }
})

it('drives both yokes together and keeps the thrust levers on the centreline', () => {
  const deck = prepareCockpitForSim('b738', new B738Cockpit())
  const wheels = deck.getObjectsByProperty('name', 'Yoke')
  expect(wheels).toHaveLength(2)
  deck.setControls(1, 1, 1, 0)
  expect(wheels[0]!.rotation.z).toBeLessThan(0)
  expect(wheels[1]!.rotation.z).toBe(wheels[0]!.rotation.z)
  expect(wheels[0]!.parent!.rotation.x).toBeGreaterThan(0)
  const levers = deck.getObjectByName('ThrustLevers')!
  expect(levers.position.x).toBeCloseTo(wheels[1]!.parent!.position.x / 2)
  const before = levers.rotation.x
  deck.setControls(0, 0, 1, 0)
  expect(levers.rotation.x).toBeLessThan(before)
})
