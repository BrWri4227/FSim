import type { JetSpec } from '../core/JetSpecs'
import { autoLines, both, camo, flip, onPart, PLAN, rgb, SIDES, sideText, smooth, text, type Badge, type Line, type P, type PaintScheme, type Stroke, type View } from '../core/JetPaint'
import type { Shapes } from './common'

/** F/A-18C of VFA-34 "Blue Blasters": two ghost greys, touched up at sea, dark low-visibility markings. */
const INK = 0x2c3338, STRIP = 0xa3a68c

/** Lettering spot: centre, letter height and half the length of the word. */
const spot = (at: P, h: number, letters: number) => ({ at, h, half: (letters * 5.4 - 1.4) / 12 * h })
const MODEX = spot([-6.5, -0.11], 0.32, 3), STAR: P = [-4.05, -0.19], STAR_R = 0.18
const UNIT = spot([4.72, 0.19], 0.15, 6), NAVY = spot([4.72, -0.07], 0.25, 4)
const finCode = (s: Shapes) => spot(onPart(s, 'VerticalTail', 1.98, 0.5), 0.62, 2)
const finNumber = (s: Shapes) => spot(onPart(s, 'VerticalTail', 2.53, 0.56), 0.15, 3)
const wingWord = (s: Shapes) => spot(onPart(s, 'Wing', 4.15, 0.45), 0.5, 4)

interface Box { views: View[]; a0: number; a1: number; b0: number; b1: number; /** Clear of hinge lines too, not only riveted joints. */ all?: boolean }
/** Areas the panel joints stay clear of. */
function clearAreas(s: Shapes): Box[] {
  const box = (views: View[], at: P, a: number, b: number): Box => ({ views, a0: at[0] - a - 0.06, a1: at[0] + a + 0.06, b0: at[1] - b - 0.05, b1: at[1] + b + 0.05 })
  const w = wingWord(s)
  return [
    ...[MODEX, UNIT, NAVY, finCode(s), finNumber(s)].map(q => box(SIDES, q.at, q.half, q.h / 2)),
    box(SIDES, STAR, STAR_R * 2, STAR_R),
    box(PLAN, w.at, w.half, w.h / 2), box(PLAN, [-w.at[0], w.at[1]], 0.68, 0.34),
    // The strake lies over the wing root here, and both would draw their joints.
    ...[[-1.97, -1.07], [1.07, 1.97]].map(([a0, a1]): Box => ({ views: ['top'], a0: a0!, a1: a1!, b0: -1.2, b1: 2.5, all: true })),
  ]
}

/** The parts of a joint outside a box. */
function outside(l: Line, q: Box): Line[] {
  if (!q.views.includes(l.view)) return [l]
  const out: Line[] = []
  for (let i = 0; i < l.pts.length - 1; i++) {
    const a = l.pts[i]!, b = l.pts[i + 1]!, da = b[0] - a[0], db = b[1] - a[1]
    let t0 = 0, t1 = 1
    for (const [p, d, lo, hi] of [[a[0], da, q.a0, q.a1], [a[1], db, q.b0, q.b1]] as const) {
      if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) t1 = -1; continue }
      const u = (lo - p) / d, v = (hi - p) / d
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v))
    }
    const at = (t: number): P => [a[0] + da * t, a[1] + db * t]
    if (t0 >= t1) { out.push({ ...l, pts: [a, b] }); continue }
    if (t0 > 0.02) out.push({ ...l, pts: [a, at(t0)] })
    if (t1 < 0.98) out.push({ ...l, pts: [at(t1), b] })
  }
  return out
}

function lines(s: Shapes): Line[] {
  const boxes = clearAreas(s)
  const kept = autoLines(s, { seed: 18, frameStep: 1.4, ribStep: 1.3 })
    // Nose-to-tail seams are replaced by the shorter ones below.
    .filter(l => l.rivets || l.pts.length < 8)
    .concat(
      both(SIDES, [[-7, 0.24], [-5.95, 0.3]]), both(SIDES, [[-2.4, 0.33], [0.5, 0.34], [3, 0.3], [7, 0.24]]),
      ...[1, -1].map(k => { const pts: P[] = [[0.6, -1.6], [0.66, 0.5], [0.66, 3], [0.6, 6.6]]; return both(['top'], k > 0 ? pts : flip(pts)) }),
    )
  return kept.flatMap(l => {
    const closed = l.pts.length === 5 && l.pts[0]![0] === l.pts[4]![0] && l.pts[0]![1] === l.pts[4]![1]
    // The anti-glare panel stays plain.
    if (closed && l.view === 'top' && l.pts[0]![1] > -7 && l.pts[0]![1] < -5.6) return []
    const cut = boxes.reduce<Line[]>((ls, q) => ls.flatMap(x => l.rivets || q.all ? outside(x, q) : [x]), [l])
    // Half an access door looks like a mistake: leave it out altogether.
    const same = cut.length === (cut[0] === l ? 1 : l.pts.length - 1) && cut.every(c => c === l || l.pts.includes(c.pts[0]!) && l.pts.includes(c.pts[1]!))
    return same ? [l] : closed ? [] : cut
  })
}

const skin = camo({
  tones: [{ color: 0x78828a, above: 0 }, { color: 0x6b757d, above: 0.56 }], pattern: 'soft', size: 3.4, seed: 18, edge: 0.05,
  under: 0x99a2a8, underY: -0.04, radome: { z: -7, color: 0x737c82 },
})
const GLARE = rgb(0x535c63), WALK = rgb(0x5d666c)

const colour: PaintScheme['colour'] = (view, a, b, out) => {
  skin(view, a, b, out)
  if (view !== 'top') return
  const x = Math.abs(a), mix = (c: readonly number[], k: number) => { for (let i = 0; i < 3; i++) out[i]! += (c[i]! - out[i]!) * k }
  // Anti-glare panel ahead of the windscreen; non-slip walkway along the strakes.
  mix(GLARE, 0.8 * (1 - smooth(0.27, 0.3, x)) * smooth(-6.98, -6.95, b) * (1 - smooth(-5.7, -5.6, b)))
  const edge = 0.83 + 0.1 * (b + 2)
  mix(WALK, 0.6 * smooth(edge, edge + 0.02, x) * (1 - smooth(edge + 0.28, edge + 0.3, x)) * smooth(-2.62, -2.6, b) * (1 - smooth(-1.02, -1, b)))
}

function strokes(s: Shapes): Stroke[] {
  const w = wingWord(s), code = finCode(s), num = finNumber(s), light = onPart(s, 'VerticalTail', 1.3, 0.3)
  const strip = (from: P, to: P): Stroke[] => SIDES.map(view => ({ view, pts: [from, to], w: 0.06, color: STRIP, alpha: 0.9 }))
  return [
    ...text('top', 'NAVY', w.at, w.h, [1, 0], [0, -1], INK), ...text('bottom', 'NAVY', w.at, w.h, [-1, 0], [0, -1], INK),
    ...sideText('NE', code.at, code.h, INK), ...sideText('401', num.at, num.h, INK),
    ...sideText('401', MODEX.at, MODEX.h, INK), ...sideText('VFA-34', UNIT.at, UNIT.h, INK), ...sideText('NAVY', NAVY.at, NAVY.h, INK),
    // Formation light strips.
    ...strip([-5.65, -0.12], [-5.0, -0.12]), ...strip(light, [light[0] + 0.6, light[1]]),
  ]
}

function badges(s: Shapes): Badge[] {
  const w = wingWord(s)
  return [
    ...(['top', 'bottom'] as const).map((view): Badge => ({ view, at: [-w.at[0], w.at[1]], r: 0.33, up: [0, -1], kind: 'usLowVis' })),
    ...(['right', 'left'] as const).map((view): Badge => ({ view, at: STAR, r: STAR_R, up: [0, 1], kind: 'usLowVis' })),
  ]
}

export const spec: JetSpec = {
  paint: { colour, lines, strokes, badges, jointContrast: 0.62, soot: { x: 0.52, half: 0.6, yMax: 0.35, z0: 5.6, z1: 7.9 } },
  seat: [-0.06, -0.95], wide: 1.1, nozzle: { style: 'petals', petals: 12 },
}
