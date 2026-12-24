import type { JetSpec } from '../core/JetSpecs'
import { autoLines, both, camo, flip, onPart, PLAN, rect, rgb, sideText, smooth, type Badge, type Line, type P, type PaintScheme, type Stroke } from '../core/JetPaint'
import type { Shapes } from './common'

/** Two-tone Soviet scheme: light grey with broad grey-green patches. */
const scheme = {
  tones: [{ color: 0x8d9a9d, above: 0 }, { color: 0x4f6058, above: 0.5 }], pattern: 'soft' as const, size: 2.9, seed: 29,
  under: 0x91a5b0, underY: -0.2, radome: { z: -7.35, color: 0xa9afa8 }, finTip: { y: 2.45, color: 0xa3aaa4 },
}
const DARK = rgb(0x4f6058)
const plain = camo(scheme)
// The nacelle's own flank and top only: the tail booms outside it stay painted.
const metal = camo({ ...scheme, bare: { x0: 0, x1: 1.46, z0: 5.6, yMax: -0.22, color: 0x716b63 } })
/** Half-width of the body's tapering tail, which stays painted between the bare engine bays. */
const tailWidth = (z: number) => z < 6.6 ? 1.1 - (z - 4.5) * 0.324 : 0.42 - (z - 6.6) * 0.4

const colour: PaintScheme['colour'] = (view, a, b, out) => {
  const top = view === 'top', body = top && Math.abs(a) < tailWidth(b)
  // The nose is narrower than the body, so its flank pattern folds down from further in.
  const fold = top || view === 'bottom' ? 0 : 0.7 * (1 - smooth(-3.6, -1.6, a)) * smooth(-0.1, 0.3, b)
  ;(body ? plain : metal)(view, a, b + fold, out)
  // The tail cone is all dark, matching its flanks.
  if (body) { const k = smooth(5.2, 5.7, b); DARK.forEach((c, i) => { out[i]! += (c - out[i]!) * k }) }
}

function stars(s: Shapes): Badge[] {
  const w = onPart(s, 'Wing', 4.55, 0.42), t = onPart(s, 'VerticalTail', 1.35, 0.36), r = 0.3
  return [
    ...PLAN.flatMap((view): Badge[] => [-1, 1].map(k => ({ view, at: [k * w[0], w[1]], r, up: [0, -1], kind: 'russian' }))),
    ...(['right', 'left'] as const).map((view): Badge => ({ view, at: t, r, up: [0, 1], kind: 'russian' })),
  ]
}

/** Cut the joints away under the stars. */
function clearOf(lines: Line[], marks: Badge[]): Line[] {
  return lines.flatMap(l => {
    const near = marks.filter(m => m.view === l.view)
    const hit = (p: P) => near.some(m => Math.hypot(p[0] - m.at[0], p[1] - m.at[1]) < m.r * 1.36)
    const runs: P[][] = [[]]
    let cut = false
    for (let i = 0; i < l.pts.length - 1; i++) {
      const a = l.pts[i]!, b = l.pts[i + 1]!, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.04))
      for (let k = i ? 1 : 0; k <= n; k++) {
        const p: P = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]
        if (hit(p)) { cut = true; if (runs[runs.length - 1]!.length) runs.push([]) } else runs[runs.length - 1]!.push(p)
      }
    }
    if (!cut) return [l]
    // An access door under a star goes altogether; longer joints stop at its edge.
    const closed = l.pts.length === 5 && l.pts[0]![0] === l.pts[4]![0] && l.pts[0]![1] === l.pts[4]![1]
    return closed ? [] : runs.filter(r => r.length > 2).map(pts => ({ ...l, pts }))
  })
}

/** Spring-loaded intake louvres on the wing roots, used with the main intakes shut for take-off. */
const LOUVRES = [-1.75, -1.5, -1.25, -1.0, -0.75, -0.5]
const LX0 = 0.62, LX1 = 1.04

function lines(s: Shapes): Line[] {
  const auto = autoLines(s.filter(o => o.name !== 'LEX'), { seed: 29, frameStep: 1.35, ribStep: 1.2 })
  // Nothing else is drawn across the louvre panels.
  const inPanel = (p: P) => Math.abs(p[0]) > LX0 - 0.1 && Math.abs(p[0]) < LX1 + 0.1 && p[1] > -2 && p[1] < -0.25
  const kept = auto.filter(l => !(l.view === 'top' && l.pts.length === 5 && l.pts.some(inPanel)))
  const panel = rect(LX0 - 0.07, -1.93, LX1 + 0.07, -0.32)
  // Wing-root extension: spar joint along the edge and two ribs.
  const root: P[][] = [[[0.95, -3.55], [1.42, -2.1], [1.92, -0.4]], [[1.3, -1.6], [1.62, -1.6]], [[1.45, -0.5], [1.88, -0.5]]]
  return [
    ...clearOf(kept, stars(s)),
    { view: 'top', pts: panel, rivets: true }, { view: 'top', pts: flip(panel), rivets: true },
    ...root.flatMap(pts => [...both(PLAN, pts, true), ...both(PLAN, flip(pts), true)]),
  ]
}

const louvres: Stroke[] = LOUVRES.flatMap(z => [-1, 1].flatMap((k): Stroke[] => [
  { view: 'top', pts: [[k * LX0, z], [k * LX1, z]], w: 0.1, color: 0x23292b, alpha: 0.85 },
  { view: 'top', pts: [[k * LX0, z + 0.07], [k * LX1, z + 0.07]], w: 0.03, color: 0xa3adae, alpha: 0.6 },
]))

export const spec: JetSpec = {
  paint: {
    colour, lines,
    strokes: () => [...louvres, ...sideText('07', [-6.55, 0], 0.44, 0x24458c, 0xdadcd6)],
    // Heat-resistant steel round the cannon muzzle in the port wing root.
    fills: [{ view: 'top', pts: rect(-1.0, -3.0, -0.72, -2.15), color: 0x66635d, alpha: 0.9 }],
    badges: stars,
    soot: { x: 1, half: 0.5, yMax: -0.2, z0: 5.6, z1: 7.8 },
    jointContrast: 0.8,
  },
  seat: [-0.06, -1.0], wide: 1, nozzle: { style: 'petals', petals: 16 },
}
