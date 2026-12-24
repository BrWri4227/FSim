import type { JetSpec } from '../core/JetSpecs'
import { autoLines, camo, edgeBands, noise, onPart, rgb, sideText, smooth, type Badge, type Line, type P, type PaintScheme } from '../core/JetPaint'
import { redStars, type Shapes } from './common'

const pattern = (light: number) => camo({
  tones: [{ color: 0x73828d, above: 0 }, { color: 0x596975, above: 0.42 }, { color: 0x414d57, above: 0.6 }, { color: light, above: 0.77 }], pattern: 'splinter', size: 2.1, seed: 57,
  under: 0x7e919e, underY: -9,
})
const body = pattern(0x7f8d98), nose = pattern(0x73828d)
/** The same splinters all over, without the palest tone round the windscreen. */
const splinter: PaintScheme['colour'] = (view, x, z, out) => (z < -5.5 ? nose : body)(view, x, z, out)
const FIN = rgb(0x73828d), FIN_DARK = rgb(0x4d5b66)
const UNDER = rgb(0x7e919e), RADOME = rgb(0x56636d), METAL = rgb(0x746e67)

/** Upper body and spine from Su57Exterior: z, half-width, height above centre, centre height, roundness. */
type Section = readonly [number, number, number, number, number]
const BODY: Section[] = [
  [-10.4, 0.02, 0.01, -0.12, 2], [-9.6, 0.38, 0.24, -0.1, 1.6], [-8.3, 0.66, 0.44, -0.04, 1.7], [-6.8, 0.86, 0.56, 0, 1.9], [-5.2, 1.05, 0.58, 0.05, 2.2],
  [-3.2, 1.75, 0.5, 0.1, 2.8], [0, 2.3, 0.45, 0.1, 3.2], [3.5, 2.25, 0.4, 0.1, 3.2], [6.5, 1.35, 0.32, 0.05, 2], [8, 0.5, 0.27, 0.05, 2], [9.75, 0.05, 0.05, 0.05, 2],
]
const SPINE: Section[] = [[-4.6, 0.4, 0.36, 0.4, 2.5], [-0.5, 0.7, 0.28, 0.38, 3], [5, 0.45, 0.16, 0.3, 3]]
/** Distance from the centreline to the skin at height `y`; null above it or past its ends. */
const skinAt = (part: Section[], z: number, y: number): number | null => {
  for (let i = 1; i < part.length; i++) {
    const a = part[i - 1]!, b = part[i]!
    if (z < a[0] || z > b[0]) continue
    const t = (z - a[0]) / (b[0] - a[0]), at = (k: 1 | 2 | 3 | 4) => a[k] + (b[k] - a[k]) * t
    const h = Math.max(0, (y - at(3)) / at(2))
    return h < 1 ? at(1) * (1 - h ** at(4)) ** (1 / at(4)) : null
  }
  return null
}

const colour: PaintScheme['colour'] = (view, a, b, out) => {
  const plan = view === 'top' || view === 'bottom', z = plan ? b : a
  if (view === 'top') splinter('top', a, z, out)
  else if (view === 'bottom') for (let i = 0; i < 3; i++) out[i] = UNDER[i]!
  else {
    const s = view === 'right' ? 1 : -1
    if (z > 4 && b > 0.33) {
      // Fins: a dark wedge at the front of the root and another across the tip.
      const up = b - 0.3, c = up < (5.95 - z) * 0.8 || up > 1 + (7.8 - z) * 1.15 ? FIN_DARK : FIN
      for (let i = 0; i < 3; i++) out[i] = c[i]!
    } else splinter('top', s * (skinAt(BODY, z, b) ?? skinAt(SPINE, z, b) ?? 0.3), z, out)
    const low = 1 - smooth(-0.24, -0.14, b + (noise(z * 0.8 + 57, 5.5) - 0.5) * 0.12)
    for (let i = 0; i < 3; i++) out[i]! += (UNDER[i]! - out[i]!) * low
  }
  const across = Math.abs(a)
  if (z > 6.9 && (plan ? across > Math.max(0.75, skinAt(BODY, z, 0) ?? 0) && across < 1.78 : b < 0.05)) {
    const k = smooth(6.9, 6.95, z), heat = 0.88 + 0.24 * noise(a * 3 + 5, b * 3)
    for (let i = 0; i < 3; i++) out[i]! += (METAL[i]! * heat - out[i]!) * k
  }
  if (z < -8.6) for (let i = 0; i < 3; i++) out[i] = RADOME[i]!
}

/** Sizes at which the thin blue rim falls evenly across the texture's pixels. */
const badges = (s: Shapes): Badge[] => redStars(s, [5.75, 0.45], [1.6, 0.36], 0.395).map(m => m.view === 'top' || m.view === 'bottom' ? m : { ...m, r: 0.359 })

/** Panel lines without the access doors that would run under a star. */
const lines = (s: Shapes): Line[] => {
  const marks = badges(s)
  return autoLines(s, { seed: 57, serrated: true, frameStep: 1.5, ribStep: 1.5 }).filter(l => {
    if (l.pts.length !== 5 || !l.rivets) return true
    const as = l.pts.map(p => p[0]), bs = l.pts.map(p => p[1])
    return !marks.some(m => m.view === l.view
      && m.at[0] > Math.min(...as) - m.r * 1.4 && m.at[0] < Math.max(...as) + m.r * 1.4
      && m.at[1] > Math.min(...bs) - m.r * 1.4 && m.at[1] < Math.max(...bs) + m.r * 1.4)
  })
}

/** Matt black deck round the cockpit opening, just inside the glass: half-width along z. */
const DECK: P[] = [[-7.72, 0.1], [-7.5, 0.23], [-7.3, 0.35], [-7, 0.4], [-6.4, 0.45], [-5.5, 0.44], [-5.2, 0.38], [-4.9, 0.31], [-4.65, 0.2]]

export const spec: JetSpec = {
  paint: {
    colour, lines, badges,
    fills: [{ view: 'top', color: 0x24282b, pts: [...DECK.map(([z, w]): P => [w, z]), ...[...DECK].reverse().map(([z, w]): P => [-w, z])] }],
    strokes: s => [
      ...edgeBands(s.filter(q => q.name !== 'LEVCON'), 0.12, 0x4a5761, 0.6),
      ...sideText('057', [-7.2, 0.0], 0.27, 0x23407f, 0xb4bcbf),
      ...sideText('RF-81774', onPart(s, 'VerticalTail', 0.5, 0.52), 0.19, 0x1f282f),
    ],
    soot: { x: 1.45, half: 0.65, yMax: 0.1, z0: 6.8, z1: 8.9 }, jointContrast: 0.65,
  },
  seat: [-0.08, -2.35], wide: 1.05, nozzle: { style: 'serrated', petals: 16 }, goldGlass: true,
}
