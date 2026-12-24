import type { JetSpec } from '../core/JetSpecs'
import { autoLines, camo, onPart, sideText, smooth, SIDES, type Fill, type Line, type P, type PaintScheme, type Stroke, type View } from '../core/JetPaint'
import { usWings, type Shapes } from './common'

/** Shark mouth and eye round the gun, both flanks. */
function sharkMouth(): Fill[] {
  const N = 12
  const upper = (t: number): P => [-6.78 + 1.72 * t, -0.42 - 0.16 * Math.sin(t * Math.PI) + 0.17 * t]
  const lower = (t: number): P => [-6.78 + 1.72 * t, -0.62 - 0.27 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85) + 0.37 * t * t]
  const ring = (k: number): P[] => {
    const up = Array.from({ length: N + 1 }, (_, i) => upper(i / N)), low = Array.from({ length: N + 1 }, (_, i) => lower(1 - i / N))
    return [...up.map(([z, y]) => [z, y + k] as const), ...low.map(([z, y]) => [z, y - k] as const)]
  }
  const teeth: P[][] = []
  for (let i = 0; i < 9; i++) {
    const a = i / 9.6, b = (i + 1) / 9.6, m = (a + b) / 2
    const gap = upper(m)[1] - lower(m)[1]
    teeth.push([upper(a), upper(b), [upper(m)[0] + 0.02, upper(m)[1] - gap * 0.42]], [lower(a), lower(b), [lower(m)[0] + 0.02, lower(m)[1] + gap * 0.36]])
  }
  const disc = (c: P, r: number, squash = 1): P[] => Array.from({ length: 20 }, (_, i) => { const a = i / 20 * Math.PI * 2; return [c[0] + r * Math.cos(a), c[1] + r * squash * Math.sin(a)] as const })
  return (['right', 'left'] as View[]).flatMap(view => [
    { view, pts: ring(0.035), color: 0x15171a },
    { view, pts: ring(0), color: 0x7e1c1a },
    ...teeth.map(pts => ({ view, pts, color: 0xd8d9d2 })),
    { view, pts: disc([-5.72, -0.16], 0.125, 0.72), color: 0x15171a },
    { view, pts: disc([-5.72, -0.16], 0.1, 0.72), color: 0xd8d9d2 },
    { view, pts: disc([-5.75, -0.16], 0.045), color: 0x15171a },
  ])
}

/** Dark canopy shape painted under the nose, so the jet's roll is hard to read. */
function falseCanopy(z0: number, z1: number, w: number): Fill {
  const n = 28
  return { view: 'bottom', color: 0x33393e, alpha: 0.9, pts: Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; return [w * Math.sin(a), (z0 + z1) / 2 - (z1 - z0) / 2 * Math.cos(a)] as const }) }
}

const a10Wings = (s: Shapes) => usWings(s, 'USAF', 6.3, 0.36, 0.5, [2.5, -0.26], 0.16)

const CODE_INK = 0x1b1f22
/** Tail code and serial ("AF 80" stacked before "194"), clear of the rudder. */
function tailMarks(s: Shapes): Stroke[] {
  const bold = (q: Stroke[], k: number) => q.map(o => ({ ...o, w: o.w * k, alpha: 0.95 }))
  const [z, y] = onPart(s, 'VerticalTail', 1.2, 0.36), low = onPart(s, 'VerticalTail', 0.62, 0.34)
  // Each side reads nose-to-tail in its own direction, so the small stack leads on both.
  const serial = (view: View, dir: number) => [
    ...sideText('AF', [low[0] - dir * 0.27, low[1] + 0.06], 0.085, CODE_INK), ...sideText('80', [low[0] - dir * 0.27, low[1] - 0.06], 0.085, CODE_INK),
    ...sideText('194', [low[0] + dir * 0.08, low[1]], 0.2, CODE_INK),
  ].filter(o => o.view === view)
  return [...bold(sideText('FT', [z, y], 0.56, CODE_INK), 1.15), ...bold([...serial('right', -1), ...serial('left', 1)], 1.1)]
}

/** Areas kept free of panel joints so markings stay readable: view, then two corners. */
function clearOf(lines: Line[], boxes: { views: View[]; a: P; b: P }[]): Line[] {
  return lines.flatMap(l => {
    const mine = boxes.filter(q => q.views.includes(l.view))
    if (!mine.length) return [l]
    const hit = ([u, v]: P) => mine.some(({ a, b }) => u > a[0] && u < b[0] && v > a[1] && v < b[1])
    const out: Line[] = []
    let run: P[] = []
    const end = () => { if (run.length > 8) out.push({ ...l, pts: run }); run = [] }
    l.pts.slice(1).forEach((q, i) => {
      const p = l.pts[i]!, n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.03))
      for (let k = i ? 1 : 0; k <= n; k++) {
        const at: P = [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]
        if (hit(at)) end(); else run.push(at)
      }
    })
    end()
    const first = l.pts[0]!, last = l.pts[l.pts.length - 1]!
    // Half an access door looks like a mistake, so those go entirely.
    if (l.pts.length > 3 && first[0] === last[0] && first[1] === last[1] && crosses(l.pts, hit)) return []
    // Untouched joints keep their own points (rivets are spaced per segment).
    return out.length === 1 && !l.pts.some(hit) && out[0]!.pts.length > 1 && !crosses(l.pts, hit) ? [l] : out.map(o => ({ ...o, rivets: false }))
  })
}
const crosses = (pts: P[], hit: (p: P) => boolean) => pts.slice(1).some((q, i) => {
  const p = pts[i]!
  for (let k = 0; k <= 60; k++) if (hit([p[0] + (q[0] - p[0]) * k / 60, p[1] + (q[1] - p[1]) * k / 60])) return true
  return false
})

function a10Lines(s: Shapes): Line[] {
  const [wx, wz] = onPart(s, 'Wing', 6.3, 0.36), [tz, ty] = onPart(s, 'VerticalTail', 1.2, 0.36), low = onPart(s, 'VerticalTail', 0.62, 0.34)
  const wing = (x: number, w: number) => ({ views: ['top', 'bottom'] as View[], a: [x - w, wz - 0.42] as const, b: [x + w, wz + 0.42] as const })
  return clearOf(autoLines(s, { seed: 10, frameStep: 1.05, ribStep: 0.95 }), [
    wing(wx, 0.92), wing(-wx, 0.85),
    { views: SIDES, a: [tz - 0.55, ty - 0.35], b: [tz + 0.55, ty + 0.35] },
    { views: SIDES, a: [low[0] - 0.45, low[1] - 0.16], b: [low[0] + 0.45, low[1] + 0.16] },
    { views: SIDES, a: [2.08, -0.45], b: [2.92, -0.07] },
    { views: SIDES, a: [-4.5, -0.06], b: [-3.6, 0.2] },
  ])
}

/** Gunship grey over a paler underside; the fins are one plain tone behind the tail code. */
const greys = camo({
  tones: [{ color: 0x545c61, above: 0 }, { color: 0x687075, above: 0.52 }], pattern: 'soft', size: 5.5, seed: 10, edge: 0.03,
  under: 0x7f878b, underY: -0.36,
})
const colour: PaintScheme['colour'] = (view, a, b, out) => {
  greys(view, a, b, out)
  const side = view === 'right' || view === 'left'
  if (side && a > 5.6 && b > 0.62) [out[0], out[1], out[2]] = b > 2.5 ? [0x34, 0x3d, 0x4c] : [0x6a, 0x72, 0x77]
  // Exhaust staining on the tailplane behind each engine, faded out sideways.
  if (!side && b > 5.3) {
    const k = 1 - 0.2 * smooth(0.55, 0.1, Math.abs(Math.abs(a) - 1.4))
    for (let i = 0; i < 3; i++) out[i]! *= k
  }
}

/** Pale formation-light strips on the nose and tail flanks. */
const formationLights: Fill[] = SIDES.flatMap(view => ([[-4.35, 0.06, 0.62], [5.0, 0.12, 0.6]] as const).map(([z, y, len]): Fill => (
  { view, color: 0x868a72, pts: [[z, y - 0.035], [z + len, y - 0.035], [z + len, y + 0.035], [z, y + 0.035]] })))

/** Outline of the refuelling receptacle door ahead of the windscreen. */
const receptacle: Stroke[] = [{ view: 'top', w: 0.025, color: 0xb9bdba, alpha: 0.8, pts: [[-0.13, -5.82], [-0.13, -6.4], [0.13, -6.4], [0.13, -5.82]] }]

export const spec: JetSpec = {
  paint: {
    colour,
    lines: a10Lines,
    strokes: s => [...a10Wings(s).strokes, ...tailMarks(s), ...receptacle],
    fills: [...sharkMouth(), falseCanopy(-5.4, -3.2, 0.42), ...formationLights],
    badges: s => a10Wings(s).badges,
    // Staining is painted in `colour`: the shared band would cut a hard edge across the fins.
    soot: { x: 1.4, half: 0, yMax: -99, z0: 4.4, z1: 6.4 },
    jointContrast: 0.8,
  },
  seat: [0.2, -0.35], wide: 1.2, nozzle: { style: 'smooth', petals: 24 },
}
