import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MunitionSkin } from './MunitionSkin'

/**
 * Builds munition shapes and lays all of them out on one shared atlas.
 *
 * Model space: long axis +Z with the nose forward, +Y up, metres; `z` is measured
 * from the tail while building and the finished shape is centred. Angles round the
 * body start at the keel: 0 down, 90 at +X, 180 up, 270 at -X.
 */
export interface Island {
  key: string
  w: number
  h: number
  /** Texture density against the rest of the atlas. */
  scale: number
  wrap: boolean
  along(z: number): number
  paint(s: MunitionSkin): void
  /** One flat colour: a few pixels, and nothing baked into it. */
  swatch: boolean
}

export type Profile = readonly (readonly [r: number, z: number])[]
export interface FinStation { /** Distance from the body's axis. */ s: number; /** Trailing and leading edge. */ z0: number; z1: number; /** Thickness. */ t: number }

export interface MunitionShape {
  paint: THREE.BufferGeometry
  glass: THREE.BufferGeometry | null
  length: number
  radius: number
  /** Nozzle exit plane, from the centre. */
  tailZ: number
}

type V3 = readonly [number, number, number]
/** A point of a profile: radius, station, distance along the surface and shading normal. */
interface Row { r: number; z: number; s: number; nr: number; nz: number }
const RAD = Math.PI / 180
const CREASE = Math.cos(38 * RAD)

/** Tangent-ogive nose from `z0` (radius `r`) to a rounded tip of radius `tip` at `z1`. */
export function ogive(r: number, z0: number, z1: number, tip = 0, steps = 10): [number, number][] {
  const len = z1 - z0, rho = (r * r + len * len) / (2 * r)
  // How far along the curve its radius falls to the tip's; the rest is a rounded cap.
  const reach = Math.sqrt(rho * rho - (tip + rho - r) ** 2), round = tip * 0.8
  const out: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    // Closer together toward the tip, where the curve is tightest.
    const x = reach * (1 - (1 - i / steps) ** 1.35)
    out.push([i === steps ? tip : Math.sqrt(rho * rho - x * x) + r - rho, z0 + x / reach * (len - round)])
  }
  if (tip > 0) for (const a of [30, 60, 90]) out.push([a === 90 ? 0 : tip * Math.cos(a * RAD), z1 - round + round * Math.sin(a * RAD)])
  return out
}

/** Rounded nose or tail: a quarter ellipse. */
export function cap(r: number, z0: number, z1: number, steps = 6): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = i / steps * Math.PI / 2
    return [Math.max(0, r * Math.cos(a)), z0 + (z1 - z0) * Math.sin(a)]
  })
}

export class MunitionBuilder {
  private readonly pos: number[] = []
  private readonly nor: number[] = []
  /** Metres on the island; turned into atlas coordinates once the atlas is packed. */
  private readonly uv: number[] = []
  private readonly on: string[] = []
  private readonly glassParts: { pos: number[]; nor: number[] } = { pos: [], nor: [] }

  constructor(readonly length: number, readonly radius: number, private readonly islands: Map<string, Island>) {}

  private island(i: Omit<Island, 'scale' | 'swatch'> & { scale?: number; swatch?: boolean }): string {
    if (!this.islands.has(i.key)) this.islands.set(i.key, { scale: 1, swatch: false, ...i })
    return i.key
  }

  /** A plain colour from the atlas. */
  private swatch(color: number, rough: number, metal: number): string {
    return this.island({
      key: `#${color.toString(16)}/${rough}/${metal}`, w: 0, h: 0, wrap: false, swatch: true, along: z => z,
      paint: s => { s.base(color, rough, metal) },
    })
  }

  private vertex(key: string, p: V3, n: V3, u: number, v: number): void {
    this.pos.push(...p); this.nor.push(...n); this.uv.push(u, v); this.on.push(key)
  }

  private quad(key: string, p: readonly V3[], n: readonly V3[], uv: readonly (readonly [number, number])[]): void {
    for (const i of p.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) this.vertex(key, p[i]!, n[i]!, ...uv[i]!)
  }

  /** Radius and shading normal along a profile, split where it turns sharply. */
  private static rows(profile: Profile): [Row, Row][] {
    const segs: [Row, Row][] = []
    let s = 0
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, z0] = profile[i]!, [r1, z1] = profile[i + 1]!
      const len = Math.hypot(r1 - r0, z1 - z0)
      if (len < 1e-7) continue
      const nr = (z1 - z0) / len, nz = -(r1 - r0) / len
      segs.push([{ r: r0, z: z0, s, nr, nz }, { r: r1, z: z1, s: s + len, nr, nz }])
      s += len
    }
    const flat = segs.map(([a]) => ({ nr: a.nr, nz: a.nz }))
    for (let i = 0; i < segs.length - 1; i++) {
      const a = segs[i]![1], b = segs[i + 1]![0]
      // `a` may already lean toward this joint's far side; the plain slopes decide.
      if (flat[i]!.nr * flat[i + 1]!.nr + flat[i]!.nz * flat[i + 1]!.nz < CREASE) continue
      const nr = flat[i]!.nr + flat[i + 1]!.nr, nz = flat[i]!.nz + flat[i + 1]!.nz, l = Math.hypot(nr, nz) || 1
      a.nr = b.nr = nr / l; a.nz = b.nz = nz / l
    }
    return segs
  }

  private revolve(profile: Profile, segments: number, at: readonly [number, number], add: (p: V3[], n: V3[], uv: [number, number][]) => void): void {
    for (const [a, b] of MunitionBuilder.rows(profile)) {
      for (let i = 0; i < segments; i++) {
        const f0 = i / segments, f1 = (i + 1) / segments
        const at3 = (q: Row, f: number): V3 => [at[0] + q.r * Math.sin(f * 2 * Math.PI), at[1] - q.r * Math.cos(f * 2 * Math.PI), q.z]
        const n3 = (q: Row, f: number): V3 => [q.nr * Math.sin(f * 2 * Math.PI), -q.nr * Math.cos(f * 2 * Math.PI), q.nz]
        const c = [[a, f0], [a, f1], [b, f1], [b, f0]] as const
        const use = a.r < 1e-6 ? [c[0], c[2], c[3]] : b.r < 1e-6 ? [c[0], c[1], c[2]] : [...c]
        add(use.map(([q, f]) => at3(q, f)), use.map(([q, f]) => n3(q, f)), use.map(([q, f]) => [q.s, f]))
      }
    }
  }

  /** The painted body: a profile of (radius, station) from tail to nose, turned round the axis. */
  body(key: string, profile: Profile, paint: Island['paint'], o: { segments?: number; scale?: number } = {}): this {
    const rows = MunitionBuilder.rows(profile), last = rows[rows.length - 1]![1]
    const h = 2 * Math.PI * Math.max(...profile.map(p => p[0]))
    this.island({
      key, w: last.s, h, wrap: true, paint, ...(o.scale ? { scale: o.scale } : {}),
      along: z => {
        for (const [a, b] of rows) if (z <= b.z && b.z > a.z) return a.s + (b.s - a.s) * (z - a.z) / (b.z - a.z)
        return last.s
      },
    })
    this.revolve(profile, o.segments ?? 24, [0, 0], (p, n, uv) => this.quad(key, p, n, uv.map(([s, f]) => [s, f * h] as const)))
    return this
  }

  /** A turned part in one colour: nozzle, tube, fuze. */
  turned(profile: Profile, color: number, o: { segments?: number; at?: readonly [number, number]; rough?: number; metal?: number } = {}): this {
    const key = this.swatch(color, o.rough ?? 0.6, o.metal ?? 0)
    this.revolve(profile, o.segments ?? 16, o.at ?? [0, 0], (p, n) => this.quad(key, p, n, p.map(() => [0, 0] as const)))
    return this
  }

  /** Seeker dome or window glass, turned about an axis parallel to the body's. */
  dome(profile: Profile, segments = 20, at: readonly [number, number] = [0, 0]): this {
    this.revolve(profile, segments, at, (p, n) => {
      for (const i of p.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) { this.glassParts.pos.push(...p[i]!); this.glassParts.nor.push(...n[i]!) }
    })
    return this
  }

  /** Fins with a bevelled section through `stations`, repeated at each angle. */
  fins(key: string, stations: readonly FinStation[], angles: readonly number[], paint: Island['paint'], o: { scale?: number; at?: readonly [number, number] } = {}): this {
    const z0 = Math.min(...stations.map(f => f.z0)), z1 = Math.max(...stations.map(f => f.z1))
    const s0 = stations[0]!.s, [ox, oy] = o.at ?? [0, 0]
    this.island({ key, w: z1 - z0, h: stations[stations.length - 1]!.s - s0, wrap: false, along: z => z - z0, paint, ...(o.scale ? { scale: o.scale } : {}) })
    // Leading edge, two flats and trailing edge, up one side and back down the other.
    const section = ({ z0: a, z1: b, t }: FinStation): [number, number][] => {
      const c = b - a, fore = Math.min(c * 0.3, t * 2.4 + 0.004), aft = Math.min(c * 0.25, t * 1.4 + 0.003)
      return [[b, 0], [b - fore, t / 2], [a + aft, t / 2], [a, 0], [a + aft, -t / 2], [b - fore, -t / 2]]
    }
    for (const deg of angles) {
      const sn = Math.sin(deg * RAD), cs = Math.cos(deg * RAD)
      const at = (s: number, [z, t]: readonly [number, number]): V3 => [ox + sn * s + cs * t, oy - cs * s + sn * t, z]
      const flat = (p: readonly V3[], uv: readonly (readonly [number, number])[]) => {
        const v = p.map(q => new THREE.Vector3(...q))
        const n = v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!))
        if (n.lengthSq() < 1e-16) return
        n.normalize()
        this.quad(key, p, p.map(() => [n.x, n.y, n.z] as const), uv)
      }
      for (let k = 0; k < stations.length - 1; k++) {
        const a = stations[k]!, b = stations[k + 1]!, pa = section(a), pb = section(b)
        for (let i = 0; i < 6; i++) {
          const j = (i + 1) % 6, c = [[a, pa[i]!], [b, pb[i]!], [b, pb[j]!], [a, pa[j]!]] as const
          flat(c.map(([f, q]) => at(f.s, q)), c.map(([f, q]) => [q[0] - z0, f.s - s0] as const))
        }
      }
      const tip = stations[stations.length - 1]!, pt = section(tip)
      for (const f of [[0, 5, 1], [1, 5, 4, 2], [2, 4, 3]]) flat(f.map(i => at(tip.s, pt[i]!)), f.map(i => [pt[i]![0] - z0, tip.s - s0] as const))
    }
    return this
  }

  /** A long part with a chamfered box section: rail, rack beam, cable cover. */
  beam(key: string, stations: readonly { z: number; w: number; h: number; y: number }[], paint: Island['paint'], o: { chamfer?: number; scale?: number; /** Sideways offset. */ x?: number } = {}): this {
    const ox = o.x ?? 0
    const ring = (q: typeof stations[number]): [number, number][] => {
      const w = q.w / 2, h = q.h / 2, c = Math.min(o.chamfer ?? 0.012, w * 0.6, h * 0.6)
      const half: [number, number][] = [[0, -h], [w - c, -h], [w, -h + c], [w, h - c], [w - c, h], [0, h]]
      return [...half, ...half.slice(1, 5).reverse().map(([x, y]) => [-x, y] as [number, number]), [0, -h]]
    }
    const big = ring(stations.reduce((a, b) => a.w + a.h > b.w + b.h ? a : b))
    const at = big.map(() => 0)
    for (let i = 1; i < big.length; i++) at[i] = at[i - 1]! + Math.hypot(big[i]![0] - big[i - 1]![0], big[i]![1] - big[i - 1]![1])
    const z0 = stations[0]!.z, w = stations[stations.length - 1]!.z - z0, h = at[at.length - 1]!
    this.island({ key, w, h, wrap: true, along: z => z - z0, paint, ...(o.scale ? { scale: o.scale } : {}) })
    const known = this.islands.get(key)!, stretch = known.w / w, around = known.h / h
    const face = (p: readonly V3[], uv: readonly (readonly [number, number])[]) => {
      const v = p.map(q => new THREE.Vector3(...q)), n = v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!)).normalize()
      this.quad(key, p, p.map(() => [n.x, n.y, n.z] as const), uv)
    }
    for (let k = 0; k < stations.length - 1; k++) {
      const a = stations[k]!, b = stations[k + 1]!, ra = ring(a), rb = ring(b)
      for (let i = 0; i < ra.length - 1; i++) {
        const c = [[a, ra[i]!, i], [a, ra[i + 1]!, i + 1], [b, rb[i + 1]!, i + 1], [b, rb[i]!, i]] as const
        face(c.map(([q, [x, y]]) => [ox + x, q.y + y, q.z] as const), c.map(([q, , j]) => [(q.z - z0) * stretch, at[j]! * around] as const))
      }
    }
    for (const [q, s] of [[stations[0]!, -1], [stations[stations.length - 1]!, 1]] as const) {
      const r = ring(q).slice(0, -1)
      for (let i = 1; i < r.length - 1; i++) {
        const f = s > 0 ? [0, i, i + 1] : [0, i + 1, i]
        face(f.map(j => [ox + r[j]![0], q.y + r[j]![1], q.z] as const), f.map(() => [(q.z - z0) * stretch, 0.001] as const))
      }
    }
    return this
  }

  /** Any other small part, in one colour. */
  part(geo: THREE.BufferGeometry, color: number, o: { at?: V3; rot?: V3; /** Then turned round the body's axis. */ roll?: number; rough?: number; metal?: number } = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    if (o.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.rot)))
    if (o.at) g.translate(...o.at)
    if (o.roll) g.rotateZ(o.roll * RAD)
    const key = this.swatch(color, o.rough ?? 0.55, o.metal ?? 0), p = g.getAttribute('position'), n = g.getAttribute('normal')
    for (let i = 0; i < p.count; i++) this.vertex(key, [p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], 0, 0)
    g.dispose(); geo.dispose()
    return this
  }

  box(size: V3, at: V3, color: number, o: { rot?: V3; roll?: number; rough?: number; metal?: number } = {}): this {
    return this.part(new THREE.BoxGeometry(...size), color, { at, ...o })
  }

  finish(atlas: (key: string) => { x: number; y: number; k: number }): MunitionShape {
    const uv = new Float32Array(this.uv.length), z = this.length / 2
    this.on.forEach((key, i) => {
      const a = atlas(key)
      uv[i * 2] = a.x + this.uv[i * 2]! * a.k
      uv[i * 2 + 1] = a.y + this.uv[i * 2 + 1]! * a.k
    })
    const make = (pos: number[], nor: number[], uvs?: Float32Array) => {
      let g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
      if (uvs) g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
      g = mergeVertices(g, 1e-5)
      g.translate(0, 0, -z)
      g.computeBoundingSphere()
      return g
    }
    return {
      paint: make(this.pos, this.nor, uv),
      glass: this.glassParts.pos.length ? make(this.glassParts.pos, this.glassParts.nor) : null,
      length: this.length, radius: this.radius, tailZ: -z,
    }
  }

}

// ── Atlas ────────────────────────────────────────────────────────────────────

export const ATLAS = 2048
/** Bleed round every island, pixels at full size. */
const PAD = 4
const SWATCH = 4

export interface Placed { island: Island; /** Pixels, bleed included. */ x: number; y: number; w: number; h: number; pxPerM: number }

/** Lay the islands out in rows at the highest density that fits. */
export function packAtlas(islands: Iterable<Island>): Map<string, Placed> {
  const all = [...islands]
  for (let density = 700; density > 40; density *= 0.985) {
    const boxes = all.map(island => {
      const k = density * island.scale
      const px = (m: number) => island.swatch ? SWATCH : Math.max(SWATCH, Math.ceil(m * k))
      return { island, w: px(island.w) + PAD * 2, h: px(island.h) + PAD * 2, x: 0, y: 0, pxPerM: k }
    }).sort((a, b) => b.h - a.h || b.w - a.w || (a.island.key < b.island.key ? -1 : 1))
    if (boxes.some(b => b.w > ATLAS)) continue
    // First row with room; rows are only ever as tall as their first box.
    const rows: { y: number; h: number; x: number }[] = []
    let y = 0
    for (const b of boxes) {
      let row = rows.find(r => r.x + b.w <= ATLAS && b.h <= r.h)
      if (!row) { row = { y, h: b.h, x: 0 }; rows.push(row); y += b.h }
      b.x = row.x; b.y = row.y
      row.x += b.w
    }
    if (y <= ATLAS) return new Map(boxes.map(b => [b.island.key, b]))
  }
  throw new Error('munition atlas does not fit')
}

/** Island metres to 0..1 atlas coordinates, first row at v = 0. */
export function atlasMap(p: Placed): { x: number; y: number; k: number } {
  const mid = p.island.swatch ? SWATCH / 2 : 0
  return { x: (p.x + PAD + mid) / ATLAS, y: (p.y + PAD + mid) / ATLAS, k: p.pxPerM / ATLAS }
}

export interface AtlasPixels { size: number; /** sRGB, opaque. */ color: Uint8Array<ArrayBuffer>; /** Surface height, 128 = skin. */ height: Uint8Array; /** Roughness and metalness pairs. */ surface: Uint8Array }

/** Paint the whole atlas, at a fraction of full size if asked. */
export function paintAtlas(placed: ReadonlyMap<string, Placed>, divide = 1): AtlasPixels {
  const size = ATLAS / divide, n = size * size
  const out: AtlasPixels = { size, color: new Uint8Array(n * 4).fill(255), height: new Uint8Array(n).fill(128), surface: new Uint8Array(n * 2) }
  for (let i = 0; i < n; i++) { out.color[i * 4] = out.color[i * 4 + 1] = out.color[i * 4 + 2] = 120; out.surface[i * 2] = 150 }
  let seed = 0
  for (const { island, x, y, w, h, pxPerM } of placed.values()) {
    const skin = new MunitionSkin(island, pxPerM / divide, PAD / divide, [w / divide - 2 * PAD / divide, h / divide - 2 * PAD / divide].map(Math.ceil) as [number, number], ++seed * 7.3)
    island.paint(skin)
    const x0 = Math.floor(x / divide), y0 = Math.floor(y / divide)
    for (let j = 0; j < Math.min(skin.H, size - y0); j++) for (let i = 0; i < Math.min(skin.W, size - x0); i++) {
      const s = j * skin.W + i, o = (y0 + j) * size + x0 + i
      for (let c = 0; c < 3; c++) out.color[o * 4 + c] = Math.round(skin.rgb[s * 3 + c]!)
      out.height[o] = Math.round(128 + skin.height[s]! * 127)
      out.surface[o * 2] = Math.round(skin.rough[s]! * 255)
      out.surface[o * 2 + 1] = Math.round(skin.metal[s]! * 255)
    }
  }
  return out
}
