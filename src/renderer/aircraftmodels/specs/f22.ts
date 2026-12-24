import type { JetSpec } from '../core/JetSpecs'
import { camo, flip, onPart, PLAN, rgb, SIDES, smooth, text, type Line, type P, type PaintScheme, type Stroke, type View } from '../core/JetPaint'
import { fin, usWings, type Shapes } from './common'

/** Saw-toothed joint between two points, as on a low-observable skin; it ends on the straight line. */
function zig(a: P, b: P, tooth = 0.3, depth = 0.09): P[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / tooth)) * 2
  const nx = -(b[1] - a[1]) / len * depth, ny = (b[0] - a[0]) / len * depth
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, k = i % 2
    return [a[0] + (b[0] - a[0]) * t + nx * k, a[1] + (b[1] - a[1]) * t + ny * k] as const
  })
}

/** Door with straight long sides and one tooth-edged seam at each end: a0..a1 across, b0..b1 along. */
const door = (a0: number, b0: number, a1: number, b1: number, tooth = 0.3): P[] => [...zig([a0, b0], [a1, b0], tooth, -0.09), ...zig([a1, b1], [a0, b1], tooth, -0.09), [a0, b0]]
const turned = (pts: P[]): P[] => pts.map(([a, b]) => [b, a] as const)

function lines(s: Shapes): Line[] {
  const out: Line[] = []
  const add = (view: View, pts: P[]) => out.push({ view, pts })
  const twice = (view: View, pts: P[]) => { add(view, pts); add(view, flip(pts)) }
  const flanks = (pts: P[]) => SIDES.forEach(v => add(v, pts))
  /** Line across the body, on every side of it. */
  const frame = (z: number, half: number, top: number, bot: number) => {
    for (const v of PLAN) twice(v, zig([0, z], [half, z], 0.34))
    flanks([[z, bot], [z, top]])
  }
  // Nose: radome joint, avionics bay, and the canopy's own edges.
  frame(-8.2, 0.65, 0.4, -0.45)
  add('bottom', zig([-1.05, -5.0], [1.05, -5.0]))
  flanks(turned(door(-0.22, -7.75, 0.14, -6.9, 0.36)))
  // Upper body, clear of the canopy.
  for (const [z, half] of [[-2.35, 1.9], [1.1, 1.8], [4.3, 1.55]] as const) twice('top', zig([0.62, z], [half, z], 0.34))
  twice('top', [[0.62, -2.35], [0.68, 0.5], [0.62, 4.3], [0.52, 6.2]])
  add('top', door(-0.3, 1.3, 0.3, 2.3, 0.3)) // refuelling receptacle doors
  twice('top', door(0.75, 1.75, 1.4, 3.3, 0.33))
  for (const v of PLAN) add(v, zig([-1.15, 6.35], [1.15, 6.35], 0.38))
  // Belly: main weapon bays, engine access doors.
  twice('bottom', door(0.02, -3.7, 0.72, -0.15, 0.35))
  twice('bottom', door(0.16, 2.2, 1.0, 5.6, 0.42))
  twice('bottom', [[1.12, -3.6], [1.2, 0.1]])
  // Side weapon bays on the intake cheeks, aft fuselage flank.
  flanks(turned(door(-0.52, -3.3, -0.17, 0.4, 0.35)))
  flanks([[2.6, -0.42], [2.6, 0.3]])
  flanks([[5.2, -0.42], [5.2, 0.25]])

  // Lifting surfaces: hinge lines, one spar and a few tooth-edged chordwise joints.
  const on = (name: string, side: boolean) => {
    const at = (u: number, f: number) => onPart(s, name, u, f)
    const put = (pts: P[]) => { if (side) flanks(pts); else for (const v of PLAN) twice(v, pts) }
    return { span: (f: number, a: number, b: number) => put([at(a, f), at((a + b) / 2, f), at(b, f)]), chord: (u: number, f0: number, f1: number, teeth = false) => put(teeth ? zig(at(u, f0), at(u, f1), 0.34, 0.08) : [at(u, f0), at(u, f1)]) }
  }
  const wing = on('Wing', false), tail = on('Stabilator', false), up = on('VerticalTail', true)
  wing.span(0.12, 1.6, 6.7); wing.span(0.8, 1.8, 6.3); wing.span(0.72, 2.05, 6.4)
  for (const u of [4.25, 6.3]) wing.chord(u, 0.8, 0.99)
  wing.chord(3.05, 0.12, 0.72, true); wing.chord(5.75, 0.12, 0.72, true)
  tail.span(0.14, 1.9, 4.3); tail.span(0.84, 1.9, 4.3); tail.chord(2.15, 0.14, 0.84, true)
  up.span(0.7, 0.2, 2.6); up.span(0.11, 0.35, 2.85); up.chord(2.6, 0.7, 0.99); up.chord(2.85, 0.02, 0.98, true)
  // Nozzle flaps: hinge line and tile joints.
  for (const v of PLAN) {
    twice(v, [[0.13, 6.97], [1.07, 6.97]])
    for (const x of [0.36, 0.6, 0.84]) twice(v, [[x, 6.97], [x, 7.52 - Math.abs(x - 0.6) * 0.45]])
  }
  return out
}

/** Lighter edge treatment, kept off the roots so it does not print on the body beneath. */
function edges(s: Shapes): Stroke[] {
  const w = 0.13, band = { w, color: 0x868b8f, alpha: 0.55, under: true }
  const run = (name: string, views: View[], a: number, b: number) => [0, 1].flatMap(e => {
    const pts = [a, b].map(u => { const p = onPart(s, name, u, e), q = onPart(s, name, u, 1 - e), side = views === SIDES ? 0 : 1; const d = Math.sign(q[side]! - p[side]!) * w / 2; return (side ? [p[0], p[1] + d] : [p[0] + d, p[1]]) as P })
    return views.flatMap(view => views === SIDES ? [{ ...band, view, pts }] : [{ ...band, view, pts }, { ...band, view, pts: flip(pts) }])
  })
  return [...run('Wing', PLAN, 2.1, 6.72), ...run('Stabilator', PLAN, 1.95, 4.35), ...run('VerticalTail', SIDES, 0.35, 3.15)]
}

const f22Wings = (s: Shapes) => usWings(s, 'USAF', 4.4, 0.42, 0.42, [-2.72, 0.08], 0.17)

/** Edge of the canopy where it meets the skin, starboard half: [half-width, z]. */
const SILL: P[] = [[0, -7.29], [0.1, -7.2], [0.216, -7], [0.318, -6.8], [0.41, -6.6], [0.45, -6.2], [0.482, -5.8], [0.497, -5.4], [0.496, -4.7], [0.469, -4.2], [0.414, -3.6], [0.334, -3.4], [0.253, -3.2], [0.174, -3], [0, -2.72]]
const DECK: P[] = [...SILL, ...flip(SILL).reverse()].map(([x, z]) => [x * 1.02, z] as const)

const skin = camo({
  tones: [{ color: 0x767b80, above: 0 }, { color: 0x545a60, above: 0.5 }], pattern: 'soft', size: 3.4, seed: 22, edge: 0.05,
  under: 0x74797e, underY: -0.3, radome: { z: -8.2, color: 0x686e73 },
})
const flap = rgb(0x5c5f61)
const colour: PaintScheme['colour'] = (view, a, b, out) => {
  skin(view, a, b, out)
  // Nozzle flaps: bare heat-resistant skin, browner toward the edge.
  if ((view === 'top' || view === 'bottom') && Math.abs(a) > 0.105 && Math.abs(a) < 1.1 && b > 6.97) {
    const heat = smooth(7.05, 7.55, b)
    out[0] = flap[0] + 8 * heat; out[1] = flap[1] - 2 * heat; out[2] = flap[2] - 10 * heat
  }
}

export const spec: JetSpec = {
  paint: {
    colour, lines,
    fills: [{ view: 'top', pts: DECK, color: 0x2b2f32 }],
    strokes: s => [
      ...edges(s), ...f22Wings(s).strokes,
      ...[SILL, flip(SILL)].map((pts): Stroke => ({ view: 'top', pts, w: 0.05, color: 0x3a3f43 })),
      ...fin(s, 1.75, 0.36, 'FF', 0.52),
      ...finSerial(s),
    ],
    badges: s => f22Wings(s).badges,
    soot: { x: 0.6, half: 0.5, yMax: -0.6, z0: 6.6, z1: 8 }, jointContrast: 0.75,
  },
  seat: [-0.07, -1.5], wide: 1.12, nozzle: { style: 'flat', petals: 0 }, goldGlass: true,
}

/** AF over the year in small letters, then the last three, side by side on each face. */
function finSerial(s: Shapes): Stroke[] {
  const [z, y] = onPart(s, 'VerticalTail', 1.08, 0.38)
  return SIDES.flatMap(view => {
    const d = view === 'right' ? -1 : 1
    const put = (word: string, along: number, up: number, h: number) => text(view, word, [z + d * along, y + up], h, [d, 0], [0, 1])
    return [...put('AF', -0.44, 0.085, 0.13), ...put('09', -0.44, -0.085, 0.13), ...put('182', 0.08, 0, 0.3)]
  })
}
