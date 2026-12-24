import type { AirframeShape } from '../core/AirframeKit'
import type { JetSpec } from '../core/JetSpecs'
import { autoLines, camo, edgeBands, onPart, seams, text, type Line, type P, type Stroke, type View } from '../core/JetPaint'
import { fin, usWings } from './common'

type Shapes = readonly AirframeShape[]

const DARK_INK = 0x22272b
const f35Wings = (s: Shapes) => usWings(s, 'USAF', 3.5, 0.42, 0.36, [-1.4, 0.02], 0.18)

/** The two letters of the base code, set a little wider than the usual lettering. */
const tailCode = (s: Shapes): Stroke[] => {
  const [z, y] = onPart(s, 'VerticalTail', 1.4, 0.36), h = 0.5, gap = 0.27
  return ([['right', -1], ['left', 1]] as const).flatMap(([view, dir]) =>
    ['H', 'L'].flatMap((ch, i) => text(view, ch, [z + dir * (i ? gap : -gap), y], h, [dir, 0], [0, 1], DARK_INK)))
}

/** Boxes round the markings that joints stay out of. */
function markings(s: Shapes): { views: View[]; at: P; half: P }[] {
  const wing = onPart(s, 'Wing', 3.5, 0.42), code = onPart(s, 'VerticalTail', 1.4, 0.36), serial = onPart(s, 'VerticalTail', 0.85, 0.36)
  return [
    ...[-1, 1].map(k => ({ views: ['top', 'bottom'] as View[], at: [k * wing[0], wing[1]] as P, half: [0.72, 0.34] as P })),
    { views: ['right', 'left'], at: code, half: [0.5, 0.32] },
    { views: ['right', 'left'], at: serial, half: [0.62, 0.12] },
    { views: ['right', 'left'], at: [-1.4, 0.02], half: [0.45, 0.24] },
  ]
}

/** Radome joint, and where the auto-drawn long seams start. */
const RADOME_Z = -7.1, SEAM_Z = -6.3

/** Run the strips on to the radome joint and over the shoulder, and stop the flank ones at the tail shelves. */
function tidy(l: Line): Line[] {
  const plan = l.view === 'top' || l.view === 'bottom', surface = l.pts.length < 6 && l.pts.length > 2
  if (surface) return [l]
  let pts = l.pts
  // Fuselage frames end short of the tail shelves.
  if (plan && pts[0]![1] > 2.7 && Math.abs(pts[0]![0] + pts[pts.length - 1]![0]) < 0.01) pts = pts.filter(p => Math.abs(p[0]) < 0.82)
  if (!plan) {
    // The upper flank seam would run along the chine, half in the top view.
    if (l.pts.length > 2 && l.pts[1]![1] > 0) return []
    pts = pts.filter(p => p[0] < 2.7)
    if (l.pts.length === 2 && pts.length === 2 && pts[0]![0] === pts[1]![0]) {
      const mid = (pts[0]![1] + pts[1]![1]) / 2
      pts = pts.map(p => [p[0], mid + (p[1] - mid) * 1.17] as const)
    }
  }
  if (pts.length < 2) return []
  const first = pts[0]!
  if (Math.abs((plan ? first[1] : first[0]) - SEAM_Z) < 1e-6) pts = [plan ? [first[0] * 0.68, RADOME_Z] : [RADOME_Z, first[1] * 0.68 - 0.02], ...pts]
  return [{ ...l, pts }]
}

const crosses = (l: Line, m: { views: View[]; at: P; half: P }) => m.views.includes(l.view) && l.pts.some((p, i) => {
  const q = l.pts[i + 1] ?? p
  return Array.from({ length: 21 }, (_, k) => k / 20).some(t => Math.abs(p[0] + (q[0] - p[0]) * t - m.at[0]) < m.half[0] && Math.abs(p[1] + (q[1] - p[1]) * t - m.at[1]) < m.half[1])
})

/**
 * `tape`: the pale sealing strips over the joints, which have no visible groove.
 * `cut`: hinge lines and access doors. This skin shows no rivets or spar lines.
 */
function joints(s: Shapes): { tape: Line[]; cut: Line[] } {
  const keepOut = markings(s)
  const all = autoLines(s, { seed: 351, serrated: true, frameStep: 1.6, ribStep: 1.9 }).filter(l => !keepOut.some(m => crosses(l, m)))
  return {
    tape: [
      ...all.filter(l => !l.rivets).flatMap(tidy),
      ...(['top', 'bottom'] as const).map((view): Line => ({ view, pts: [[-0.5, RADOME_Z], [0.5, RADOME_Z]] })),
      ...(['right', 'left'] as const).map((view): Line => ({ view, pts: [[RADOME_Z, -0.45], [RADOME_Z, 0.35]] })),
    ],
    cut: all.filter(l => l.rivets ? l.pts.length === 5 : l.pts.length > 2 && l.pts.length < 6).map(l => ({ ...l, rivets: false })),
  }
}

export const spec: JetSpec = {
  paint: {
    colour: camo({
      tones: [{ color: 0x5f6466, above: 0 }, { color: 0x595e61, above: 0.5 }], pattern: 'soft', size: 2.4, seed: 351, edge: 0.08,
      under: 0x606567, underY: -0.3, radome: { z: -7.1, color: 0x55595c },
    }),
    lines: s => joints(s).cut,
    strokes: s => [
      ...edgeBands(s, 0.15, 0x767b7e, 0.8), ...seams(joints(s).tape, 0.06, 0x767b7e, 0.6),
      ...f35Wings(s).strokes, ...tailCode(s), ...fin(s, 0.85, 0.36, 'AF 13-5071', 0.13, DARK_INK),
    ],
    badges: s => f35Wings(s).badges,
    soot: { x: 0, half: 0.75, yMax: 0.7, z0: 4.4, z1: 6 }, jointContrast: 0.75,
  },
  seat: [-0.07, -0.75], wide: 1.1, nozzle: { style: 'serrated', petals: 14 }, goldGlass: true, hud: false,
}
