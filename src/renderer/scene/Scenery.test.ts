import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Scenery } from './Scenery'

describe('Scenery', () => {
  it('builds the airbase, animates, and disposes cleanly', () => {
    const scene = new THREE.Scene()
    const scenery = new Scenery(scene)
    const group = scene.getObjectByName('scenery')!
    expect(group).toBeDefined()
    let meshes = 0, points = 0
    group.traverse(o => {
      if (o instanceof THREE.Points) points++
      else if (o instanceof THREE.Mesh) meshes++
    })
    // Merged per material: a field of hundreds of objects stays a few dozen draws.
    expect(meshes).toBeGreaterThan(10)
    expect(meshes).toBeLessThan(60)
    expect(points).toBeGreaterThan(5)

    for (const preset of ['NIGHT', 'DUSK', 'DAY'] as const) scenery.setTimeOfDay(preset)
    // On the 3° approach to 36, 3 km out.
    const cam = new THREE.Vector3(-45, 50 + Math.tan(3 * Math.PI / 180) * 2830, 2500 + 2500)
    for (let t = 0; t < 5; t += 0.1) scenery.update(cam, t)

    // RWY 36 PAPI (first four of the eight units) reads two white, two red on a 3° path.
    const papi = (scenery as unknown as { papiPoints: THREE.Points }).papiPoints
    const col = papi.geometry.getAttribute('color')
    const isWhite = (i: number) => col.getZ(i) > 0.5  // white has blue; the red lamp has almost none
    const units36 = [0, 2, 4, 6].map(isWhite)
    expect(units36).toEqual([false, false, true, true])

    scenery.dispose()
    expect(scene.getObjectByName('scenery')).toBeUndefined()
  })
})
