import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { AirframeShape, HullStation, SurfaceStation } from './AirframeKit'

/**
 * Paint for the detailed jets: one non-repeating atlas per type holding the
 * camouflage, panel lines, markings and weathering.
 *
 * The atlas is four flat views of the jet in airframe metres (nose −Z, +X
 * starboard, +Y up): from above, from below and from each side. Every triangle
 * picks one view by its face normal, so paint edges never tear across a triangle.
 *
 * The same line drawings are also rendered as a height map for the Blender bake
 * (scripts/bake-jets.mjs), so painted and baked panel lines always line up.
 */
export type View = 'top' | 'bottom' | 'right' | 'left'
export type P = readonly [number, number]
export const SIDES: View[] = ['right', 'left']
export const PLAN: View[] = ['top', 'bottom']
const VIEWS: View[] = [...PLAN, ...SIDES]
const isPlan = (v: View) => v === 'top' || v === 'bottom'

/** Panel joint in drawing coordinates: (x, z) for plan views, (z, y) for the sides. */
export interface Line { view: View; pts: P[]; rivets?: boolean }
/** A painted line: lettering, edge bands, seams. */
export interface Stroke { view: View; pts: P[]; w: number; color: number; alpha?: number; /** Painted before the panel joints instead of over them. */ under?: boolean }
/** A filled shape. */
export interface Fill { view: View; pts: P[]; color: number; alpha?: number }
/** National marking: centre, radius and the direction the star points. */
export interface Badge { view: View; at: P; r: number; up: P; kind: 'usLowVis' | 'russian' }

export interface PaintScheme {
  /** Airframe box the atlas covers; measured from the model when left out. */
  bounds?: PaintBounds
  /** Paint colour (sRGB 0–255) before weathering, at a point of a view. */
  colour(view: View, a: number, b: number, out: number[]): void
  lines(shapes: readonly AirframeShape[]): Line[]
  strokes(shapes: readonly AirframeShape[]): Stroke[]
  fills?: Fill[]
  badges(shapes: readonly AirframeShape[]): Badge[]
  /** Exhaust staining: |x| centre and half-width, top limit and start/end z. */
  soot: { x: number; half: number; yMax: number; z0: number; z1: number }
  /** How strongly joints are darkened (default 1). */
  jointContrast?: number
}

export interface PaintBounds { halfW: number; z0: number; z1: number; yTop: number; yBot: number }

export interface AtlasLayout { w: number; h: number; pxPerM: number; bounds: PaintBounds; views: Record<View, { u: number; v: number; w: number; h: number }> }

/** Largest painted texture, pixels. */
const MAX_W = 2048, MAX_H = 2560

export function atlasLayout(b: PaintBounds): AtlasLayout {
  const planW = b.halfW * 2, len = b.z1 - b.z0, tall = b.yTop - b.yBot
  const w = Math.max(planW * 2, len), h = len + tall * 2
  return {
    w, h, bounds: b, pxPerM: Math.min(80, MAX_W / w, MAX_H / h),
    views: {
      top: { u: 0, v: 0, w: planW, h: len }, bottom: { u: planW, v: 0, w: planW, h: len },
      right: { u: 0, v: len, w: len, h: tall }, left: { u: 0, v: len + tall, w: len, h: tall },
    },
  }
}

/** Bounds of the painted meshes, padded so no texel bleeds in from another view. */
export function measureBounds(box: THREE.Box3): PaintBounds {
  const up = (v: number) => Math.ceil(v * 10 + 1) / 10, down = (v: number) => Math.floor(v * 10 - 1) / 10
  return { halfW: up(Math.max(box.max.x, -box.min.x)), z0: down(box.min.z), z1: up(box.max.z), yTop: up(box.max.y), yBot: down(box.min.y) }
}

function toAtlas(l: AtlasLayout, view: View, a: number, b: number): [number, number] {
  const r = l.views[view]
  return isPlan(view) ? [r.u + a + l.bounds.halfW, r.v + b - l.bounds.z0] : [r.u + a - l.bounds.z0, r.v + l.bounds.yTop - b]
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
export function projectAtlasUVs(src: THREE.BufferGeometry, toAirframe: THREE.Matrix4, l: AtlasLayout): THREE.BufferGeometry {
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
      const [u, w] = isPlan(view) ? toAtlas(l, view, v.x, v.z) : toAtlas(l, view, v.z, v.y)
      uv[(i + k) * 2] = u / l.w
      uv[(i + k) * 2 + 1] = w / l.h
    })
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return mergeVertices(geo, 1e-5)
}

// ── Drawing helpers ──────────────────────────────────────────────────────────

export const both = (views: View[], pts: P[], rivets = false): Line[] => views.map(view => ({ view, pts, rivets }))
export const flip = (pts: P[]): P[] => pts.map(([x, z]) => [-x, z] as const)
export const rect = (a0: number, b0: number, a1: number, b1: number): P[] => [[a0, b0], [a1, b0], [a1, b1], [a0, b1], [a0, b0]]

/** Stroke letters on a 4 × 6 grid, y up. */
export const GLYPHS: Record<string, P[][]> = {
  A: [[[0, 0], [0, 4.6], [1.2, 6], [2.8, 6], [4, 4.6], [4, 0]], [[0, 2.6], [4, 2.6]]],
  B: [[[0, 0], [0, 6], [3.2, 6], [4, 5.2], [4, 3.8], [3.2, 3], [0, 3]], [[3.2, 3], [4, 2.2], [4, 0.8], [3.2, 0], [0, 0]]],
  C: [[[4, 5.2], [3.2, 6], [0.8, 6], [0, 5.2], [0, 0.8], [0.8, 0], [3.2, 0], [4, 0.8]]],
  E: [[[4, 6], [0, 6], [0, 0], [4, 0]], [[0, 3], [3.2, 3]]],
  F: [[[0, 0], [0, 6], [4, 6]], [[0, 3.2], [3.2, 3.2]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[2, 0], [2, 6]]],
  L: [[[0, 6], [0, 0], [4, 0]]],
  N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
  O: [[[0.8, 0], [0, 0.8], [0, 5.2], [0.8, 6], [3.2, 6], [4, 5.2], [4, 0.8], [3.2, 0], [0.8, 0]]],
  P: [[[0, 0], [0, 6], [3.2, 6], [4, 5.2], [4, 3.6], [3.2, 2.8], [0, 2.8]]],
  R: [[[0, 0], [0, 6], [3.2, 6], [4, 5.2], [4, 3.8], [3.2, 3], [0, 3]], [[2, 3], [4, 0]]],
  S: [[[4, 5.2], [3.2, 6], [0.8, 6], [0, 5.2], [0, 3.8], [0.8, 3], [3.2, 3], [4, 2.2], [4, 0.8], [3.2, 0], [0.8, 0], [0, 0.8]]],
  T: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]],
  U: [[[0, 6], [0, 0.8], [0.8, 0], [3.2, 0], [4, 0.8], [4, 6]]],
  V: [[[0, 6], [2, 0], [4, 6]]],
  Y: [[[0, 6], [2, 3], [4, 6]], [[2, 3], [2, 0]]],
  'И': [[[0, 6], [0, 0], [4, 6], [4, 0]]],
  '0': [[[0.8, 0], [0, 0.8], [0, 5.2], [0.8, 6], [3.2, 6], [4, 5.2], [4, 0.8], [3.2, 0], [0.8, 0]]],
  '1': [[[0.8, 4.8], [2.2, 6], [2.2, 0]]],
  '2': [[[0, 5.2], [0.8, 6], [3.2, 6], [4, 5.2], [4, 3.8], [0, 0], [4, 0]]],
  '3': [[[0, 5.2], [0.8, 6], [3.2, 6], [4, 5.2], [4, 3.8], [3.2, 3], [1.4, 3]], [[3.2, 3], [4, 2.2], [4, 0.8], [3.2, 0], [0.8, 0], [0, 0.8]]],
  '4': [[[3, 0], [3, 6], [0, 2], [4, 2]]],
  '5': [[[4, 6], [0, 6], [0, 3.4], [3.2, 3.4], [4, 2.6], [4, 0.8], [3.2, 0], [0.8, 0], [0, 0.8]]],
  '6': [[[4, 5.2], [3.2, 6], [0.8, 6], [0, 5.2], [0, 0.8], [0.8, 0], [3.2, 0], [4, 0.8], [4, 2.4], [3.2, 3.2], [0, 3.2]]],
  '7': [[[0, 6], [4, 6], [1.4, 0]]],
  '8': [[[0.8, 3], [0, 3.8], [0, 5.2], [0.8, 6], [3.2, 6], [4, 5.2], [4, 3.8], [3.2, 3], [0.8, 3], [0, 2.2], [0, 0.8], [0.8, 0], [3.2, 0], [4, 0.8], [4, 2.2], [3.2, 3]]],
  '9': [[[0, 0.8], [0.8, 0], [3.2, 0], [4, 0.8], [4, 5.2], [3.2, 6], [0.8, 6], [0, 5.2], [0, 3.6], [0.8, 2.8], [4, 2.8]]],
  '-': [[[0.8, 3], [3.2, 3]]],
  D: [[[0, 0], [0, 6], [2.8, 6], [4, 4.8], [4, 1.2], [2.8, 0], [0, 0]]],
  G: [[[4, 5.2], [3.2, 6], [0.8, 6], [0, 5.2], [0, 0.8], [0.8, 0], [3.2, 0], [4, 0.8], [4, 2.8], [2.2, 2.8]]],
  J: [[[4, 6], [4, 0.8], [3.2, 0], [0.8, 0], [0, 0.8]]],
  K: [[[0, 0], [0, 6]], [[4, 6], [0, 2.6]], [[1.4, 3.8], [4, 0]]],
  M: [[[0, 0], [0, 6], [2, 2.6], [4, 6], [4, 0]]],
  W: [[[0, 6], [0.9, 0], [2, 3.6], [3.1, 0], [4, 6]]],
  X: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]],
  Q: [[[0.8, 0], [0, 0.8], [0, 5.2], [0.8, 6], [3.2, 6], [4, 5.2], [4, 0.8], [3.2, 0], [0.8, 0]], [[2.4, 1.8], [4, 0]]],
  '/': [[[0.4, 0], [3.6, 6]]],
  '.': [[[1.8, 0.2], [2.2, 0.2]]],
}

export const INK = 0x3d444a

/** `dir` and `up` are unit directions in the view's drawing coordinates. */
export function text(view: View, s: string, at: P, height: number, dir: P, up: P, color = INK, outline?: number): Stroke[] {
  const k = height / 6
  const width = s.length * 5.4 - 1.4
  const glyphs = [...s].flatMap((ch, i) => {
    if (ch !== ' ' && !GLYPHS[ch]) throw new Error(`no glyph for "${ch}"`)
    return (GLYPHS[ch] ?? []).map(line => ({
      view, w: height * 0.15, color, alpha: 0.85,
      pts: line.map(([gx, gy]) => {
        const x = (gx + i * 5.4 - width / 2) * k, y = (gy - 3) * k
        return [at[0] + dir[0] * x + up[0] * y, at[1] + dir[1] * x + up[1] * y] as const
      }),
    }))
  })
  return outline === undefined ? glyphs : [...glyphs.map(g => ({ ...g, w: height * 0.27, color: outline })), ...glyphs]
}

/** The same words on both flanks, each reading the right way round. */
export function sideText(s: string, at: P, height: number, color = INK, outline?: number): Stroke[] {
  return [...text('right', s, at, height, [-1, 0], [0, 1], color, outline), ...text('left', s, at, height, [1, 0], [0, 1], color, outline)]
}

// ── Panel lines from the model's own shapes ──────────────────────────────────

type HullShape = Extract<AirframeShape, { kind: 'hull' }>
type SurfaceShape = Extract<AirframeShape, { kind: 'surface' }>

function hullAt(st: readonly HullStation[], z: number): { x: number; y: number; w: number; top: number; bot: number } | null {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!, b = st[i + 1]!
    if (z < a.z || z > b.z) continue
    const t = (z - a.z) / (b.z - a.z || 1)
    const l = (p = 0, q = 0) => p + (q - p) * t
    return { x: l(a.x, b.x), y: l(a.y, b.y), w: l(a.w, b.w), top: l(a.top, b.top), bot: l(a.bot, b.bot) }
  }
  return null
}

function stationAt(st: readonly SurfaceStation[], s: number): { le: number; c: number } {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!, b = st[i + 1]!
    if ((s - a.s) * (s - b.s) > 1e-9) continue
    const t = (s - a.s) / (b.s - a.s || 1)
    return { le: a.le + (b.le - a.le) * t, c: a.c + (b.c - a.c) * t }
  }
  const e = Math.abs(s - st[0]!.s) < Math.abs(s - st[st.length - 1]!.s) ? st[0]! : st[st.length - 1]!
  return { le: e.le, c: e.c }
}

/** Drawing-coordinate point at span `s`, chord fraction `f` of a surface. */
export function onSurface(o: SurfaceShape, s: number, f: number): P {
  const { le, c } = stationAt(o.stations, s)
  const along = Math.cos(o.angle) * s
  return o.vertical ? [le + f * c, o.pos[1] + along] : [o.pos[0] + along, le + f * c]
}

/** The same, on a surface looked up by name. */
export function onPart(shapes: readonly AirframeShape[], name: string, s: number, f: number): P {
  const o = shapes.find((q): q is SurfaceShape => q.kind === 'surface' && q.name === name)
  if (!o) throw new Error(`no surface named ${name}`)
  return onSurface(o, s, f)
}

/** Draw a surface polyline in every view that shows it. */
function surfaceViews(o: SurfaceShape, pts: P[]): { view: View; pts: P[] }[] {
  if (o.vertical) return SIDES.map(view => ({ view, pts }))
  return PLAN.flatMap(view => [{ view, pts }, { view, pts: flip(pts) }])
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
}

export interface AutoLineOptions {
  seed: number
  /** Spacing of fuselage frames and wing ribs, metres. */
  frameStep?: number
  ribStep?: number
  /** Serrated joints of a low-observable skin. */
  serrated?: boolean
}

/** Frames, seams, spars, ribs, hinge lines and access doors that follow the model's shape. */
export function autoLines(shapes: readonly AirframeShape[], o: AutoLineOptions): Line[] {
  const out: Line[] = []
  const rand = rng(o.seed * 7919)
  const step = o.frameStep ?? 1.25
  const hulls = shapes.filter((s): s is HullShape => s.kind === 'hull')
  const mains = hulls.filter(h => h.main)
  const mainAt = (z: number) => mains.map(h => hullAt(h.stations, z)).filter(h => h !== null).sort((a, b) => b.w - a.w)[0]

  /** Straight joint, or a row of teeth between the same two ends. */
  const joint = (a: P, b: P): P[] => {
    if (!o.serrated) return [a, b]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.round(len / 0.34)) * 2
    const nx = -(b[1] - a[1]) / len * 0.1, ny = (b[0] - a[0]) / len * 0.1
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n, k = i % 2 ? 1 : 0
      return [a[0] + (b[0] - a[0]) * t + nx * k, a[1] + (b[1] - a[1]) * t + ny * k] as const
    })
  }

  // Fuselage frames and the doors between them.
  const first = Math.min(...mains.map(h => h.stations[0]!.z)), last = Math.max(...mains.map(h => h.stations[h.stations.length - 1]!.z))
  let prev: number | null = null
  for (let z = first + step * 1.6; z < last - 0.35; z += step * (0.82 + rand() * 0.36)) {
    const h = mainAt(z)
    if (!h) continue
    out.push({ view: 'top', pts: joint([-h.w * 0.96, z], [h.w * 0.96, z]), rivets: !o.serrated }, { view: 'bottom', pts: joint([-h.w * 0.96, z], [h.w * 0.96, z]), rivets: !o.serrated })
    out.push(...both(SIDES, [[z, h.y - h.bot * 0.86], [z, h.y + h.top * 0.86]], !o.serrated))
    if (prev !== null) {
      const z0 = prev + 0.16, z1 = z - 0.16
      for (const view of SIDES) if (rand() < 0.75) {
        const y = h.y + h.top * (rand() * 0.5 - 0.25), hh = 0.09 + rand() * 0.1, w = (z1 - z0) * (0.4 + rand() * 0.5)
        out.push({ view, pts: rect(z0, y - hh, z0 + w, y + hh), rivets: true })
      }
      for (const view of PLAN) if (rand() < 0.8) {
        const w = Math.min(0.34, h.w * 0.4) * (0.6 + rand() * 0.4), x = rand() < 0.5 ? 0 : (rand() - 0.5) * h.w
        const cx = Math.max(-h.w + w + 0.12, Math.min(h.w - w - 0.12, x))
        out.push({ view, pts: rect(cx - w, z0 + 0.04, cx + w, z0 + (z1 - z0) * (0.5 + rand() * 0.45)), rivets: true })
      }
    }
    prev = z
  }
  // Long seams, following the body's taper.
  for (const h of mains) {
    const zs = h.stations.map(s => s.z).filter(z => z > first + step)
    if (zs.length < 2) continue
    for (const k of [-0.56, 0.56]) for (const view of PLAN) out.push({ view, pts: zs.map(z => { const q = hullAt(h.stations, z)!; return [q.w * k, z] as const }) })
    out.push(...both(SIDES, zs.map(z => { const q = hullAt(h.stations, z)!; return [z, q.y + q.top * 0.42] as const })))
    out.push(...both(SIDES, zs.map(z => { const q = hullAt(h.stations, z)!; return [z, q.y - q.bot * 0.42] as const })))
    for (const z of h.joints) {
      const q = hullAt(h.stations, z)!
      out.push(...PLAN.map(view => ({ view, pts: joint([-q.w, z], [q.w, z]) })), ...both(SIDES, joint([z, q.y - q.bot], [z, q.y + q.top])))
    }
  }
  // Intake trunks and nacelles.
  for (const h of hulls) {
    if (h.main || h.stations[h.stations.length - 1]!.z - h.stations[0]!.z < 2.5 || !/Intake|Nacelle|Pod/.test(h.name)) continue
    const z0 = h.stations[0]!.z, z1 = h.stations[h.stations.length - 1]!.z
    for (let z = z0 + 0.7; z < z1 - 0.3; z += step * (0.75 + rand() * 0.3)) {
      const q = hullAt(h.stations, z)!, x = Math.abs(q.x)
      for (const s of [-1, 1]) out.push({ view: 'bottom', pts: [[s * (x - q.w * 0.92), z], [s * (x + q.w * 0.92), z]], rivets: true })
      const inner = Math.max(x - q.w * 0.92, mainAt(z)?.w ?? 0)
      if (x + q.w * 0.92 - inner > 0.15) for (const s of [-1, 1]) out.push({ view: 'top', pts: [[s * inner, z], [s * (x + q.w * 0.92), z]], rivets: true })
      out.push(...both(SIDES, [[z, q.y - q.bot * 0.88], [z, q.y + q.top * 0.7]], true))
    }
    const zs = h.stations.map(s => s.z)
    for (const s of [-1, 1]) out.push({ view: 'bottom', pts: zs.map(z => [s * Math.abs(hullAt(h.stations, z)!.x), z] as const) })
  }
  // Wings, tails and fins.
  for (const sf of shapes) {
    if (sf.kind !== 'surface') continue
    const lo = sf.stations[0]!.s, hi = sf.stations[sf.stations.length - 1]!.s, span = Math.abs(hi - lo)
    const add = (pts: P[], rivets = false) => out.push(...surfaceViews(sf, pts).map(v => ({ ...v, rivets })))
    const at = (t: number, f: number) => onSurface(sf, lo + (hi - lo) * t, f)
    let front = 0.07, back = 0.93
    for (const c of sf.controls) {
      if (c.from <= 0.001 && c.to >= 0.999) continue
      const s0 = c.s0 ?? lo, s1 = c.s1 ?? hi
      const le = c.from <= 0.001
      if (le) front = Math.max(front, c.to + 0.02); else back = Math.min(back, c.from - 0.02)
      const f = le ? c.to : c.from
      const mid = Array.from({ length: 5 }, (_, i) => onSurface(sf, s0 + (s1 - s0) * i / 4, f))
      add(mid)
      for (const s of [s0, s1]) add([onSurface(sf, s, f), onSurface(sf, s, le ? 0.01 : 0.99)])
    }
    if (span < 1) continue
    const line = (f: number, t0: number, t1: number) => Array.from({ length: 7 }, (_, i) => at(t0 + (t1 - t0) * i / 6, f))
    for (const k of span > 2.6 ? [0.05, 0.42, 0.78] : [0.15, 0.7]) add(line(front + (back - front) * k, 0.06, 0.95), true)
    const ribs = Math.max(1, Math.round(span / (o.ribStep ?? 1.15)))
    for (let i = 1; i <= ribs; i++) {
      const t = (i - 0.3 + rand() * 0.2) / ribs
      if (t > 0.96) continue
      add(o.serrated ? joint(at(t, front), at(t, back)) : [at(t, front), at(t, back)], !o.serrated)
      if (rand() < 0.65 && t + 0.6 / ribs < 0.95) {
        const f0 = front + (back - front) * (0.46 + rand() * 0.08), f1 = f0 + (back - front) * 0.22
        const a = t + 0.14 / ribs, b = t + 0.62 / ribs
        add([at(a, f0), at(b, f0), at(b, f1), at(a, f1), at(a, f0)], true)
      }
    }
  }
  return out
}

/** A band of colour along the outer edges of the wings and tails. */
export function edgeBands(shapes: readonly AirframeShape[], w: number, color: number, alpha: number): Stroke[] {
  return shapes.flatMap(sf => {
    if (sf.kind !== 'surface') return []
    const inset = (s: SurfaceStation, from: number) => { const { c } = stationAt(sf.stations, s.s); return from === 0 ? w / 2 / c : 1 - w / 2 / c }
    const edge = (from: number) => sf.stations.map(s => onSurface(sf, s.s, inset(s, from)))
    return [edge(0), edge(1)].flatMap(pts => surfaceViews(sf, pts)).map(v => ({ ...v, w, color, alpha, under: true }))
  })
}

/** Every joint as a filled seam, for skins sealed with tape or putty. */
export const seams = (lines: Line[], w: number, color: number, alpha: number): Stroke[] => lines.map(({ view, pts }) => ({ view, pts, w, color, alpha, under: true }))

// ── Noise and camouflage ─────────────────────────────────────────────────────

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export const smooth = (lo: number, hi: number, v: number) => { const t = clamp01((v - lo) / (hi - lo)); return t * t * (3 - 2 * t) }

const N = 256
let lattice: Float32Array | null = null
/** Smooth value noise in 0..1, one cell per unit. */
export function noise(x: number, y: number): number {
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

/** Random value of the stretched polygon a point falls in. */
function splinter(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y)
  const h = (i: number, j: number, k: number) => noise(i * 7 + seed * 13 + k * 31, j * 11 + k * 17)
  let best = Infinity, value = 0
  for (let j = iy - 1; j <= iy + 1; j++) for (let i = ix - 1; i <= ix + 1; i++) {
    const dx = i + 0.1 + 0.8 * h(i, j, 1) - x, dy = j + 0.1 + 0.8 * h(i, j, 2) - y
    // Skewed distance gives the polygons a common rake.
    const d = dx * dx + dy * dy * 0.45 + dx * dy * 0.5
    if (d < best) { best = d; value = h(i, j, 3) }
  }
  return value
}

export const rgb = (hex: number): [number, number, number] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]
const mixTo = (out: number[], c: readonly number[], k: number) => { for (let i = 0; i < 3; i++) out[i]! += (c[i]! - out[i]!) * k }

export interface CamoScheme {
  /** Upper-surface colours, with the pattern value above which each takes over. */
  tones: { color: number; above: number }[]
  pattern: 'soft' | 'splinter'
  /** Size of the patches, metres. */
  size: number
  seed: number
  under: number
  /** Height at which the flanks turn to the underside colour. */
  underY: number
  /** Sprayed edge width in pattern units (soft patterns). */
  edge?: number
  radome?: { z: number; color: number }
  /** Tone of the flanks and fins, instead of the pattern. */
  finTip?: { y: number; color: number }
  /** Unpainted metal: |x| range and start, with an upper limit on the flanks. */
  bare?: { x0: number; x1: number; z0: number; yMax: number; color: number }
}

/** Paint function for a patterned upper surface over a plain underside. */
export function camo(c: CamoScheme): PaintScheme['colour'] {
  const tones = c.tones.map(t => ({ rgb: rgb(t.color), above: t.above }))
  const under = rgb(c.under), dome = c.radome && rgb(c.radome.color), tip = c.finTip && rgb(c.finTip.color), bare = c.bare && rgb(c.bare.color)
  const edge = c.edge ?? 0.022
  return (view, a, b, out) => {
    const plan = isPlan(view), z = plan ? b : a
    // The flank pattern is the top one folded down over the shoulder.
    const x = plan ? a : (view === 'right' ? 1 : -1) * (1.1 + 0.5 - b)
    for (let i = 0; i < 3; i++) out[i] = tones[0]!.rgb[i]!
    if (view !== 'bottom') {
      const u = x / c.size + c.seed * 3.7, v = z / c.size + c.seed * 1.3
      const f = c.pattern === 'splinter' ? splinter(u, v, c.seed) : noise(u, v) * 0.72 + noise(u * 2.3 + 9, v * 2.3) * 0.28
      for (const t of tones.slice(1)) mixTo(out, t.rgb, c.pattern === 'splinter' ? (f > t.above ? 1 : 0) : smooth(t.above - edge, t.above + edge, f))
    }
    const wave = (noise(z * 0.8 + c.seed, 5.5) - 0.5) * 0.24
    const low = view === 'bottom' ? 1 : plan ? 0 : 1 - smooth(c.underY - 0.12, c.underY + 0.12, b + wave)
    if (low > 0) mixTo(out, under, low)
    if (bare && z > c.bare!.z0) {
      const across = Math.abs(a)
      const inside = plan ? across > c.bare!.x0 && across < c.bare!.x1 : b < c.bare!.yMax
      if (inside) { mixTo(out, bare, smooth(c.bare!.z0, c.bare!.z0 + 0.05, z)); const heat = 0.88 + 0.24 * noise(a * 3 + 5, b * 3); for (let i = 0; i < 3; i++) out[i]! *= heat }
    }
    if (tip && !plan && b > c.finTip!.y) mixTo(out, tip, 1)
    if (dome && z < c.radome!.z) mixTo(out, dome, 1)
  }
}

// ── Rasteriser ───────────────────────────────────────────────────────────────

function segDist(px: number, py: number, a: P, b: P): number {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const t = clamp01(((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1))
  return Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t)
}

interface Canvas { l: AtlasLayout; scale: number; W: number; H: number }
const canvas = (l: AtlasLayout, scale: number): Canvas => ({ l, scale, W: Math.round(l.w * scale), H: Math.round(l.h * scale) })

/** Visit every pixel near a polyline, inside its own view, with its antialiased coverage (0..1). */
function stroke(c: Canvas, view: View, pts: P[], w: number, hit: (i: number, cover: number) => void): void {
  const { l, scale, W, H } = c, r = l.views[view]
  const u0 = Math.ceil(r.u * scale), u1 = Math.min(W, Math.floor((r.u + r.w) * scale)) - 1
  const v0 = Math.ceil(r.v * scale), v1 = Math.min(H, Math.floor((r.v + r.h) * scale)) - 1
  for (let k = 0; k < pts.length - 1; k++) {
    const a = toAtlas(l, view, ...pts[k]!), b = toAtlas(l, view, ...pts[k + 1]!)
    const pad = w / 2 + 1 / scale
    const x0 = Math.max(u0, Math.floor((Math.min(a[0], b[0]) - pad) * scale)), x1 = Math.min(u1, Math.ceil((Math.max(a[0], b[0]) + pad) * scale))
    const y0 = Math.max(v0, Math.floor((Math.min(a[1], b[1]) - pad) * scale)), y1 = Math.min(v1, Math.ceil((Math.max(a[1], b[1]) + pad) * scale))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const cover = clamp01((w / 2 - segDist((x + 0.5) / scale, (y + 0.5) / scale, a, b)) * scale + 0.5)
      if (cover > 0) hit(y * W + x, cover)
    }
  }
}

function fillShape(c: Canvas, view: View, pts: P[], hit: (i: number, cover: number) => void): void {
  const q = pts.map(p => { const [u, v] = toAtlas(c.l, view, ...p); return [u * c.scale, v * c.scale] as const })
  const xs = q.map(p => p[0]), ys = q.map(p => p[1])
  const inside = (x: number, y: number) => {
    let odd = false
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      const [ax, ay] = q[i]!, [bx, by] = q[j]!
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd
    }
    return odd
  }
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(c.H - 1, Math.max(...ys)); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(c.W - 1, Math.max(...xs)); x++) {
      let n = 0
      for (const sx of [0.25, 0.75]) for (const sy of [0.25, 0.75]) if (inside(x + sx, y + sy)) n += 0.25
      if (n > 0) hit(y * c.W + x, n)
    }
  }
}

/** The painted atlas as sRGB bytes, first row at v = 0. */
export function paintPixels(scheme: PaintScheme, shapes: readonly AirframeShape[], l: AtlasLayout, scale = l.pxPerM): { data: Uint8Array<ArrayBuffer>; width: number; height: number } {
  const c = canvas(l, scale)
  const { W, H } = c, S = scale, b0 = l.bounds
  const px = new Uint8Array(W * H * 4).fill(255)
  const base = [0, 0, 0]
  for (const view of VIEWS) {
    const r = l.views[view], plan = isPlan(view)
    const u0 = Math.round(r.u * S), v0 = Math.round(r.v * S)
    const w = Math.min(W - u0, Math.round(r.w * S)), h = Math.min(H - v0, Math.round(r.h * S))
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = plan ? (i + 0.5) / S - b0.halfW : b0.z0 + (i + 0.5) / S
      const b = plan ? b0.z0 + (j + 0.5) / S : b0.yTop - (j + 0.5) / S
      const z = plan ? b : a, across = plan ? a : b
      scheme.colour(view, a, b, base)
      // Weathering: broad fading, streaks along the airflow, soot at the tail.
      let shade = 0.95 + 0.1 * noise(across * 1.3 + 40, z * 1.1 + 20)
      shade *= 0.965 + 0.07 * noise(across * 14 + 70, z * 0.8 + 5)
      const near = plan ? Math.abs(Math.abs(a) - scheme.soot.x) < scheme.soot.half : across < scheme.soot.yMax
      if (near) shade *= 1 - 0.28 * smooth(scheme.soot.z0, scheme.soot.z1, z)
      if (view === 'bottom') shade *= 1 - 0.12 * noise(across * 5 + 11, z * 0.5) * smooth(-3, 0, z)
      const o = ((v0 + j) * W + u0 + i) * 4
      for (let n = 0; n < 3; n++) px[o + n] = Math.min(255, base[n]! * shade)
    }
  }

  const toward = (hex: number, alpha: number) => { const q = rgb(hex); return (i: number, k: number) => { for (let n = 0; n < 3; n++) px[i * 4 + n]! += (q[n]! - px[i * 4 + n]!) * k * alpha } }
  const darken = (k: number) => (i: number, cover: number) => { for (let n = 0; n < 3; n++) px[i * 4 + n]! *= 1 - k * cover }
  for (const f of scheme.fills ?? []) fillShape(c, f.view, f.pts, toward(f.color, f.alpha ?? 1))
  const marks = scheme.strokes(shapes)
  const k = scheme.jointContrast ?? 1
  for (const s of marks) if (s.under) stroke(c, s.view, s.pts, s.w, toward(s.color, s.alpha ?? 1))
  for (const s of scheme.lines(shapes)) {
    stroke(c, s.view, s.pts, 0.07, darken(0.035 * k)) // grime around the joint
    stroke(c, s.view, s.pts, 0.014, darken(0.34 * k))
  }
  for (const s of marks) if (!s.under) stroke(c, s.view, s.pts, s.w, toward(s.color, s.alpha ?? 1))
  for (const m of scheme.badges(shapes)) paintBadge(c, m, toward)
  return { data: px, width: W, height: H }
}

function paintBadge(c: Canvas, m: Badge, toward: (hex: number, alpha: number) => (i: number, k: number) => void): void {
  const { l, scale: S, W } = c
  const [cu, cv] = toAtlas(l, m.view, ...m.at)
  const [tu, tv] = toAtlas(l, m.view, m.at[0] + m.up[0], m.at[1] + m.up[1])
  const ux = tu - cu, uy = tv - cv
  const R = m.r
  const inStar = (x: number, y: number, r: number) => {
    // Five-pointed star, tip along +y: fold into one arm.
    const step = Math.PI * 2 / 5
    let a = Math.atan2(x, y)
    a = Math.abs(a - Math.round(a / step) * step)
    const rad = Math.hypot(x, y), inner = r * 0.382
    const ax = Math.sin(a) * rad, ay = Math.cos(a) * rad
    const ix = Math.sin(step / 2) * inner, iy = Math.cos(step / 2) * inner
    return ax * (r - iy) + ay * ix <= ix * r
  }
  const layers: { hex: number; alpha: number; inside: (x: number, y: number) => boolean }[] = m.kind === 'russian'
    ? [
      { hex: 0x2b3f7a, alpha: 0.95, inside: (x, y) => inStar(x, y, R * 1.34) },
      { hex: 0xdadcd6, alpha: 0.95, inside: (x, y) => inStar(x, y, R * 1.2) },
      { hex: 0xa8201f, alpha: 0.95, inside: (x, y) => inStar(x, y, R) },
    ]
    : [{
      hex: INK, alpha: 0.85, inside: (x, y) => {
        const disc = Math.hypot(x, y) <= R
        const ax = Math.abs(x), top = R * 0.31, bot = -R * 0.19
        const bar = !disc && ax <= R * 2 && y <= top && y >= bot
        const edge = R * 0.1
        return (disc && !inStar(x, y, R)) || (bar && (ax > R * 2 - edge || y > top - edge || y < bot + edge))
      },
    }]
  // Sample about the exact centre, so thin rims come out even.
  const px = Math.round(cu * S), py = Math.round(cv * S), offU = cu * S - px, offV = cv * S - py
  const reach = Math.ceil(R * 2.2 * S)
  for (const layer of layers) {
    const hit = toward(layer.hex, layer.alpha)
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      let cover = 0
      for (const sx of [0.25, 0.75]) for (const sy of [0.25, 0.75]) {
        const dx = (i + sx - offU) / S, dy = (j + sy - offV) / S
        if (layer.inside(dx * uy - dy * ux, dx * ux + dy * uy)) cover += 0.25
      }
      if (cover > 0) hit((py + j) * W + px + i, cover)
    }
  }
}

/** Panel lines and rivets as 8-bit height (128 = skin) for the Blender bake. */
export function paintHeight(scheme: PaintScheme, shapes: readonly AirframeShape[], l: AtlasLayout, scale: number): { data: Uint8Array; width: number; height: number } {
  const c = canvas(l, scale)
  const data = new Uint8Array(c.W * c.H).fill(128)
  const lines = scheme.lines(shapes)
  for (const s of lines) if (s.rivets) {
    for (let k = 0; k < s.pts.length - 1; k++) {
      const a = s.pts[k]!, b = s.pts[k + 1]!
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const nx = -(b[1] - a[1]) / len * 0.035, ny = (b[0] - a[0]) / len * 0.035
      for (let d = 0.05; d < len - 0.03; d += 0.075) for (const side of [-1, 1]) {
        const p: P = [a[0] + (b[0] - a[0]) * d / len + nx * side, a[1] + (b[1] - a[1]) * d / len + ny * side]
        stroke(c, s.view, [p, p], 0.016, (i, k2) => { data[i] = Math.max(data[i]!, 128 + 60 * k2) })
      }
    }
  }
  for (const s of lines) stroke(c, s.view, s.pts, 0.016, (i, k) => { data[i] = Math.min(data[i]!, 128 - 128 * k) })
  return { data, width: c.W, height: c.H }
}
