/**
 * Where the airframe can touch the ground.
 *
 * Ground contact used to be one number per aircraft: the height of the model
 * origin above a level runway. Anything that tilted the jet broke it — the
 * nose came up about the origin rather than the main wheels, so the tail sank
 * through the runway on rotation, and a wing dipped on a slope went straight
 * through the hill.
 *
 * This takes the points from the model itself. Every vertex is reduced to the
 * handful that can ever be lowest (support points over the attitudes a jet
 * meets the ground at), split into airframe and landing gear. At runtime the
 * lowest point for the current attitude says how high the origin must sit.
 * The gear points ride the same retraction offset the animation uses, so a
 * half-extended gear holds the jet exactly as high as it looks.
 */
import * as THREE from 'three'
import { createPlaceholderAircraftMesh, GEAR_RETRACT_RISE_M } from './PlaceholderMeshes'

type Vec3 = readonly [number, number, number]
type Quat = readonly [number, number, number, number]

/** Body-frame (forward, right, down) points, metres from the model origin. */
export interface ContactHull {
  airframe: Vec3[]
  /** Gear fully extended. */
  gear: Vec3[]
  /** Nose wheel to main wheels, metres — the steering lever arm. */
  wheelbaseM: number
}

export interface GroundContact {
  /** Height the model origin must sit above the ground, metres. */
  clearanceM: number
  /** The gear, not the airframe, is what touches (within a few cm). */
  onWheels: boolean
}

/** Grid cell for the first vertex reduction (forward × right), metres. */
const CELL_M = 0.2
/** Attitudes sampled for the support set: pitch and bank, degrees. */
const PITCH_RANGE: readonly [number, number] = [-30, 45]
const ROLL_RANGE: readonly [number, number] = [-95, 95]
const SAMPLE_STEP_DEG = 2.5
/** Gear and airframe within this of each other: the wheels are carrying it. */
const WHEELS_FIRST_TOLERANCE_M = 0.03

const cache = new Map<string, ContactHull>()

export function getContactHull(aircraftId: string): ContactHull {
  let hull = cache.get(aircraftId)
  if (!hull) {
    hull = buildContactHull(createPlaceholderAircraftMesh(aircraftId, 'USA'))
    cache.set(aircraftId, hull)
  }
  return hull
}

/** Build from a model in the roster convention (nose −Z, up +Y, starboard +X). */
export function buildContactHull(mesh: THREE.Group): ContactHull {
  mesh.updateMatrixWorld(true)
  const gearGroup = mesh.getObjectByName('gear-group')
  const airframe: Vec3[] = []
  const gear: Vec3[] = []
  const v = new THREE.Vector3()

  mesh.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return
    const inGear = gearGroup ? isDescendant(obj, gearGroup) : false
    // Hidden parts (deployed flaps, distant LOD) are not the airframe at rest;
    // the gear group is hidden on some builders while retracted, so it is
    // always taken.
    if (!inGear && !visibleChain(obj, mesh)) return
    const pos = obj.geometry.getAttribute('position')
    if (!pos) return
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld)
      ;(inGear ? gear : airframe).push([-v.z, v.x, -v.y])
    }
  })

  const gearPts = supportPoints(gear)
  let wheelbaseM = 4.5
  if (gear.length > 0) {
    // Wheels are the lowest gear vertices; nose wheel is the most forward of them.
    const lowest = Math.max(...gear.map(p => p[2]))
    const wheels = gear.filter(p => p[2] > lowest - 0.6)
    const fwd = wheels.map(p => p[0])
    wheelbaseM = Math.max(3, Math.max(...fwd) - Math.min(...fwd))
  }
  return { airframe: supportPoints(airframe), gear: gearPts, wheelbaseM }
}

/**
 * Required origin height for this attitude. `gearPosition` 0 = stowed,
 * 1 = down and locked; a collapsed gear is no gear at all.
 */
export function groundContact(hull: ContactHull, q: Quat, gearPosition: number, gearCollapsed: boolean): GroundContact {
  const [w, x, y, z] = q
  // Body-frame unit vector pointing at the ground (third row of body→NED).
  const dF = 2 * (x * z - w * y)
  const dR = 2 * (y * z + w * x)
  const dD = 1 - 2 * (x * x + y * y)

  let airframeM = -Infinity
  for (const p of hull.airframe) airframeM = Math.max(airframeM, p[0] * dF + p[1] * dR + p[2] * dD)

  let gearM = -Infinity
  if (!gearCollapsed && gearPosition > 0) {
    // Retracting lifts the gear group straight up the model's own up axis.
    const lift = (1 - gearPosition) * GEAR_RETRACT_RISE_M
    for (const p of hull.gear) gearM = Math.max(gearM, p[0] * dF + p[1] * dR + (p[2] - lift) * dD)
  }

  if (!Number.isFinite(airframeM) && !Number.isFinite(gearM)) return { clearanceM: 0.5, onWheels: false }
  return {
    clearanceM: Math.max(airframeM, gearM),
    onWheels: gearM >= airframeM - WHEELS_FIRST_TOLERANCE_M,
  }
}

/**
 * Reduce a vertex cloud to the points that are lowest at some sampled attitude.
 * The grid pass keeps the lowest vertex per (forward, right) cell first, so
 * the attitude sweep runs over a few thousand points rather than the model.
 */
function supportPoints(points: Vec3[]): Vec3[] {
  if (points.length === 0) return []
  const cells = new Map<string, Vec3>()
  for (const p of points) {
    const key = `${Math.round(p[0] / CELL_M)},${Math.round(p[1] / CELL_M)}`
    const prev = cells.get(key)
    if (!prev || p[2] > prev[2]) cells.set(key, p)
  }
  const reduced = [...cells.values()]

  const keep = new Set<Vec3>()
  const D2R = Math.PI / 180
  for (let pitch = PITCH_RANGE[0]; pitch <= PITCH_RANGE[1]; pitch += SAMPLE_STEP_DEG) {
    for (let roll = ROLL_RANGE[0]; roll <= ROLL_RANGE[1]; roll += SAMPLE_STEP_DEG) {
      const th = pitch * D2R, ph = roll * D2R
      const dF = -Math.sin(th), dR = Math.sin(ph) * Math.cos(th), dD = Math.cos(ph) * Math.cos(th)
      let best = reduced[0]!, bestD = -Infinity
      for (const p of reduced) {
        const d = p[0] * dF + p[1] * dR + p[2] * dD
        if (d > bestD) { bestD = d; best = p }
      }
      keep.add(best)
    }
  }
  return [...keep]
}

function isDescendant(obj: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) if (o === ancestor) return true
  return false
}

function visibleChain(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = obj; o && o !== root; o = o.parent) if (!o.visible) return false
  return true
}
