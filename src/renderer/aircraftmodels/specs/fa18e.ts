import {
  INK, PLAN, SIDES, autoLines, noise, onPart, rect, rgb, sideText, smooth, text,
  type Badge, type Fill, type Line, type P, type PaintScheme, type Stroke, type View,
} from '../core/JetPaint'
import type { JetSpec } from '../core/JetSpecs'
import type { Shapes } from './common'

/**
 * Air-wing commander's jet of a gold-and-black dragon squadron: two-tone Navy
 * greys, dark spine and fins edged in gold. Sets it apart from the plain C.
 */
const GOLD = 0xc79a2e, DARK = 0x24282d, BLACK = 0x2b3136
const UPPER = rgb(0x6b757e), OUTER = rgb(0x7f8990), LOWER = rgb(0x98a1a6), DOME = rgb(0x757f86)
const FIN = rgb(DARK), TRIM = rgb(GOLD), METAL = rgb(0x716c65)

/** Height at which the painted part of the fins starts, and its gold tip. */
const FIN_Y = 1.0, TIP_Y = 2.92
/** Half-width of the dark spine stripe; it narrows to a point ahead of the engines. */
const spine = (z: number) => (0.16 + 0.07 * smooth(-2.5, 0.5, z)) * Math.min(smooth(-2.95, -2.5, z), 1 - 0.7 * smooth(2.5, 6.3, z)) * (z < 6.4 ? 1 : 0)

const mix = (out: number[], c: readonly number[], k: number) => { for (let i = 0; i < 3; i++) out[i]! += (c[i]! - out[i]!) * k }

const colour: PaintScheme['colour'] = (view, a, b, out) => {
  const plan = view === 'top' || view === 'bottom', z = plan ? b : a
  const wave = noise(z * 0.55 + 19, plan ? Math.abs(a) * 0.5 : 3.5) - 0.5
  for (let i = 0; i < 3; i++) out[i] = LOWER[i]!
  if (view === 'top') {
    mix(out, OUTER, 1)
    mix(out, UPPER, 1 - smooth(2.9, 3.5, Math.abs(a) + wave * 1.4))
  } else if (!plan) mix(out, UPPER, smooth(0.08, 0.3, b + wave * 0.3))
  if (z < -7.49) mix(out, DOME, 0.85)
  // Heat-stained bare metal ahead of the nozzles.
  if (z > 7.5 && (plan ? Math.abs(a) < 1.05 : b < 0.55)) mix(out, METAL, smooth(7.5, 7.56, z))
  if (view === 'top') {
    const w = spine(z), x = Math.abs(a)
    if (w > 0.02) { mix(out, TRIM, 1 - smooth(w + 0.03, w + 0.05, x)); mix(out, FIN, 1 - smooth(w - 0.01, w + 0.01, x)) }
  } else if (!plan && z > 2.2 && b > FIN_Y - 0.09) {
    mix(out, TRIM, 1)
    if (b > FIN_Y && (b < TIP_Y || b > TIP_Y + 0.17)) mix(out, FIN, 1)
  }
}

// ── Dragon on the fins ───────────────────────────────────────────────────────
/** Dragon coordinates (forward, up) to (z, y). */
const DRAGON: P = [4.8, 1.5]
const dragon = ([f, u]: P): P => [DRAGON[0] - f * 0.92, DRAGON[1] + u * 0.92]
const coil = (t: number): P => [-0.98 + 1.5 * t, 0.17 * Math.sin(t * 10.2 + 2.9) * (1.1 - 0.45 * t) + 0.16 * t * t]
const COILS = 36
const [hf, hu] = coil(1)
const dragonStrokes: Stroke[] = SIDES.flatMap(view => {
  const line = (pts: P[], w: number, color = GOLD): Stroke => ({ view, w, color, pts: pts.map(dragon) })
  return [
    ...Array.from({ length: COILS }, (_, i) => line([coil(i / COILS), coil((i + 1) / COILS)], 0.03 + 0.1 * smooth(0, 0.6, i / COILS) - 0.03 * smooth(0.75, 1, i / COILS))),
    // Forelegs, hind legs and claws.
    line([[0.28, 0.02], [0.4, -0.16], [0.54, -0.16]], 0.035), line([[0.4, -0.16], [0.5, -0.24]], 0.025),
    line([[-0.3, -0.05], [-0.2, -0.24], [-0.05, -0.24]], 0.035), line([[-0.2, -0.24], [-0.1, -0.32]], 0.025),
    // Wing fingers and eye.
    line([[0.13, 0.16], [-0.12, 0.42]], 0.018, DARK), line([[0.11, 0.14], [-0.3, 0.3]], 0.018, DARK),
    line([[hf + 0.07, hu + 0.05], [hf + 0.1, hu + 0.05]], 0.03, DARK),
  ]
})
const DRAGON_PARTS: P[][] = [
  // Head with open jaws and swept horns.
  [[-0.08, -0.06], [0.04, -0.09], [0.2, -0.13], [0.24, -0.09], [0.1, -0.02], [0.28, 0.0], [0.27, 0.06], [0.14, 0.1], [0.04, 0.12], [-0.2, 0.25], [-0.08, 0.1], [-0.2, 0.12], [-0.08, 0.04]].map(([f, u]) => [hf + f!, hu + u!] as const),
  // Wing, scalloped along its trailing edge.
  [[0.24, 0.05], [0.17, 0.4], [0.02, 0.62], [-0.02, 0.46], [-0.2, 0.52], [-0.2, 0.36], [-0.42, 0.36], [-0.32, 0.23], [-0.4, 0.12], [-0.1, 0.12]],
  // Barbed tail.
  ([[0.03, -0.03], [0.02, 0.05], [-0.06, 0.13], [-0.16, 0.02], [-0.06, -0.08]] as P[]).map(([f, u]) => [coil(0)[0] + f, coil(0)[1] + u] as const),
]

// ── Markings, and the skin kept clear of joints under them ───────────────────
const MODEX: P = [-7.02, -0.13], NAVY: P = [4.98, 0.115], UNIT: P = [4.98, -0.1], STAR: P = [-4.55, -0.24]
const WING_S = 4.65, WING_H = 0.52, CODE_H = 0.46
const code = (s: Shapes) => onPart(s, 'VerticalTail', 2.07, 0.36)

const box = (views: View[], [a, b]: P, ha: number, hb: number) => ({ views, a0: a - ha, a1: a + ha, b0: b - hb, b1: b + hb })
function clearAreas(s: Shapes) {
  const w = onPart(s, 'Wing', WING_S, 0.45)
  return [
    box(SIDES, MODEX, 0.46, 0.22), box(SIDES, [4.98, 0.02], 0.6, 0.27), box(SIDES, STAR, 0.42, 0.24),
    box(SIDES, code(s), 0.36, 0.29), box(SIDES, [DRAGON[0] + 0.12, DRAGON[1] + 0.12], 1.02, 0.46),
    box(PLAN, w, 1.0, 0.36), box(PLAN, [-w[0], w[1]], 0.9, 0.5),
  ]
}

/** Cut the joints where they would run through a marking. */
function clip(lines: Line[], areas: ReturnType<typeof clearAreas>): Line[] {
  return lines.flatMap(line => areas.filter(q => q.views.includes(line.view)).reduce<P[][]>((runs, q) => runs.flatMap(pts => {
    const out: P[][] = []
    let run: P[] = []
    const add = (p: P, r: P) => { if (Math.hypot(r[0] - p[0], r[1] - p[1]) < 1e-6) return; if (!run.length) run.push(p); run.push(r) }
    const end = () => { if (run.length > 1) out.push(run); run = [] }
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i]!, r = pts[i + 1]!, d: P = [r[0] - p[0], r[1] - p[1]]
      let t0 = 0, t1 = 1
      for (const [from, by, lo, hi] of [[p[0], d[0], q.a0, q.a1], [p[1], d[1], q.b0, q.b1]] as const) {
        if (Math.abs(by) < 1e-9) { if (from < lo || from > hi) t1 = -1; continue }
        const u = (lo - from) / by, v = (hi - from) / by
        t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v))
      }
      if (t0 >= t1) { add(p, r); continue }
      const at = (t: number): P => [p[0] + d[0] * t, p[1] + d[1] * t]
      add(p, at(t0)); end(); add(at(t1), r)
    }
    end()
    return out
  }), [line.pts]).map(pts => ({ ...line, pts })))
}

/** Touched-up panels, a shade off the paint around them. */
const patches: Fill[] = ([
  ['top', 1.5, 0.9, 2.5, 1.7, 0x87919a], ['top', -2.7, 1.9, -1.9, 2.7, 0x5f6971], ['top', -1.5, -2.6, -1.0, -1.7, 0x87919a],
  ['top', 3.6, 2.7, 4.3, 3.2, 0x6d7780], ['top', 1.7, 7.2, 2.4, 7.9, 0x606a72], ['top', -2.6, 7.4, -1.7, 7.9, 0x8a949b],
  ['right', -3.9, 0.2, -3.1, 0.45, 0x828c94], ['left', -2.9, 0.18, -2.0, 0.42, 0x59636b], ['right', 1.2, -0.5, 2.0, -0.2, 0x868f96], ['left', 0.2, -0.5, 1.1, -0.2, 0x868f96],
  ['bottom', -0.5, -1.2, 0.3, 0.2, 0x858e94], ['bottom', 1.8, 0.8, 2.9, 1.6, 0x868f96],
] as const).map(([view, a0, b0, a1, b1, color]) => ({ view, pts: rect(a0, b0, a1, b1), color, alpha: 0.45 }))

const paint: PaintScheme = {
  colour,
  jointContrast: 0.62,
  lines: s => clip(autoLines(s, { seed: 19, frameStep: 1.75, ribStep: 1.6 }), clearAreas(s)),
  fills: [...patches, ...SIDES.flatMap(view => DRAGON_PARTS.map((pts): Fill => ({ view, pts: pts.map(dragon), color: GOLD })))],
  strokes: s => {
    const w = onPart(s, 'Wing', WING_S, 0.45)
    return [
      ...dragonStrokes,
      ...sideText('NE', code(s), CODE_H, GOLD),
      ...sideText('300', MODEX, 0.33, BLACK),
      ...sideText('NAVY', NAVY, 0.22, BLACK), ...sideText('VFA 192', UNIT, 0.13, BLACK),
      ...text('top', 'NAVY', w, WING_H, [1, 0], [0, -1], INK), ...text('bottom', 'NAVY', w, WING_H, [-1, 0], [0, -1], INK),
      // Formation light strips.
      ...SIDES.map((view): Stroke => ({ view, pts: [[-4.7, 0.33], [-4.05, 0.34]], w: 0.05, color: 0x9ea481 })),
    ]
  },
  badges: s => {
    const w = onPart(s, 'Wing', WING_S, 0.45)
    return [
      ...PLAN.map((view): Badge => ({ view, at: [-w[0], w[1]], r: 0.4, up: [0, -1], kind: 'usLowVis' })),
      ...SIDES.map((view): Badge => ({ view, at: STAR, r: 0.17, up: [0, 1], kind: 'usLowVis' })),
    ]
  },
  soot: { x: 0.52, half: 0.6, yMax: 0.35, z0: 6.0, z1: 8.4 },
}

export const spec: JetSpec = { paint, seat: [-0.06, -1.25], wide: 1.1, nozzle: { style: 'petals', petals: 12 } }
