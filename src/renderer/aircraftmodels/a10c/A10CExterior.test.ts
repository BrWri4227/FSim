import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { getAircraftById } from '../../data/aircraft/catalog'
import {
  INTERIM_EXTERIOR_STAND_INS, createNozzlePoints, createPlaceholderAircraftMesh, exteriorModelIds, getGroundClearance,
} from '../../scene/PlaceholderMeshes'
import { A10CExterior } from './A10CExterior'

/**
 * The A-10C exterior as the game reaches it: through the roster's exterior
 * factory (`createPlaceholderAircraftMesh('a10c', ...)`), which is what the
 * player's aircraft, the hangar and the replay viewer all build from. Nothing
 * here constructs the class directly except the identity check.
 *
 * Published dimensions (USAF fact sheet): length 16.26 m (53 ft 4 in), wing
 * span 17.53 m (57 ft 6 in), height 4.47 m (14 ft 8 in), wing area 47.01 m2.
 * Builder output frame: nose along -Z, span along X, up along Y, origin at the CG.
 */
const LENGTH_M = 16.26
const SPAN_M = 17.53
const HEIGHT_M = 4.47
const WING_AREA_M2 = 47.01

const a10c = () => createPlaceholderAircraftMesh('a10c', 'USA')

function bounds(obj: THREE.Object3D): THREE.Box3 {
  obj.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(obj)
}

function worldPos(obj: THREE.Object3D): THREE.Vector3 {
  obj.updateWorldMatrix(true, false)
  return obj.getWorldPosition(new THREE.Vector3())
}

describe('A-10C exterior through the roster factory', () => {
  it('is the A-10C airframe, not the F/A-18C that stood in for it in plan 06-01', () => {
    expect(exteriorModelIds()).toContain('a10c')
    expect(INTERIM_EXTERIOR_STAND_INS).not.toHaveProperty('a10c')
    const mesh = a10c()
    expect(mesh.getObjectByName('A-10C Thunderbolt II Exterior')).toBeDefined()
    expect(mesh.getObjectByName('F/A-18C Hornet Exterior')).toBeUndefined()
    expect(new A10CExterior().name).toBe('A-10C Thunderbolt II Exterior')
  })

  it('is at real-world scale: length, span and height within 6 percent', () => {
    const size = bounds(a10c()).getSize(new THREE.Vector3())
    expect(Math.abs(size.z - LENGTH_M) / LENGTH_M).toBeLessThan(0.06)
    expect(Math.abs(size.x - SPAN_M) / SPAN_M).toBeLessThan(0.06)
    expect(Math.abs(size.y - HEIGHT_M) / HEIGHT_M).toBeLessThan(0.06)
  })

  it('has a wing planform area close to the published 47.01 m2', () => {
    const mesh = a10c()
    mesh.updateMatrixWorld(true)
    const wing: THREE.Object3D[] = []
    mesh.traverse(o => { if (o instanceof THREE.Mesh && /^(Left|Right)Wing/.test(o.name)) wing.push(o) })
    expect(wing.length).toBeGreaterThan(0)
    // Project the wing meshes onto the ground plane: count grid cells a ray from above hits.
    const ray = new THREE.Raycaster()
    const down = new THREE.Vector3(0, -1, 0)
    const cell = 0.1
    let hits = 0
    for (let x = -9; x <= 9; x += cell) {
      for (let z = -3; z <= 4; z += cell) {
        ray.set(new THREE.Vector3(x, 10, z), down)
        if (ray.intersectObjects(wing, false).length > 0) hits++
      }
    }
    // The wing continues through the fuselage between its two root stations (1.0 m wide, 3.0 m chord).
    const area = hits * cell * cell + 1.0 * 3.0
    expect(Math.abs(area - WING_AREA_M2) / WING_AREA_M2).toBeLessThan(0.05)
  })

  it('is centred on the origin, with the wing mid-fuselage rather than at either end', () => {
    const box = bounds(a10c())
    expect(Math.abs((box.min.x + box.max.x) / 2)).toBeLessThan(0.1)
    const wing = new THREE.Box3()
    a10c().traverse(o => { if (o instanceof THREE.Mesh && /^(Left|Right)Wing/.test(o.name)) wing.expandByObject(o) })
    const wingMidZ = (wing.min.z + wing.max.z) / 2
    // Nose is at -z. The wing sits within a few metres of the CG (the engines and tail are behind it).
    expect(Math.abs(wingMidZ)).toBeLessThan(2)
  })

  it('has two engine nozzle anchors, symmetric, on the visible nozzle meshes', () => {
    const mesh = a10c()
    const anchors = createNozzlePoints(mesh)
    expect(anchors).toHaveLength(2)
    const [a, b] = anchors
    expect(Math.abs(a!.position.z + b!.position.z)).toBeLessThan(0.02)
    expect(Math.abs(a!.position.y - b!.position.y)).toBeLessThan(0.02)
    expect(Math.abs(a!.position.x - b!.position.x)).toBeLessThan(0.02)

    const visuals: THREE.Object3D[] = []
    mesh.traverse(o => {
      if (o instanceof THREE.Mesh && /nozzle/i.test(o.name) && !/interior|petal/i.test(o.name)) visuals.push(o)
    })
    expect(visuals).toHaveLength(2)
    const anchorWorld = anchors.map(worldPos).sort((p, q) => p.x - q.x)
    const visualWorld = visuals.map(worldPos).sort((p, q) => p.x - q.x)
    for (let i = 0; i < 2; i++) expect(anchorWorld[i]!.distanceTo(visualWorld[i]!)).toBeLessThan(0.05)
  })

  it('puts the nacelles at the roster engine arm', () => {
    const spec = getAircraftById('a10c')!
    // Anchor frame: group-local, nose +X, starboard +Z.
    for (const n of createNozzlePoints(a10c())) expect(Math.abs(n.position.z)).toBeCloseTo(spec.engineLateralArmM ?? 0, 1)
  })

  it('seats the pilot eye point from the roster data under the canopy', () => {
    const spec = getAircraftById('a10c')!
    const mesh = a10c()
    const canopy = mesh.getObjectByName('Canopy')
    expect(canopy, 'canopy group').toBeDefined()
    const glass = new THREE.Box3().setFromObject(canopy!)
    // Roster body frame is (forward, right, down); the model's is (right, up, aft).
    const [fwd, right, down] = spec.pilotEyePointM!
    const eye = new THREE.Vector3(right, -down, -fwd)
    // The model is yawed into the roster frame; undo that for a model-frame comparison.
    mesh.updateMatrixWorld(true)
    const eyeWorld = eye.clone().applyMatrix4(canopyFrame(mesh))
    expect(glass.containsPoint(eyeWorld), `eye ${eyeWorld.toArray()} in canopy ${glass.min.toArray()} .. ${glass.max.toArray()}`).toBe(true)
  })

  it('has a ground clearance table that matches the model with the gear down and up', () => {
    const mesh = a10c()
    const withGear = bounds(mesh)
    expect(Math.abs(-withGear.min.y - getGroundClearance('a10c', true))).toBeLessThan(0.03)

    mesh.getObjectByName('gear-group')!.visible = false
    const airframe = new THREE.Box3()
    mesh.traverseVisible(o => { if (o instanceof THREE.Mesh) airframe.expandByObject(o) })
    expect(Math.abs(-airframe.min.y - getGroundClearance('a10c', false))).toBeLessThan(0.03)
  })

  it('measures the wheels on the ground at the model origin height, as the clearance table says', () => {
    const mesh = a10c()
    const tyres: THREE.Object3D[] = []
    mesh.traverse(o => { if (o instanceof THREE.Mesh && /Wheel$|Wheel[A-B]$/.test(o.name) && !/Hub/.test(o.name)) tyres.push(o) })
    // One nose wheel and two single main wheels.
    expect(tyres).toHaveLength(3)
    const lowest = Math.min(...tyres.map(t => bounds(t).min.y))
    expect(Math.abs(-lowest - getGroundClearance('a10c', true))).toBeLessThan(0.03)
  })
})

/**
 * The factory yaws the airframe into the roster's nose-along-+X frame and
 * nests it; this is the matrix that takes model coordinates to the mesh's
 * world coordinates, taken from the airframe group itself.
 */
function canopyFrame(mesh: THREE.Group): THREE.Matrix4 {
  const airframe = mesh.getObjectByName('A-10C Thunderbolt II Exterior')!
  airframe.updateWorldMatrix(true, false)
  return airframe.matrixWorld.clone()
}
