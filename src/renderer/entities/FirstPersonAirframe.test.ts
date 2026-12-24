import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { FirstPersonAirframe } from './FirstPersonAirframe'

/** True where clipIntersection would cut the fragment: behind every plane. */
const clipped = (mat: THREE.Material, p: THREE.Vector3): boolean =>
  (mat.clippingPlanes ?? []).every(pl => pl.distanceToPoint(p) < 0)

function build() {
  const root = new THREE.Group()
  const hullMat = new THREE.MeshStandardMaterial()
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), hullMat))
  const canopy = new THREE.Group(); canopy.name = 'Canopy'
  const occupant = new THREE.Group(); occupant.name = 'CockpitOccupant'
  root.add(canopy, occupant)
  const storeMat = new THREE.MeshStandardMaterial()
  const store = new THREE.Group(); store.add(new THREE.Mesh(new THREE.BoxGeometry(), storeMat))
  root.add(store)
  // Eye 4 m forward of the origin, 1.2 m up (NED body: fwd, right, down).
  const fp = new FirstPersonAirframe(root, [4, 0, -1.2], o => o === store)
  return { fp, hullMat, storeMat, canopy, occupant }
}

describe('FirstPersonAirframe', () => {
  it('clips only the tub around the eye, and moves with the aircraft', () => {
    const { fp, hullMat } = build()
    fp.setActive(true)
    const pos = new THREE.Vector3(100, 2000, -50)
    // Nose 90° left: body forward (−Z) now points to world −X.
    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)
    fp.update(pos, quat)
    const toWorld = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(quat).add(pos)
    expect(clipped(hullMat, toWorld(0, 1.2, -4))).toBe(true)        // the eye
    expect(clipped(hullMat, toWorld(0, 0, -4))).toBe(true)          // under the seat
    expect(clipped(hullMat, toWorld(3, 0, -2))).toBe(false)         // wing
    expect(clipped(hullMat, toWorld(0, 0.5, -7))).toBe(false)       // nose ahead of the tub
    expect(clipped(hullMat, toWorld(0, 0.6, 1))).toBe(false)        // spine behind the seat
  })

  it('clips nothing and shows the canopy and pilot when inactive', () => {
    const { fp, hullMat, canopy, occupant } = build()
    fp.setActive(true)
    expect(canopy.visible).toBe(false)
    expect(occupant.visible).toBe(false)
    fp.setActive(false)
    expect(canopy.visible).toBe(true)
    expect(occupant.visible).toBe(true)
    expect(clipped(hullMat, new THREE.Vector3(0, 1.2, -4))).toBe(false)
  })

  it('leaves store meshes unclipped', () => {
    const { storeMat } = build()
    expect(storeMat.clippingPlanes ?? []).toHaveLength(0)
  })
})
