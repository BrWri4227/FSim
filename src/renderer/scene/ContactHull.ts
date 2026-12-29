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
 * The gear is posed through its travel with the same function the animation
 * uses and sampled at each step, so legs swinging down hold the jet exactly
 * as high as they look.
 */
import * as THREE from 'three'
import { createPlaceholderAircraftMesh, setGearAnimT } from './PlaceholderMeshes'

type Vec3 = readonly [number, number, number]
type Quat = readonly [number, number, number, number]

/** Body-frame (forward, right, down) points, metres from the model origin. */
export interface ContactHull {
  airframe: Vec3[]
  /** Gear support points at GEAR_SAMPLES evenly spaced positions, stowed (0) to down (last). */
  gearSamples: Vec3[][]
  /** Points round the airframe's edges (nose, wings, fins, tail), for hitting walls. */
  outline: Vec3[]
  /** Farthest outline point from the origin, metres. */
  reachM: number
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

/** Gear poses sampled across its travel. */
const GEAR_SAMPLES = 13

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
  const gearGroup = mesh.getObjectByName('gear-group') ?? null

  // Airframe: everything visible that is not landing gear.
  setGearAnimT(mesh, 1)
  mesh.updateMatrixWorld(true)
  const airframe: Vec3[] = []
  collect(mesh, gearGroup, false, airframe)

  const gearSamples: Vec3[][] = []
  let wheelbaseM = 4.5
  for (let i = 0; i < GEAR_SAMPLES; i++) {
    const t = i / (GEAR_SAMPLES - 1)
    setGearAnimT(mesh, t)
    mesh.updateMatrixWorld(true)
    const pts: Vec3[] = []
    if (gearGroup && (gearGroup.visible || t === 1)) collect(mesh, gearGroup, true, pts)
    gearSamples.push(supportPoints(pts))
    if (i === GEAR_SAMPLES - 1 && pts.length > 0) {
      // Wheels are the lowest gear vertices; the nose wheel is the most forward of them.
      const lowest = Math.max(...pts.map(p => p[2]))
      const fwd = pts.filter(p => p[2] > lowest - 0.6).map(p => p[0])
      wheelbaseM = Math.max(3, Math.max(...fwd) - Math.min(...fwd))
    }
  }
  setGearAnimT(mesh, 1)
  const outline = outlinePoints(airframe)
  const reachM = Math.max(0, ...outline.map(p => Math.hypot(p[0], p[1], p[2])))
  return { airframe: supportPoints(airframe), outline, reachM, gearSamples, wheelbaseM }
}

/** Spacing of the outline points, metres: nothing solid is narrower than this. */
const OUTLINE_STEP_M = 0.5

/** The leading and trailing edge at every station across the span, and up the fins on each side. */
function outlinePoints(points: Vec3[]): Vec3[] {
  const port = points.filter(p => p[1] < 0), starboard = points.filter(p => p[1] >= 0)
  return [
    ...edge(points, 1, 1), ...edge(points, 1, -1),
    ...edge(port, 2, 1), ...edge(starboard, 2, 1),
  ]
}

/**
 * The most forward (`sign` 1) or aft (-1) vertex in each slice along `axis`.
 * Big flat panels have no vertices mid-span, so empty slices are filled in.
 */
function edge(points: Vec3[], axis: 1 | 2, sign: 1 | -1): Vec3[] {
  const slices = new Map<number, Vec3>()
  for (const p of points) {
    const k = Math.round(p[axis] / OUTLINE_STEP_M)
    const prev = slices.get(k)
    if (!prev || p[0] * sign > prev[0] * sign) slices.set(k, p)
  }
  const keys = [...slices.keys()].sort((a, b) => a - b)
  const out: Vec3[] = []
  keys.forEach((k, i) => {
    const a = slices.get(k)!
    out.push(a)
    const next = keys[i + 1]
    if (next === undefined) return
    const b = slices.get(next)!
    for (let j = k + 1; j < next; j++) {
      const t = (j - k) / (next - k)
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])
    }
  })
  return out
}

/** Vertices of the gear (inGear) or of the visible airframe, in body (fwd, right, down). */
function collect(mesh: THREE.Group, gearGroup: THREE.Object3D | null, inGear: boolean, out: Vec3[]): void {
  const v = new THREE.Vector3()
  mesh.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return
    const isGear = gearGroup ? isDescendant(obj, gearGroup) : false
    if (isGear !== inGear) return
    if (!inGear && !visibleChain(obj, mesh)) return
    const pos = obj.geometry.getAttribute('position')
    if (!pos) return
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld)
      out.push([-v.z, v.x, -v.y])
    }
  })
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
    // The two poses either side of the true one; the deeper of them is a safe bound.
    const x = Math.min(1, gearPosition) * (hull.gearSamples.length - 1)
    for (const i of new Set([Math.floor(x), Math.ceil(x)])) {
      for (const p of hull.gearSamples[i] ?? []) gearM = Math.max(gearM, p[0] * dF + p[1] * dR + p[2] * dD)
    }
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
