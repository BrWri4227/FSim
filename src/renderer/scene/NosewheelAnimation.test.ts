import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { createPlaceholderAircraftMesh, exteriorModelIds, setGearAnimT } from './PlaceholderMeshes'

describe('nosewheel steering animation', () => {
  it.each([...exteriorModelIds(), 'generic'])('%s swivels the entire nose assembly and centres before folding', id => {
    const jet = createPlaceholderAircraftMesh(id, 'USA')
    const pivot = jet.getObjectByName('NoseSteering')!
    const tyres = pivot.children.filter(o => o instanceof THREE.Mesh && !o.name.endsWith('Hub') &&
      (o.name.startsWith('NoseWheel') || id === 'generic'))
    expect(tyres.length).toBeGreaterThan(0)
    const main = jet.getObjectByName('RightMainWheel')
    setGearAnimT(jet, 1)
    jet.updateMatrixWorld(true)
    const initial = main?.matrixWorld.clone()
    const positions = tyres.map(o => o.getWorldPosition(new THREE.Vector3()))
    for (const angle of [0.45, -0.3, 0]) {
      setGearAnimT(jet, 1, angle)
      jet.updateMatrixWorld(true)
      if (main) expect(main.matrixWorld.equals(initial!)).toBe(true)
      for (const [i, tyre] of tyres.entries()) {
        const axle = new THREE.Vector3(0, 1, 0)
        if (id !== 'generic') axle.set(1, 0, 0)
        axle.transformDirection(tyre.matrixWorld)
        expect(axle.z).toBeCloseTo(Math.sin(angle))
        expect(axle.x).toBeCloseTo(Math.cos(angle))
        if (angle === 0) expect(tyre.getWorldPosition(new THREE.Vector3()).distanceTo(positions[i]!)).toBeLessThan(1e-6)
      }
    }
    setGearAnimT(jet, 1, 0.5)
    setGearAnimT(jet, 0.9, 0.5)
    expect(pivot.rotation.y).toBe(0)
  })
})
