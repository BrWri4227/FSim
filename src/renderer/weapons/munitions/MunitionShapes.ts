import * as THREE from 'three'
import { cap, ogive, type FinStation, type Island, type MunitionBuilder, type Profile } from './MunitionKit'
import { BROWN, INK, YELLOW, type MunitionSkin } from './MunitionSkin'

/**
 * Every munition, pod and tank, plus the rails, pylons and racks that carry them.
 * Sizes follow published figures; stations are metres from the tail.
 */
export interface MunitionDef { length: number; radius: number; build(b: MunitionBuilder): void }

const X4 = [45, 135, 225, 315] as const
const STEEL = 0x8a8c8d, DARK = 0x1d1f21, BLACK = 0x0b0b0c, RED = 0xa3302a
type Paint = Island['paint']

// ── Shared parts ─────────────────────────────────────────────────────────────

/** Four-sided fin from a root and a tip chord, set back by `sweep` at the tip. */
const fin = (r: number, span: number, z: number, root: number, tip: number, sweep: number, t: number): FinStation[] => [
  { s: r - 0.006, z0: z, z1: z + root, t },
  { s: r + span, z0: z + root - sweep - tip, z1: z + root - sweep, t: t * 0.6 },
]

const finPaint = (color: number, o: { rough?: number; edge?: number; metal?: number; extra?: Paint } = {}): Paint => s => {
  s.base(color, o.rough ?? 0.5, o.metal ?? 0)
  // Rubbed edges along the root and the tip.
  s.block(-9, 9, s.shape.h - 0.006, s.shape.h + 1, { color: o.edge ?? 0x9b9d9c, alpha: 0.55, metal: 0.4, rough: 0.45 })
  s.block(-9, 9, -1, 0.012, { color: 0x15140f, alpha: 0.3 })
  o.extra?.(s)
  s.weather(1.1)
}

/** Rocket motor exit: lip, cone and throat. */
function nozzle(b: MunitionBuilder, r: number, exit = 0.66): void {
  b.turned([[0, 0.15], [r * 0.24, 0.15], [r * exit * 0.92, -0.02], [r * exit, -0.02], [r * (exit + 0.05), 0.012]], 0x3a3632, { segments: 18, rough: 0.55, metal: 0.8 })
  b.turned([[0, 0.12], [r * 0.3, 0.12]], BLACK, { segments: 12, rough: 1 })
}

/** Shoes that ride in a launch rail. */
function hangers(b: MunitionBuilder, r: number, zs: readonly number[]): void {
  for (const z of zs) {
    b.box([0.022, 0.016, 0.075], [0, r + 0.006, z], STEEL, { metal: 0.8, rough: 0.4 })
    b.box([0.04, 0.008, 0.06], [0, r + 0.015, z], STEEL, { metal: 0.8, rough: 0.4 })
  }
}

/** Two suspension lugs, 14 inches apart (30 on the heavy stores). */
function lugs(b: MunitionBuilder, r: number, mid: number, apart = 0.356): void {
  for (const s of [-1, 1]) {
    b.part(new THREE.TorusGeometry(0.021, 0.0065, 6, 10, Math.PI), 0x55585a, { rot: [0, Math.PI / 2, 0], at: [0, r + 0.012, mid + s * apart / 2], metal: 0.85, rough: 0.45 })
    b.turned([[0.021, -0.02], [0.021, 0.02]].map(([a, z]) => [a!, mid + s * apart / 2 + z!] as const), 0x55585a, { segments: 6, at: [0, r + 0.002], metal: 0.85, rough: 0.45 })
  }
}

/** Glass ball over a gimballed seeker head. */
function seeker(b: MunitionBuilder, r: number, z: number, head = 0x6e6a62): void {
  b.dome(cap(r, z, z + r * 0.98, 7))
  b.turned([[r * 0.93, z - 0.004], [0, z - 0.004]].map(([a, q]) => [a!, q!] as const).reverse(), DARK, { segments: 20, rough: 0.8 })
  b.turned([[r * 0.97, z - 0.002], [r * 0.5, z + 0.002], [0, z + 0.002]], DARK, { segments: 20, rough: 0.8 })
  b.turned([[r * 0.6, z], [r * 0.62, z + r * 0.32], [r * 0.5, z + r * 0.52], [r * 0.44, z + r * 0.54], [r * 0.34, z + r * 0.42], [0, z + r * 0.42]], head, { segments: 14, rough: 0.25, metal: 0.85 })
}

/** Warhead and motor bands with the stencils that go with them. */
function hazard(s: MunitionSkin, warhead: number, motor: number, w = 0.032): void {
  s.band(warhead, warhead + w, { color: YELLOW, rough: 0.55 }).band(motor, motor + w, { color: BROWN, rough: 0.55 })
}

// ── Air-to-air missiles ──────────────────────────────────────────────────────

const aim9x: MunitionDef = {
  length: 3.02, radius: 0.0635,
  build(b) {
    const R = this.radius
    b.body('aim9x', [[R * 0.7, 0.012], [R * 0.95, 0], [R, 0.012], [R, 2.78], [R * 0.985, 2.84], [R * 0.9, 2.963]], s => {
      s.base(0xc3c7c8, 0.48)
      s.band(2.62, 2.79, { color: 0xaab0b2, rough: 0.42 }).band(2.79, 3.1, { color: 0x8f8c85, metal: 0.75, rough: 0.34 })
      s.band(-0.1, 0.16, { color: 0x8b8a86, metal: 0.7, rough: 0.42 }).scorch(0, 0.2)
      hazard(s, 2.2, 1.55)
      // Target detector: windows all round, ahead of the warhead.
      for (let i = 0; i < 8; i++) s.block(2.36, 2.43, i * 45 + 8, i * 45 + 37, { color: 0x14171b, rough: 0.12, height: -0.5 })
      s.rings([0.17, 0.48, 2.3, 2.5], 8).rings([2.79, 1.62])
      s.hatch(2.54, 2.66, 60, 120).hatch(2.54, 2.66, 240, 300)
      s.sides('AIM-9X', 1.9, 0.05).sides('GUIDED MISSILE', 1.28, 0.022).sides('WARHEAD', 2.13, 0.018, INK, 12).sides('ROCKET MOTOR', 0.95, 0.02).sides('NO STEP', 0.62, 0.018, RED)
      s.weather()
    }, { segments: 22 })
    nozzle(b, R)
    seeker(b, R * 0.9, 2.963)
    b.fins('aim9x-wing', fin(R, 0.05, 2.02, 0.42, 0.06, 0.34, 0.008), X4, finPaint(0xb9bec0))
    b.fins('aim9x-fin', fin(R, 0.13, 0.06, 0.3, 0.13, 0.13, 0.011), X4, finPaint(0xa9aeb0, { extra: s => { s.joint([[0.1, 0.02], [0.13, 0.14]]) } }))
    // Jet vanes in the exhaust, and the cable cover down the back.
    for (const a of X4) b.box([0.006, 0.026, 0.05], [0, -R * 0.52, -0.02], 0x47433e, { roll: a, metal: 0.7, rough: 0.6 })
    b.beam('conduit', conduit(0.35, 2.5, R, 0.02), conduitPaint)
    hangers(b, R, [0.55, 1.38, 2.16])
  },
}

/** Low cover for the wiring that runs outside the motor, on the keel. */
const conduit = (z0: number, z1: number, r: number, w: number) => [
  { z: z0, w: w * 0.6, h: 0.004, y: -r }, { z: z0 + 0.05, w, h: 0.018, y: -r }, { z: z1 - 0.05, w, h: 0.018, y: -r }, { z: z1, w: w * 0.6, h: 0.004, y: -r },
]
const conduitPaint: Paint = s => { s.base(0xb4b9ba, 0.55).rings([0.8, 1.4, 1.95]).weather() }

const aim120b: MunitionDef = {
  length: 3.66, radius: 0.089,
  build(b) {
    const R = this.radius
    b.body('aim120b', [[R * 0.72, 0.012], [R * 0.95, 0], [R, 0.014], [R, 3.06], ...ogive(R, 3.08, 3.66, 0.008)], s => {
      s.base(0xbcc2c4, 0.46)
      s.band(3.075, 4, { color: 0xd9d6ca, rough: 0.38 }).band(3.6, 4, { color: 0x9a9890, rough: 0.35, metal: 0.4 })
      s.band(-0.1, 0.05, { color: 0x8b8a86, metal: 0.7, rough: 0.42 }).scorch(0, 0.12)
      hazard(s, 2.72, 1.72)
      for (let i = 0; i < 4; i++) s.block(2.86, 2.93, i * 90 + 20, i * 90 + 70, { color: 0x34383b, rough: 0.3 })
      s.rings([0.42, 1.78, 2.46, 2.8], 10).rings([2.98, 3.075])
      s.hatch(2.52, 2.68, 65, 115).hatch(2.52, 2.68, 245, 295).hatch(0.14, 0.3, 70, 110).hatch(0.14, 0.3, 250, 290)
      s.sides('AIM-120B', 2.2, 0.062).sides('AMRAAM', 2.2, 0.026, INK, -36).sides('WARHEAD', 2.6, 0.02, INK, 42).sides('ROCKET MOTOR', 1.4, 0.024).sides('NO STEP', 0.7, 0.022, RED).sides('NO HAND HOLD', 3.25, 0.016, 0x55524a)
      s.weather()
    })
    nozzle(b, R)
    b.fins('aim120-wing', fin(R, 0.21, 2.0, 0.36, 0.07, 0.28, 0.011), X4, finPaint(0xb2b8ba))
    b.fins('aim120-fin', fin(R, 0.22, 0.04, 0.33, 0.13, 0.2, 0.013), X4, finPaint(0xaab0b2, { extra: s => { s.joint([[0.1, 0.03], [0.14, 0.22]]) } }))
    for (const a of X4) b.turned([[0.03, 0.12], [0.03, 0.28]], STEEL, { segments: 8, at: [Math.sin(a * Math.PI / 180) * (R - 0.014), -Math.cos(a * Math.PI / 180) * (R - 0.014)], metal: 0.7, rough: 0.45 })
    b.beam('conduit', conduit(0.4, 2.46, R, 0.03), conduitPaint)
    hangers(b, R, [0.62, 1.66, 2.42])
  },
}

const aim260: MunitionDef = {
  length: 3.66, radius: 0.089,
  build(b) {
    const R = this.radius
    b.body('aim260', [[R * 0.72, 0.012], [R * 0.95, 0], [R, 0.014], [R, 2.86], ...ogive(R, 2.88, 3.66, 0.005, 12)], s => {
      s.base(0x8b9298, 0.5)
      s.band(2.875, 4, { color: 0x71787e, rough: 0.4 })
      s.band(-0.1, 0.05, { color: 0x6f6f6d, metal: 0.7, rough: 0.42 }).scorch(0, 0.12)
      hazard(s, 2.62, 1.5, 0.026)
      s.rings([0.4, 1.56, 2.36, 2.7], 10).rings([2.875])
      s.hatch(2.42, 2.58, 65, 115).hatch(2.42, 2.58, 245, 295)
      s.sides('AIM-260A', 2.05, 0.056, 0x4c5359).sides('ROCKET MOTOR', 1.15, 0.022, 0x4c5359).sides('NO STEP', 0.62, 0.02, 0x7a3a35)
      s.weather(0.8)
    })
    nozzle(b, R)
    b.fins('aim260-fin', fin(R, 0.16, 0.04, 0.32, 0.13, 0.17, 0.013), X4, finPaint(0x7e858b))
    b.fins('aim260-strake', fin(R, 0.022, 0.9, 1.5, 1.36, 0.12, 0.012), X4, finPaint(0x828990))
    hangers(b, R, [0.62, 1.66, 2.42])
  },
}

const r73: MunitionDef = {
  length: 2.9, radius: 0.085,
  build(b) {
    const R = this.radius, dome = R * 0.6
    b.body('r73', [[R * 0.72, 0.012], [R * 0.95, 0], [R, 0.014], [R, 2.36], [R * 0.97, 2.46], [R * 0.86, 2.62], [R * 0.7, 2.78], [dome, 2.85]], s => {
      s.base(0xc9cdc9, 0.5)
      s.band(2.8, 3, { color: 0x5b5e60, metal: 0.7, rough: 0.35 })
      s.band(-0.1, 0.08, { color: 0x7d7b77, metal: 0.7, rough: 0.45 }).scorch(0, 0.16)
      s.band(1.98, 2.01, { color: 0x1d2022 }).band(1.2, 1.23, RED)
      for (let i = 0; i < 6; i++) s.block(2.06, 2.12, i * 60 + 14, i * 60 + 46, { color: 0x15181b, rough: 0.15 })
      s.rings([0.56, 1.24, 1.92, 2.4], 9).rings([2.8])
      s.hatch(1.7, 1.86, 62, 118).hatch(1.7, 1.86, 242, 298)
      s.sides('P-73', 1.5, 0.062, 0x262a2d).sides('72-1406', 0.98, 0.026, 0x262a2d).sides('HE CTAT', 0.76, 0.02, RED)
      s.weather()
    }, { segments: 22 })
    nozzle(b, R)
    seeker(b, dome, 2.85, 0x857a5c)
    b.fins('r73-vane', fin(R * 0.78, 0.06, 2.66, 0.07, 0.035, 0.03, 0.006), X4, finPaint(0xb7bbb7))
    b.fins('r73-canard', fin(R * 0.99, 0.15, 2.2, 0.2, 0.1, 0.08, 0.01), X4, finPaint(0xb7bbb7, { extra: s => { s.screw(2.29, 0.02, 0.009) } }))
    b.fins('r73-wing', fin(R, 0.25, 0.05, 0.46, 0.2, 0.24, 0.012), X4, finPaint(0xbfc3bf, { extra: s => { s.joint([[0.11, 0.02], [0.11, 0.25]]).joint([[0.11, 0.09], [0.04, 0.09]]) } }))
    for (const a of [0, 90, 180, 270]) b.box([0.05, 0.02, 0.09], [0, -R * 0.86, 0.02], 0x55524d, { roll: a, metal: 0.7, rough: 0.5 })
    hangers(b, R, [0.7, 1.35, 1.95])
  },
}

const r77: MunitionDef = {
  length: 3.6, radius: 0.1,
  build(b) {
    const R = this.radius
    b.body('r77', [[R * 0.72, 0.012], [R * 0.95, 0], [R, 0.014], [R, 3.06], ...ogive(R, 3.08, 3.6, 0.014)], s => {
      s.base(0xc4c8c4, 0.5)
      s.band(3.075, 4, { color: 0xbcb9a5, rough: 0.4 })
      s.band(-0.1, 0.05, { color: 0x7d7b77, metal: 0.7, rough: 0.45 }).scorch(0, 0.12)
      s.band(2.62, 2.65, { color: 0x1d2022 }).band(1.42, 1.45, RED)
      for (let i = 0; i < 4; i++) s.block(2.72, 2.79, i * 90 + 25, i * 90 + 65, { color: 0x2a2e31, rough: 0.25 })
      s.rings([0.36, 1.48, 2.3, 2.86], 10).rings([3.075])
      s.hatch(2.38, 2.54, 65, 115).hatch(2.38, 2.54, 245, 295)
      s.sides('P-77', 1.25, 0.066, 0x262a2d).sides('170-1', 0.92, 0.026, 0x262a2d).sides('HE CTAT', 0.62, 0.021, RED)
      s.weather()
    })
    nozzle(b, R)
    b.fins('r77-strake', fin(R, 0.075, 1.55, 0.66, 0.44, 0.16, 0.012), X4, finPaint(0xbabeba))
    for (const a of X4) {
      for (const p of lattice(0.3, 0.21, 0.065)) b.part(p, 0xa4a8a3, { rot: [0, 0, -Math.PI / 2], at: [0, -(R + 0.014), 0.06], roll: a, metal: 0.45, rough: 0.45 })
      b.box([0.05, 0.03, 0.05], [0, -(R + 0.004), 0.06], 0x8b8f8b, { roll: a, metal: 0.5, rough: 0.5 })
    }
    hangers(b, R, [0.6, 1.36, 2.34])
  },
}

/** Grid fin seen from ahead: a frame filled with crossed vanes, standing out along +X. */
function lattice(width: number, height: number, depth: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [], t = 0.006, hw = width / 2
  const bar = (w: number, h: number, x: number, y: number, rot = 0) => { out.push(new THREE.BoxGeometry(w, h, depth).rotateZ(rot).translate(x, y, 0)) }
  bar(t * 1.5, width, 0, 0); bar(t * 1.5, width, height, 0)
  bar(height, t * 1.5, height / 2, hw); bar(height, t * 1.5, height / 2, -hw)
  const step = 0.06
  for (let k = -4; k <= 4; k++) for (const s of [1, -1]) {
    // The part of this diagonal that lies inside the frame.
    const cx = height / 2 + k * step, d = Math.SQRT1_2
    const u0 = Math.max(-cx / d, -hw / d), u1 = Math.min((height - cx) / d, hw / d)
    if (u1 - u0 < 0.02) continue
    const u = (u0 + u1) / 2
    bar(u1 - u0, t * 0.6, cx + d * u, s * d * u, s * Math.PI / 4)
  }
  return out
}

// ── Air-to-ground missiles ───────────────────────────────────────────────────

/** Maverick: the versions differ in paint and in the seeker behind the glass. */
const maverick = (key: string, name: string, color: number, head: number): MunitionDef => ({
  length: 2.49, radius: 0.1525,
  build(b) {
    const R = this.radius, dome = R * 0.88, z = 2.49 - dome * 0.98
    const olive = color === 0x565d42, ink = olive ? 0xc9b75a : 0x2b2f33
    b.body(key, [[R * 0.72, 0.02], [R * 0.95, 0], [R, 0.02], [R, z - 0.17], [R * 0.985, z - 0.1], [dome * 1.03, z - 0.012], [dome * 0.99, z]], s => {
      s.base(color, 0.66)
      s.band(z - 0.035, 3, { color: 0x4a4d4e, metal: 0.7, rough: 0.4 })
      s.band(-0.1, 0.05, { color: 0x6d6b67, metal: 0.6, rough: 0.5 }).scorch(0, 0.14)
      hazard(s, 1.62, 0.92, 0.045)
      s.rings([0.34, 1.0, 1.55, 1.98], 12).rings([z - 0.17], 8)
      s.hatch(1.72, 1.92, 60, 120).hatch(1.72, 1.92, 240, 300).hatch(1.06, 1.3, 168, 192)
      s.sides(name, 1.3, 0.075, ink).sides('MISSILE GUIDED', 1.3, 0.026, ink, -32).sides('WARHEAD', 1.42, 0.026, ink, 32).sides('NO STEP', 0.72, 0.028, olive ? 0xc9b75a : RED)
      s.weather()
    })
    nozzle(b, R, 0.5)
    seeker(b, dome, z, head)
    // Long cropped-delta wings, with the control fins close behind.
    const wing = fin(R, 0.215, 0.32, 1.36, 0.2, 1.1, 0.016)
    b.fins(`${key}-wing`, wing, X4, finPaint(color, { rough: 0.66, extra: s => { s.joint([[0.42, 0.02], [0.42, 0.2]]).joint([[0.9, 0.01], [0.62, 0.13]]) } }), { scale: 0.8 })
    b.fins(`${key}-fin`, fin(R, 0.19, 0.01, 0.25, 0.16, 0.06, 0.014), X4, finPaint(color, { rough: 0.66 }), { scale: 0.8 })
    for (const s of [-1, 1]) b.box([0.05, 0.02, 0.1], [0, R + 0.006, 1.2 + s * 0.38], STEEL, { metal: 0.8, rough: 0.4 })
  },
})

// ── Surface-to-air missiles ──────────────────────────────────────────────────

const samRadar: MunitionDef = {
  length: 3.16, radius: 0.11,
  build(b) {
    const R = this.radius
    b.body('sam_radar', [[R * 0.72, 0.02], [R * 0.95, 0], [R, 0.02], [R, 2.52], [R * 0.8, 2.68], [R * 0.62, 2.8], ...ogive(R * 0.6, 2.82, 3.16, 0.02, 7)], s => {
      s.base(0xb9bdb2, 0.55)
      s.band(2.81, 4, { color: 0xd3cfc0, rough: 0.4 }).scorch(0, 0.2)
      s.band(2.2, 2.24, RED).band(1.3, 1.33, { color: 0x1d2022 })
      s.rings([0.5, 1.36, 2.0, 2.5], 10).rings([2.81])
      s.sides('9M33', 1.7, 0.07, 0x262a2d).sides('HE CTAT', 0.8, 0.025, RED)
      s.weather(1.2)
    })
    nozzle(b, R)
    b.fins('sam_radar-canard', fin(R * 0.86, 0.15, 2.5, 0.2, 0.06, 0.13, 0.012), X4, finPaint(0xa9ada2))
    b.fins('sam_radar-wing', fin(R, 0.22, 0.04, 0.6, 0.24, 0.34, 0.014), X4, finPaint(0xb1b5aa), { scale: 0.8 })
  },
}

const samIr: MunitionDef = {
  length: 2.19, radius: 0.06,
  build(b) {
    const R = this.radius, dome = R * 0.86
    b.body('sam_ir', [[R * 0.72, 0.012], [R * 0.95, 0], [R, 0.012], [R, 2.02], [dome, 2.139]], s => {
      s.base(0x6a7056, 0.62)
      s.band(2.07, 3, { color: 0x4a4d4e, metal: 0.7, rough: 0.4 }).band(1.5, 1.53, RED).scorch(0, 0.15)
      s.rings([0.4, 1.1, 1.6], 8).rings([2.0])
      s.sides('9M37', 1.3, 0.044, 0xc9c6b2)
      s.weather(1.2)
    }, { segments: 18, scale: 0.7 })
    nozzle(b, R)
    seeker(b, dome, 2.139)
    b.fins('sam_ir-canard', fin(R, 0.11, 1.72, 0.15, 0.04, 0.1, 0.008), X4, finPaint(0x60664d))
    b.fins('sam_ir-wing', fin(R, 0.13, 0.05, 0.42, 0.18, 0.22, 0.01), X4, finPaint(0x60664d))
  },
}

// ── Bombs ────────────────────────────────────────────────────────────────────

const OLIVE = 0x4b513b, BOMB_R = 0.1365, STENCIL = 0xc7ab3e

/** The 500 lb body, `z0` metres up from the munition's tail. */
const bombBody = (z0: number, tip: number): [number, number][] => [
  [0.098, z0], [0.112, z0 + 0.13], [0.126, z0 + 0.28], [0.1345, z0 + 0.42], [BOMB_R, z0 + 0.52], [BOMB_R, z0 + 0.74],
  ...ogive(BOMB_R, z0 + 0.78, z0 + 1.52, tip, 11).filter(([r]) => r >= tip),
]

/** Rough cast body, seams, bands and stencils. */
const bombPaint = (z0: number, name: string, o: { color?: number; at?: number; lift?: number } = {}): Paint => s => {
  s.base(o.color ?? OLIVE, 0.82)
  s.band(z0 + 1.17, z0 + 1.235, { color: YELLOW, rough: 0.7 })
  s.rings([z0 + 0.012]).rings([z0 + 0.36])
  // Charging well and lug sockets on the top.
  s.block(z0 + 0.6, z0 + 0.66, 172, 188, { color: 0x2c2e29, height: -0.6 })
  s.sides(name, z0 + (o.at ?? 0.82), 0.066, STENCIL).sides('BOMB GP 500 LB', z0 + 0.62, 0.027, STENCIL, o.lift ?? -34).sides('TRITONAL', z0 + 0.92, 0.022, STENCIL, 32)
  s.text('LOT 26-114', z0 + 0.5, 20, 0.022, STENCIL)
  s.weather(1.35, 0x7c7a68)
}

const nose = (b: MunitionBuilder, z: number, r: number) =>
  b.turned([[r, z], [r, z + 0.03], [r * 0.72, z + 0.045], [r * 0.6, z + 0.1], [r * 0.3, z + 0.115], [0, z + 0.115]], 0x8f8c80, { segments: 14, metal: 0.75, rough: 0.4 })

const mk82: MunitionDef = {
  length: 2.21, radius: BOMB_R,
  build(b) {
    // Conical fin assembly behind the body.
    b.body('mk82', [[0.03, 0.005], [0.046, 0], [0.1, 0.5], [0.106, 0.56], ...bombBody(0.575, 0.036)], bombPaint(0.575, 'MK 82'))
    b.turned([[0, 0.004], [0.032, 0.004]], DARK, { segments: 12, rough: 0.9 })
    nose(b, 2.095, 0.037)
    b.fins('mk82-fin', [
      { s: 0.04, z0: 0.0, z1: 0.46, t: 0.012 }, { s: 0.1, z0: 0.0, z1: 0.4, t: 0.012 }, { s: 0.193, z0: 0.0, z1: 0.2, t: 0.01 },
    ], X4, finPaint(OLIVE, { rough: 0.8, edge: 0x7c7a68, extra: s => { s.joint([[0.03, 0.015], [0.03, 0.15]]) } }))
    lugs(b, BOMB_R, 1.2)
  },
}

/** Paveway II; the wings spring open after release. */
const paveway = (open: boolean): MunitionDef => ({
  length: 3.27, radius: BOMB_R,
  build(b) {
    const z0 = 0.86
    b.body('gbu12', bombBody(z0, 0.06), bombPaint(z0, 'GBU-12'))
    // Wing group behind the body.
    b.body('gbu12-tail', [[0.075, 0.004], [0.112, 0], [0.118, 0.02], [0.118, 0.62], [0.104, 0.8], [0.1, z0 + 0.02]], s => {
      s.base(0x575c45, 0.68).rings([0.1, 0.66], 8)
      for (const a of X4) s.block(0.1, 0.62, a - 5, a + 5, { color: 0x20221c, height: -0.8 })
      s.sides('WING ASSY MXU-650', 0.38, 0.026, STENCIL).weather(1.2, 0x7c7a68)
    })
    b.turned([[0, 0.02], [0.08, 0.02]], DARK, { segments: 14, rough: 0.9 })
    // Computer and control section, then the seeker on its swivel.
    b.body('gbu12-nose', [[0.06, 2.365], [0.092, 2.37], [0.092, 2.45], [0.076, 2.47], [0.076, 2.83], [0.05, 2.87], [0.03, 2.9], [0.028, 2.95]], s => {
      s.base(0x5c614b, 0.6).band(2.36, 2.455, { color: 0x3f4236 }).band(2.84, 3, { color: 0x34363a, metal: 0.5, rough: 0.45 })
      s.rings([2.46, 2.62, 2.8], 6).sides('CCG MAU-169', 2.71, 0.021, STENCIL).weather(1.1, 0x7c7a68)
    }, { segments: 20 })
    b.fins('gbu12-canard', fin(0.074, 0.13, 2.5, 0.2, 0.13, 0.06, 0.012), X4, finPaint(0x565b45, { rough: 0.6 }))
    b.turned([[0.028, 2.94], [0.05, 2.955], [0.055, 3.0], [0.055, 3.1], [0.05, 3.13]], 0x393c3e, { segments: 16, metal: 0.5, rough: 0.45 })
    b.dome([[0.05, 3.13], [0.043, 3.165], [0.026, 3.19], [0, 3.2]], 16)
    b.turned([[0.049, 3.128], [0, 3.128]].map(([r, z]) => [r!, z!] as const).reverse(), 0x5a3f2a, { segments: 12, rough: 0.2, metal: 0.6 })
    b.turned([[0.046, 3.129], [0.03, 3.15], [0, 3.152]], 0x6a4a30, { segments: 12, rough: 0.15, metal: 0.7 })
    // Ring that points the seeker into the wind.
    b.turned([[0.074, 3.0], [0.08, 2.99], [0.084, 3.04], [0.08, 3.12], [0.074, 3.12]], 0x44473b, { segments: 18, metal: 0.3, rough: 0.5 })
    b.turned([[0.074, 3.12], [0.074, 3.0]], 0x44473b, { segments: 18, metal: 0.3, rough: 0.5 })
    for (const a of X4) b.box([0.006, 0.026, 0.05], [0, -0.066, 3.05], 0x44473b, { roll: a, metal: 0.3, rough: 0.5 })
    // Folded wings lie back along the tube; open ones stand well clear of it.
    b.fins(open ? 'gbu12-wing-open' : 'gbu12-wing', open ? fin(0.118, 0.33, 0.1, 0.42, 0.24, 0.2, 0.012) : fin(0.118, 0.1, 0.02, 0.66, 0.42, 0.2, 0.012), X4,
      finPaint(0x565b45, { rough: 0.62, edge: 0x7c7a68 }), { scale: 0.8 })
    if (!open) for (const a of X4) b.fins('gbu12-slat', [{ s: 0.216, z0: 0.02, z1: 0.5, t: 0.02 }, { s: 0.228, z0: 0.04, z1: 0.47, t: 0.012 }], [a], finPaint(0x4c503d), { scale: 0.5 })
    lugs(b, BOMB_R, z0 + 0.63)
  },
})

const gbu38: MunitionDef = {
  length: 2.35, radius: BOMB_R,
  build(b) {
    const z0 = 0.74
    b.body('gbu38', bombBody(z0, 0.05), bombPaint(z0, 'GBU-38', { color: 0x5d625c, at: 0.65, lift: -54 }))
    b.body('gbu38-tail', [[0.05, 0.004], [0.075, 0], [0.082, 0.02], [0.088, 0.3], [0.112, 0.56], [0.122, 0.66], [0.123, z0 + 0.1]], s => {
      s.base(0x858b8d, 0.58).rings([0.32, 0.6, 0.72], 8).hatch(0.4, 0.55, 66, 114).hatch(0.4, 0.55, 246, 294)
      s.block(0.63, 0.7, 174, 186, { color: 0x23262a, rough: 0.3 })
      s.sides('JDAM KMU-572', 0.5, 0.021, INK, 38).weather()
    })
    b.turned([[0, 0.01], [0.055, 0.01]], DARK, { segments: 14, rough: 0.9 })
    b.turned([[0.051, 2.24], [0.046, 2.285], [0.03, 2.32], [0, 2.325]], 0x6a6d68, { segments: 14, metal: 0.6, rough: 0.45 })
    b.fins('gbu38-fin', fin(0.083, 0.15, 0.02, 0.3, 0.17, 0.12, 0.016), X4, finPaint(0x7d8385, { extra: s => { s.screw(0.18, 0.03, 0.01) } }))
    // Strakes strapped round the middle of the body.
    b.fins('gbu38-strake', fin(BOMB_R - 0.002, 0.052, 1.02, 0.78, 0.62, 0.13, 0.014), [60, 120, 240, 300], finPaint(0x7d8385))
    b.turned([[BOMB_R, 1.13], [BOMB_R + 0.004, 1.135], [BOMB_R + 0.004, 1.175], [BOMB_R, 1.18]], 0x73797b, { segments: 24, metal: 0.4, rough: 0.5 })
    b.turned([[BOMB_R - 0.001, 1.6], [BOMB_R + 0.003, 1.605], [BOMB_R + 0.003, 1.64], [BOMB_R - 0.001, 1.645]], 0x73797b, { segments: 24, metal: 0.4, rough: 0.5 })
    lugs(b, BOMB_R, z0 + 0.63)
  },
}

const cbu87: MunitionDef = {
  length: 2.33, radius: 0.198,
  build(b) {
    const R = this.radius
    b.body('cbu87', [[0.1, 0.012], [0.128, 0], [0.135, 0.02], [0.145, 0.34], [0.185, 0.48], [R, 0.56], [R, 1.96], [R * 0.985, 2.04], [R * 0.93, 2.1], [R * 0.8, 2.16], [R * 0.6, 2.2], [0.06, 2.22]], s => {
      s.base(0x6d725c, 0.7).band(2.06, 3, { color: 0x585c49 })
      s.band(1.84, 1.91, { color: YELLOW, rough: 0.65 })
      s.rings([0.5, 1.98], 16).rings([0.36, 1.27])
      // The case splits along these three seams when it opens.
      for (const a of [30, 150, 270]) { s.joint([[0.52, a], [1.98, a]], 0.007); for (let z = 0.58; z < 1.96; z += 0.09) s.screw(z, a + 4).screw(z, a - 4) }
      s.sides('CBU-87 B/B', 1.45, 0.075, STENCIL).sides('CLUSTER BOMB', 0.84, 0.036, STENCIL).sides('202 BLU-97/B', 0.84, 0.024, STENCIL, -16)
      s.text('NO STEP', 0.42, 90, 0.03, STENCIL).text('NO STEP', 0.42, 270, 0.03, STENCIL)
      s.weather(1.2, 0x8c8a78)
    }, { segments: 28, scale: 0.85 })
    b.turned([[0, 0.02], [0.105, 0.02]], DARK, { segments: 16, rough: 0.9 })
    nose(b, 2.215, 0.062)
    b.fins('cbu87-fin', fin(0.136, 0.13, 0.0, 0.46, 0.3, 0.16, 0.016), X4, finPaint(0x62674f, { rough: 0.7, extra: s => { s.joint([[0.05, 0.03], [0.3, 0.03]]) } }), { scale: 0.85 })
    lugs(b, R, 1.27)
  },
}

// ── Rockets ──────────────────────────────────────────────────────────────────

const hydra = (key: string, warhead: number, band: number, name: string): MunitionDef => ({
  length: 1.38, radius: 0.035,
  build(b) {
    const R = this.radius
    b.body(key, [[R * 0.7, 0.01], [R, 0], [R, 1.06], [R * 1.02, 1.065], [R * 1.02, 1.12], ...ogive(R, 1.13, 1.42, 0.013, 6).filter(([, z]) => z < 1.32)], s => {
      s.base(0xc7c8c2, 0.5).band(-1, 0.12, { color: 0x77756f, metal: 0.7, rough: 0.45 })
      s.band(1.06, 3, { color: warhead, rough: 0.6 }).band(1.12, 1.15, band).rings([0.13, 1.06])
      s.band(0.3, 0.32, BROWN).text(name, 0.7, 90, 0.02).weather(0.8)
    }, { segments: 14 })
    b.turned([[0.016, 1.3], [0.014, 1.35], [0.006, 1.38], [0, 1.38]], 0xa09c90, { segments: 10, metal: 0.8, rough: 0.35 })
    nozzle(b, R)
    b.fins('hydra-fin', fin(R, 0.055, 0, 0.1, 0.08, 0.03, 0.004), [0, 120, 240], finPaint(0x85837d, { metal: 0.5 }))
  },
})

/** Where the seven tubes sit, from the pod's axis; the middle one is last. */
export const TUBES: readonly (readonly [number, number])[] = [...Array.from({ length: 6 }, (_, i) => [0.082 * Math.sin(i * Math.PI / 3), 0.082 * Math.cos(i * Math.PI / 3)] as const), [0, 0]]
const TUBE_R = 0.0375

const lau131: MunitionDef = {
  length: 1.52, radius: 0.13,
  build(b) {
    const R = this.radius
    b.body('lau131', [[R * 0.93, 0.02], [R * 0.95, 0], [R, 0.014], [R, 1.506], [R * 0.95, 1.52], [R * 0.93, 1.5]], s => {
      s.base(0x73795f, 0.62).band(-1, 0.05, { color: 0x595e4a }).band(1.47, 2, { color: 0x595e4a })
      s.rings([0.052, 0.4, 1.12, 1.468], 14)
      s.block(0.7, 0.84, 173, 187, { color: 0x34372d, height: -0.5 }).hatch(0.68, 0.86, 200, 226)
      s.sides('LAU-131/A', 0.93, 0.05, STENCIL).sides('2.75 IN ROCKETS', 0.53, 0.024, STENCIL).sides('NO STEP', 0.2, 0.026, STENCIL)
      s.weather(1.2, 0x8c8a78)
    })
    const face = () => {
      const disc = new THREE.Shape().absarc(0, 0, R * 0.935, 0, Math.PI * 2, false)
      for (const [x, y] of TUBES) disc.holes.push(new THREE.Path().absarc(x, y, TUBE_R, 0, Math.PI * 2, true))
      return new THREE.ShapeGeometry(disc, 9)
    }
    b.part(face(), 0x4d5140, { at: [0, 0, 1.5], rough: 0.7 }).part(face(), 0x4d5140, { rot: [0, Math.PI, 0], at: [0, 0, 0.02], rough: 0.7 })
    for (const at of TUBES) {
      b.turned([[0, 1.1], [TUBE_R, 1.1]].map(([r, z]) => [r!, z!] as const).reverse(), BLACK, { segments: 12, at, rough: 1 })
      b.turned([[TUBE_R, 1.503], [TUBE_R, 1.1]], 0x2b2c29, { segments: 12, at, rough: 0.8 })
      b.turned([[0, 0.3], [TUBE_R, 0.3]], BLACK, { segments: 12, at: [-at[0], at[1]], rough: 1 })
      b.turned([[TUBE_R, 0.3], [TUBE_R, 0.017]], 0x2b2c29, { segments: 12, at: [-at[0], at[1]], rough: 0.8 })
    }
    lugs(b, R, 0.77)
  },
}

// ── Pods and tanks ───────────────────────────────────────────────────────────

const litening: MunitionDef = {
  length: 2.2, radius: 0.2,
  build(b) {
    const R = this.radius
    b.body('litening', [[0.06, 0], [0.13, 0.012], [0.175, 0.05], [0.195, 0.12], [R, 0.2], [R, 1.52], [R * 0.95, 1.535], [R * 0.95, 1.56], [R, 1.575], [R, 1.86], [R * 0.93, 1.93], [R * 0.9, 1.95]], s => {
      s.base(0x858b8e, 0.5).band(1.53, 1.565, { color: 0x222528, rough: 0.8 }).band(1.9, 3, { color: 0x3a3e42, rough: 0.45 })
      s.rings([0.24, 0.62, 1.05, 1.42, 1.86], 14)
      s.hatch(0.68, 1.0, 50, 130).hatch(0.68, 1.0, 230, 310).hatch(1.1, 1.38, 60, 120).hatch(1.1, 1.38, 240, 300).hatch(0.3, 0.56, 150, 210)
      for (let i = 0; i < 7; i++) s.block(0.31 + i * 0.035, 0.325 + i * 0.035, 72, 108, { color: 0x17191b, height: -1 }).block(0.31 + i * 0.035, 0.325 + i * 0.035, 252, 288, { color: 0x17191b, height: -1 })
      s.sides('AN/AAQ-28', 1.24, 0.04, INK, 38).sides('LASER', 1.72, 0.034, RED).sides('NO STEP', 0.84, 0.03, INK, 0)
      s.weather(0.8)
    }, { segments: 28, scale: 0.8 })
    // Rolling head: a ball between two cheeks, with the camera and laser windows.
    b.part(new THREE.SphereGeometry(0.165, 20, 14), 0x2f3336, { at: [0, 0, 1.985], rough: 0.45, metal: 0.2 })
    for (const s of [-1, 1]) b.beam('litening-cheek', [{ z: 1.86, w: 0.06, h: 0.25, y: 0 }, { z: 2.03, w: 0.055, h: 0.2, y: 0 }, { z: 2.13, w: 0.03, h: 0.08, y: 0 }], q => { q.base(0x6f7578, 0.5).weather(0.8) }, { chamfer: 0.02, x: s * 0.158 })
    b.turned([[0.093, 2.09], [0.093, 2.142], [0.08, 2.146], [0.08, 2.132], [0, 2.132]], 0x24272a, { segments: 22, at: [0, -0.035], rough: 0.4, metal: 0.4 })
    b.dome([[0.08, 2.14], [0, 2.142]], 22, [0, -0.035])
    b.turned([[0.03, 2.1], [0.03, 2.136], [0.024, 2.137], [0, 2.13]], 0x24272a, { segments: 14, at: [0, 0.095], rough: 0.4, metal: 0.4 })
    b.dome([[0.024, 2.136], [0, 2.1365]], 14, [0, 0.095])
    lugs(b, R, 0.98)
  },
}

const tank = (key: string, length: number, r: number, color: number, marks: Paint, taper: number): MunitionDef => ({
  length, radius: r,
  build(b) {
    const tail = ogive(r, 0, length * taper, 0.05, 9).map(([a, z]) => [a, length * taper - z] as [number, number]).reverse()
    b.body(key, [[0, 0], ...tail.filter(([, z]) => z > 0.004), ...ogive(r, length * (1 - taper * 0.86), length, 0.035, 11)] as Profile, s => {
      s.base(color, 0.46)
      s.rings([length * 0.2, length * 0.5, length * 0.8], 20).rings([length * 0.36, length * 0.64])
      s.block(length * 0.56, length * 0.56 + 0.13, 166, 194, { color: 0x6f7274, metal: 0.5, rough: 0.4, height: 0.3 })
      s.hatch(length * 0.42, length * 0.42 + 0.2, 160, 200)
      marks(s)
      s.weather(1.1)
      // Fuel stains below the filler and the drain.
      for (const [z, a, w] of [[0.575, 150, 14], [0.3, 0, 10]] as const) s.block(length * z - 0.25, length * z + 0.05, a - w, a + w, { color: 0x3b372e, alpha: 0.12 })
    }, { segments: 32, scale: 0.42 })
    b.turned([[0, 0], [0.012, 0]].map(([a, z]) => [a!, z! + length * 0.32] as const), STEEL, { segments: 6, at: [0, -r], metal: 0.7 })
    lugs(b, r, length * 0.5, 0.762)
  },
})

const tank370 = tank('tank370', 5.3, 0.3, 0x8f9698, s => {
  s.sides('370 GAL', 3.8, 0.11).sides('FUEL JP-8', 3.8, 0.05, INK, -24).sides('NO STEP', 1.6, 0.06, INK).text('FILL', 3.2, 150, 0.04, INK)
}, 0.42)
const ptb1150 = tank('ptb1150', 4.6, 0.26, 0x9aa5ab, s => {
  s.sides('PTB-1150', 3.31, 0.085, 0x262a2d).sides('T-1', 3.31, 0.05, RED, -28).sides('HE CTAT', 1.4, 0.05, RED)
}, 0.45)

const gunpod: MunitionDef = {
  length: 2.4, radius: 0.175,
  build(b) {
    const R = this.radius
    b.body('gunpod', [[0, 0], ...cap(R, 0, 0.4, 5).map(([r, z]) => [r, 0.4 - z] as [number, number]).reverse().filter(([r]) => r > 0), [R, 1.7], ...ogive(R, 1.72, 2.3, 0.07, 6)], s => {
      s.base(0x6d725c, 0.6).rings([0.42, 1.05, 1.7], 12).hatch(0.55, 0.95, 40, 140).hatch(0.55, 0.95, 220, 320).sides('NO STEP', 1.35, 0.03, STENCIL).weather()
    }, { scale: 0.5 })
    b.turned([[0.03, 2.2], [0.03, 2.4], [0.02, 2.4], [0.02, 2.3], [0, 2.3]], 0x3a3b3c, { segments: 12, metal: 0.8, rough: 0.4 })
    lugs(b, R, 1.05)
  },
}

export const MUNITIONS = {
  aim9x, r73, aim120b, aim260, r77,
  agm65: maverick('agm65d', 'AGM-65D', 0x565d42, 0x7b5b3a),
  agm65d: maverick('agm65d', 'AGM-65D', 0x565d42, 0x7b5b3a),
  agm65h: maverick('agm65h', 'AGM-65H', 0x8d9294, 0x4a5560),
  agm65e: maverick('agm65e', 'AGM-65E', 0x6f7679, 0x7d2f28),
  sam_radar: samRadar, sam_ir: samIr,
  mk82, gbu12: paveway(false), gbu12_open: paveway(true), gbu38, cbu87,
  hydra70_he: hydra('hydra70_he', 0x4f5a3c, YELLOW, 'MK 66 M151'), hydra70_wp: hydra('hydra70_wp', 0x8fa98a, YELLOW, 'MK 66 M156'),
  lau131, litening, tank370, ptb1150, gunpod,
} satisfies Record<string, MunitionDef>

export type MunitionId = keyof typeof MUNITIONS

// ── Rails, pylons and racks ──────────────────────────────────────────────────
// Built to fit each station, so these work round the store's own centre: z = 0
// is the middle of the store and y is height above its axis.

/** Height of a launch rail. */
export const RAIL_H = 0.07

const railPaint: Paint = s => {
  const L = s.shape.w
  s.base(0x7c8386, 0.55).rings([L * 0.06, L * 0.3, L * 0.62, L * 0.94].map(z => z - L / 2), 8)
  for (const a of [108, 252]) s.joint([[-L * 0.44, a], [L * 0.44, a]], 0.004)
  s.sides('NO STEP', L * 0.12, 0.024, INK).weather(1.1)
}

/** Launch rail of length `len` sitting on a missile of radius `r`. */
export function buildRail(b: MunitionBuilder, r: number, len: number): void {
  const y = r + RAIL_H / 2 + 0.012, h = RAIL_H - 0.012
  b.beam('rail', [
    { z: -len / 2, w: 0.05, h: h * 0.5, y: y + 0.012 }, { z: -len / 2 + 0.12, w: 0.082, h, y },
    { z: len / 2 - 0.2, w: 0.082, h, y }, { z: len / 2, w: 0.024, h: h * 0.35, y: y + 0.016 },
  ], railPaint)
  // The two lips the missile's shoes ride in.
  for (const s of [-1, 1]) b.box([0.014, 0.016, len * 0.82], [s * 0.034, r + 0.012, -0.02], 0x4c5052, { metal: 0.6, rough: 0.45 })
}

const pylonPaint: Paint = s => {
  s.base(0x858c8f, 0.55)
  s.joint([[-0.62, 0.07], [0.62, 0.07]]).joint([[-0.3, 0], [-0.3, 0.6]]).joint([[0.34, 0], [0.34, 0.6]])
  for (let z = -0.6; z < 0.62; z += 0.08) s.screw(z, 0.05).screw(z, 0.09)
  for (const z of [-0.26, 0.38]) s.joint([[z, 0.12], [z + 0.16, 0.12], [z + 0.16, 0.2], [z, 0.2], [z, 0.12]], 0.004)
  s.weather(1.1)
}

/**
 * Pylon from the top of a store (`r` above its axis) up into the structure `top` above it.
 * `braced` adds the arms that steady a bomb, pod or tank.
 */
export function buildPylon(b: MunitionBuilder, r: number, top: number, chord: number, braced: boolean): void {
  const y0 = r - (braced ? -0.006 : 0.012), y1 = top + 0.04, h = y1 - y0
  // Swept leading edge: longer where it meets the wing.
  const lean = Math.min(0.32, h * 0.8)
  b.fins('pylon', [
    { s: y0, z0: -chord / 2, z1: chord / 2 - 0.06, t: 0.07 },
    { s: y0 + h * 0.3, z0: -chord / 2 - lean * 0.1, z1: chord / 2 + lean * 0.3 - 0.02, t: 0.088 },
    { s: y1, z0: -chord / 2 - lean * 0.3, z1: chord / 2 + lean, t: 0.088 },
  ], [180], pylonPaint, { scale: 0.7 })
  if (!braced) return
  const a = 0.5, reach = r * Math.sin(a)
  for (const z of [-0.3, 0.3]) for (const s of [-1, 1]) {
    // From the pylon's foot out to a pad on the store's shoulder.
    const x1 = s * reach, yb = r * Math.cos(a) + 0.022, xm = s * 0.03, ym = r + 0.05
    b.box([0.018, Math.hypot(x1 - xm, ym - yb) + 0.02, 0.05], [(x1 + xm) / 2, (ym + yb) / 2, z], 0x6b7072, { rot: [0, 0, Math.atan2(x1 - xm, ym - yb)], metal: 0.5, rough: 0.5 })
    b.turned([[0, z - 0.02], [0.018, z - 0.02], [0.018, z + 0.02], [0, z + 0.02]], 0x3a3c3d, { segments: 8, at: [x1, yb - 0.012], rough: 0.8 })
  }
}

export interface RoundPlace { /** Sideways and up from the station, metres. */ x: number; y: number; /** Roll about the store's axis, degrees. */ roll: number }

/** Where each round of a multiple rack hangs, in the order they are numbered. */
export function rackPlaces(kind: 'missile' | 'maverick' | 'bomb', capacity: number): RoundPlace[] {
  // The outer Mavericks hang square, so the broad wings of all three clear each other.
  if (capacity === 3 && kind === 'maverick') return [{ x: -0.42, y: -0.13, roll: -45 }, { x: 0, y: -0.47, roll: 0 }, { x: 0.42, y: -0.13, roll: 45 }]
  if (capacity === 3) return [{ x: -0.29, y: -0.2, roll: -45 }, { x: 0, y: -0.38, roll: 0 }, { x: 0.29, y: -0.2, roll: 45 }]
  return Array.from({ length: capacity }, (_, i) => ({ x: (i - (capacity - 1) / 2) * 0.58, y: -0.22, roll: 0 }))
}

const rackPaint: Paint = s => {
  const L = s.shape.w
  s.base(0x7a7f77, 0.6).rings([L * 0.1, L * 0.36, L * 0.64, L * 0.9].map(z => z - L / 2), 10).sides('NO STEP', 0, 0.026, INK).weather(1.2)
}

/** Rack body with an ejector or launcher foot toward every round of radius `r` (rails included). */
export function buildRack(b: MunitionBuilder, places: readonly RoundPlace[], r: number, top: number, len: number): void {
  const y = -0.03
  b.beam('rack', [
    { z: -len / 2, w: 0.05, h: 0.06, y }, { z: -len / 2 + 0.16, w: 0.13, h: 0.13, y }, { z: len / 2 - 0.26, w: 0.13, h: 0.13, y }, { z: len / 2, w: 0.03, h: 0.04, y: y + 0.02 },
  ], rackPaint, { chamfer: 0.03 })
  if (top > 0.03) buildPylon(b, 0.03, top, Math.min(1.1, len * 0.8), false)
  for (const p of places) {
    // Along the line from the rack to the top of the round.
    const a = p.roll * Math.PI / 180, tx = p.x - Math.sin(a) * r, ty = p.y + Math.cos(a) * r
    const reach = Math.hypot(tx, ty - y) + 0.01
    for (const z of [-len * 0.24, len * 0.2]) b.box([0.05, reach, 0.16], [tx / 2, (ty + y) / 2, z], 0x6b7072, { rot: [0, 0, Math.atan2(tx, y - ty) + Math.PI], metal: 0.4, rough: 0.55 })
    b.box([0.045, 0.05, len * 0.66], [tx, ty + 0.012, -0.02], 0x64696b, { rot: [0, 0, a], metal: 0.4, rough: 0.55 })
  }
}
