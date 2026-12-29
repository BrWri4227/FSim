import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { ProceduralAirframe } from '../aircraftmodels/core/AirframeKit'

/**
 * Gun openings cut out of a finished exterior: the F-22's door on the right
 * shoulder and the Hornets' fixed port on the nose. They are cut after the baked
 * parts are in place, so the bake never has to know about them, and the F-22's
 * door is the very piece of skin that was cut out: shut, it is flush and painted.
 *
 * Airframe space: +X starboard, +Y up, −Z forward.
 */
type XZ = readonly [number, number]

interface PortSpec {
  /** Convex outline seen from above; the first point is the front tip. */
  outline: readonly XZ[]
  /** Depth of the recess below the skin at its back end (m); it runs out to nothing at the front. */
  depthM: number
  /** Hinge of the door over it, or none for a fixed port. */
  hingeX?: number
  /** Where the flash is drawn, from the muzzle: up and forward (m). */
  flash?: readonly [number, number]
}

const hornet = (k: number): PortSpec => {
  const z = -6.96 * k
  return { outline: [[0, z], [0.06, z + 0.12], [0.085, z + 0.32], [0.07, z + 0.5], [-0.07, z + 0.5], [-0.085, z + 0.32], [-0.06, z + 0.12]], depthM: 0.17,
    // Down the nose, clear of the gunsight: over the port it would fill the head-up display.
    flash: [-0.22, 1.15 * k] }
}

const PORTS: Readonly<Record<string, PortSpec>> = {
  f22: { outline: [[1.35, -1.4], [1.49, -1.28], [1.49, -0.72], [1.35, -0.6], [1.21, -0.72], [1.21, -1.28]], depthM: 0.17, hingeX: 1.21 },
  fa18c: hornet(1),
  fa18e: hornet(1.07),
}

/** Gap round a shut door (m): the panel line. */
const DOOR_GAP_M = 0.006
const DOOR_THICKNESS_M = 0.02
const DOOR_OPEN_RAD = 80 * Math.PI / 180

/** A corner of a clipped triangle: its weights on the triangle's own corners, and where it is from above. */
interface Corner { w: [number, number, number]; x: number; z: number }

interface Built {
  /** Skin with the opening cut out, by mesh name. */
  skins: Map<string, THREE.BufferGeometry>
  /** Door skin relative to the hinge, by the mesh it was cut from. */
  door: Map<string, THREE.BufferGeometry>
  doorBack: THREE.BufferGeometry | null
  hinge: THREE.Vector3
  recess: THREE.BufferGeometry
  barrels: THREE.BufferGeometry
  muzzle: THREE.Vector3
}

/** Finished ports by the fuselage they were cut from: baked geometry is shared by every jet of a type. */
const cache = new WeakMap<THREE.BufferGeometry, Built>()

/** Positive inside edge a→b of an outline running this way round. */
const side = (a: XZ, b: XZ, x: number, z: number) => (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])

/** Cut a convex piece along each outline edge: what falls outside, and what is left inside. */
export function splitByOutline(piece: Corner[], outline: readonly XZ[]): { outside: Corner[][]; inside: Corner[] } {
  const outside: Corner[][] = []
  let rest = piece
  for (let i = 0; i < outline.length && rest.length >= 3; i++) {
    const a = outline[i]!, b = outline[(i + 1) % outline.length]!
    const inn: Corner[] = [], out: Corner[] = []
    rest.forEach((p, j) => {
      const q = rest[(j + 1) % rest.length]!
      const dp = side(a, b, p.x, p.z), dq = side(a, b, q.x, q.z)
      if (dp >= 0) inn.push(p)
      if (dp <= 0) out.push(p)
      if (dp * dq < 0) {
        const t = dp / (dp - dq), mix = (u: number, v: number) => u + (v - u) * t
        const c: Corner = { w: [mix(p.w[0], q.w[0]), mix(p.w[1], q.w[1]), mix(p.w[2], q.w[2])], x: mix(p.x, q.x), z: mix(p.z, q.z) }
        inn.push(c)
        out.push(c)
      }
    })
    if (out.length >= 3) outside.push(out)
    rest = inn
  }
  return { outside, inside: rest.length >= 3 ? rest : [] }
}

/** Outline moved inwards by `gap` on every edge. */
function inset(outline: readonly XZ[], gap: number): XZ[] {
  const n = outline.length
  const line = (i: number) => {
    const a = outline[i % n]!, b = outline[(i + 1) % n]!, len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len
    return { nx, nz, d: nx * a[0] + nz * a[1] + gap }
  }
  return outline.map((_, i) => {
    const p = line(i + n - 1), q = line(i), det = p.nx * q.nz - p.nz * q.nx
    return [(p.d * q.nz - p.nz * q.d) / det, (p.nx * q.d - p.d * q.nx) / det] as const
  })
}

/** Copy `src` keeping `keep` whole triangles and adding fans over `pieces` (triangle number, corners). */
function rebuild(src: THREE.BufferGeometry, ids: (t: number) => number[], keep: number[], pieces: { t: number; corners: Corner[] }[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry(), index: number[] = []
  const base = keep.length > 0 ? src.getAttribute('position').count : 0
  for (const t of keep) index.push(...ids(t))
  let next = base
  for (const { corners } of pieces) {
    for (let i = 1; i + 1 < corners.length; i++) index.push(next, next + i, next + i + 1)
    next += corners.length
  }
  for (const [name, attr] of Object.entries(src.attributes)) {
    const size = attr.itemSize, data = new Float32Array(next * size)
    for (let i = 0; i < base; i++) for (let k = 0; k < size; k++) data[i * size + k] = attr.getComponent(i, k)
    let at = base * size
    for (const { t, corners } of pieces) {
      const [a, b, c] = ids(t) as [number, number, number]
      for (const { w } of corners) for (let k = 0; k < size; k++) {
        data[at++] = attr.getComponent(a, k) * w[0] + attr.getComponent(b, k) * w[1] + attr.getComponent(c, k) * w[2]
      }
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size))
  }
  out.setIndex(index)
  return out
}

/** Points every few centimetres round an outline, so walls follow the curve of the skin. */
function sampled(outline: readonly XZ[]): XZ[] {
  return outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]!
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.04))
    return Array.from({ length: n }, (_, j) => [a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n] as const)
  })
}

/** An open box: walls from `top` down to `floor` round an outline, closed underneath. */
function pan(rim: readonly XZ[], top: (p: XZ) => number, floor: (p: XZ) => number): THREE.BufferGeometry {
  const n = rim.length, pos: number[] = [], index: number[] = []
  for (const p of rim) pos.push(p[0], top(p), p[1])
  // The floor has its own corners, so its edge with the walls stays crisp.
  for (let copy = 0; copy < 2; copy++) for (const p of rim) pos.push(p[0], floor(p), p[1])
  const mid = [0, 1].map(k => rim.reduce((s, p) => s + p[k]!, 0) / n) as unknown as XZ
  pos.push(mid[0], floor(mid), mid[1])
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    index.push(i, j, n + i, j, n + j, n + i, 2 * n + i, 2 * n + j, 3 * n)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function cut(jet: ProceduralAirframe, spec: PortSpec, skins: THREE.Mesh[]): Built {
  jet.updateMatrixWorld(true)
  const toJet = new THREE.Matrix4().copy(jet.matrixWorld).invert()
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0)
  const heights = new Map<string, number>()
  const skinY = ([x, z]: XZ): number => {
    const key = `${x},${z}`
    let y = heights.get(key)
    if (y === undefined) {
      ray.set(new THREE.Vector3(x, 5, z).applyMatrix4(jet.matrixWorld), down)
      y = ray.intersectObjects(skins, false)[0]?.point.applyMatrix4(toJet).y ?? 0
      heights.set(key, y)
    }
    return y
  }

  const { outline, depthM, hingeX } = spec
  const xs = outline.map(p => p[0]), zs = outline.map(p => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs)
  const front = outline[0]!, midX = front[0]
  const backY = skinY([midX, z1 - 0.01]) - depthM
  const floorY = (z: number) => THREE.MathUtils.lerp(skinY(front) - 0.01, backY, Math.min(1, (z - z0) / (0.55 * (z1 - z0))))
  const lowest = Math.min(backY, floorY(z0)) - 0.02
  const doorOutline = inset(outline, DOOR_GAP_M)
  const hinge = new THREE.Vector3(hingeX ?? 0, hingeX === undefined ? 0 : skinY([hingeX + 0.001, (z0 + z1) / 2]), (z0 + z1) / 2)

  const built: Built = {
    skins: new Map(), door: new Map(), doorBack: null, hinge,
    recess: new THREE.BufferGeometry(), barrels: new THREE.BufferGeometry(),
    muzzle: new THREE.Vector3(midX, skinY(front) + 0.02, z0),
  }
  // Walls and door edges read the heights of the whole skin, so take them all before anything is cut.
  const rim = sampled(outline)
  built.recess = pan(rim, p => skinY(p) - 0.002, p => Math.min(skinY(p) - 0.004, floorY(p[1])))
  if (hingeX !== undefined) {
    built.doorBack = pan(sampled(doorOutline), p => skinY(p) - 0.001, p => skinY(p) - DOOR_THICKNESS_M).translate(-hinge.x, -hinge.y, -hinge.z)
  }

  // Six barrels coming out of the back wall.
  const len = 0.42 * (z1 - z0)
  built.barrels = mergeGeometries(Array.from({ length: 6 }, (_, i) => {
    const a = i * Math.PI / 3
    return new THREE.CylinderGeometry(0.015, 0.015, len, 8).rotateX(Math.PI / 2)
      .translate(midX + Math.cos(a) * 0.038, backY + 0.075 + Math.sin(a) * 0.038, z1 - len / 2 - 0.02)
  }))

  for (const mesh of skins) {
    const src = mesh.geometry as THREE.BufferGeometry, pos = src.getAttribute('position'), index = src.index
    const m = new THREE.Matrix4().multiplyMatrices(toJet, mesh.matrixWorld)
    const ids = (t: number) => [0, 1, 2].map(k => index ? index.getX(t * 3 + k) : t * 3 + k)
    const points = Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m))
    const keep: number[] = [], around: { t: number; corners: Corner[] }[] = [], door: typeof around = []
    let hit = false
    for (let t = 0; t < (index ?? pos).count / 3; t++) {
      const v = ids(t).map(i => points[i]!) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]
      if (Math.max(v[0].x, v[1].x, v[2].x) <= x0 || Math.min(v[0].x, v[1].x, v[2].x) >= x1 ||
          Math.max(v[0].z, v[1].z, v[2].z) <= z0 || Math.min(v[0].z, v[1].z, v[2].z) >= z1 ||
          Math.max(v[0].y, v[1].y, v[2].y) < lowest) { keep.push(t); continue }
      const corners = v.map((p, k): Corner => ({ w: [+(k === 0), +(k === 1), +(k === 2)], x: p.x, z: p.z }))
      const { outside, inside } = splitByOutline(corners, outline)
      if (inside.length === 0) { keep.push(t); continue }
      hit = true
      for (const c of outside) around.push({ t, corners: c })
      if (hingeX === undefined) continue
      const piece = splitByOutline(inside, doorOutline).inside
      if (piece.length === 0) continue
      // Only the outermost skin makes the door; anything under it is simply gone.
      const mean = (f: (c: Corner) => number) => piece.reduce((s, c) => s + f(c), 0) / piece.length
      const y = mean(c => c.w[0] * v[0].y + c.w[1] * v[1].y + c.w[2] * v[2].y)
      if (y > skinY([mean(c => c.x), mean(c => c.z)]) - 0.004) door.push({ t, corners: piece })
    }
    if (!hit) continue
    built.skins.set(mesh.name, rebuild(src, ids, keep, around))
    if (door.length > 0) built.door.set(mesh.name, rebuild(src, ids, [], door).applyMatrix4(m).translate(-hinge.x, -hinge.y, -hinge.z))
  }
  return built
}

/**
 * Cut this type's gun opening into its exterior and fit the recess, barrels and
 * door. Returns the muzzle, or null for a type without one.
 */
export function addGunPort(jet: ProceduralAirframe, aircraftId: string): THREE.Object3D | null {
  const spec = PORTS[aircraftId]
  if (!spec) return null
  const { mats } = jet, skins: THREE.Mesh[] = []
  jet.traverse(o => { if (o instanceof THREE.Mesh && (o.material === mats.skin || o.material === mats.radome)) skins.push(o) })
  const key = skins.find(o => o.name === 'Fuselage')!.geometry as THREE.BufferGeometry
  let built = cache.get(key)
  if (!built) cache.set(key, built = cut(jet, spec, skins))

  const add = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    // Like the skin, it receives none: stacked a few millimetres apart, the parts would stripe each other.
    mesh.castShadow = true
    parent.add(mesh)
  }
  if (built.doorBack) {
    const door = new THREE.Group()
    door.name = 'GunDoor'
    door.position.copy(built.hinge)
    for (const [name, geometry] of built.door) add('GunDoorSkin', geometry, skins.find(o => o.name === name)!.material as THREE.Material, door)
    add('GunDoorBack', built.doorBack, mats.dark, door)
    jet.add(door)
  }
  for (const o of skins) o.geometry = built.skins.get(o.name) ?? o.geometry
  add('GunPort', built.recess, mats.bay, jet)
  add('GunBarrels', built.barrels, mats.dark, jet)
  const muzzle = new THREE.Object3D()
  muzzle.name = 'cannon-muzzle'
  muzzle.position.copy(built.muzzle)
  muzzle.userData.flashOffset = new THREE.Vector3(0, spec.flash?.[0] ?? 0, -(spec.flash?.[1] ?? 0))
  return muzzle
}

const OPEN_SEC = 0.1
const HOLD_SEC = 0.3
const CLOSE_SEC = 0.2

/** Opens a jet's gun door while it fires and shuts it shortly after. Types without a door do nothing. */
export class GunDoor {
  private readonly door: THREE.Object3D | undefined
  private travel = 0
  private holdSec = 0

  constructor(exterior: THREE.Object3D) { this.door = exterior.getObjectByName('GunDoor') }

  /** 0 shut, 1 open. */
  get openFraction(): number { return this.travel }

  update(firing: boolean, dt: number): void {
    if (!this.door) return
    this.holdSec = firing ? HOLD_SEC : Math.max(0, this.holdSec - dt)
    this.travel = this.holdSec > 0 ? Math.min(1, this.travel + dt / OPEN_SEC) : Math.max(0, this.travel - dt / CLOSE_SEC)
    this.door.rotation.z = this.travel * DOOR_OPEN_RAD
  }
}
