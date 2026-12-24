import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Paint for the upgraded F-16: one non-repeating atlas holding the camouflage,
 * panel lines, markings and weathering.
 *
 * The atlas is four flat views of the jet in airframe metres (nose −Z, +X
 * starboard, +Y up): from above, from below and from each side. Every triangle
 * picks one view by its face normal, so paint edges never tear across a triangle.
 *
 * The same line drawings are also rendered as a height map for the Blender bake
 * (scripts/bake-f16.mjs), so painted and baked panel lines always line up.
 */
type View = 'top' | 'bottom' | 'right' | 'left'
type P = readonly [number, number]

/** Atlas size in metres, and pixels per metre of the painted texture. */
export const ATLAS_W_M = 20
export const ATLAS_H_M = 25.6
const PX_PER_M = 80

const X0 = -5, Z0 = -8.7, Y_TOP = 3.4
const VIEWS: Record<View, { u: number; v: number; w: number; h: number }> = {
  top: { u: 0, v: 0, w: 10, h: 16 },
  bottom: { u: 10, v: 0, w: 10, h: 16 },
  right: { u: 0, v: 16, w: 16, h: 4.8 },
  left: { u: 0, v: 20.8, w: 16, h: 4.8 },
}

/** Drawing coordinates: (x, z) for top and bottom, (z, y) for the sides. */
function toAtlas(view: View, a: number, b: number): [number, number] {
  const r = VIEWS[view]
  return view === 'top' || view === 'bottom'
    ? [r.u + a - X0, r.v + b - Z0]
    : [r.u + a - Z0, r.v + Y_TOP - b]
}

function viewOf(n: THREE.Vector3): View {
  if (Math.abs(n.y) >= Math.abs(n.x)) return n.y >= 0 ? 'top' : 'bottom'
  return n.x >= 0 ? 'right' : 'left'
}

/**
 * Make a shell's triangles and normals face outward. The kit lofts some parts
 * inside-out, which its double-sided materials hide, but paint and baked normals
 * both need to know which way is out.
 */
export function orientOutward(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position')
  const index = geo.index
  const count = index ? index.count : pos.count
  const at = (i: number) => index ? index.getX(i) : i
  geo.computeBoundingBox()
  const mid = geo.boundingBox!.getCenter(new THREE.Vector3())
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  let volume = 0
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(pos, at(i)).sub(mid)
    b.fromBufferAttribute(pos, at(i + 1)).sub(mid)
    c.fromBufferAttribute(pos, at(i + 2)).sub(mid)
    volume += a.dot(b.cross(c))
  }
  if (volume >= 0) return
  if (!index) geo.setIndex([...Array(count).keys()])
  const idx = geo.index!
  for (let i = 0; i < count; i += 3) { const t = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, t) }
  const nor = geo.getAttribute('normal')
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i))
}

/** Lay out atlas UVs triangle by triangle. `toAirframe` maps the geometry into airframe space. */
export function projectAtlasUVs(src: THREE.BufferGeometry, toAirframe: THREE.Matrix4): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src.clone()
  const pos = geo.getAttribute('position')
  const uv = new Float32Array(pos.count * 2)
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3()
  for (let i = 0; i < pos.count; i += 3) {
    p.forEach((v, k) => v.fromBufferAttribute(pos, i + k).applyMatrix4(toAirframe))
    const n = e1.subVectors(p[1], p[0]).cross(e2.subVectors(p[2], p[0]))
    const view = viewOf(n)
    p.forEach((v, k) => {
      const [u, w] = view === 'top' || view === 'bottom' ? toAtlas(view, v.x, v.z) : toAtlas(view, v.z, v.y)
      uv[(i + k) * 2] = u / ATLAS_W_M
      uv[(i + k) * 2 + 1] = w / ATLAS_H_M
    })
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return mergeVertices(geo, 1e-5)
}

// ── Line drawings ────────────────────────────────────────────────────────────

interface Line { view: View; pts: P[]; rivets?: boolean }

const both = (views: View[], pts: P[], rivets = false): Line[] => views.map(view => ({ view, pts, rivets }))
const SIDES: View[] = ['right', 'left']
const PLAN: View[] = ['top', 'bottom']
const flip = (pts: P[]): P[] => pts.map(([x, z]) => [-x, z] as const)
/** A plan-view line drawn on both wings. */
const pair = (pts: P[], rivets = false): Line[] => [...both(PLAN, pts, rivets), ...both(PLAN, flip(pts), rivets)]
const rect = (a0: number, b0: number, a1: number, b1: number): P[] => [[a0, b0], [a1, b0], [a1, b1], [a0, b1], [a0, b0]]

/** Point on a tapered surface at span station s and chord fraction f. */
const taper = (s0: number, le0: number, c0: number, s1: number, le1: number, c1: number) => (s: number, f: number): P => {
  const t = (s - s0) / (s1 - s0)
  return [s, le0 + (le1 - le0) * t + f * (c0 + (c1 - c0) * t)]
}
const wing = taper(0.6, -0.98, 4.4, 4.6, 2.38, 1.0)
const tail = taper(0.62, 4.5, 2.45, 2.8, 5.85, 0.95)
const finRaw = taper(0.55, 3.45, 2.95, 2.75, 5.45, 1.18)
/** Fin in side-view coordinates (z, y); its root sits at y = 0.42. */
const fin = (s: number, f: number): P => { const [y, z] = finRaw(s, f); return [z, y + 0.42] }

function drawings(): Line[] {
  const out: Line[] = []
  // Fuselage frames, with half-width of the body at each.
  for (const [z, hw, yb] of [[-5.75, 0.4, -0.4], [-4.95, 0.5, -0.42], [-2.35, 0.6, -0.4], [-1.2, 0.66, -0.3], [0.3, 0.72, -0.3], [1.8, 0.72, -0.4], [3.2, 0.68, -0.45], [4.4, 0.6, -0.45], [5.35, 0.52, -0.45]] as const) {
    out.push({ view: 'top', pts: [[-hw, z], [hw, z]], rivets: true }, { view: 'bottom', pts: [[-hw, z], [hw, z]], rivets: true })
    out.push(...both(SIDES, [[z, yb], [z, 0.5]], true))
  }
  // Long seams.
  for (const x of [-0.34, 0.34]) out.push({ view: 'top', pts: [[x, -1.6], [x, 5.3]] })
  out.push(...both(SIDES, [[-5.75, 0.24], [-2.35, 0.3], [5.3, 0.22]]))
  out.push(...both(SIDES, [[-5.75, -0.22], [-3.5, -0.24]]))
  // Radome joint.
  out.push({ view: 'top', pts: [[-0.4, -6.3], [0.4, -6.3]] }, { view: 'bottom', pts: [[-0.4, -6.3], [0.4, -6.3]] }, ...both(SIDES, [[-6.3, -0.4], [-6.3, 0.4]]))
  // Intake trunk.
  for (const z of [-2.7, -1.5, -0.4, 0.8]) out.push(...both(SIDES, [[z, -1.1], [z, -0.42]], true), { view: 'bottom', pts: [[-0.48, z], [0.48, z]], rivets: true })
  // Avionics doors, gun bay (port), fuel and spine panels.
  out.push(...both(SIDES, rect(-5.65, -0.14, -5.08, 0.16), true), ...both(SIDES, rect(-4.82, -0.2, -4.1, 0.16), true))
  out.push({ view: 'left', pts: rect(-2.15, 0.06, -1.35, 0.26), rivets: true }, { view: 'right', pts: rect(-2.1, 0.08, -1.6, 0.24), rivets: true })
  out.push({ view: 'top', pts: rect(-0.2, 0.55, 0.2, 1.05), rivets: true }, { view: 'top', pts: rect(-0.26, 2.1, 0.26, 2.95), rivets: true }, { view: 'top', pts: rect(-0.62, -0.9, -0.4, -0.1), rivets: true })
  out.push({ view: 'bottom', pts: rect(-0.4, 3.45, 0.4, 5.1), rivets: true })
  // Wing spars and ribs, tailplane, fin.
  for (const f of [0.38, 0.57]) out.push(...pair([wing(0.95, f), wing(4.5, f)], true))
  for (const s of [1.7, 2.95, 3.85]) out.push(...pair([wing(s, 0.17), wing(s, 0.74)], true))
  out.push(...pair([wing(2.0, 0.42), wing(2.6, 0.42), wing(2.6, 0.53), wing(2.0, 0.53), wing(2.0, 0.42)]))
  out.push(...pair([tail(0.8, 0.3), tail(2.7, 0.3)], true), ...pair([tail(0.8, 0.7), tail(2.7, 0.7)], true), ...pair([tail(1.7, 0.04), tail(1.7, 0.96)]))
  for (const f of [0.22, 0.48]) out.push(...both(SIDES, [fin(0.3, f), fin(2.65, f)], true))
  for (const s of [0.7, 2.02, 2.5]) out.push(...both(SIDES, [fin(s, 0.05), fin(s, 0.68)], true))
  return out
}

/** Stroke letters on a 4 × 6 grid, y up. */
const GLYPHS: Record<string, P[][]> = {
  F: [[[0, 0], [0, 6], [4, 6]], [[0, 3.2], [3.2, 3.2]]],
  S: [[[4, 5.2], [3.2, 6], [0.8, 6], [0, 5.2], [0, 3.8], [0.8, 3], [3.2, 3], [4, 2.2], [4, 0.8], [3.2, 0], [0.8, 0], [0, 0.8]]],
  U: [[[0, 6], [0, 0.8], [0.8, 0], [3.2, 0], [4, 0.8], [4, 6]]],
  A: [[[0, 0], [0, 4.6], [1.2, 6], [2.8, 6], [4, 4.6], [4, 0]], [[0, 2.6], [4, 2.6]]],
  '8': [[[0.8, 3], [0, 3.8], [0, 5.2], [0.8, 6], [3.2, 6], [4, 5.2], [4, 3.8], [3.2, 3], [0.8, 3], [0, 2.2], [0, 0.8], [0.8, 0], [3.2, 0], [4, 0.8], [4, 2.2], [3.2, 3]]],
  '4': [[[3, 0], [3, 6], [0, 2], [4, 2]]],
  '2': [[[0, 5.2], [0.8, 6], [3.2, 6], [4, 5.2], [4, 3.8], [0, 0], [4, 0]]],
  '1': [[[0.8, 4.8], [2.2, 6], [2.2, 0]]],
  '-': [[[0.8, 3], [3.2, 3]]],
}

interface Stroke { view: View; pts: P[]; w: number }

/** `dir` and `up` are unit directions in the view's drawing coordinates. */
function text(view: View, s: string, at: P, height: number, dir: P, up: P): Stroke[] {
  const k = height / 6
  const width = s.length * 5.4 - 1.4
  return [...s].flatMap((ch, i) => (GLYPHS[ch] ?? []).map(line => ({
    view, w: height * 0.15,
    pts: line.map(([gx, gy]) => {
      const x = (gx + i * 5.4 - width / 2) * k, y = (gy - 3) * k
      return [at[0] + dir[0] * x + up[0] * y, at[1] + dir[1] * x + up[1] * y] as const
    }),
  })))
}

function lettering(): Stroke[] {
  const out: Stroke[] = []
  // Starboard is read nose-right, port nose-left.
  for (const [view, dir] of [['right', [-1, 0]], ['left', [1, 0]]] as const) {
    out.push(...text(view, 'FS', [5.45, 1.95], 0.52, dir, [0, 1]))
    out.push(...text(view, '88-421', [5.05, 1.42], 0.17, dir, [0, 1]))
    out.push(...text(view, '421', [-5.98, -0.17], 0.15, dir, [0, 1]))
  }
  out.push(...text('top', 'USAF', [3.3, 2.05], 0.42, [1, 0], [0, -1]))
  out.push(...text('bottom', 'USAF', [3.3, 2.05], 0.42, [-1, 0], [0, -1]))
  return out
}

/** Low-visibility star and bar: centre, radius and the direction the star points. */
const INSIGNIA: { view: View; at: P; r: number; up: P }[] = [
  { view: 'top', at: [-3.3, 2.05], r: 0.3, up: [0, -1] },
  { view: 'bottom', at: [-3.3, 2.05], r: 0.3, up: [0, -1] },
  { view: 'right', at: [2.5, 0.2], r: 0.17, up: [0, 1] },
  { view: 'left', at: [2.5, 0.2], r: 0.17, up: [0, 1] },
]

// ── Rasteriser ───────────────────────────────────────────────────────────────

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (lo: number, hi: number, v: number) => { const t = clamp01((v - lo) / (hi - lo)); return t * t * (3 - 2 * t) }

function segDist(px: number, py: number, a: P, b: P): number {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const t = clamp01(((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1))
  return Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t)
}

/** Visit every pixel near a polyline with its antialiased coverage (0..1). */
function stroke(view: View, pts: P[], w: number, scale: number, hit: (i: number, cover: number) => void): void {
  const W = Math.round(ATLAS_W_M * scale), H = Math.round(ATLAS_H_M * scale)
  for (let k = 0; k < pts.length - 1; k++) {
    const a = toAtlas(view, ...pts[k]!), b = toAtlas(view, ...pts[k + 1]!)
    const pad = w / 2 + 1 / scale
    const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - pad) * scale)), x1 = Math.min(W - 1, Math.ceil((Math.max(a[0], b[0]) + pad) * scale))
    const y0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - pad) * scale)), y1 = Math.min(H - 1, Math.ceil((Math.max(a[1], b[1]) + pad) * scale))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = clamp01((w / 2 - segDist((x + 0.5) / scale, (y + 0.5) / scale, a, b)) * scale + 0.5)
      if (c > 0) hit(y * W + x, c)
    }
  }
}

const N = 256
let lattice: Float32Array | null = null
/** Smooth value noise in 0..1, one cell per unit. */
function noise(x: number, y: number): number {
  if (!lattice) {
    lattice = new Float32Array(N * N)
    let s = 0x2f6e2b1
    for (let i = 0; i < N * N; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; lattice[i] = (s >>> 0) / 4294967296 }
  }
  const ix = Math.floor(x), iy = Math.floor(y)
  const fx = x - ix, fy = y - iy
  const tx = fx * fx * (3 - 2 * fx), ty = fy * fy * (3 - 2 * fy)
  const x0 = ix & 255, x1 = (ix + 1) & 255, y0 = (iy & 255) * N, y1 = ((iy + 1) & 255) * N
  const a = lattice[y0 + x0]!, b = lattice[y0 + x1]!, c = lattice[y1 + x0]!, d = lattice[y1 + x1]!
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty
}

const DARK = [0x5f, 0x68, 0x70] as const
const LIGHT = [0x86, 0x90, 0x97] as const
const BELLY = [0x9b, 0xa3, 0xa8] as const
const RADOME = [0x6f, 0x77, 0x7c] as const
const INK = [0x3d, 0x44, 0x4a] as const

/** Share of dark upper-surface paint at a point, 0..1 with a soft sprayed edge. */
function darkShare(view: View, a: number, b: number): number {
  if (view === 'bottom') return 0
  const z = view === 'top' ? b : a
  const wave = (noise(z * 0.55 + 9, 3.5) - 0.5) * 1.3 + (noise(z * 1.7, 8.5) - 0.5) * 0.35
  const nose = smooth(-6.15, -5.85, z + wave * 0.4)
  if (view === 'top') return nose * (1 - smooth(-0.09, 0.09, Math.abs(a) - 2.75 - wave * 1.1))
  if (b > 0.78 && z > 2.4) return 0 // fin
  return nose * smooth(-0.07, 0.07, b - 0.12 - wave * 0.28)
}

let atlas: THREE.DataTexture | null = null

/** The painted texture, built once and shared by every F-16. */
export function paintAtlas(): THREE.DataTexture {
  if (atlas) return atlas
  const S = PX_PER_M
  const W = ATLAS_W_M * S, H = Math.round(ATLAS_H_M * S)
  const px = new Uint8Array(W * H * 4).fill(255)

  for (const view of Object.keys(VIEWS) as View[]) {
    const r = VIEWS[view]
    const plan = view === 'top' || view === 'bottom'
    for (let j = 0; j < Math.round(r.h * S); j++) for (let i = 0; i < Math.round(r.w * S); i++) {
      const a = plan ? X0 + (i + 0.5) / S : Z0 + (i + 0.5) / S
      const b = plan ? Z0 + (j + 0.5) / S : Y_TOP - (j + 0.5) / S
      const z = plan ? b : a, across = plan ? a : b
      const d = darkShare(view, a, b)
      const under = view === 'bottom' ? 1 : plan ? 0 : 1 - smooth(-0.55, -0.25, b)
      const dome = z < -6.3 ? 1 : 0
      // Weathering: broad fading, streaks along the airflow, soot at the tail.
      let shade = 0.95 + 0.1 * noise(across * 1.3 + 40, z * 1.1 + 20)
      shade *= 0.965 + 0.07 * noise(across * 14 + 70, z * 0.8 + 5)
      shade *= 1 - 0.28 * smooth(4.9, 7.2, z) * (Math.abs(plan ? a : 0) < 0.8 && across < 0.85 ? 1 : 0)
      if (view === 'bottom') shade *= 1 - 0.12 * noise(across * 5 + 11, z * 0.5) * smooth(-3, 0, z)
      const o = ((Math.round(r.v * S) + j) * W + Math.round(r.u * S) + i) * 4
      for (let c = 0; c < 3; c++) {
        const lower = LIGHT[c]! + (BELLY[c]! - LIGHT[c]!) * under
        const paint = dome ? RADOME[c]! : lower + (DARK[c]! - lower) * d
        px[o + c] = Math.min(255, paint * shade)
      }
    }
  }

  const darken = (k: number) => (i: number, c: number) => { for (let n = 0; n < 3; n++) px[i * 4 + n]! *= 1 - k * c }
  for (const l of drawings()) {
    stroke(l.view, l.pts, 0.07, S, darken(0.035)) // grime around the joint
    stroke(l.view, l.pts, 0.014, S, darken(0.34))
  }
  const ink = (i: number, c: number) => { for (let n = 0; n < 3; n++) px[i * 4 + n]! += (INK[n]! - px[i * 4 + n]!) * c * 0.85 }
  for (const t of lettering()) stroke(t.view, t.pts, t.w, S, ink)
  for (const m of INSIGNIA) paintInsignia(m, S, W, ink)

  atlas = new THREE.DataTexture(px, W, H, THREE.RGBAFormat)
  atlas.colorSpace = THREE.SRGBColorSpace
  atlas.magFilter = THREE.LinearFilter
  atlas.minFilter = THREE.LinearMipmapLinearFilter
  atlas.generateMipmaps = true
  atlas.anisotropy = 8
  atlas.needsUpdate = true
  return atlas
}

function paintInsignia(m: (typeof INSIGNIA)[number], S: number, W: number, ink: (i: number, c: number) => void): void {
  const [cu, cv] = toAtlas(m.view, ...m.at)
  const [tu, tv] = toAtlas(m.view, m.at[0] + m.up[0], m.at[1] + m.up[1])
  const ux = tu - cu, uy = tv - cv
  const R = m.r
  const inStar = (x: number, y: number) => {
    // Five-pointed star, tip along +y: fold into one arm.
    const step = Math.PI * 2 / 5
    let a = Math.atan2(x, y)
    a = Math.abs(a - Math.round(a / step) * step)
    const rad = Math.hypot(x, y), inner = R * 0.382
    const ax = Math.sin(a) * rad, ay = Math.cos(a) * rad
    const ix = Math.sin(step / 2) * inner, iy = Math.cos(step / 2) * inner
    return ax * (R - iy) + ay * ix <= ix * R
  }
  const reach = Math.ceil(R * 2.2 * S)
  for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
    let cover = 0
    for (const sx of [0.25, 0.75]) for (const sy of [0.25, 0.75]) {
      const dx = (i + sx) / S, dy = (j + sy) / S
      const y = dx * ux + dy * uy, x = dx * uy - dy * ux
      const disc = Math.hypot(x, y) <= R
      const ax = Math.abs(x), top = R * 0.31, bot = -R * 0.19
      const bar = !disc && ax <= R * 2 && y <= top && y >= bot
      const edge = R * 0.1
      const barEdge = bar && (ax > R * 2 - edge || y > top - edge || y < bot + edge)
      if ((disc && !inStar(x, y)) || barEdge) cover += 0.25
    }
    if (cover > 0) ink((Math.round(cv * S) + j) * W + Math.round(cu * S) + i, cover)
  }
}

/** Panel lines and rivets as 8-bit height (128 = skin) for the Blender bake. */
export function paintHeight(scale: number): { data: Uint8Array; width: number; height: number } {
  const W = Math.round(ATLAS_W_M * scale), H = Math.round(ATLAS_H_M * scale)
  const data = new Uint8Array(W * H).fill(128)
  const lines = drawings()
  for (const l of lines) if (l.rivets) {
    for (let k = 0; k < l.pts.length - 1; k++) {
      const a = l.pts[k]!, b = l.pts[k + 1]!
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const nx = -(b[1] - a[1]) / len * 0.035, ny = (b[0] - a[0]) / len * 0.035
      for (let d = 0.05; d < len - 0.03; d += 0.075) for (const side of [-1, 1]) {
        const p: P = [a[0] + (b[0] - a[0]) * d / len + nx * side, a[1] + (b[1] - a[1]) * d / len + ny * side]
        stroke(l.view, [p, p], 0.016, scale, (i, c) => { data[i] = Math.max(data[i]!, 128 + 60 * c) })
      }
    }
  }
  for (const l of lines) stroke(l.view, l.pts, 0.016, scale, (i, c) => { data[i] = Math.min(data[i]!, 128 - 128 * c) })
  return { data, width: W, height: H }
}
