import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Terrain } from './Terrain'
import { sampleTerrainHeightM } from './TerrainHeight'

describe('sea culling', () => {
  const view = (x: number, z: number, agl: number, lookAt: THREE.Vector3): boolean => {
    const scene = new THREE.Scene()
    const at = new THREE.Vector3(x, Math.max(3, sampleTerrainHeightM(-z, x)) + agl, z)
    const terrain = new Terrain(scene, at)
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.5, 200000)
    camera.position.copy(at)
    camera.lookAt(at.clone().add(lookAt))
    terrain.cullWater(camera)
    const water = (terrain as unknown as { water: THREE.Mesh }).water
    const seen = water.visible
    terrain.showWater()
    expect(water.visible).toBe(true)
    terrain.dispose()
    return seen
  }

  it('draws the sea when looking along the coast', () => {
    expect(view(37000, -29500, 80, new THREE.Vector3(0.3, -0.1, -1))).toBe(true)
  }, 60000)

  it('leaves it out when looking down at dry hills', () => {
    expect(view(2000, 30000, 500, new THREE.Vector3(0.01, -1, 0))).toBe(false)
  }, 60000)
})
