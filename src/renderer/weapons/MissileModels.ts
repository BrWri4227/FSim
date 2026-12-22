import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { maverickMode } from '../data/weapons/agm65'

/**
 * Procedural missile exteriors, one profile per weapon.
 *
 * Each model is two meshes: a vertex-coloured painted airframe (body, radome,
 * fins, bands, nozzle merged into one geometry, so one draw call) and, for IR
 * and TV seekers, a glossy seeker dome. Geometry is built once per weapon and
 * shared; materials are passed in so stores on an aircraft can carry their own
 * (damage tint mutates them) while flying missiles share one pair.
 *
 * Model space: long axis along +Z, nose at +Z, centred on the body's midpoint.
 * Fins sit in an X pattern (45° roll), as missiles ride a rail or pylon.
 */

interface FinSet {
  /** Axial position of the root leading edge, measured from the tail (m). */
  z: number
  rootChord: number
  tipChord: number
  span: number
  /** How far the tip leading edge sits behind the root leading edge (m). */
  sweep: number
  thickness: number
  /** Body radius at the fin root, if the fin sits on a taper. */
  rootR?: number
  color?: number
  /** Roll of the first fin (rad); defaults to the X pattern. */
  roll?: number
}

interface Band { z: number; width: number; color: number }

interface MissileProfile {
  length: number
  radius: number
  bodyColor: number
  /** 'ogive' = pointed radome; 'dome' = glass seeker hemisphere. */
  nose: 'ogive' | 'dome'
  noseLen: number
  noseColor: number
  /** Optional cone between the body and a small seeker dome (R-73 style). */
  noseTaper?: { len: number; endFrac: number }
  /** Blunting radius fraction at the ogive tip. */
  tipFrac?: number
  bands: Band[]
  fins: FinSet[]
  gridFins?: { z: number; width: number; height: number; depth: number; color: number }
}

const NOZZLE_COLOR = 0x2a2b2d
const YELLOW = 0xd8b02a
const BROWN = 0x7a4a26

const PROFILES: Record<string, MissileProfile> = {
  aim9x: {
    length: 3.02, radius: 0.0635, bodyColor: 0xe6e8e9,
    nose: 'dome', noseLen: 0.06, noseColor: 0xe6e8e9,
    noseTaper: { len: 0.12, endFrac: 0.9 },
    bands: [{ z: 2.55, width: 0.035, color: YELLOW }, { z: 1.55, width: 0.035, color: BROWN }],
    fins: [
      { z: 2.05, rootChord: 0.42, tipChord: 0.06, span: 0.05, sweep: 0.34, thickness: 0.008 },
      { z: 0.08, rootChord: 0.30, tipChord: 0.11, span: 0.13, sweep: 0.14, thickness: 0.012, color: 0xd2d5d7 },
    ],
  },
  r73: {
    length: 2.9, radius: 0.085, bodyColor: 0xd7dbd4,
    nose: 'dome', noseLen: 0.05, noseColor: 0xd7dbd4,
    noseTaper: { len: 0.42, endFrac: 0.58 },
    bands: [{ z: 2.1, width: 0.03, color: 0xa83a2c }],
    fins: [
      // Nose destabiliser vanes, canards, then the big tail wings.
      { z: 2.70, rootChord: 0.07, tipChord: 0.03, span: 0.06, sweep: 0.03, thickness: 0.006, rootR: 0.062 },
      { z: 2.18, rootChord: 0.20, tipChord: 0.10, span: 0.15, sweep: 0.07, thickness: 0.01, rootR: 0.082 },
      { z: 0.05, rootChord: 0.46, tipChord: 0.20, span: 0.27, sweep: 0.22, thickness: 0.012 },
    ],
  },
  aim120b: {
    length: 3.66, radius: 0.089, bodyColor: 0xd9dcdf,
    nose: 'ogive', noseLen: 0.58, noseColor: 0xe8e3d4, tipFrac: 0.08,
    bands: [{ z: 2.72, width: 0.03, color: YELLOW }, { z: 1.62, width: 0.03, color: BROWN }],
    fins: [
      { z: 2.02, rootChord: 0.34, tipChord: 0.08, span: 0.21, sweep: 0.25, thickness: 0.01 },
      { z: 0.03, rootChord: 0.34, tipChord: 0.11, span: 0.22, sweep: 0.22, thickness: 0.012 },
    ],
  },
  aim260: {
    length: 3.66, radius: 0.089, bodyColor: 0x9ba1a7,
    nose: 'ogive', noseLen: 0.78, noseColor: 0x80868c, tipFrac: 0.05,
    bands: [{ z: 2.6, width: 0.03, color: YELLOW }, { z: 1.4, width: 0.03, color: BROWN }],
    fins: [
      { z: 0.03, rootChord: 0.30, tipChord: 0.12, span: 0.15, sweep: 0.15, thickness: 0.012 },
    ],
  },
  r77: {
    length: 3.6, radius: 0.1, bodyColor: 0xc9cdc4,
    nose: 'ogive', noseLen: 0.52, noseColor: 0xb8b9a6, tipFrac: 0.12,
    bands: [{ z: 2.6, width: 0.03, color: 0xa83a2c }],
    fins: [
      // Long low strakes mid-body.
      { z: 1.55, rootChord: 0.62, tipChord: 0.42, span: 0.07, sweep: 0.14, thickness: 0.01 },
    ],
    // The R-77's signature lattice tail fins.
    gridFins: { z: 0.02, width: 0.30, height: 0.21, depth: 0.065, color: 0xb9bdb4 },
  },
  agm65: {
    length: 2.49, radius: 0.15, bodyColor: 0x6b7353,
    nose: 'dome', noseLen: 0.14, noseColor: 0x6b7353,
    noseTaper: { len: 0.06, endFrac: 0.94 },
    bands: [{ z: 1.95, width: 0.04, color: YELLOW }, { z: 0.95, width: 0.04, color: BROWN }],
    fins: [
      { z: 0.42, rootChord: 1.25, tipChord: 0.12, span: 0.22, sweep: 1.08, thickness: 0.014 },
      { z: 0.0, rootChord: 0.24, tipChord: 0.12, span: 0.17, sweep: 0.09, thickness: 0.012 },
    ],
  },
}

/** Profile used by each category when only the category is known. */
const CATEGORY_DEFAULT: Record<string, string> = {
  IR_MISSILE: 'aim9x', ARH_MISSILE: 'aim120b', AGM_MISSILE: 'agm65',
}

export function hasMissileModel(weaponId: string | undefined): boolean {
  return weaponId !== undefined && (Object.hasOwn(PROFILES, weaponId) || maverickMode(weaponId) !== undefined)
}

export function defaultMissileModelFor(category: string): string | undefined {
  return Object.hasOwn(CATEGORY_DEFAULT, category) ? CATEGORY_DEFAULT[category] : undefined
}

export function missileModelIds(): string[] {
  return Object.keys(PROFILES)
}

// ── Geometry construction ─────────────────────────────────────────────────

/** Give a non-indexed geometry a uniform vertex colour. */
function paint(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo
  const c = new THREE.Color(hex)
  const n = g.getAttribute('position').count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  // Extrude and Box geometries carry groups; merged output needs none.
  g.clearGroups()
  return g
}

/** Lathe around the missile axis: points are (radius, z-from-tail). Returns geometry along +Z. */
function lathe(points: Array<[number, number]>, segments: number): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry(points.map(([r, z]) => new THREE.Vector2(r, z)), segments)
  geo.rotateX(Math.PI / 2) // lathe axis +Y → +Z
  return geo
}

/** One trapezoidal fin, root on the body surface, spanning out along +X, chord along Z. */
function finGeometry(f: FinSet, bodyR: number): THREE.BufferGeometry {
  const r0 = (f.rootR ?? bodyR) - 0.004
  const s = new THREE.Shape()
  s.moveTo(r0, f.z)
  s.lineTo(r0, f.z + f.rootChord)
  s.lineTo(r0 + f.span, f.z + f.rootChord - f.sweep)
  s.lineTo(r0 + f.span, f.z + f.rootChord - f.sweep - f.tipChord)
  s.closePath()
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: f.thickness, bevelEnabled: true, bevelThickness: f.thickness * 0.35,
    bevelSize: f.thickness * 0.35, bevelSegments: 1, curveSegments: 1,
  })
  geo.translate(0, 0, -f.thickness / 2)
  geo.rotateX(Math.PI / 2) // shape Y (axial) → Z, thickness → Y
  return geo
}

/** Grid (lattice) fin: a frame with internal bars, face toward the airflow. */
function gridFinGeometry(gf: NonNullable<MissileProfile['gridFins']>, bodyR: number): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = []
  const t = 0.008
  const cz = gf.z + gf.depth / 2
  const x0 = bodyR + 0.012
  const box = (w: number, h: number, x: number, y: number, rot = 0) => {
    const b = new THREE.BoxGeometry(w, h, gf.depth)
    if (rot) b.rotateZ(rot)
    b.translate(x, y, cz)
    parts.push(b)
  }
  const hw = gf.width / 2
  // Outer frame (X = radial, Y = tangential).
  box(t, gf.width, x0, 0)
  box(t, gf.width, x0 + gf.height, 0)
  box(gf.height, t, x0 + gf.height / 2, hw)
  box(gf.height, t, x0 + gf.height / 2, -hw)
  // Diagonal lattice, clipped to the frame by keeping each bar inside it.
  const diag = Math.PI / 4
  const step = 0.055
  for (let k = -6; k <= 6; k++) {
    for (const sgn of [1, -1]) {
      // Line through (x0 + h/2 + k·step, 0) at ±45°; keep its chord inside the frame.
      const cx = x0 + gf.height / 2 + k * step
      const cy = 0
      const dx = Math.cos(diag), dy = sgn * Math.sin(diag)
      let uMin = -Infinity, uMax = Infinity
      const clip = (p: number, d: number, lo: number, hi: number) => {
        const a = (lo - p) / d, b = (hi - p) / d
        uMin = Math.max(uMin, Math.min(a, b)); uMax = Math.min(uMax, Math.max(a, b))
      }
      clip(cx, dx, x0, x0 + gf.height)
      clip(cy, dy, -hw, hw)
      const len = uMax - uMin
      if (len < 0.02) continue
      const um = (uMin + uMax) / 2
      box(len, t * 0.7, cx + dx * um, cy + dy * um, sgn * diag)
    }
  }
  // Hinge strut from the body to the frame.
  box(0.03, 0.025, bodyR + 0.006, 0)
  return parts
}

function rollCopies(geo: THREE.BufferGeometry, count: number, roll: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = []
  for (let i = 0; i < count; i++) {
    const g = geo.clone()
    g.rotateZ(roll + i * (Math.PI * 2 / count))
    out.push(g)
  }
  geo.dispose()
  return out
}

interface BuiltModel {
  paint: THREE.BufferGeometry
  glass: THREE.BufferGeometry | null
  length: number
  radius: number
}

const cache = new Map<string, BuiltModel>()

function build(p: MissileProfile): BuiltModel {
  const R = p.radius
  const L = p.length
  const parts: THREE.BufferGeometry[] = []

  // Body + nose as one lathe so the joint shades smoothly.
  const pts: Array<[number, number]> = [
    [0, 0], [R * 0.86, 0], [R * 0.86, 0], [R * 0.97, 0.03], [R, 0.07],
  ]
  let glass: THREE.BufferGeometry | null = null
  if (p.nose === 'ogive') {
    const Ln = p.noseLen
    const rho = (R * R + Ln * Ln) / (2 * R)
    const tipR = R * (p.tipFrac ?? 0)
    const base = L - Ln
    pts.push([R, base])
    const N = 14
    for (let i = 1; i <= N; i++) {
      const x = Ln * (1 - i / N) // distance from the tip
      const r = Math.sqrt(rho * rho - (Ln - x) * (Ln - x)) + R - rho
      if (r <= tipR) break
      pts.push([r, base + Ln - x])
    }
    // Blunted tip: small spherical cap.
    const capZ = L - tipR
    for (let i = 0; i <= 4; i++) {
      const a = (i / 4) * (Math.PI / 2)
      pts.push([tipR * Math.cos(a), capZ + tipR * Math.sin(a)])
    }
    const last = pts[pts.length - 1]!
    if (last[0] > 1e-5) pts.push([0, L])
  } else {
    // Seeker collar (optional taper), then a glass hemisphere.
    const domeR = R * (p.noseTaper?.endFrac ?? 1)
    const domeBase = L - domeR
    const taperLen = p.noseTaper?.len ?? 0
    const taperStart = domeBase - taperLen
    pts.push([R, taperStart])
    if (taperLen > 0) pts.push([domeR, domeBase])
    pts.push([domeR, domeBase], [domeR * 0.94, domeBase], [0, domeBase])
    const g: Array<[number, number]> = []
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * (Math.PI / 2)
      g.push([domeR * 0.97 * Math.cos(a), domeBase - 0.004 + domeR * 0.97 * Math.sin(a)])
    }
    glass = lathe(g, 18).toNonIndexed()
  }
  const noseStart = p.nose === 'ogive' ? L - p.noseLen : L
  // Split colour: body vs radome — two lathes sharing the seam.
  const bodyPts = pts.filter(([, z]) => z <= noseStart + 1e-6)
  const nosePts = pts.filter(([, z]) => z >= noseStart - 1e-6)
  parts.push(paint(lathe(bodyPts, 20), p.bodyColor))
  if (p.nose === 'ogive' && nosePts.length > 1) parts.push(paint(lathe(nosePts, 20), p.noseColor))

  // Painted bands — slightly proud of the skin.
  for (const b of p.bands) {
    const band = new THREE.CylinderGeometry(R * 1.012, R * 1.012, b.width, 20, 1, true)
    band.rotateX(Math.PI / 2)
    band.translate(0, 0, b.z)
    parts.push(paint(band, b.color))
  }

  // Nozzle: dark exit cone recessed into the tail.
  const nozzle = lathe([[R * 0.5, -0.02], [R * 0.66, -0.02], [R * 0.66, -0.02], [R * 0.82, 0.02]], 16)
  parts.push(paint(nozzle, NOZZLE_COLOR))
  const throat = new THREE.CircleGeometry(R * 0.52, 16)
  throat.rotateY(Math.PI) // face aft
  throat.translate(0, 0, -0.018)
  parts.push(paint(throat, 0x111111))

  for (const f of p.fins) {
    for (const g of rollCopies(finGeometry(f, R), 4, f.roll ?? Math.PI / 4)) {
      parts.push(paint(g, f.color ?? p.bodyColor))
    }
  }
  if (p.gridFins) {
    const merged = mergeGeometries(gridFinGeometry(p.gridFins, R).map(g => g.toNonIndexed()))!
    for (const g of rollCopies(merged, 4, Math.PI / 4)) parts.push(paint(g, p.gridFins.color))
  }

  const geo = mergeGeometries(parts)!
  geo.translate(0, 0, -L / 2)
  geo.computeBoundingSphere()
  for (const g of parts) g.dispose()
  if (glass) { glass.translate(0, 0, -L / 2); glass.computeBoundingSphere() }
  return { paint: geo, glass, length: L, radius: R }
}

const sharedMissileGeometry = new WeakSet<THREE.BufferGeometry>()

export function isSharedMissileGeometry(geometry: THREE.BufferGeometry): boolean {
  return sharedMissileGeometry.has(geometry)
}

function getBuilt(weaponId: string): BuiltModel {
  const profileId = maverickMode(weaponId) ? 'agm65' : weaponId
  const id = Object.hasOwn(PROFILES, profileId) ? profileId : 'aim120b'
  let m = cache.get(id)
  if (!m) {
    m = build(PROFILES[id]!)
    sharedMissileGeometry.add(m.paint)
    if (m.glass) sharedMissileGeometry.add(m.glass)
    cache.set(id, m)
  }
  return m
}

export interface MissileModelMaterials {
  /** Vertex-coloured paint material (`vertexColors: true`). */
  paint: THREE.Material
  /** Seeker glass. */
  glass: THREE.Material
}

export function createMissileModelMaterials(): { paint: THREE.MeshStandardMaterial; glass: THREE.MeshStandardMaterial } {
  return {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.5 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x1d2630, metalness: 0.9, roughness: 0.08, emissive: new THREE.Color(0.02, 0.03, 0.05),
    }),
  }
}

/**
 * Build a missile model (nose at +Z, centred). `userData.tailZ` is the nozzle
 * exit plane and `userData.radius` the body radius.
 */
export function buildMissileModel(weaponId: string, mats: MissileModelMaterials): THREE.Group {
  const m = getBuilt(weaponId)
  const g = new THREE.Group()
  const body = new THREE.Mesh(m.paint, mats.paint)
  body.castShadow = true
  g.add(body)
  if (m.glass) g.add(new THREE.Mesh(m.glass, mats.glass))
  g.userData.tailZ = -m.length / 2 - 0.02
  g.userData.radius = m.radius
  g.userData.length = m.length
  return g
}

export function missileModelRadius(weaponId: string): number {
  return getBuilt(weaponId).radius
}

export function missileModelLength(weaponId: string): number {
  return getBuilt(weaponId).length
}
