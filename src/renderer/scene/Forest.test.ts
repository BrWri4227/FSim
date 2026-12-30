/**
 * Tree shadows are drawn from a much simpler shape than the trees: tens of
 * thousands of full trees in the shadow map cost more than the rest of the frame.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Forest } from './Forest'
import { FIELDS, HOME } from './Fields'

it.each(FIELDS)('keeps generated trees off the runway, apron and perimeter road at $name', field => {
  const scene = new THREE.Scene()
  const camera = new THREE.Vector3(field.east, field.elevation + 50, -field.north)
  const forest = new Forest(scene, { radiusM: field.half + 600, shadows: false, detailM: 1000 }, camera)
  const pose = new THREE.Matrix4()
  const intrusions: number[][] = []
  let total = 0
  scene.traverse(mesh => {
    if (!(mesh instanceof THREE.InstancedMesh)) return
    total += mesh.count
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, pose)
      const east = pose.elements[12]! - field.east
      const north = -pose.elements[14]! - field.north
      const inside = field === HOME ? east >= -1200 && east <= 700 : Math.abs(east) <= 500
      if (Math.abs(north) <= field.half + 300 && inside) {
        intrusions.push([north, east])
      }
    }
  })
  forest.dispose()
  expect(total).toBeGreaterThan(0)
  expect(intrusions).toHaveLength(0)
})

function trees(detailM = 1e6): THREE.InstancedMesh[] {
  const scene = new THREE.Scene()
  // Forested hills (the "Forest low level" view in the environment viewer).
  new Forest(scene, { radiusM: 2500, shadows: true, detailM }, new THREE.Vector3(2000, 600, 30000))
  const out: THREE.InstancedMesh[] = []
  scene.traverse(o => { if (o instanceof THREE.InstancedMesh) out.push(o) })
  return out
}

/** Triangles a draw would submit right now, and their bounds. */
function drawn(geo: THREE.BufferGeometry): { tris: number; box: THREE.Box3 } {
  const pos = geo.getAttribute('position')
  const index = geo.index!
  const start = geo.drawRange.start
  const end = Math.min(index.count, start + geo.drawRange.count)
  const box = new THREE.Box3()
  for (let i = start; i < end; i++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, index.getX(i)))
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

  it('draws the same trees from a few triangles past the detail range', () => {
    const near = trees()
    const far = trees(0)
    expect(far.map(m => m.count)).toEqual(near.map(m => m.count))
    for (const [i, m] of far.entries()) {
      const full = drawn(near[i]!.geometry)
      const simple = drawn(m.geometry)
      expect(simple.tris).toBeLessThanOrEqual(10)
      expect(Math.abs(simple.box.max.y - full.box.max.y)).toBeLessThan(0.6)
      expect(Math.abs(simple.box.max.x - full.box.max.x)).toBeLessThan(1)
    }
  })
})

describe('forest streaming', () => {
  const cells = (f: Forest): number => (f as unknown as { cells: Map<string, unknown> }).cells.size

  it('spreads the first trees of a descent over many frames', () => {
    const forest = new Forest(new THREE.Scene(), { radiusM: 2500, shadows: false, detailM: 1000 }, new THREE.Vector3(2000, 9000, 30000))
    expect(cells(forest)).toBe(0)
    // Falling into range: every cell is missing, but none may be forced through at once.
    for (let y = 8000; y > 2600; y -= 200) forest.update(new THREE.Vector3(2000, y, 30000))
    forest.update(new THREE.Vector3(2000, 1500, 30000))
    expect(cells(forest)).toBeLessThan(3)
  })

  it('still builds everything at once after a respawn', () => {
    const forest = new Forest(new THREE.Scene(), { radiusM: 2500, shadows: false, detailM: 1000 }, new THREE.Vector3(2000, 9000, 60000))
    forest.update(new THREE.Vector3(2000, 600, 30000))
    expect(cells(forest)).toBeGreaterThan(3)
  })
})
