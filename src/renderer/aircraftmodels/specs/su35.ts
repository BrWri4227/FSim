import { autoLines, noise, onPart, rgb, sideText, smooth, type Badge, type Line, type P, type PaintScheme } from '../core/JetPaint'
import type { JetSpec } from '../core/JetSpecs'

type Shapes = Parameters<PaintScheme['lines']>[0]

const MID = rgb(0x596e7e), DARK = rgb(0x35424e), LIGHT = rgb(0x74899a)
const METAL = rgb(0x787571), SCORCHED = rgb(0x5c5855)
/** The rear nacelles are unpainted from here to the nozzles. */
const METAL_Z = 7.15

interface Patch { rgb: number[]; pts: P[]; box: [number, number, number, number] }
const patch = (color: number[], pts: P[]): Patch => {
  const a = pts.map(p => p[0]), b = pts.map(p => p[1])
  return { rgb: color, pts, box: [Math.min(...a), Math.max(...a), Math.min(...b), Math.max(...b)] }
}

/** Straight-edged splinter patches over the middle blue-grey, laid out so every marking sits on one colour. */
const PLAN_PATCHES = [
  // Forward fuselage; these run off both shoulders and down the flanks.
  patch(DARK, [[-4, -10], [4, -10], [4, -6.6], [-4, -5.9]]),
  patch(LIGHT, [[-1.6, -4.3], [1.9, -5.2], [1.9, -3.9], [0.2, -3.1], [-1.6, -3.4]]),
  // Back and starboard wing.
  patch(DARK, [[-0.7, -2.2], [1.2, -3.0], [2.2, -2.8], [3.9, -0.2], [2.9, 1.5], [1.0, 0.7], [-1.0, 1.4]]),
  patch(LIGHT, [[3.1, 1.9], [4.3, 2.5], [4.1, 6], [2.0, 6], [2.0, 3.4]]),
  patch(DARK, [[6.35, 0], [8, 0], [8, 6], [6.7, 6], [6.05, 3.3]]),
  // Port wing.
  patch(LIGHT, [[-1.4, -3.0], [-2.4, -2.6], [-4.7, 0.2], [-4.2, 1.3], [-2.7, 0.5], [-1.3, -0.8]]),
  patch(DARK, [[-1.5, 2.4], [-3.4, 1.7], [-4.35, 3.0], [-4.1, 6], [-1.5, 6]]),
  patch(LIGHT, [[-8, 1], [-6.5, 1], [-6.0, 3.2], [-6.5, 6], [-8, 6]]),
  // Rear fuselage and tailplanes.
  patch(LIGHT, [[-0.8, 2.9], [1.6, 2.4], [1.8, 4.3], [0.5, 5.3], [-0.5, 4.5]]),
  patch(DARK, [[-1.6, 6.1], [0.2, 5.9], [1.1, 7.4], [0.3, 8.7], [-1.0, 8.4]]),
  patch(DARK, [[2.0, 7.9], [3.5, 8.6], [3.9, 11], [2.0, 11]]),
  patch(LIGHT, [[-3.2, 6], [-3.7, 8.4], [-5.4, 9.3], [-5.4, 6]]),
]
/** Fins, in (z, y). */
const FIN_PATCHES = [
  patch(DARK, [[3, -0.4], [7.1, -0.4], [6.0, 1.3], [3, 1.3]]),
  patch(LIGHT, [[7.75, 2.7], [10, 2.0], [10, 4], [6, 4], [6, 2.95]]),
]

/** Signed distance to a polygon's edge, positive inside. */
function depth(pts: P[], x: number, y: number): number {
  let best = Infinity, odd = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i]!, [bx, by] = pts[j]!, dx = bx - ax, dy = by - ay
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t))
    if ((ay > y) !== (by > y) && x < dx * (y - ay) / dy + ax) odd = !odd
  }
  return odd ? best : -best
}

const mix = (out: number[], c: readonly number[], k: number) => { for (let i = 0; i < 3; i++) out[i]! += (c[i]! - out[i]!) * k }

/** Masked edges a few centimetres soft, so they stay clean close up. */
function lay(patches: Patch[], x: number, y: number, out: number[]): void {
  const e = 0.025
  for (const p of patches) {
    if (x < p.box[0] - e || x > p.box[1] + e || y < p.box[2] - e || y > p.box[3] + e) continue
    const d = depth(p.pts, x, y)
    if (d > -e) mix(out, p.rgb, smooth(-e, e, d))
  }
}

/** Half-width of the centre body, [z, w], from the airframe's own stations. */
const BODY: P[] = [[-11.3, 0.02], [-9.3, 0.6], [-6.4, 0.72], [-4.6, 0.85], [-2.5, 1.45], [1, 1.75], [5, 1.55], [8, 0.65], [9, 0.42]]
function bodyWidth(z: number): number {
  for (let i = 1; i < BODY.length; i++) {
    const [z0, w0] = BODY[i - 1]!, [z1, w1] = BODY[i]!
    if (z <= z1) return w0 + (w1 - w0) * Math.max(0, (z - z0) / (z1 - z0))
  }
  return 0.42
}

const UNDER = rgb(0x9bb2c2), DOME = rgb(0x78848c), TIP = rgb(0x39444d)

const colour: PaintScheme['colour'] = (view, a, b, out) => {
  const plan = view === 'top' || view === 'bottom', z = plan ? b : a
  if (view === 'bottom') for (let i = 0; i < 3; i++) out[i] = UNDER[i]!
  else {
    for (let i = 0; i < 3; i++) out[i] = MID[i]!
    if (view === 'top') lay(PLAN_PATCHES, a, b, out)
    else if (z > 4.2) lay(FIN_PATCHES, a, b, out)
    // The flank pattern is the top one folded down over the shoulder.
    else lay(PLAN_PATCHES, (view === 'right' ? 1 : -1) * (bodyWidth(z) + 0.35 - b), z, out)
    if (!plan) mix(out, UNDER, 1 - smooth(-0.2, -0.12, b))
  }
  // Rear nacelles only: the centre body, tail booms and stabilators beside them stay painted.
  if (z > METAL_Z && (plan ? Math.abs(a) > Math.max(0.46, bodyWidth(z)) && Math.abs(a) < 1.75 : b < -0.3)) {
    mix(out, METAL, 1)
    mix(out, SCORCHED, smooth(7.75, 7.79, z) * 0.4)
    const heat = 0.9 + 0.2 * noise(a * 3 + 5, b * 3)
    for (let i = 0; i < 3; i++) out[i]! *= heat
  }
  if (!plan && b > 3.12) mix(out, TIP, 1)
  if (z < -8.9) mix(out, DOME, 1)
}

const WING_STAR = 0.5, FIN_STAR = 0.42
const wingStar = (s: Shapes) => onPart(s, 'Wing', 5.2, 0.44)
const finStar = (s: Shapes) => onPart(s, 'VerticalTail', 1.95, 0.35)
const finCode = (s: Shapes) => onPart(s, 'VerticalTail', 1.2, 0.42)

function lines(shapes: Shapes): Line[] {
  const seed = 135, frameStep = 1.35, ribStep = 1.2
  const isFin = (s: Shapes[number]) => s.kind === 'surface' && s.name === 'VerticalTail'
  // The strake is mostly inside the body, so its spars would run across the back.
  const body = autoLines(shapes.filter(s => !isFin(s) && !(s.kind === 'surface' && s.name === 'LEX')), { seed, frameStep, ribStep })
    // Beside the fins, the centre body's joints would be drawn on the fins instead.
    .filter(l => l.view === 'top' || l.view === 'bottom' || !l.pts.some(([z, y]) => z > 4.2 && y > 0))
  const fins = autoLines(shapes.filter(isFin), { seed, ribStep })
  const w = wingStar(shapes), f = finStar(shapes), c = finCode(shapes)
  // Ribs and doors keep clear of the stars and the registration; spars run on under them.
  const keep: { plan: boolean; at: P; half: P }[] = [
    { plan: true, at: w, half: [0.66, 0.66] }, { plan: true, at: [-w[0], w[1]], half: [0.66, 0.66] },
    { plan: false, at: f, half: [0.56, 0.56] }, { plan: false, at: c, half: [0.7, 0.14] },
  ]
  return [...body, ...fins].filter(l => {
    const plan = l.view === 'top' || l.view === 'bottom', p = l.pts[0]!, q = l.pts[l.pts.length - 1]!
    const door = l.pts.length === 5 && p[0] === q[0] && p[1] === q[1]
    const rib = l.pts.length === 2 && Math.abs(plan ? p[0] - q[0] : p[1] - q[1]) < 0.01
    if (!door && !rib) return true
    const x = l.pts.map(v => v[0]), y = l.pts.map(v => v[1])
    return !keep.some(k => k.plan === plan && Math.max(...x) > k.at[0] - k.half[0] && Math.min(...x) < k.at[0] + k.half[0]
      && Math.max(...y) > k.at[1] - k.half[1] && Math.min(...y) < k.at[1] + k.half[1])
  })
}

const paint: PaintScheme = {
  colour,
  lines,
  jointContrast: 0.85,
  strokes: s => [
    ...sideText('07', [-7.35, 0.02], 0.52, 0xa8201f, 0xdadcd6),
    // Cyrillic for "Russian Air Force"; every letter but И is drawn like its Latin twin.
    ...sideText('BBC POCCИИ', [-1.15, -0.45], 0.27, 0x25313b),
    ...sideText('RF-95847', finCode(s), 0.18, 0x1a222a),
  ],
  badges: s => {
    const w = wingStar(s), f = finStar(s)
    return [
      ...(['top', 'bottom'] as const).flatMap((view): Badge[] => [-1, 1].map(k => ({ view, at: [k * w[0], w[1]], r: WING_STAR, up: [0, -1], kind: 'russian' }))),
      ...(['right', 'left'] as const).map((view): Badge => ({ view, at: f, r: FIN_STAR, up: [0, 1], kind: 'russian' })),
    ]
  },
  soot: { x: 1.16, half: 0.62, yMax: -0.28, z0: 6.8, z1: 9.6 },
}

export const spec: JetSpec = { paint, seat: [0.19, -1.95], wide: 1.18, nozzle: { style: 'petals', petals: 16 } }
