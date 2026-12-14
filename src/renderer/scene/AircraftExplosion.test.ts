import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { AircraftExplosions } from './AircraftExplosion'
import { JettisonedStores } from './JettisonedStores'
import { RUNWAY_ELEV_M } from './TerrainHeight'

const DT = 1 / 60

function step(m: AircraftExplosions, sec: number): void {
  for (let t = 0; t < sec; t += DT) m.update(DT)
}

describe('AircraftExplosions', () => {
  it('leaves a burning wreck on the ground that dies down, keeping only the scorch mark', () => {
    const scene = new THREE.Scene()
    const m = new AircraftExplosions(scene)
    const base = scene.children.length
    m.spawn(new THREE.Vector3(0, RUNWAY_ELEV_M, 0), { onGround: true })
    // Debris, shockwave and scorch are all in the scene.
    expect(scene.children.length).toBeGreaterThan(base + 10)
    step(m, 5)
    expect(m.activeCount).toBe(1)
    step(m, 40)
    expect(m.activeCount).toBe(0)
    // Only the scorch mark is left behind.
    expect(scene.children.length).toBe(base + 1)
    m.dispose()
    expect(scene.children.length).toBe(base)
  })

  it('throws burning debris that lands on the ground', () => {
    const scene = new THREE.Scene()
    const m = new AircraftExplosions(scene)
    m.spawn(new THREE.Vector3(0, RUNWAY_ELEV_M + 2000, 0), { velocity: new THREE.Vector3(0, 0, -200) })
    const debris = () => scene.children.filter(o => o instanceof THREE.Mesh && o.geometry.type !== 'SphereGeometry')
    expect(debris().length).toBeGreaterThan(8)
    step(m, 3)
    for (const d of debris()) expect(d.position.y).toBeGreaterThan(RUNWAY_ELEV_M)
    step(m, 45)
    expect(m.activeCount).toBe(0)
    // An air burst leaves no scorch.
    m.dispose()
    expect(scene.children.filter(o => o instanceof THREE.Mesh)).toHaveLength(0)
  })
})

describe('JettisonedStores impact', () => {
  it('reports where falling wreckage hits the ground', () => {
    const scene = new THREE.Scene()
    const wreckage = new JettisonedStores(scene)
    const hits: THREE.Vector3[] = []
    const airframe = new THREE.Mesh(new THREE.BoxGeometry(10, 2, 2), new THREE.MeshStandardMaterial())
    wreckage.releaseDebris(
      airframe, new THREE.Vector3(0, RUNWAY_ELEV_M + 300, 0), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1),
      new THREE.Vector3(0, 0, -150), new THREE.Vector3(), new THREE.Vector3(1, 0, 0), 1, 0.0006,
      at => hits.push(at),
    )
    for (let t = 0; t < 30 && wreckage.count > 0; t += DT) wreckage.update(DT)
    expect(hits).toHaveLength(1)
    expect(hits[0]!.y).toBeLessThan(RUNWAY_ELEV_M + 1)
  })
})
