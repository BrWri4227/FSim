/**
 * Tree shadows are drawn from a much simpler shape than the trees: tens of
 * thousands of full trees in the shadow map cost more than the rest of the frame.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Forest } from './Forest'

function trees(): THREE.InstancedMesh[] {
  const scene = new THREE.Scene()
  // Forested hills (the "Forest low level" view in the environment viewer).
  new Forest(scene, { radiusM: 2500, shadows: true }, new THREE.Vector3(2000, 600, 30000))
  const out: THREE.InstancedMesh[] = []
  scene.traverse(o => { if (o instanceof THREE.InstancedMesh) out.push(o) })
  return out
}

/** Triangles a draw would submit right now, and their bounds. */
function drawn(geo: THREE.BufferGeometry): { tris: number; box: THREE.Box3 } {
  const pos = geo.getAttribute('position')
  const start = geo.drawRange.start
  const end = Math.min(pos.count, start + geo.drawRange.count)
  const box = new THREE.Box3()
  for (let i = start; i < end; i++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, i))
  return { tris: (end - start) / 3, box }
}

const shadowHook = (m: THREE.Mesh, hook: 'onBeforeShadow' | 'onAfterShadow'): void => {
  (m[hook] as unknown as () => void).call(m)
}

describe('forest shadows', () => {
  it('casts from a simple stand-in and puts the full tree back afterwards', () => {
    const meshes = trees()
    expect(new Set(meshes.map(m => m.geometry)).size).toBe(2)
    for (const m of meshes) {
      const view = drawn(m.geometry)
      expect(view.tris).toBeGreaterThan(50)
      shadowHook(m, 'onBeforeShadow')
      const shadow = drawn(m.geometry)
      shadowHook(m, 'onAfterShadow')
      expect(shadow.tris).toBeGreaterThan(0)
      expect(shadow.tris).toBeLessThanOrEqual(10)
      // Same height, and never wider than the tree by more than a little.
      expect(Math.abs(shadow.box.max.y - view.box.max.y)).toBeLessThan(0.5)
      expect(Math.abs(shadow.box.max.x - view.box.max.x)).toBeLessThan(1)
      expect(drawn(m.geometry)).toEqual(view)
    }
  })
})
