import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { detailJet } from './JetDetails'
import type { DetailedJetId } from './JetSpecs'
import type { JetVariant } from './jetVariant'

/**
 * Procedural airframe toolkit used by every roster exterior.
 *
 * Model convention (same as the v2 exteriors it replaces): metres, nose along
 * −Z, +X = starboard, +Y = up, origin ≈ centre of gravity. PlaceholderMeshes
 * rotates the finished group into the roster's nose-along-+X frame.
 *
 * The pieces are deliberately few and general:
 *  - `hull`     smooth lofted bodies from superellipse stations (fuselages,
 *               nacelles, canopies, spines, fairings, intake ducts)
 *  - `surface`  lifting surfaces with a real NACA thickness distribution
 *               (wings, tailplanes, fins, LEX, canards)
 *  - `nozzle`   lathed engine nozzles with an origin on the exit plane
 *  - `gear`     tricycle landing gear grouped as "LandingGear"
 * plus a camouflage DataTexture generator (no canvas needed, so it works in
 * the node test environment too).
 */

export type Vec3 = [number, number, number]

// ── Materials & livery ────────────────────────────────────────────────────────

export interface CamoSpec {
  /** 'soft' = blended blotches, 'splinter' = hard-edged Voronoi polygons. */
  kind: 'soft' | 'splinter'
  /** Colours, most-common first. */
  colors: number[]
  /** Share of each colour (same length as colors); normalised internally. */
  weights?: number[]
  /** Metres covered by one texture tile. */
  tileM?: number
  seed?: number
}

export interface AirframeLivery {
  skin: number
  /** Control surfaces, dielectric panels, fairings. */
  accent: number
  radome: number
  antiGlare?: number
  camo?: CamoSpec
  gear?: number
  /** Gold-tinted canopy (F-22, F-35, Su-57). */
  goldCanopy?: boolean
  roughness?: number
  metalness?: number
}

export interface AirframeMaterials {
  skin: THREE.MeshStandardMaterial
  accent: THREE.MeshStandardMaterial
  radome: THREE.MeshStandardMaterial
  antiGlare: THREE.MeshStandardMaterial
  dark: THREE.MeshStandardMaterial
  intake: THREE.MeshStandardMaterial
  nozzle: THREE.MeshStandardMaterial
  nozzleInner: THREE.MeshStandardMaterial
  glass: THREE.MeshPhysicalMaterial
  frame: THREE.MeshStandardMaterial
  gear: THREE.MeshStandardMaterial
  /** Gear-bay interior. */
  bay: THREE.MeshStandardMaterial
  /** Inner face of the speed brakes. Never baked: the bake sees them shut, so black. */
  brake: THREE.MeshStandardMaterial
  tire: THREE.MeshStandardMaterial
  metal: THREE.MeshStandardMaterial
  lightRed: THREE.MeshBasicMaterial
  lightGreen: THREE.MeshBasicMaterial
  lightWhite: THREE.MeshBasicMaterial
}

/**
 * Fresh materials per airframe instance. They must not be shared between
 * aircraft: applyDamageTint writes the emissive colour of every standard
 * material on a damaged jet, which would otherwise set the whole fleet on fire.
 */
export function createAirframeMaterials(l: AirframeLivery): AirframeMaterials {
  const rough = l.roughness ?? 0.62
  const metal = l.metalness ?? 0.22
  const std = (color: number, roughness = rough, metalness = metal, side: THREE.Side = THREE.DoubleSide) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, side })

  const skin = std(l.skin)
  if (l.camo) {
    skin.map = camoTexture(l.camo)
    skin.color.set(0xffffff)
    skin.userData.camoTileM = l.camo.tileM ?? 14
  }
  return {
    skin,
    accent: std(l.accent),
    radome: std(l.radome, 0.55, 0.08),
    antiGlare: std(l.antiGlare ?? 0x2a2e31, 0.85, 0.05),
    dark: std(0x2c3033, 0.7, 0.3),
    intake: std(0x0b0d0e, 0.95, 0.0),
    nozzle: new THREE.MeshStandardMaterial({ color: 0x4a4744, roughness: 0.42, metalness: 0.85, side: THREE.DoubleSide, flatShading: true }),
    nozzleInner: new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.7, metalness: 0.5, emissive: 0x220a00, side: THREE.DoubleSide }),
    glass: new THREE.MeshPhysicalMaterial({
      color: l.goldCanopy ? 0xc9a35a : 0x7fa3b0,
      metalness: l.goldCanopy ? 0.55 : 0.1,
      roughness: 0.06,
      transparent: true,
      opacity: l.goldCanopy ? 0.62 : 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    frame: std(0x2b3033, 0.7, 0.3),
    gear: std(l.gear ?? 0xd9dcdb, 0.45, 0.55),
    bay: std(0x23272a, 0.85, 0.25),
    brake: std(l.accent, 0.7, 0.1),
    tire: std(0x141414, 0.95, 0.0),
    metal: std(0x8d9396, 0.35, 0.8),
    lightRed: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
    lightGreen: new THREE.MeshBasicMaterial({ color: 0x2aff5a }),
    lightWhite: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  }
}

// ── Camouflage texture ───────────────────────────────────────────────────────

const camoCache = new Map<string, THREE.DataTexture>()

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13; s >>>= 0
    s ^= s >>> 17
    s ^= s << 5; s >>>= 0
    return s / 4294967296
  }
}

/** Tileable camouflage as an sRGB DataTexture, cached by spec. */
export function camoTexture(spec: CamoSpec): THREE.DataTexture {
  const key = JSON.stringify(spec)
  const cached = camoCache.get(key)
  if (cached) return cached

  const N = 256
  const field = spec.kind === 'splinter' ? splinterField(N, spec.colors.length, spec.seed ?? 7) : softField(N, spec.seed ?? 7)
  const weights = spec.weights ?? spec.colors.map(() => 1)
  const total = weights.reduce((a, b) => a + b, 0)

  // Map field values to colour indices by quantile so each colour gets its share.
  let index: Uint8Array
  if (spec.kind === 'splinter') {
    index = new Uint8Array(N * N)
    // Splinter cells carry a uniform random value: threshold by cumulative weight.
    for (let i = 0; i < N * N; i++) index[i] = pickByWeight(field[i]!, weights, total)
  } else {
    const sorted = Float32Array.from(field).sort()
    const cuts: number[] = []
    let acc = 0
    for (let c = 0; c < weights.length - 1; c++) {
      acc += weights[c]! / total
      cuts.push(sorted[Math.min(N * N - 1, Math.floor(acc * N * N))]!)
    }
    index = new Uint8Array(N * N)
    for (let i = 0; i < N * N; i++) {
      let c = 0
      while (c < cuts.length && field[i]! > cuts[c]!) c++
      index[i] = c
    }
  }

  // Raw sRGB bytes straight from the hex values (THREE.Color would hand back linear).
  const data = new Uint8Array(N * N * 4)
  for (let i = 0; i < N * N; i++) {
    const hex = spec.colors[index[i]!]!
    data[i * 4] = (hex >> 16) & 255
    data[i * 4 + 1] = (hex >> 8) & 255
    data[i * 4 + 2] = hex & 255
    data[i * 4 + 3] = 255
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  camoCache.set(key, tex)
  return tex
}

function pickByWeight(v: number, weights: number[], total: number): number {
  let acc = 0
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i]! / total
    if (v < acc) return i
  }
  return weights.length - 1
}

/** Periodic fractal value noise in [0,1]. */
function softField(N: number, seed: number): Float32Array {
  const rand = rng(seed)
  const out = new Float32Array(N * N)
  const octaves = [{ cells: 3, amp: 1 }, { cells: 6, amp: 0.55 }, { cells: 12, amp: 0.25 }]
  for (const o of octaves) {
    const g = o.cells
    const lattice = Array.from({ length: g * g }, () => rand())
    const at = (ix: number, iy: number) => lattice[((iy % g + g) % g) * g + ((ix % g + g) % g)]!
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const fx = (x / N) * g, fy = (y / N) * g
        const ix = Math.floor(fx), iy = Math.floor(fy)
        const tx = smooth(fx - ix), ty = smooth(fy - iy)
        const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1)
        out[y * N + x]! += o.amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty)
      }
    }
  }
  return out
}

/** Periodic Voronoi cells, each with a random value in [0,1): hard polygon edges. */
function splinterField(N: number, _colors: number, seed: number): Float32Array {
  const rand = rng(seed)
  const g = 7
  const pts: { x: number; y: number; v: number }[] = []
  for (let gy = 0; gy < g; gy++) for (let gx = 0; gx < g; gx++) {
    pts.push({ x: (gx + 0.15 + rand() * 0.7) / g, y: (gy + 0.15 + rand() * 0.7) / g, v: rand() })
  }
  const out = new Float32Array(N * N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N
      let best = Infinity, val = 0
      for (const p of pts) {
        let dx = Math.abs(u - p.x), dy = Math.abs(v - p.y)
        if (dx > 0.5) dx = 1 - dx
        if (dy > 0.5) dy = 1 - dy
        // Anisotropic metric stretches cells into long splinters.
        const d = dx * dx * 0.35 + dy * dy
        if (d < best) { best = d; val = p.v }
      }
      out[y * N + x] = val
    }
  }
  return out
}

function smooth(t: number): number { return t * t * (3 - 2 * t) }

/**
 * Planar camouflage UVs in airframe space for every mesh using `skin`.
 * Each vertex is projected along the dominant axis of its normal, so the
 * pattern reads continuously across fuselage, wings and fins.
 */
export function applyCamoUVs(root: THREE.Object3D, skin: THREE.Material): void {
  const tileM = (skin.userData.camoTileM as number | undefined) ?? 14
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const m = new THREE.Matrix4()
  const nm = new THREE.Matrix3()
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  root.traverse(obj => {
    if (!(obj instanceof THREE.Mesh) || obj.material !== skin) return
    const geo = obj.geometry as THREE.BufferGeometry
    const pos = geo.getAttribute('position')
    let nor = geo.getAttribute('normal')
    if (!nor) { geo.computeVertexNormals(); nor = geo.getAttribute('normal') }
    m.multiplyMatrices(inv, obj.matrixWorld)
    nm.getNormalMatrix(m)
    const uv = new Float32Array(pos.count * 2)
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m)
      n.fromBufferAttribute(nor!, i).applyMatrix3(nm)
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z)
      let u: number, v: number
      if (ay >= ax && ay >= az) { u = p.x; v = p.z }
      else if (ax >= az) { u = p.z; v = p.y + 0.37 * tileM }
      else { u = p.x + 0.21 * tileM; v = p.y }
      uv[i * 2] = u / tileM
      uv[i * 2 + 1] = v / tileM
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  })
}

// ── Geometry primitives ──────────────────────────────────────────────────────

/** Loft closed rings (all the same vertex count) into a mesh, with optional flat caps. */
export function ringLoftGeometry(rings: THREE.Vector3[][], capStart = true, capEnd = true): THREE.BufferGeometry {
  const n = rings[0]!.length
  const pos: number[] = []
  const idx: number[] = []
  for (const ring of rings) for (const v of ring) pos.push(v.x, v.y, v.z)
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + ((i + 1) % n), c = (j + 1) * n + ((i + 1) % n), d = (j + 1) * n + i
      idx.push(a, d, b, b, d, c)
    }
  }
  const cap = (ring: THREE.Vector3[], flip: boolean) => {
    const base = pos.length / 3
    const centre = new THREE.Vector3()
    for (const v of ring) centre.add(v)
    centre.divideScalar(ring.length)
    pos.push(centre.x, centre.y, centre.z)
    for (const v of ring) pos.push(v.x, v.y, v.z)
    for (let i = 0; i < n; i++) {
      const a = base + 1 + i, b = base + 1 + ((i + 1) % n)
      if (flip) idx.push(base, b, a); else idx.push(base, a, b)
    }
  }
  if (capStart) cap(rings[0]!, false)
  if (capEnd) cap(rings[rings.length - 1]!, true)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export function mirrorGeometryX(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone()
  g.scale(-1, 1, 1)
  const index = g.getIndex()
  if (index) {
    const arr = index.array as Uint16Array | Uint32Array
    for (let i = 0; i < arr.length; i += 3) { const t = arr[i + 1]!; arr[i + 1] = arr[i + 2]!; arr[i + 2] = t }
    index.needsUpdate = true
  }
  g.computeVertexNormals()
  return g
}

// ── Hull (lofted bodies) ─────────────────────────────────────────────────────

export interface HullStation {
  z: number
  /** Half-width. */
  w: number
  /** Extent above the station centre. */
  top: number
  /** Extent below the station centre. */
  bot: number
  y?: number
  x?: number
  /** Superellipse exponent of the upper half: 2 = ellipse, >2 boxier, <2 diamond-like. */
  n?: number
  /** Superellipse exponent of the lower half (defaults to n). */
  nb?: number
  /** z += rake·(y − centre): raked intake mouths. */
  rake?: number
  /** x += shear·(y − centre): caret / parallelogram sections. */
  shear?: number
}

const HULL_KEYS = ['z', 'w', 'top', 'bot', 'y', 'x', 'n', 'nb', 'rake', 'shear'] as const

function fillStation(s: HullStation): Required<HullStation> {
  return { y: 0, x: 0, n: 2, rake: 0, shear: 0, ...s, nb: s.nb ?? s.n ?? 2 }
}

/** Monotone (overshoot-clamped) Catmull-Rom resampling between stations. */
export function smoothStations(input: HullStation[], sub: number): Required<HullStation>[] {
  const st = input.map(fillStation)
  if (sub <= 1 || st.length < 3) return st
  const out: Required<HullStation>[] = []
  for (let j = 0; j < st.length - 1; j++) {
    const p0 = st[Math.max(0, j - 1)]!, p1 = st[j]!, p2 = st[j + 1]!, p3 = st[Math.min(st.length - 1, j + 2)]!
    for (let k = 0; k < sub; k++) {
      const t = k / sub
      const s = {} as Record<string, number>
      for (const key of HULL_KEYS) {
        const a = p0[key], b = p1[key], c = p2[key], d = p3[key]
        const v = 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)
        s[key] = Math.min(Math.max(b, c), Math.max(Math.min(b, c), v))
      }
      out.push(s as unknown as Required<HullStation>)
    }
  }
  out.push(st[st.length - 1]!)
  return out
}

function lerpStation(a: Required<HullStation>, b: Required<HullStation>, t: number): Required<HullStation> {
  const s = {} as Record<string, number>
  for (const key of HULL_KEYS) s[key] = a[key] + (b[key] - a[key]) * t
  return s as unknown as Required<HullStation>
}

export function hullRing(s: Required<HullStation>, radial: number): THREE.Vector3[] {
  const ring: THREE.Vector3[] = []
  for (let i = 0; i < radial; i++) {
    const a = (i / radial) * Math.PI * 2
    const c = Math.cos(a), si = Math.sin(a)
    const up = si >= 0
    const e = 2 / (up ? s.n : s.nb)
    const dy = (up ? s.top : s.bot) * Math.sign(si) * Math.pow(Math.abs(si), e)
    const dx = s.w * Math.sign(c) * Math.pow(Math.abs(c), e) + s.shear * dy
    ring.push(new THREE.Vector3(s.x + dx, s.y + dy, s.z + s.rake * dy))
  }
  return ring
}

export interface HullOptions {
  mat?: THREE.Material
  radial?: number
  /** Resampling steps between stations (1 = straight segments, crisp edges). */
  sub?: number
  capStart?: boolean
  capEnd?: boolean
  pos?: Vec3
}

// ── Lifting surfaces ─────────────────────────────────────────────────────────

export interface SurfaceStation {
  /** Spanwise position (local +X, outward). */
  s: number
  /** Leading-edge z. */
  le: number
  /** Chord. */
  c: number
  /** Maximum thickness (m). */
  t: number
  /** Vertical offset of the chord line (twist / camber line height). */
  h?: number
}

export interface SurfaceOptions {
  mat?: THREE.Material
  pos?: Vec3
  /** Dihedral (+ tip up) for wings; outward cant for vertical fins (radians). */
  angle?: number
  /** Build a mirrored port copy at −x (default true). */
  mirror?: boolean
  /** Span runs up (+Y) instead of outboard: vertical fins. */
  vertical?: boolean
  /** Chordwise resolution (points per surface). */
  chordPts?: number
  /** Lower-surface thickness factor (<1 for flat-bottomed sections). */
  lower?: number
  /** Hinged panels cut out of the surface (see ControlSurfaceSpec). */
  controls?: ControlSurfaceSpec[]
}

/**
 * What a hinged panel does; ControlSurfaces.ts maps each role to a deflection law.
 * `stabilator` is an all-moving tail that also rolls (tailerons); `elevator` is
 * a hinged pitch-only panel on a fixed tailplane.
 */
export type ControlRole = 'stabilator' | 'elevator' | 'aileron' | 'flaperon' | 'flap' | 'rudder' | 'lef' | 'levcon' | 'airbrake'

/**
 * A movable panel cut out of a lifting surface. The panel covers chord
 * fractions [from, to] between span stations s0..s1 and rotates about a
 * straight hinge line at chord fraction `hinge`. Trailing-edge devices use
 * to = 1, leading-edge devices from = 0, all-moving surfaces 0..1.
 */
export interface ControlSurfaceSpec {
  role: ControlRole
  /** Span range in station `s` units; defaults to the whole surface. */
  s0?: number
  s1?: number
  from: number
  to: number
  /** Hinge chord fraction (default: `from` for trailing-edge panels, `to` for leading-edge ones). */
  hinge?: number
  /**
   * Extra deflection (deg) with the speed brake out, on jets that brake with their
   * flight controls: + is trailing edge down, or outboard on a fin.
   */
  brakeDeg?: number
  /** Split along the chord line into upper and lower halves that open this far (deg) as a speed brake. */
  splitDeg?: number
}

/**
 * Stored on every hinged panel as `userData.controlSurface`. Deflection is
 * physical: positive moves the panel's free edge down (horizontal surfaces: TE
 * down, LE droop) or to starboard (fins: rudder TE right). `sign` converts
 * that to the panel's local rotation.x, which is about its hinge line.
 */
export interface ControlSurfaceTag {
  role: ControlRole
  /** +1 starboard, −1 port, 0 centreline. */
  side: -1 | 0 | 1
  sign: 1 | -1
  /** Physical deflection (deg) added with the speed brake out. */
  brakeDeg?: number
  /** The same with the gear down, where the ground limits it. */
  brakeGearDownDeg?: number
}

/** A speed-brake panel lying on the skin of one or more hulls, hinged along its front edge. */
export interface AirbrakeSpec {
  /** Hulls under the panel; it follows whichever stands proudest. */
  over: HullStation[][]
  /** Front (hinge) and rear edge. */
  z: [number, number]
  /** Half-width at the front and rear edge. */
  halfW: [number, number]
  /** Centre of the panel (default 0). */
  x?: number
  face: 'top' | 'bottom'
  openDeg: number
  gearDownDeg?: number
  /** The panel is half of a wedge that splits at the hull's centre height, not a door on its skin. */
  wedge?: boolean
  /** Where the actuator is rooted, as a share of the panel's length (default 0.3). */
  ramAt?: number
}

/** Height of a hull's top or bottom skin at (x, z), or null where the hull is not there. */
function skinHeight(st: Required<HullStation>[], x: number, z: number, up: boolean): number | null {
  const i = st.findIndex((s, k) => k < st.length - 1 && z >= s.z - 1e-6 && z <= st[k + 1]!.z + 1e-6)
  if (i < 0) return null
  const s = lerpStation(st[i]!, st[i + 1]!, (z - st[i]!.z) / Math.max(1e-6, st[i + 1]!.z - st[i]!.z))
  const f = Math.abs(x - s.x) / s.w, e = up ? s.n : s.nb
  return f >= 1 ? null : s.y + (up ? s.top : -s.bot) * Math.pow(1 - Math.pow(f, e), 1 / e)
}

/**
 * A thin panel between two matching point grids (rows run aft from the hinge).
 * `shell` is the outer face with the edges round it, `liner` the inner face.
 */
function slabGeometry(outer: THREE.Vector3[][], inner: THREE.Vector3[][]): { shell: THREE.BufferGeometry; liner: THREE.BufferGeometry } {
  const m = outer.length - 1, n = outer[0]!.length - 1
  const quads = (out: { pos: number[]; idx: number[] }, q: [number, number, number, number]) => out.idx.push(q[0], q[1], q[2], q[0], q[2], q[3])
  const grid = (g: THREE.Vector3[][], flip: boolean) => {
    const out = { pos: g.flat().flatMap(v => v.toArray()), idx: [] as number[] }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, c = b + n + 1, d = c - 1
      quads(out, flip ? [a, d, c, b] : [a, b, c, d])
    }
    return out
  }
  const face = grid(outer, false), back = grid(inner, true)
  const rim: [number, number][] = [
    ...Array.from({ length: n + 1 }, (_, i): [number, number] => [0, i]), ...Array.from({ length: m + 1 }, (_, j): [number, number] => [j, n]),
    ...Array.from({ length: n + 1 }, (_, i): [number, number] => [m, n - i]), ...Array.from({ length: m + 1 }, (_, j): [number, number] => [m - j, 0]),
  ]
  for (let k = 0; k < rim.length - 1; k++) {
    const [j0, i0] = rim[k]!, [j1, i1] = rim[k + 1]!
    if (j0 === j1 && i0 === i1) continue // corner
    const base = face.pos.length / 3
    for (const v of [outer[j1]![i1]!, outer[j0]![i0]!, inner[j0]![i0]!, inner[j1]![i1]!]) face.pos.push(v.x, v.y, v.z)
    quads(face, [base, base + 1, base + 2, base + 3])
  }
  // Rows run aft and columns outboard, so the grid faces down until turned to face away from the inner one.
  const [a, b, d] = [outer[0]![0]!, outer[0]![1]!, outer[1]![0]!]
  const away = b.clone().sub(a).cross(d.clone().sub(a)).dot(a.clone().sub(inner[0]![0]!)) > 0
  const build = ({ pos, idx }: { pos: number[]; idx: number[] }) => {
    if (!away) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!]
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    return g
  }
  return { shell: build(face), liner: build(back) }
}

function nacaHalf(x: number): number {
  return 5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
}

function airfoilRing(st: SurfaceStation, K: number, lower: number): THREE.Vector3[] {
  const ring: THREE.Vector3[] = []
  const h = st.h ?? 0
  // Upper surface trailing edge → leading edge, then lower surface back to TE.
  for (let k = K; k >= 0; k--) {
    const x = (1 - Math.cos((k / K) * Math.PI)) / 2
    ring.push(new THREE.Vector3(st.s, h + st.t * nacaHalf(x), st.le + x * st.c))
  }
  for (let k = 1; k < K; k++) {
    const x = (1 - Math.cos((k / K) * Math.PI)) / 2
    ring.push(new THREE.Vector3(st.s, h - st.t * nacaHalf(x) * lower, st.le + x * st.c))
  }
  return ring
}

/**
 * Closed airfoil ring over chord fractions [a, b] only. A cut end (a > 0 or
 * b < 1) gets both upper and lower points so the cut face is a clean wall.
 */
function airfoilRingRange(st: SurfaceStation, K: number, lower: number, a: number, b: number): THREE.Vector3[] {
  const ring: THREE.Vector3[] = []
  const h = st.h ?? 0
  const xAt = (k: number) => a + (b - a) * (1 - Math.cos((k / K) * Math.PI)) / 2
  for (let k = K; k >= 0; k--) {
    const x = xAt(k)
    ring.push(new THREE.Vector3(st.s, h + st.t * nacaHalf(x), st.le + x * st.c))
  }
  const kEnd = b < 0.999 ? K : K - 1
  for (let k = a > 0.001 ? 0 : 1; k <= kEnd; k++) {
    const x = xAt(k)
    ring.push(new THREE.Vector3(st.s, h - st.t * nacaHalf(x) * lower, st.le + x * st.c))
  }
  return ring
}

/** Station linearly interpolated at span position s (stations monotonic in s). */
function surfaceStationAt(st: SurfaceStation[], s: number): SurfaceStation {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!, b = st[i + 1]!
    const lo = Math.min(a.s, b.s), hi = Math.max(a.s, b.s)
    if (s >= lo - 1e-6 && s <= hi + 1e-6) {
      const t = hi - lo < 1e-9 ? 0 : (s - a.s) / (b.s - a.s)
      const l = (p: number, q: number) => p + (q - p) * t
      return { s, le: l(a.le, b.le), c: l(a.c, b.c), t: l(a.t, b.t), h: l(a.h ?? 0, b.h ?? 0) }
    }
  }
  const end = Math.abs(s - st[0]!.s) < Math.abs(s - st[st.length - 1]!.s) ? st[0]! : st[st.length - 1]!
  return { ...end, s }
}

/** Stations covering span u..v (in station order), with interpolated ends. */
function surfaceStationsBetween(st: SurfaceStation[], u: number, v: number): SurfaceStation[] {
  const dir = Math.sign(st[st.length - 1]!.s - st[0]!.s) || 1
  const inner = st.filter(p => (p.s - u) * dir > 1e-6 && (v - p.s) * dir > 1e-6)
  return [surfaceStationAt(st, u), ...inner, surfaceStationAt(st, v)]
}

// ── Builder ──────────────────────────────────────────────────────────────────

export interface GearSpec {
  /** y of the tyre contact patch (ground plane with gear down). */
  groundY: number
  nose: {
    z: number; topY: number; r: number; w: number; twin?: boolean; /** wheel z offset from strut (trailing link) */ trail?: number
    /** Which way the leg swings to stow. Default forward. */
    fold?: 'forward' | 'aft'
    /** Height of the bay doors, where the belly curves too much to measure under the middle of the bay. */
    bayY?: number
  }
  main: {
    z: number; x: number; topY: number; attachX: number; r: number; w: number; trail?: number
    /** Two wheels: one behind the other, or side by side on one axle. */
    twin?: 'tandem' | 'abreast'
    /** Which way the legs swing to stow. Default forward. */
    fold?: 'forward' | 'aft' | 'inward'
    /** Vertical travel of a longitudinal fold pivot, in model metres. */
    stowLift?: number
    /** Turn a single wheel flat to fit a shallow pod. */
    flatStow?: boolean
  }
}

/** Fully stowed leg rotation. */
const GEAR_FOLD_RAD = Math.PI / 2
/** Fully open door rotation. */
const GEAR_DOOR_OPEN_RAD = Math.PI * 0.47

/**
 * Motion carried on a gear pivot. Leg: rotate `angle` about `axis` and rise
 * `lift` as it stows. Door: rotate `angle` about `axis` to open.
 */
export type GearRig =
  | {
    kind: 'leg'; axis: 'x' | 'z'; angle: number; lift: number; baseY: number
    /** Splay taken out about z before the fold (Euler XYZ applies z first). */
    twistZ?: number
  }
  | { kind: 'axle'; angle: number }
  | { kind: 'door'; axis: 'x' | 'z'; angle: number }

/** What the exterior was built from; the detailed paint draws its panel lines on these. */
export type AirframeShape =
  | { kind: 'hull'; name: string; stations: HullStation[]; /** Centreline body, which carries the frames. */ main: boolean; /** z of the joints between named pieces. */ joints: number[] }
  | { kind: 'surface'; name: string; stations: SurfaceStation[]; pos: Vec3; angle: number; vertical: boolean; controls: ControlSurfaceSpec[] }

/** An engine nozzle as the Blender bake needs it. */
export interface NozzleShape { name: string; flat: boolean; rIn: number; rOut: number; len: number; w?: number; hIn?: number; hOut?: number }

export class AirframeBuilder {
  readonly shapes: AirframeShape[] = []
  readonly nozzles: NozzleShape[] = []

  constructor(readonly root: THREE.Group, readonly m: AirframeMaterials) {}

  add(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, pos?: Vec3, rot?: Vec3, parent: THREE.Object3D = this.root): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat)
    mesh.name = name
    if (pos) mesh.position.set(...pos)
    if (rot) mesh.rotation.set(...rot)
    mesh.castShadow = true
    // No self-shadowing: the game's sun frustum spans kilometres, so it would
    // only add acne on these double-sided skins.
    mesh.receiveShadow = false
    parent.add(mesh)
    return mesh
  }

  hull(name: string, stations: HullStation[], o: HullOptions = {}): THREE.Mesh {
    const radial = o.radial ?? 28
    const st = smoothStations(stations, o.sub ?? 4)
    if (!o.pos) this.shapes.push({ kind: 'hull', name, stations, main: /^(Fuselage|CentreBody)$/.test(name), joints: [] })
    const geo = ringLoftGeometry(st.map(s => hullRing(s, radial)), o.capStart ?? true, o.capEnd ?? true)
    return this.add(name, geo, o.mat ?? this.m.skin, o.pos)
  }

  /** One smooth loft cut into consecutive named pieces at the given z values (e.g. radome | fuselage). */
  hullParts(stations: HullStation[], parts: { name: string; toZ: number; mat?: THREE.Material }[], o: HullOptions = {}): THREE.Mesh[] {
    const radial = o.radial ?? 28
    const st = smoothStations(stations, o.sub ?? 4)
    const meshes: THREE.Mesh[] = []
    this.shapes.push({ kind: 'hull', name: parts[parts.length - 1]!.name, stations, main: true, joints: parts.slice(0, -1).map(p => p.toZ) })
    let i = 0
    let carry: Required<HullStation> | null = null
    for (const part of parts) {
      const seg: Required<HullStation>[] = carry ? [carry] : []
      while (i < st.length && st[i]!.z <= part.toZ + 1e-6) seg.push(st[i++]!)
      if (i < st.length && seg.length > 0) {
        const a = seg[seg.length - 1]!, b = st[i]!
        if (part.toZ > a.z + 1e-6) {
          const cut = lerpStation(a, b, (part.toZ - a.z) / (b.z - a.z))
          seg.push(cut)
          carry = cut
        } else carry = a
      }
      if (seg.length >= 2) {
        const first = meshes.length === 0
        const last = i >= st.length
        const geo = ringLoftGeometry(seg.map(s => hullRing(s, radial)), first && (o.capStart ?? true), last && (o.capEnd ?? true))
        meshes.push(this.add(part.name, geo, part.mat ?? o.mat ?? this.m.skin, o.pos))
      }
    }
    return meshes
  }

  /** Lifting surface, built starboard and mirrored to port. Names: `Right${name}` / `Left${name}`. */
  surface(name: string, stations: SurfaceStation[], o: SurfaceOptions = {}): THREE.Object3D[] {
    this.shapes.push({ kind: 'surface', name, stations, pos: o.pos ?? [0, 0, 0], angle: o.angle ?? 0, vertical: o.vertical ?? false, controls: o.controls ?? [] })
    if (o.controls?.length) return this.controlledSurface(name, stations, o, o.controls)
    const K = o.chordPts ?? 14
    const lower = o.lower ?? 1
    const geo = ringLoftGeometry(stations.map(s => airfoilRing(s, K, lower)), true, true)
    if (o.vertical) geo.rotateZ(Math.PI / 2) // span +X → +Y; thickness → −X
    const pos = o.pos ?? [0, 0, 0]
    const angle = o.angle ?? 0
    const mat = o.mat ?? this.m.skin
    if (o.mirror === false) {
      return [this.add(name, geo, mat, pos, [0, 0, o.vertical ? -angle : angle])]
    }
    // Vertical fins cant outboard with −rotZ on the starboard side; wings use +rotZ for dihedral.
    const rz = o.vertical ? -angle : angle
    return [
      this.add(`Right${name}`, geo, mat, pos, [0, 0, rz]),
      this.add(`Left${name}`, mirrorGeometryX(geo), mat, [-pos[0], pos[1], pos[2]], [0, 0, -rz]),
    ]
  }

  /**
   * Lifting surface with hinged control panels. The fixed part is lofted in
   * span pieces with the panels' chord cut away; each panel is its own mesh
   * under a hinge group whose +X runs along the hinge line, so deflecting it
   * is just `panel.rotation.x` (scaled by its tag's sign).
   */
  private controlledSurface(name: string, stations: SurfaceStation[], o: SurfaceOptions, controls: ControlSurfaceSpec[]): THREE.Object3D[] {
    const K = o.chordPts ?? 14
    const lower = o.lower ?? 1
    const first = stations[0]!.s, last = stations[stations.length - 1]!.s
    const dir = Math.sign(last - first) || 1
    const ord = (s: number) => s * dir
    const specs = controls.map(c => ({
      ...c,
      s0: c.s0 ?? first,
      s1: c.s1 ?? last,
      hinge: c.hinge ?? (c.to >= 0.999 && c.from > 0.001 ? c.from : c.to),
    }))
    // Raw surface frame → part frame (fins are built span-along-X, then stood up).
    const frame = new THREE.Matrix4()
    if (o.vertical) frame.makeRotationZ(Math.PI / 2)
    const loft = (u: number, v: number, a: number, b: number) => {
      const g = ringLoftGeometry(surfaceStationsBetween(stations, u, v).map(s => airfoilRingRange(s, K, lower, a, b)), true, true)
      g.applyMatrix4(frame)
      return g
    }

    // Fixed part: one loft per span piece between panel boundaries.
    const cuts = [...new Set([first, last, ...specs.flatMap(c => [c.s0, c.s1])])].sort((p, q) => ord(p) - ord(q))
    const fixedPieces: THREE.BufferGeometry[] = []
    for (let i = 0; i < cuts.length - 1; i++) {
      const u = cuts[i]!, v = cuts[i + 1]!
      if (ord(v) - ord(u) < 1e-4) continue
      let a = 0, b = 1
      for (const c of specs) {
        if (ord(c.s0) > ord(u) + 1e-6 || ord(c.s1) < ord(v) - 1e-6) continue
        if (c.from <= 0.001) a = Math.max(a, c.to)
        if (c.to >= 0.999) b = Math.min(b, c.from)
      }
      if (b - a > 0.01) fixedPieces.push(loft(u, v, a, b))
    }
    const fixedGeo = fixedPieces.length > 0 ? mergeGeometries(fixedPieces) : null

    const pos = o.pos ?? [0, 0, 0]
    const angle = o.angle ?? 0
    const mat = o.mat ?? this.m.skin
    const rz = o.vertical ? -angle : angle
    const sides: { label: string; side: -1 | 0 | 1 }[] = o.mirror === false
      ? [{ label: '', side: 0 }]
      : [{ label: 'Right', side: 1 }, { label: 'Left', side: -1 }]

    const out: THREE.Object3D[] = []
    for (const { label, side } of sides) {
      const mirror = side < 0
      const basePos: Vec3 = mirror ? [-pos[0], pos[1], pos[2]] : pos
      const baseRot: Vec3 = [0, 0, mirror ? -rz : rz]
      let base: THREE.Object3D
      if (fixedGeo) {
        base = this.add(`${label}${name}`, mirror ? mirrorGeometryX(fixedGeo) : fixedGeo, mat, basePos, baseRot)
      } else {
        base = new THREE.Group()
        base.name = `${label}${name}`
        base.position.set(...basePos)
        base.rotation.set(...baseRot)
        this.root.add(base)
      }
      out.push(base)

      for (const c of specs) {
        const hingePt = (s: number) => {
          const st = surfaceStationAt(stations, s)
          return new THREE.Vector3(st.s, st.h ?? 0, st.le + c.hinge * st.c).applyMatrix4(frame)
        }
        const p0 = hingePt(c.s0), p1 = hingePt(c.s1)
        if (mirror) { p0.x = -p0.x; p1.x = -p1.x }
        const own = (g: THREE.BufferGeometry) => mirror ? mirrorGeometryX(g) : g
        const nth = specs.filter(o => o.role === c.role).indexOf(c)
        const roleName = c.role.charAt(0).toUpperCase() + c.role.slice(1) + (nth > 0 ? nth + 1 : '')
        const panel = `${label}${name}${roleName}`
        const { pivot, seat } = this.hinged(panel, base, p0, p1)
        // Taken along the chord: on a swept all-moving tail the middle of the panel
        // can lie ahead of the hinge line even though most chord is behind it.
        const sign = this.hingeSign(pivot, new THREE.Vector3(0, 0, (c.from + c.to) / 2 > c.hinge ? 1 : -1).applyQuaternion(seat.quaternion), o.vertical ?? false)
        const tag: ControlSurfaceTag = { role: c.role, side, sign }
        if (c.brakeDeg) tag.brakeDeg = c.brakeDeg * (o.vertical ? side : 1)
        pivot.userData.controlSurface = tag
        if (!c.splitDeg) {
          const skin = this.add(panel, own(loft(c.s0, c.s1, c.from, c.to)), mat, undefined, undefined, pivot)
          skin.quaternion.copy(seat.quaternion)
          skin.position.copy(seat.position)
          continue
        }

        // Two halves, each hinged on its own front corner inside the moving panel.
        seat.name = `${panel}Halves`
        pivot.add(seat)
        for (const up of [1, -1]) {
          const half = `${panel}${up > 0 ? 'Upper' : 'Lower'}`
          const span = surfaceStationsBetween(stations, c.s0, c.s1)
          const rows = (y: (st: SurfaceStation, x: number) => number) => Array.from({ length: 7 }, (_, k) => {
            const x = c.from + (c.to - c.from) * k / 6
            return span.map(st => new THREE.Vector3(st.s, (st.h ?? 0) + y(st, x), st.le + x * st.c).applyMatrix4(frame))
          })
          const outer = rows((st, x) => up * st.t * nacaHalf(x) * (up > 0 ? 1 : lower))
          const { shell, liner } = slabGeometry(outer, rows(() => 0))
          const h0 = outer[0]![0]!.clone(), h1 = outer[0]![span.length - 1]!.clone()
          if (mirror) { h0.x = -h0.x; h1.x = -h1.x }
          const own2 = this.hinged(half, seat, h0, h1)
          this.add(half, own(shell), mat, own2.seat.position.toArray(), undefined, own2.pivot).quaternion.copy(own2.seat.quaternion)
          this.add(`${half}Liner`, own(liner), this.m.brake, own2.seat.position.toArray(), undefined, own2.pivot).quaternion.copy(own2.seat.quaternion)
          own2.pivot.userData.controlSurface = {
            role: 'airbrake', side, brakeDeg: -up * c.splitDeg,
            sign: this.hingeSign(own2.pivot, new THREE.Vector3(0, 0, 1).applyQuaternion(own2.seat.quaternion), false),
          } satisfies ControlSurfaceTag
        }
      }
    }
    return out
  }

  /**
   * Hinge frame (on the hinge line, +X along it) → pivot (rotation.x = deflection).
   * `seat` holds the transform that undoes the hinge frame, so a panel's geometry
   * stays in the parent's frame and its neutral bounds match the fixed part.
   */
  private hinged(name: string, parent: THREE.Object3D, p0: THREE.Vector3, p1: THREE.Vector3): { pivot: THREE.Group; seat: THREE.Group } {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), p1.clone().sub(p0).normalize())
    const hinge = new THREE.Group()
    hinge.name = `${name}Hinge`
    hinge.position.copy(p0)
    hinge.quaternion.copy(q)
    parent.add(hinge)
    const pivot = new THREE.Group()
    pivot.name = `${name}Pivot`
    hinge.add(pivot)
    const seat = new THREE.Group()
    seat.quaternion.copy(q).invert()
    seat.position.copy(p0).negate().applyQuaternion(seat.quaternion)
    return { pivot, seat }
  }

  /** Which way +rotation.x moves a free edge lying toward `free` (pivot frame), seen from the airframe. */
  private hingeSign(pivot: THREE.Object3D, free: THREE.Vector3, vertical: boolean): 1 | -1 {
    this.root.updateWorldMatrix(true, true)
    const rel = new THREE.Matrix4().copy(this.root.matrixWorld).invert().multiply(pivot.matrixWorld)
    const motion = new THREE.Vector3(0, -free.z, free.y).applyMatrix3(new THREE.Matrix3().setFromMatrix4(rel))
    return vertical ? (motion.x > 0 ? 1 : -1) : (motion.y < 0 ? 1 : -1)
  }

  /** Speed-brake panel with its bay and actuator. ControlSurfaces opens it. */
  airbrake(name: string, o: AirbrakeSpec): void {
    const up = o.face === 'top', out = up ? 1 : -1, cx = o.x ?? 0
    const hulls = o.over.map(s => smoothStations(s, 4))
    const [z0, z1] = o.z, len = z1 - z0
    // A row on every station of the hulls keeps the panel off their facets.
    const zs = [...new Set([...Array.from({ length: 5 }, (_, i) => z0 + len * i / 4), ...hulls.flat().map(s => s.z).filter(z => z > z0 + 0.02 && z < z1 - 0.02)])].sort((a, b) => a - b)
    const COLS = 8
    // Where two hulls meet in a crease the panel spans it, as a stiff plate would.
    const bridged = (row: THREE.Vector3[]) => row.map((v, i) => {
      let y = v.y * out
      for (let a = 0; a < i; a++) for (let b = i + 1; b < row.length; b++) y = Math.max(y, out * (row[a]!.y + (row[b]!.y - row[a]!.y) * (i - a) / (b - a)))
      return new THREE.Vector3(v.x, y * out, v.z)
    })
    const grid = (lift: number, trim: number) => zs.map(z => bridged(Array.from({ length: COLS + 1 }, (_, i) => {
      const w = o.halfW[0] + (o.halfW[1] - o.halfW[0]) * (z - z0) / len - trim
      const x = cx + w * (2 * i / COLS - 1)
      const ys = hulls.map(h => skinHeight(h, x, z, up)).filter(y => y !== null)
      if (!ys.length) throw new Error(`${name}: no hull under x ${x.toFixed(2)}, z ${z.toFixed(2)}`)
      return new THREE.Vector3(x, (up ? Math.max(...ys) : Math.min(...ys)) + out * lift, z)
    })))
    const outer = grid(o.wedge ? 0 : 0.03, 0)
    let inner: THREE.Vector3[][]
    if (o.wedge) {
      const mid = hulls[0]![0]!.y
      inner = outer.map(row => row.map(v => new THREE.Vector3(v.x, mid + out * 0.004, v.z)))
    } else {
      inner = grid(0.008, 0)
      // Only its face is ever seen.
      const floor = slabGeometry(grid(0, 0.03), grid(0.004, 0.03))
      this.add(`${name}Bay`, floor.liner, this.m.bay)
    }
    const { shell, liner } = slabGeometry(outer, inner)
    // On the outer skin at the centreline: every other point of the front edge then swings aft, clear of the body.
    const hinge = outer[0]![COLS / 2]!
    const pivot = new THREE.Group()
    pivot.name = `${name}Pivot`
    pivot.position.copy(hinge)
    this.root.add(pivot)
    const seat: Vec3 = [-hinge.x, -hinge.y, -hinge.z]
    this.add(name, shell, this.m.skin, seat, undefined, pivot)
    this.add(`${name}Liner`, liner, this.m.brake, seat, undefined, pivot)
    // The actuator is fixed to the panel and laid out as it stands when open; shut, it lies inside the body.
    const open = new THREE.Vector3(0, o.wedge ? inner[0]![0]!.y - hinge.y : 0, len * (o.ramAt ?? 0.3)).applyAxisAngle(new THREE.Vector3(1, 0, 0), out * o.openDeg * Math.PI / 180)
    const top = new THREE.Vector3(0, inner[Math.floor(zs.length * 0.55)]![COLS / 2]!.y - hinge.y, zs[Math.floor(zs.length * 0.55)]! - z0)
    this.rod(`${name}Ram`, open.toArray(), top.toArray(), 0.035, this.m.metal, pivot, 0.022)
    const tag: ControlSurfaceTag = { role: 'airbrake', side: cx > 0 ? 1 : cx < 0 ? -1 : 0, sign: 1, brakeDeg: -out * o.openDeg }
    if (o.gearDownDeg) tag.brakeGearDownDeg = -out * o.gearDownDeg
    pivot.userData.controlSurface = tag
  }

  /**
   * Round engine nozzle. Mesh origin sits on the exit plane so the thruster
   * anchor and the visual nozzle coincide. `name` should contain "Nozzle";
   * the interior disc is named `${name}Interior` (excluded from exhaust counts).
   */
  nozzle(name: string, exit: Vec3, o: { rIn: number; rOut: number; len: number; petals?: number; tilt?: number }): Vec3 {
    const seg = o.petals ?? 18
    this.nozzles.push({ name, flat: false, rIn: o.rIn, rOut: o.rOut, len: o.len })
    const pts = [
      new THREE.Vector2(o.rIn, -o.len),
      new THREE.Vector2((o.rIn + o.rOut) / 2 + 0.02, -o.len * 0.45),
      new THREE.Vector2(o.rOut, 0),
      new THREE.Vector2(o.rOut - 0.035, 0),
      new THREE.Vector2(o.rOut * 0.86, -o.len * 0.55),
    ]
    const geo = new THREE.LatheGeometry(pts, seg)
    geo.rotateX(Math.PI / 2) // lathe axis +Y → +Z (aft)
    const mesh = this.add(name, geo, this.m.nozzle, exit)
    if (o.tilt) mesh.rotation.x = o.tilt
    const inner = new THREE.CircleGeometry(o.rOut * 0.86, 24)
    this.add(`${name}Interior`, inner, this.m.nozzleInner, [0, 0, -o.len * 0.55], [0, 0, 0], mesh)
    return exit
  }

  /**
   * Fixed ball joint behind a round vectoring nozzle, centred on its hinge, so no
   * hole opens between the engine and the nozzle when it swings. Only the band the
   * nozzle can uncover is built; the duct behind it stays clear.
   */
  nozzleCollar(name: string, exit: Vec3, hingeM: number, radius: number): void {
    const band = 55 * Math.PI / 180, aft = 5 * Math.PI / 180
    const geo = new THREE.SphereGeometry(radius, 24, 4, 0, Math.PI * 2, Math.PI / 2 - aft, band + aft)
    geo.rotateX(Math.PI / 2) // pole axis +Y → +Z (aft)
    // The baked nozzle material multiplies in vertex colours.
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(0.55), 3))
    this.add(name, geo, this.m.nozzle, [exit[0], exit[1], exit[2] - hingeM])
  }

  /** Rectangular 2-D nozzle (F-22). Origin on the exit plane. */
  nozzle2D(name: string, exit: Vec3, o: { w: number; hIn: number; hOut: number; len: number; wIn?: number }): Vec3 {
    this.nozzles.push({ name, flat: true, rIn: o.hIn, rOut: o.hOut, len: o.len, w: o.w, hIn: o.hIn, hOut: o.hOut })
    const st: HullStation[] = [
      { z: -o.len, w: o.wIn ?? o.w, top: o.hIn, bot: o.hIn, n: 6 },
      { z: 0, w: o.w, top: o.hOut, bot: o.hOut, n: 8 },
    ]
    const geo = ringLoftGeometry(smoothStations(st, 1).map(s => hullRing(s, 24)), false, false)
    const mesh = this.add(name, geo, this.m.nozzle, exit)
    const inner = new THREE.PlaneGeometry(o.w * 1.8, o.hOut * 1.8)
    this.add(`${name}Interior`, inner, this.m.nozzleInner, [0, 0, -o.len * 0.6], [0, 0, 0], mesh)
    return exit
  }

  /**
   * Intake duct: an open-mouthed outer shell in skin colour plus a dark inner
   * liner and a dark compressor face, so the mouth reads as a deep opening.
   */
  intake(name: string, stations: HullStation[], o: { mirror?: boolean; radial?: number; mat?: THREE.Material } = {}): void {
    const radial = o.radial ?? 24
    const st = smoothStations(stations, 2)
    this.shapes.push({ kind: 'hull', name: `${name}Intake`, stations, main: false, joints: [] })
    const outer = ringLoftGeometry(st.map(s => hullRing(s, radial)), false, true)
    const innerSt = st.slice(0, Math.max(2, Math.ceil(st.length / 2))).map(s => ({ ...s, w: s.w * 0.86, top: s.top * 0.82, bot: s.bot * 0.82 }))
    const inner = ringLoftGeometry(innerSt.map(s => hullRing(s, radial)), false, true)
    const put = (side: 1 | -1) => {
      const label = o.mirror === false ? name : `${side > 0 ? 'Right' : 'Left'}${name}`
      const g1 = side > 0 ? outer : mirrorGeometryX(outer)
      const g2 = side > 0 ? inner : mirrorGeometryX(inner)
      this.add(`${label}Intake`, g1, o.mat ?? this.m.skin)
      this.add(`${label}IntakeDuct`, g2, this.m.intake)
    }
    put(1)
    if (o.mirror !== false) put(-1)
  }

  /**
   * Canopy glass plus frame bows at the given z stations, grouped as "Canopy"
   * with its origin on the rear hinge so it can be swung open in one piece.
   */
  canopy(stations: HullStation[], bows: number[] = [], o: { radial?: number } = {}): THREE.Group {
    const radial = o.radial ?? 32
    const st = smoothStations(stations, 5)
    const last = st[st.length - 1]!
    const hinge = new THREE.Vector3(0, last.y, last.z)
    const grp = new THREE.Group()
    grp.name = 'Canopy'
    grp.position.copy(hinge)
    this.root.add(grp)
    const glassGeo = ringLoftGeometry(st.map(s => hullRing(s, radial)), true, true)
    glassGeo.translate(-hinge.x, -hinge.y, -hinge.z)
    const glass = this.add('CanopyGlass', glassGeo, this.m.glass, undefined, undefined, grp)
    glass.renderOrder = 4
    glass.castShadow = false
    for (let b = 0; b < bows.length; b++) {
      const z = bows[b]!
      let k = 0
      while (k < st.length - 2 && st[k + 1]!.z < z) k++
      const a = st[k]!, c = st[k + 1]!
      const s = lerpStation(a, c, Math.min(1, Math.max(0, (z - a.z) / Math.max(1e-6, c.z - a.z))))
      const grow = (v: number) => v + 0.025
      const frame = [
        { ...s, z: z - 0.045, w: grow(s.w), top: grow(s.top) },
        { ...s, z: z + 0.045, w: grow(s.w), top: grow(s.top) },
      ]
      // An arch, not a hoop: the lower half would cross the open cockpit.
      const arch = (f: Required<HullStation>) => hullRing(f, radial).slice(0, radial / 2 + 1)
      const geo = ringLoftGeometry(frame.map(arch), false, false)
      // ringLoft closes each ring; drop the strip that joins the arch's two feet.
      const strips = Array.from(geo.index!.array)
      geo.setIndex(strips.slice(0, strips.length - 6))
      geo.computeVertexNormals()
      geo.translate(-hinge.x, -hinge.y, -hinge.z)
      this.add(`CanopyBow${b}`, geo, this.m.frame, undefined, undefined, grp)
    }
    return grp
  }

  box(name: string, size: Vec3, pos: Vec3, mat: THREE.Material = this.m.skin, rot: Vec3 = [0, 0, 0], parent?: THREE.Object3D): THREE.Mesh {
    return this.add(name, new THREE.BoxGeometry(...size), mat, pos, rot, parent)
  }

  /** Cylinder along an arbitrary axis between two points. */
  rod(name: string, a: Vec3, b: Vec3, r: number, mat: THREE.Material = this.m.gear, parent?: THREE.Object3D, rEnd?: number): THREE.Mesh {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b)
    const len = va.distanceTo(vb)
    const geo = new THREE.CylinderGeometry(rEnd ?? r, r, len, 10)
    const mesh = this.add(name, geo, mat, undefined, undefined, parent)
    mesh.position.copy(va).add(vb).multiplyScalar(0.5)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize())
    return mesh
  }

  sphere(name: string, r: number, pos: Vec3, mat: THREE.Material, scale: Vec3 = [1, 1, 1], parent?: THREE.Object3D): THREE.Mesh {
    const mesh = this.add(name, new THREE.SphereGeometry(r, 16, 12), mat, pos, undefined, parent)
    mesh.scale.set(...scale)
    return mesh
  }

  /** Nose / air-data probe pointing forward (−Z). */
  probe(name: string, base: Vec3, len: number, r = 0.022): void {
    this.rod(name, base, [base[0], base[1], base[2] - len], r, this.m.metal, undefined, r * 0.45)
  }

  navLights(port: Vec3, tail: Vec3): void {
    this.sphere('LeftNavLight', 0.06, [-Math.abs(port[0]), port[1], port[2]], this.m.lightRed)
    this.sphere('RightNavLight', 0.06, [Math.abs(port[0]), port[1], port[2]], this.m.lightGreen)
    this.sphere('TailNavLight', 0.05, tail, this.m.lightWhite)
  }

  /** Missile launch rail along z under/at a wingtip. */
  rail(name: string, pos: Vec3, len: number, mirror = true): void {
    const geo = new THREE.BoxGeometry(0.1, 0.12, len)
    this.add(mirror ? `Right${name}` : name, geo, this.m.accent, pos)
    if (mirror) this.add(`Left${name}`, geo, this.m.accent, [-pos[0], pos[1], pos[2]])
  }

  /**
   * Tricycle gear in a group named "LandingGear" (moved into the roster gear-group).
   *
   * Each leg is built on a pivot at its hinge and folds into a bay; each bay
   * is a dark well cut into the belly line, closed by hinged doors. The pivots
   * and hinges carry their motion in `userData.gearRig`, and `poseGear`
   * (PlaceholderMeshes) drives them from the aircraft's gear position: doors
   * open first, legs swing down, and the reverse on the way up.
   */
  gear(spec: GearSpec): THREE.Group {
    const grp = new THREE.Group()
    grp.name = 'LandingGear'
    const m = this.m
    const skinY = this.belowSkinProbe()
    this.root.add(grp)

    // ── Nose leg ─────────────────────────────────────────────────────────────
    const n = spec.nose
    const nWheelY = spec.groundY + n.r
    const nWheelZ = n.z + (n.trail ?? 0.08)
    const noseFold = spec.nose.fold ?? 'forward'
    const nHinge: Vec3 = [0, n.topY, n.z]
    const nose = this.legPivot('NoseGearLeg', nHinge, grp, {
      axis: 'x', angle: (noseFold === 'forward' ? 1 : -1) * GEAR_FOLD_RAD, lift: n.r * 1.15,
    })
    const nrel = (p: Vec3): Vec3 => [p[0] - nHinge[0], p[1] - nHinge[1], p[2] - nHinge[2]]
    const wheel = (name: string, pos: Vec3, r: number, w: number, parent: THREE.Object3D) => {
      const tyre = new THREE.CylinderGeometry(r, r, w, 22)
      tyre.rotateZ(Math.PI / 2)
      this.add(name, tyre, m.tire, pos, undefined, parent)
      const hub = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 16)
      hub.rotateZ(Math.PI / 2)
      this.add(`${name}Hub`, hub, m.gear, pos, undefined, parent)
    }
    this.rod('NoseGearStrut', nrel([0, n.topY, n.z]), nrel([0, nWheelY + n.r * 0.35, n.z]), 0.06, m.gear, nose)
    // The lower assembly swivels about the strut inside the folding leg.
    const swivel = new THREE.Group()
    swivel.name = 'NoseSteering'
    nose.add(swivel)
    this.rod('NoseGearOleo', nrel([0, nWheelY + n.r * 0.6, n.z]), nrel([0, nWheelY, nWheelZ]), 0.04, m.metal, swivel)
    if (n.twin) {
      wheel('NoseWheelL', nrel([-n.w * 0.75, nWheelY, nWheelZ]), n.r, n.w, swivel)
      wheel('NoseWheelR', nrel([n.w * 0.75, nWheelY, nWheelZ]), n.r, n.w, swivel)
      this.rod('NoseGearAxle', nrel([-n.w * 1.2, nWheelY, nWheelZ]), nrel([n.w * 1.2, nWheelY, nWheelZ]), 0.025, m.metal, swivel)
    } else {
      wheel('NoseWheel', nrel([0, nWheelY, nWheelZ]), n.r, n.w, swivel)
      this.rod('NoseGearFork', nrel([-n.w * 0.7, nWheelY, nWheelZ]), nrel([-n.w * 0.7, nWheelY + n.r * 1.1, n.z]), 0.022, m.gear, swivel)
      this.rod('NoseGearFork2', nrel([n.w * 0.7, nWheelY, nWheelZ]), nrel([n.w * 0.7, nWheelY + n.r * 1.1, n.z]), 0.022, m.gear, swivel)
    }
    this.add('NoseGearLight', new THREE.SphereGeometry(0.045, 10, 8), m.lightWhite, nrel([0, nWheelY + n.r * 1.3, n.z - 0.12]), undefined, nose)

    // Nose bay: along the fold, as long as the folded leg, as wide as the wheels.
    const nLen = Math.abs(n.topY - nWheelY) + n.r * 1.3
    const nHalfW = (n.twin ? n.w * 1.6 : n.w * 0.6) + 0.12
    const nz0 = noseFold === 'forward' ? n.z - nLen : n.z - 0.25
    const nz1 = noseFold === 'forward' ? n.z + 0.25 : n.z + nLen
    this.bay('NoseGear', grp, n.bayY ?? skinY(0, (nz0 + nz1) / 2, n.topY), spec.groundY, { x0: -nHalfW, x1: nHalfW, z0: nz0, z1: nz1 }, 'z')

    // ── Main legs ────────────────────────────────────────────────────────────
    const g = spec.main
    const mWheelY = spec.groundY + g.r
    const mainFold = g.fold ?? 'forward'
    for (const side of [1, -1] as const) {
      const label = side > 0 ? 'Right' : 'Left'
      const wx = side * g.x
      const wz = g.z + (g.trail ?? 0)
      const hinge: Vec3 = [side * g.attachX, g.topY, g.z]
      const rel = (p: Vec3): Vec3 => [p[0] - hinge[0], p[1] - hinge[1], p[2] - hinge[2]]
      const legLen = Math.hypot(wx - hinge[0], mWheelY - hinge[1]) + g.r * 1.2
      const leg = this.legPivot(`${label}MainGearLeg`, hinge, grp, mainFold === 'inward'
        ? { axis: 'z', angle: -side * GEAR_FOLD_RAD, lift: g.w + 0.1 }
        : {
          axis: 'x', angle: (mainFold === 'forward' ? 1 : -1) * GEAR_FOLD_RAD, lift: g.stowLift ?? g.r * 1.1,
          // Splayed legs swing in under their hinge as they fold, so the
          // wheel stows inside the body rather than out beside it.
          twistZ: -side * Math.atan2(Math.abs(g.x - g.attachX), Math.abs(g.topY - mWheelY)),
        })
      const strutBot: Vec3 = [g.twin === 'abreast' ? wx : wx - side * (g.w / 2 + 0.06), mWheelY + g.r * 0.2, wz]
      this.rod(`${label}MainGearStrut`, rel([side * g.attachX, g.topY, g.z - 0.1]), rel(strutBot), 0.085, m.gear, leg)
      this.rod(`${label}MainGearBrace`, rel([side * (g.attachX * 0.92), g.topY, g.z + (g.flatStow ? 0.17 : 0.7)]), rel([strutBot[0], (strutBot[1] + g.topY) / 2, strutBot[2]]), 0.035, m.gear, leg)
      if (g.twin === 'abreast') {
        wheel(`${label}MainWheelA`, rel([wx - g.w * 0.75, mWheelY, wz]), g.r, g.w, leg)
        wheel(`${label}MainWheelB`, rel([wx + g.w * 0.75, mWheelY, wz]), g.r, g.w, leg)
        this.rod(`${label}MainGearAxle`, rel([wx - g.w * 0.75, mWheelY, wz]), rel([wx + g.w * 0.75, mWheelY, wz]), 0.07, m.metal, leg)
      } else if (g.twin === 'tandem') {
        wheel(`${label}MainWheelA`, rel([wx, mWheelY, wz - g.r * 1.05]), g.r, g.w, leg)
        wheel(`${label}MainWheelB`, rel([wx, mWheelY, wz + g.r * 1.05]), g.r, g.w, leg)
      } else if (g.flatStow) {
        const axle = new THREE.Group()
        axle.position.set(...rel([wx, mWheelY, wz]))
        axle.userData.gearRig = { kind: 'axle', angle: side * Math.PI / 2 } satisfies GearRig
        leg.add(axle)
        wheel(`${label}MainWheel`, [0, 0, 0], g.r, g.w, axle)
      } else {
        wheel(`${label}MainWheel`, rel([wx, mWheelY, wz]), g.r, g.w, leg)
      }

      // Bay: where the folded leg ends up.
      const xa = side * g.attachX, xb = wx
      let r: { x0: number; x1: number; z0: number; z1: number }
      let long: 'x' | 'z'
      if (mainFold === 'inward') {
        const xin = xa - side * legLen
        r = { x0: Math.min(xa, xin) - 0.1, x1: Math.max(xa, xin) + 0.1, z0: g.z - g.r - 0.2, z1: g.z + g.r + 0.2 }
        long = 'x'
      } else {
        const zf = mainFold === 'forward' ? g.z - legLen : g.z + legLen
        const aft = g.flatStow ? g.r + 0.08 : 0.3
        void xb
        r = {
          x0: xa - g.w - 0.15, x1: xa + g.w + 0.15,
          z0: Math.min(g.z + (mainFold === 'forward' ? aft : -aft), zf), z1: Math.max(g.z + (mainFold === 'forward' ? aft : -aft), zf),
        }
        long = 'z'
      }
      this.bay(`${label}MainGear`, grp, skinY((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, g.topY), spec.groundY, r, long, g.flatStow ? 0.08 : 0.3)
    }
    return grp
  }

  /** A pivot group at a leg hinge, tagged for poseGear. */
  private legPivot(name: string, hinge: Vec3, parent: THREE.Object3D, rig: { axis: 'x' | 'z'; angle: number; lift: number; twistZ?: number }): THREE.Group {
    const pivot = new THREE.Group()
    pivot.name = name
    pivot.position.set(...hinge)
    pivot.userData.gearRig = { kind: 'leg', axis: rig.axis, angle: rig.angle, lift: rig.lift, baseY: hinge[1], twistZ: rig.twistZ } satisfies GearRig
    parent.add(pivot)
    return pivot
  }

  /**
   * A bay well and a split pair of doors hinged on its long edges (`long` is
   * the axis the bay runs along). A door opens only as far as it can without
   * reaching within 0.3 m of the ground.
   */
  private bay(
    name: string, parent: THREE.Object3D, skinBottomY: number, groundY: number,
    r: { x0: number; x1: number; z0: number; z1: number }, long: 'x' | 'z', groundMargin = 0.3,
  ): void {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2
    const sx = r.x1 - r.x0, sz = r.z1 - r.z0
    // The well: a dark panel at the belly line — read as an opening from below.
    this.add(`${name}Bay`, new THREE.BoxGeometry(sx, 0.04, sz), this.m.bay, [cx, skinBottomY - 0.01, cz], undefined, parent)

    const doorY = skinBottomY - 0.035
    const T = 0.025
    const make = (hingeSide: 1 | -1, span: number, label: string) => {
      const room = Math.max(0.05, doorY - groundY - groundMargin)
      const open = Math.min(GEAR_DOOR_OPEN_RAD, Math.asin(Math.min(1, room / span)))
      const hinge = new THREE.Group()
      hinge.name = `${name}Door${label}`
      // Hinge line on the long edge on `hingeSide`; the panel reaches back across the bay.
      if (long === 'z') {
        hinge.position.set(hingeSide > 0 ? r.x1 : r.x0, doorY, cz)
        this.add(`${name}Door${label}Panel`, new THREE.BoxGeometry(span, T, sz), this.m.skin, [-hingeSide * span / 2, 0, 0], undefined, hinge)
        hinge.userData.gearRig = { kind: 'door', axis: 'z', angle: hingeSide * open } satisfies GearRig
      } else {
        hinge.position.set(cx, doorY, hingeSide > 0 ? r.z1 : r.z0)
        this.add(`${name}Door${label}Panel`, new THREE.BoxGeometry(sx, T, span), this.m.skin, [0, 0, -hingeSide * span / 2], undefined, hinge)
        hinge.userData.gearRig = { kind: 'door', axis: 'x', angle: -hingeSide * open } satisfies GearRig
      }
      parent.add(hinge)
    }
    const across = long === 'z' ? sx : sz
    make(1, across / 2, 'R')
    make(-1, across / 2, 'L')
  }

  /**
   * Lowest skin point straight below (x, z), for seating bay panels on the
   * belly line. Falls back to `fallbackY` where nothing is overhead.
   */
  private belowSkinProbe(): (x: number, z: number, fallbackY: number) => number {
    this.root.updateMatrixWorld(true)
    const targets = this.root.children.filter(c => c.name !== 'LandingGear')
    const ray = new THREE.Raycaster()
    const down = new THREE.Vector3(0, -1, 0)
    return (x, z, fallbackY) => {
      ray.set(new THREE.Vector3(x, 10, z), down)
      const hits = ray.intersectObjects(targets, true)
      if (hits.length === 0) return fallbackY
      let low = Infinity
      for (const h of hits) low = Math.min(low, h.point.y)
      return low
    }
  }

  /** Call last: lay out camouflage UVs over every skin mesh. */
  finish(): void {
    if (this.m.skin.map) applyCamoUVs(this.root, this.m.skin)
  }
}

/**
 * Base class for roster exteriors. Carries the data PlaceholderMeshes needs so
 * nozzle anchors and clearances come from the model itself, not magic numbers.
 */
export abstract class ProceduralAirframe extends THREE.Group {
  /** Exhaust exit points (model space), port first. */
  readonly nozzleAnchors: Vec3[] = []
  /** Distance (m) from the exit plane forward to the hinge vectoring nozzles turn on. */
  nozzleHingeM = 0.7
  /** Height of the origin above the ground with gear down (tyre contact). */
  gearDownClearance = 1.5
  readonly b: AirframeBuilder
  readonly mats: AirframeMaterials
  /** Paint, cockpit and baked parts to add, or null for the plain model. */
  protected readonly detail: { id: DetailedJetId; variant: 'code' | 'blender' } | null

  constructor(name: string, livery: AirframeLivery, id?: DetailedJetId, variant: JetVariant = 'current') {
    super()
    this.name = name
    this.detail = id && variant !== 'current' ? { id, variant } : null
    // The painted atlas replaces the tiled camouflage.
    this.mats = createAirframeMaterials(this.detail ? { ...livery, camo: undefined } : livery)
    this.b = new AirframeBuilder(this, this.mats)
  }

  protected setGear(spec: GearSpec, show: boolean): void {
    this.gearDownClearance = -spec.groundY
    if (show) this.b.gear(spec)
  }

  /** Call at the end of the constructor: opens the canopy if asked and lays out camo UVs. */
  protected complete(opts: { canopyOpen?: boolean } = {}): void {
    const canopy = this.getObjectByName('Canopy')
    if (opts.canopyOpen && canopy) canopy.rotation.x = -0.5
    this.b.finish()
    if (this.detail) detailJet(this, this.detail.id, this.detail.variant === 'blender')
  }
}
