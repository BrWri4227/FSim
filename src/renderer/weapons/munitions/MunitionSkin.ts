import { GLYPHS, noise, rgb, smooth } from '../../aircraftmodels/core/JetPaint'

/**
 * Paints one patch ("island") of the munition atlas: colour, surface height,
 * roughness and metalness, all at once, so a painted joint and its groove
 * always line up. Coordinates are metres on the part itself:
 *  - a body is unrolled: `z` runs from the tail to the nose and `deg` round it,
 *    from 0 at the keel through 90 (+X) and 180 (the top) to 270 (-X);
 *  - a fin or other flat part is seen side on: `z` along the chord, `y` along the span.
 */
export interface SkinShape {
  /** Size on the part, metres: along the axis, then round the body or along the span. */
  w: number
  h: number
  /** Unrolled body: the edges at y = 0 and y = h meet. */
  wrap: boolean
  /** Axial station to distance along the surface; the two part company on a blunt nose. */
  along(z: number): number
}

export interface Mark { color?: number; alpha?: number; rough?: number; metal?: number; /** -1 (groove) to 1 (proud). */ height?: number }

export const INK = 0x2b2f33
export const YELLOW = 0xd9ad24
export const BROWN = 0x6f4526

export class MunitionSkin {
  /** Size in pixels including the bleed margin. */
  readonly W: number
  readonly H: number
  readonly rgb: Float32Array
  readonly height: Float32Array
  readonly rough: Float32Array
  readonly metal: Float32Array

  constructor(readonly shape: SkinShape, readonly pxPerM: number, readonly pad: number, inner: readonly [number, number], private readonly seed: number) {
    this.W = inner[0] + pad * 2
    this.H = inner[1] + pad * 2
    const n = this.W * this.H
    this.rgb = new Float32Array(n * 3).fill(128)
    this.height = new Float32Array(n)
    this.rough = new Float32Array(n).fill(0.6)
    this.metal = new Float32Array(n)
  }

  /** Surface height above the keel for an angle round the body. */
  private y(deg: number): number { return this.shape.wrap ? deg / 360 * this.shape.h : deg }

  private put(i: number, k: number, m: Mark): void {
    const a = k * (m.alpha ?? 1)
    if (m.color !== undefined) { const c = rgb(m.color); for (let n = 0; n < 3; n++) this.rgb[i * 3 + n]! += (c[n]! - this.rgb[i * 3 + n]!) * a }
    if (m.rough !== undefined) this.rough[i]! += (m.rough - this.rough[i]!) * a
    if (m.metal !== undefined) this.metal[i]! += (m.metal - this.metal[i]!) * a
    if (m.height !== undefined) {
      const h = this.height[i]!, v = m.height * k
      this.height[i] = m.height < 0 ? Math.min(h, v) : Math.max(h, v)
    }
  }

  /** Visit the pixels of a box (surface metres) with how much of each is covered. */
  private box(x0: number, x1: number, y0: number, y1: number, cover: (x: number, y: number) => number, m: Mark): void {
    const S = this.pxPerM, p = this.pad
    for (const turn of this.shape.wrap ? [-this.shape.h, 0, this.shape.h] : [0]) {
      const i0 = Math.max(0, Math.floor(x0 * S + p - 1)), i1 = Math.min(this.W - 1, Math.ceil(x1 * S + p + 1))
      const j0 = Math.max(0, Math.floor((y0 + turn) * S + p - 1)), j1 = Math.min(this.H - 1, Math.ceil((y1 + turn) * S + p + 1))
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = cover((i - p + 0.5) / S, (j - p + 0.5) / S - turn)
        if (k > 0) this.put(j * this.W + i, Math.min(1, k), m)
      }
    }
  }

  /** The whole patch. */
  base(color: number, rough = 0.6, metal = 0): this {
    const m = { color, rough, metal }
    for (let i = 0; i < this.W * this.H; i++) this.put(i, 1, m)
    return this
  }

  /** A block between two stations and two angles (or spans). */
  block(z0: number, z1: number, a0: number, a1: number, m: Mark): this {
    // Paint that reaches either end carries on into the bleed margin.
    const a = this.shape.along(z0), b = this.shape.along(z1), x0 = a < 1e-6 ? -1 : a, x1 = b > this.shape.w - 1e-6 ? b + 1 : b
    const y0 = this.y(a0), y1 = this.y(a1), S = this.pxPerM
    const edge = (v: number, lo: number, hi: number) => Math.min(1, Math.max(0, Math.min(v - lo, hi - v) * S + 0.5))
    this.box(x0, x1, y0, y1, (x, y) => edge(x, x0, x1) * edge(y, y0, y1), m)
    return this
  }

  /** A painted ring round the body, or a stripe across a fin. */
  band(z0: number, z1: number, m: Mark | number): this {
    const mark = typeof m === 'number' ? { color: m } : m
    return this.shape.wrap ? this.block(z0, z1, -5, 365, mark) : this.block(z0, z1, -1, this.shape.h + 1, mark)
  }

  private stroke(pts: readonly (readonly [number, number])[], w: number, m: Mark): void {
    const S = this.pxPerM
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, ay] = pts[k]!, [bx, by] = pts[k + 1]!
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1
      this.box(Math.min(ax, bx) - w / 2, Math.max(ax, bx) + w / 2, Math.min(ay, by) - w / 2, Math.max(ay, by) + w / 2, (x, y) => {
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2))
        return (w / 2 - Math.hypot(x - ax - dx * t, y - ay - dy * t)) * S + 0.5
      }, m)
    }
  }

  /** A joint in the skin along a line of (station, angle or span) points: a groove with grime round it. */
  joint(pts: readonly (readonly [number, number])[], w = 0.005): this {
    const line = pts.map(([z, a]) => [this.shape.along(z), this.y(a)] as const)
    this.stroke(line, w * 3.4, { color: 0x14130f, alpha: 0.1 })
    this.stroke(line, w, { color: 0x0c0c0b, alpha: 0.55, height: -1, rough: 0.85 })
    return this
  }

  /** Joints round the body; with `screws`, a row of that many fasteners each side. */
  rings(zs: readonly number[], screws = 0): this {
    for (const z of zs) {
      this.joint(this.shape.wrap ? [[z, 0], [z, 180], [z, 360]] : [[z, 0], [z, this.shape.h]])
      for (let i = 0; i < screws; i++) for (const s of [-1, 1]) this.screw(z + s * 0.016, (i + 0.5) / screws * 360)
    }
    return this
  }

  screw(z: number, a: number, r = 0.003): this {
    const x = this.shape.along(z), y = this.y(a)
    this.stroke([[x, y], [x, y]], r * 2 + 0.003, { color: 0x1c1b18, alpha: 0.22 })
    this.stroke([[x, y], [x, y]], r * 2, { color: 0x8d8f90, alpha: 0.45, metal: 0.5, rough: 0.45, height: 0.45 })
    return this
  }

  /** A removable panel with fasteners at its corners and along its edges. */
  hatch(z0: number, z1: number, a0: number, a1: number): this {
    this.joint([[z0, a0], [z1, a0], [z1, a1], [z0, a1], [z0, a0]], 0.004)
    const n = Math.max(1, Math.round((z1 - z0) / 0.07)), da = (a1 - a0) * 0.14
    for (let i = 0; i <= n; i++) for (const a of [a0 + da, a1 - da]) this.screw(z0 + 0.012 + (z1 - z0 - 0.024) * i / n, a, 0.0028)
    return this
  }

  /**
   * Stencilled lettering centred on a point. On a body it reads upright from
   * whichever side it is on; near the keel or the top it reads from the left.
   */
  text(s: string, z: number, a: number, size: number, m: Mark | number = INK): this {
    const mark: Mark = { alpha: 0.9, ...(typeof m === 'number' ? { color: m } : m) }
    const starboard = !this.shape.wrap || (a % 360) < 180
    const dir = this.shape.wrap && !starboard ? 1 : -1, up = -dir
    const k = size / 6, width = s.length * 5.4 - 1.4
    const x0 = this.shape.along(z), y0 = this.y(a)
    ;[...s].forEach((ch, i) => {
      if (ch !== ' ' && !GLYPHS[ch]) throw new Error(`no glyph for "${ch}"`)
      for (const line of GLYPHS[ch] ?? []) {
        this.stroke(line.map(([gx, gy]) => [x0 + dir * (gx + i * 5.4 - width / 2) * k, y0 + up * (gy - 3) * k] as const), size * 0.16, mark)
      }
    })
    return this
  }

  /** The same words on both flanks. */
  sides(s: string, z: number, size: number, m: Mark | number = INK, lift = 0): this {
    return this.text(s, z, 90 + lift, size, m).text(s, z, 270 - lift, size, m)
  }

  /** Handling wear: faded and streaked paint, scuffs down to the primer, dirt in the joints. */
  weather(amount = 1, chipped = 0xa9aba8): this {
    const S = this.pxPerM, chip = rgb(chipped), h = this.shape.h
    for (let j = 0; j < this.H; j++) for (let i = 0; i < this.W; i++) {
      const o = j * this.W + i, x = (i - this.pad + 0.5) / S
      let y = (j - this.pad + 0.5) / S
      // Mirrored about the keel, so the pattern meets itself where the body closes.
      if (this.shape.wrap) y = Math.abs(((y % h) + h) % h - h / 2)
      const s = this.seed
      let shade = 1 + amount * (0.13 * (noise(x * 2.3 + s, y * 9 + s) - 0.5) + 0.1 * (noise(x * 3 + s, y * 60 + 9) - 0.5) + 0.05 * (noise(x * 34, y * 34 + s) - 0.5))
      const scuff = smooth(0.8, 0.9, noise(x * 26 + s * 3, y * 80 + 3) * 0.72 + noise(x * 5 + s, y * 7) * 0.36) * amount
      if (scuff > 0 && this.metal[o]! < 0.5) {
        for (let n = 0; n < 3; n++) this.rgb[o * 3 + n]! += (chip[n]! - this.rgb[o * 3 + n]!) * scuff * 0.3
        shade *= 1 - 0.05 * scuff
      }
      for (let n = 0; n < 3; n++) this.rgb[o * 3 + n] = Math.min(255, Math.max(0, this.rgb[o * 3 + n]! * shade))
      this.rough[o] = Math.min(1, Math.max(0.05, this.rough[o]! + amount * 0.16 * (noise(x * 12 + 4, y * 22 + s) - 0.5)))
    }
    return this
  }

  /** Heat-blued bare metal toward the tail, for motor nozzles and jetavators. */
  scorch(z0: number, z1: number, k = 0.7): this {
    const a = this.shape.along(z0), b = this.shape.along(z1)
    for (let j = 0; j < this.H; j++) for (let i = 0; i < this.W; i++) {
      const f = 1 - smooth(a, b, (i - this.pad + 0.5) / this.pxPerM)
      if (f > 0) this.put(j * this.W + i, f * k, { color: 0x2a2623, rough: 0.8 })
    }
    return this
  }
}
