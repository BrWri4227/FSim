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
    const cam = new THREE.Vector3(-45, 198, 5000)
    for (let t = 0; t < 5; t += 0.1) scenery.update(cam, t)

    scenery.dispose()
    expect(scene.getObjectByName('scenery')).toBeUndefined()
  })
})
