import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { applyDamageTint, createPlaceholderAircraftMesh, createNozzlePoints, getGroundClearance } from './PlaceholderMeshes'

/** Expected functional thruster anchors per aircraft type. */
const ENGINE_NOZZLES: Record<string, number> = {
  f15c: 2,
  f16c: 1,
  fa18c: 2,
  fa18e: 2,
  f22: 2,
  f35a: 1,
  mig29: 2,
  su27: 2,
  su35: 2,
  su57: 2,
  a10c: 2,
}

function meshBounds(mesh: THREE.Group) {
  const box = new THREE.Box3().setFromObject(mesh)
  const center = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  return { center, size, box }
}

/** Decorative exhaust bells (not the invisible thruster anchors). */
function visualExhaustMeshes(mesh: THREE.Group): THREE.Object3D[] {
  const out: THREE.Object3D[] = []
  mesh.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return
    if (obj.name === 'nozzle' || /^nozzle-\d+$/.test(obj.name)) return
    if (/nozzle|exhaust/i.test(obj.name) && !/intake|petal|interior/i.test(obj.name)) {
      out.push(obj)
    }
  })
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

function worldPos(obj: THREE.Object3D): THREE.Vector3 {
  obj.updateWorldMatrix(true, false)
  const p = new THREE.Vector3()
  obj.getWorldPosition(p)
  return p
}

describe('aircraft mesh centering and nozzles', () => {
  for (const [id, expectedNozzles] of Object.entries(ENGINE_NOZZLES)) {
    it(`${id}: ${expectedNozzles} nozzle anchor(s), laterally centered`, () => {
      const mesh = createPlaceholderAircraftMesh(id, 'USA')
      const nozzles = createNozzlePoints(mesh)
      const visuals = visualExhaustMeshes(mesh)

      expect(nozzles).toHaveLength(expectedNozzles)
      if (visuals.length > 0) expect(visuals).toHaveLength(expectedNozzles)
      expect(nozzles[0]).not.toBe(mesh)

      const { center } = meshBounds(mesh)
      // After builder Ry(+90°): mesh-local +Z (starboard) maps to world +X.
      expect(Math.abs(center.x)).toBeLessThan(0.15)

      if (expectedNozzles === 2) {
        const [a, b] = nozzles
        expect(Math.abs(a!.position.z + b!.position.z)).toBeLessThan(0.02)
        expect(Math.abs(a!.position.y - b!.position.y)).toBeLessThan(0.02)
        expect(Math.abs(a!.position.x - b!.position.x)).toBeLessThan(0.02)
        expect(Math.abs(Math.abs(a!.position.z) - Math.abs(b!.position.z))).toBeLessThan(0.02)
      } else {
        expect(Math.abs(nozzles[0]!.position.z)).toBeLessThan(0.05)
      }

      if (visuals.length === expectedNozzles) {
        // Thruster anchors should sit on the visual exhaust mesh centers.
        const anchorWorld = nozzles.map(worldPos).sort((a, b) => a.x - b.x)
        const visualWorld = visuals.map(worldPos).sort((a, b) => a.x - b.x)
        for (let i = 0; i < expectedNozzles; i++) {
          expect(anchorWorld[i]!.distanceTo(visualWorld[i]!)).toBeLessThan(0.05)
        }
      }
    })
  }
})

/** Published length / span / height (m). Span over empty tip rails where fitted (no missiles). */
const REAL_DIMENSIONS: Record<string, [number, number, number]> = {
  f15c: [19.43, 13.05, 5.63],
  f16c: [15.06, 9.45, 4.88],
  fa18c: [17.1, 12.3, 4.66],
  fa18e: [18.31, 13.62, 4.88],
  f22: [18.92, 13.56, 5.08],
  f35a: [15.67, 10.7, 4.38],
  mig29: [17.32, 11.36, 4.73],
  su27: [21.94, 14.7, 5.93],
  su35: [21.9, 15.3, 5.9],
  su57: [20.1, 14.1, 4.6],
  a10c: [16.26, 17.53, 4.47],
}

describe('aircraft models at real-world scale', () => {
  for (const [id, [len, span, height]] of Object.entries(REAL_DIMENSIONS)) {
    it(`${id}: length, span and height within 6% of the real aircraft`, () => {
      const { size } = meshBounds(createPlaceholderAircraftMesh(id, 'USA'))
      // Builder output: nose along world −Z, span along X, up along Y.
      expect(Math.abs(size.z - len) / len).toBeLessThan(0.06)
      expect(Math.abs(size.x - span) / span).toBeLessThan(0.06)
      expect(Math.abs(size.y - height) / height).toBeLessThan(0.06)
    })

    it(`${id}: ground clearance table matches the model`, () => {
      const mesh = createPlaceholderAircraftMesh(id, 'USA')
      mesh.updateMatrixWorld(true)
      const withGear = new THREE.Box3().setFromObject(mesh)
      expect(Math.abs(-withGear.min.y - getGroundClearance(id, true))).toBeLessThan(0.03)

      mesh.getObjectByName('gear-group')!.visible = false
      const airframe = new THREE.Box3()
      mesh.traverseVisible(o => { if (o instanceof THREE.Mesh) airframe.expandByObject(o) })
      expect(Math.abs(-airframe.min.y - getGroundClearance(id, false))).toBeLessThan(0.03)
    })
  }

  it('damage tint stays on the damaged aircraft', () => {
    const burning = createPlaceholderAircraftMesh('su27', 'RUS')
    const healthy = createPlaceholderAircraftMesh('su27', 'RUS')
    applyDamageTint(burning, 1, true)
    healthy.traverse(o => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        expect(o.material.emissive.r).toBeLessThan(0.2)
      }
    })
  })
})
