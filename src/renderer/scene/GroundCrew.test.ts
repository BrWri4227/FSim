import { expect, it } from 'vitest'
import * as THREE from 'three'
import { apronCrew, deckCrew } from './GroundCrew'
import { FIELDS } from './Fields'
import { CARRIER, CATAPULTS, overDeck } from './Carrier'

it.each(FIELDS)('places animated crew on the apron at $name', field => {
  const crew = apronCrew(field)
  crew.update(0)
  const initial = crew.mesh.instanceMatrix.array.slice()
  crew.update(1)
  expect(crew.mesh.instanceMatrix.array).not.toEqual(initial)
  crew.mesh.updateMatrixWorld()
  const bounds = new THREE.Box3().setFromObject(crew.mesh)
  expect(bounds.min.y).toBeCloseTo(field.elevation, 0)
  expect(bounds.min.x).toBeGreaterThan(field.east + 110)
  expect(bounds.max.x).toBeLessThan(field.east + 500)
})

it('keeps each shooter on deck and points along the correct track before recovering', () => {
  const crew = deckCrew()
  for (const [index, station] of crew.stations.entries()) {
    const { shooter, operator } = station
    for (const member of [shooter, operator]) {
      const { x, z } = member.root.position
      expect(overDeck(CARRIER.north - z, CARRIER.east + x)).toBe(true)
    }
    const highest = () => Math.max(...shooter.parts.map(p => p.matrixWorld.elements[13]!))
    station.update('ready', 0)
    station.update('ready', 1)
    crew.update(1)
    expect(highest()).toBeGreaterThan(1.9)
    station.update('stroke', 2)
    station.update('stroke', 2.5)
    crew.update(2.5)
    expect(highest()).toBeLessThan(1.45)
    const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(
      new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(CATAPULTS[index]!.headingDeg))
    const reach = shooter.parts.map(p => new THREE.Vector3().setFromMatrixPosition(p.matrixWorld)
      .sub(shooter.root.position).dot(forward))
    expect(Math.max(...reach)).toBeGreaterThan(0.8)
    station.update(undefined, 5)
    station.update(undefined, 6)
    crew.update(6)
    expect(highest()).toBeCloseTo(1.7, 1)
  }
})
