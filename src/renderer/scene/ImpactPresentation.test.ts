import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { ExplosionManager, impactSurface, stepExplosionPool } from './ExplosionEffect'
import { createPlaceholderAircraftMesh } from './PlaceholderMeshes'
import { getTrailFields } from './TrailSmoke'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'

describe('impact presentation', () => {
  it('recognizes the reservoir, Home runway, and surrounding ground', () => {
    expect(impactSurface(14000, 17500)).toBe('water')
    expect(impactSurface(0, 0)).toBe('pavement')
    expect(impactSurface(0, -1000)).toBe('soil')
  })

  it('expires sparks before missile fragments and bomb plumes', () => {
    const scene = new THREE.Scene()
    const manager = new ExplosionManager(scene)
    for (const family of ['cannon', 'missile', 'bomb'] as const) {
      manager.spawn(new THREE.Vector3(), family, 'water')
    }
    const visible = () => scene.children.filter(p => p.name === 'impact-burst' && p.visible).length
    expect(visible()).toBe(3)
    stepExplosionPool(scene, 0.4)
    expect(visible()).toBe(2)
    stepExplosionPool(scene, 1)
    expect(visible()).toBe(1)
    stepExplosionPool(scene, 1)
    expect(visible()).toBe(0)
  })

  it('shows every GAU-8 round of a long burst without using up the shared burst pool', () => {
    const scene = new THREE.Scene()
    const manager = new ExplosionManager(scene)
    const { fire, smoke } = getTrailFields(scene)
    for (let i = 0; i < 130; i++) {
      const before = [fire.liveCount, smoke.liveCount]
      manager.spawn(new THREE.Vector3(i, 0, 0), 'heavyCannon', 'soil')
      expect(fire.liveCount).toBeGreaterThan(before[0]!)
      expect(smoke.liveCount).toBeGreaterThan(before[1]!)
    }
    expect(scene.children.some(p => p.name === 'impact-burst' && p.visible)).toBe(false)
  })

  it.each(AIRCRAFT_ROSTER.filter(spec => spec.gunSpec))('provides a muzzle on the $id exterior', spec => {
    const mesh = createPlaceholderAircraftMesh(spec.id, spec.nation)
    const anchor = mesh.getObjectByName('cannon-muzzle')!
    const position = anchor.getWorldPosition(new THREE.Vector3())
    expect(position.z).toBeLessThan(0)
    if (spec.id === 'f35a') expect(position.x).toBeLessThan(0)
    if (spec.id.startsWith('fa18')) {
      const port = new THREE.Box3().setFromObject(mesh.getObjectByName('GunPort')!)
      expect(position.z).toBeCloseTo(port.min.z)
    }
  })

  it('draws no muzzle on an aircraft that carries no cannon', () => {
    // Every roster jet now carries a gun (the A-10C got its GAU-8 in Phase 9).
    const gunless = AIRCRAFT_ROSTER.filter(spec => !spec.gunSpec)
    expect(gunless.map(spec => spec.id)).toEqual([])
    for (const spec of gunless) {
      expect(createPlaceholderAircraftMesh(spec.id, spec.nation).getObjectByName('cannon-muzzle')).toBeUndefined()
    }
  })
})
