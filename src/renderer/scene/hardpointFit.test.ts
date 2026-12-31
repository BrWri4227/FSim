import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { AIRCRAFT_ROSTER } from '../data/aircraft/catalog'
import { INTERIM_EXTERIOR_STAND_INS, buildStoreMesh, createPlaceholderAircraftMesh, getGroundClearance, setStoreMeshRounds } from './PlaceholderMeshes'
import { A10C } from '../data/aircraft/a10c'
import { stationStore } from '../data/weapons/stationLoadout'
import type { HardpointDef } from '../types/aircraft'

/**
 * Hardpoint positions are measured from the exterior models; these checks keep
 * the two in step if either changes. Frame: roster mesh with its final yaw
 * removed, so local = (forward, up, right) and a hardpoint maps to
 * (posBodyM[0], −posBodyM[2], posBodyM[1]).
 */

const STORE_RADIUS = 0.30 // largest store (fuel tank) — worst case for ground clearance

function airframe(id: string): { root: THREE.Group; meshes: THREE.Mesh[]; rails: THREE.Vector3[] } {
  const root = createPlaceholderAircraftMesh(id, 'USA')
  root.rotation.set(0, 0, 0)
  root.updateMatrixWorld(true)
  const meshes: THREE.Mesh[] = []
  const rails: THREE.Vector3[] = []
  root.traverseVisible(o => {
    if (!(o instanceof THREE.Mesh)) return
    for (let p: THREE.Object3D | null = o; p; p = p.parent) {
      if (p.name === 'gear-group' || p.name === 'Canopy') return
    }
    if (/WingtipRail$/.test(o.name)) rails.push(o.getWorldPosition(new THREE.Vector3()))
    meshes.push(o)
  })
  return { root, meshes, rails }
}

const local = (hp: HardpointDef) => new THREE.Vector3(hp.posBodyM[0], -hp.posBodyM[2], hp.posBodyM[1])

it.each([['W1', 'aim9x*2'], ['W2', 'targeting_pod'], ['W3', 'agm65d*3'], ['CL', 'mk82*3'], ['E2', 'hydra70_wp']])(
  'keeps the %s inventory model clear of the virtual ground plane',
  (stationId, choice) => {
    const station = A10C.hardpoints.find(hp => hp.id === stationId)!
    const store = stationStore(A10C, stationId, choice).store!
    const mesh = buildStoreMesh(store.category, station.pylonM, store.weaponId, store.mount?.capacity)!
    mesh.position.copy(local(station))
    const bounds = new THREE.Box3().setFromObject(mesh)
    expect(bounds.min.y).toBeGreaterThan(-getGroundClearance(A10C.id, true))
    if (store.mount && store.category !== 'ROCKET_POD') {
      setStoreMeshRounds(mesh, 1)
      expect(mesh.children.filter(child => typeof child.userData.stationRound === 'number' && child.visible)).toHaveLength(1)
      expect(mesh.getObjectByName('Rack')?.visible).toBe(true)
    }
  },
)

function firstHit(meshes: THREE.Mesh[], from: THREE.Vector3, dir: THREE.Vector3): number | null {
  const ray = new THREE.Raycaster(from, dir)
  const hit = ray.intersectObjects(meshes, false)[0]
  return hit ? hit.distance : null
}

function mirrorId(id: string): string | null {
  if (/^W/.test(id)) return 'E' + id.slice(1)
  if (/-R$/.test(id)) return id.slice(0, -2) + '-L'
  if (id === 'MB3') return 'MB1'
  return null
}

describe('hardpoints sit on the exterior models', () => {
  for (const spec of AIRCRAFT_ROSTER) {
    const standIn = INTERIM_EXTERIOR_STAND_INS[spec.id]
    if (standIn) {
      // The exterior is another type's until the aircraft's own model lands, so
      // there is no model to measure the stations against. Skipped by name, not
      // silently: removing the id from INTERIM_EXTERIOR_STAND_INS turns it on.
      it.skip(`${spec.id}: stations not measured yet - drawn with the ${standIn} exterior`, () => {})
      continue
    }
    describe(spec.id, () => {
      const { meshes, rails } = airframe(spec.id)

      it('port and starboard stations mirror each other', () => {
        for (const hp of spec.hardpoints) {
          const other = mirrorId(hp.id)
          if (!other) continue
          const twin = spec.hardpoints.find(h => h.id === other)
          expect(twin, `${hp.id} has no ${other}`).toBeDefined()
          expect(twin!.posBodyM[0]).toBeCloseTo(hp.posBodyM[0], 3)
          expect(twin!.posBodyM[1]).toBeCloseTo(-hp.posBodyM[1], 3)
          expect(twin!.posBodyM[2]).toBeCloseTo(hp.posBodyM[2], 3)
          expect(twin!.pylonM).toBe(hp.pylonM)
        }
      })

      for (const hp of spec.hardpoints) {
        it(`${hp.id} hangs from the airframe`, () => {
          const p = local(hp)
          if (hp.pylonM !== undefined) {
            // Pylon stations: the structure is directly above, pylonM away.
            const up = firstHit(meshes, p, new THREE.Vector3(0, 1, 0))
            expect(up, 'nothing above the pylon').not.toBeNull()
            expect(Math.abs(up! - hp.pylonM)).toBeLessThan(0.06)
          } else if (Math.abs(hp.posBodyM[1]) > 2.6) {
            // Wingtip rail stations.
            const near = Math.min(...rails.map(r => Math.hypot(r.y - p.y, r.z - p.z) + Math.abs(r.x - p.x) * 0.1))
            expect(near).toBeLessThan(0.35)
          } else {
            // Internal bays: enclosed by the fuselage above and below.
            expect(firstHit(meshes, p, new THREE.Vector3(0, 1, 0)), 'bay open above').not.toBeNull()
            // Just off the middle, where a pair of doors has its joint.
            expect(firstHit(meshes, p.clone().add(new THREE.Vector3(0, 0, 0.03)), new THREE.Vector3(0, -1, 0)), 'bay open below').not.toBeNull()
          }
          // Stores clear the ground on their wheels.
          expect(hp.posBodyM[2] + STORE_RADIUS).toBeLessThan(getGroundClearance(spec.id, true) - 0.2)
        })
      }
    })
  }
})
