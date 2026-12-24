/**
 * What a lost part looks like: the wing or fin disappears from the jet (full
 * and distant model), a copy tumbles away as debris, and a respawn puts it
 * back. A crippled AI rides its jet down briefly, then ejects, leaving a wreck.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerAircraft } from './PlayerAircraft'
import { EntityManager } from './EntityManager'
import { getAircraftById } from '../data/aircraft/catalog'
import { neutralControls } from '../input/neutralControls'

const DT = 1 / 60

function named(root: THREE.Object3D, name: string): THREE.Object3D[] {
  const out: THREE.Object3D[] = []
  root.traverse(o => { if (o.name === name) out.push(o) })
  return out
}

function jet(scene = new THREE.Scene()): PlayerAircraft {
  const a = new PlayerAircraft(getAircraftById('f15c')!, [], scene, true, false)
  a.state.positionNED = [0, 0, -3000]
  a.state.velocityNED = [250, 0, 0]
  a.state.sv = [0, 0, -3000, 250, 0, 0, 1, 0, 0, 0, 0, 0, 0]
  a.state.onGround = false
  return a
}

describe('lost parts on the model', () => {
  it('the exterior names the right parts on the right sides', () => {
    const a = jet()
    a.mesh.updateMatrixWorld(true)
    const centreX = (name: string) => {
      const [o] = named(a.mesh, name)
      return new THREE.Box3().setFromObject(o!).getCenter(new THREE.Vector3()).applyMatrix4(a.mesh.matrixWorld.clone().invert())
    }
    // Mesh-local frame: x forward, z right (see attachStoreMeshes).
    expect(centreX('RightWing').z).toBeGreaterThan(1)
    expect(centreX('LeftWing').z).toBeLessThan(-1)
  })

  it('a lost wing vanishes from the jet and tumbles away as debris', () => {
    const scene = new THREE.Scene()
    const a = jet(scene)
    a.updateMesh(DT)
    const before = scene.children.length
    a.applyIncomingHit('WING_LEFT', 1)
    a.updateMesh(DT)
    expect(named(a.mesh, 'LeftWing').every(o => !o.visible)).toBe(true)
    expect(named(a.mesh, 'RightWing').every(o => o.visible)).toBe(true)
    expect(scene.children.length).toBe(before + 1)

    const debris = scene.children[scene.children.length - 1]!
    const y0 = debris.position.y
    for (let i = 0; i < 120; i++) a.stepJettisoned(DT)
    expect(debris.position.y).toBeLessThan(y0)
  })

  it('debris reuses the jet\'s shaders: same clipping-plane count, but nothing clipped', () => {
    const scene = new THREE.Scene()
    const a = jet(scene)
    a.updateMesh(DT)
    const wing = named(a.mesh, 'LeftWing')[0]!
    a.applyIncomingHit('WING_LEFT', 1)
    a.updateMesh(DT)
    const debris = scene.children[scene.children.length - 1]!
    const mats = (root: THREE.Object3D): THREE.Material[] => {
      const out: THREE.Material[] = []
      root.traverse(o => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) out.push(o.material) })
      return out
    }
    const from = mats(wing), to = mats(debris)
    expect(from.length).toBeGreaterThan(0)
    expect(from.some(m => (m.clippingPlanes?.length ?? 0) > 0)).toBe(true)
    to.forEach((m, i) => {
      expect(m.clippingPlanes?.length ?? 0).toBe(from[i]!.clippingPlanes?.length ?? 0)
      expect(m.clipIntersection).toBe(from[i]!.clipIntersection)
      for (const [k, p] of (m.clippingPlanes ?? []).entries()) {
        expect(p).not.toBe(from[i]!.clippingPlanes![k])
        expect(p.distanceToPoint(new THREE.Vector3(-2e5, -2e5, -2e5))).toBeGreaterThan(0)
      }
    })
  })

  it('a respawn puts the wing back', () => {
    const a = jet()
    a.applyIncomingHit('WING_RIGHT', 1)
    a.updateMesh(DT)
    expect(named(a.mesh, 'RightWing').every(o => !o.visible)).toBe(true)
    a.respawn()
    a.updateMesh(DT)
    expect(named(a.mesh, 'RightWing').every(o => o.visible)).toBe(true)
  })
})

describe('crippled AI', () => {
  it('rides the jet down for a moment, then ejects and is counted down', () => {
    const scene = new THREE.Scene()
    const player = jet(scene)
    const em = new EntityManager(scene, player)
    const ai = em.spawnEnemy(getAircraftById('mig29')!, [], 'FLY_STRAIGHT', [3000, 0, -5000], [220, 0, 0])
    ai.applyIncomingHit('WING_RIGHT', 1)
    em.update(DT, player)
    expect(ai.state.ejected).toBe(false)
    expect(em.getEnemyCount()).toBe(1)
    for (let i = 0; i < 6 * 60 && em.getEnemyCount() > 0; i++) {
      player.update(DT, neutralControls({ throttle: 0.7 }), [])
      em.update(DT, player)
    }
    expect(em.getEnemyCount()).toBe(0)
    expect(em.enemiesDestroyed).toBe(1)
  })

  it('a twin on one engine fights on', () => {
    const scene = new THREE.Scene()
    const player = jet(scene)
    const em = new EntityManager(scene, player)
    const ai = em.spawnEnemy(getAircraftById('mig29')!, [], 'FLY_STRAIGHT', [3000, 0, -5000], [220, 0, 0])
    ai.applyIncomingHit('ENGINE', 0.86)
    expect(ai.isCrippled()).toBe(false)
    for (let i = 0; i < 6 * 60; i++) em.update(DT, player)
    expect(em.getEnemyCount()).toBe(1)
  })
})
