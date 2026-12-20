import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { RoundRenderer } from './RoundRenderer'

describe('RoundRenderer', () => {
  it('draws every pushed streak in one instanced mesh and drops pushes past capacity', () => {
    const scene = new THREE.Scene()
    const r = new RoundRenderer(scene, { capacity: 4 })
    expect(scene.children).toContain(r.mesh)
    r.begin()
    for (let i = 0; i < 6; i++) r.push([i * 10, 0, -100], [800, 0, 0], 12)
    r.end()
    expect(r.mesh.count).toBe(4)
    r.begin()
    r.push([0, 0, -100], [0, 800, 0], 12)
    r.end()
    expect(r.mesh.count).toBe(1)
    // The streak ends at the round (NED [0,0,-100] → three [0,100,0]).
    const m = new THREE.Matrix4()
    r.mesh.getMatrixAt(0, m)
    const p = new THREE.Vector3().setFromMatrixPosition(m)
    expect(p.x).toBeCloseTo(0)
    expect(p.y).toBeCloseTo(100)
    expect(p.z).toBeCloseTo(0)
    r.dispose()
    expect(scene.children).not.toContain(r.mesh)
  })
})
