import { both, flip, noise, PLAN, rect, rgb, SIDES, sideText, smooth, text, type Line, type P, type PaintScheme, type View } from '../core/JetPaint'

/**
 * F-16C two-tone grey with hand-placed panel lines
 * (the other jets draw theirs from the model's shapes).
 */
/** A plan-view line drawn on both wings. */
const pair = (pts: P[], rivets = false): Line[] => [...both(PLAN, pts, rivets), ...both(PLAN, flip(pts), rivets)]
/** Point on a tapered surface at span station s and chord fraction f. */
const taper = (s0: number, le0: number, c0: number, s1: number, le1: number, c1: number) => (s: number, f: number): P => {
  const t = (s - s0) / (s1 - s0)
  return [s, le0 + (le1 - le0) * t + f * (c0 + (c1 - c0) * t)]
}
const wing = taper(0.6, -0.98, 4.4, 4.6, 2.38, 1.0)
const tail = taper(0.62, 4.5, 2.45, 2.8, 5.85, 0.95)
const finRaw = taper(0.55, 3.45, 2.95, 2.75, 5.45, 1.18)
/** Fin in side-view coordinates (z, y); its root sits at y = 0.42. */
const fin = (s: number, f: number): P => { const [y, z] = finRaw(s, f); return [z, y + 0.42] }

function lines(): Line[] {
  const out: Line[] = []
  // Fuselage frames, with half-width of the body at each.
  for (const [z, hw, yb] of [[-5.75, 0.4, -0.4], [-4.95, 0.5, -0.42], [-2.35, 0.6, -0.4], [-1.2, 0.66, -0.3], [0.3, 0.72, -0.3], [1.8, 0.72, -0.4], [3.2, 0.68, -0.45], [4.4, 0.6, -0.45], [5.35, 0.52, -0.45]] as const) {
    out.push({ view: 'top', pts: [[-hw, z], [hw, z]], rivets: true }, { view: 'bottom', pts: [[-hw, z], [hw, z]], rivets: true })
    out.push(...both(SIDES, [[z, yb], [z, 0.5]], true))
  }
  // Long seams.
  for (const x of [-0.34, 0.34]) out.push({ view: 'top', pts: [[x, -1.6], [x, 5.3]] })
  out.push(...both(SIDES, [[-5.75, 0.24], [-2.35, 0.3], [5.3, 0.22]]))
  out.push(...both(SIDES, [[-5.75, -0.22], [-3.5, -0.24]]))
  // Radome joint.
  out.push({ view: 'top', pts: [[-0.4, -6.3], [0.4, -6.3]] }, { view: 'bottom', pts: [[-0.4, -6.3], [0.4, -6.3]] }, ...both(SIDES, [[-6.3, -0.4], [-6.3, 0.4]]))
  // Intake trunk.
  for (const z of [-2.7, -1.5, -0.4, 0.8]) out.push(...both(SIDES, [[z, -1.1], [z, -0.42]], true), { view: 'bottom', pts: [[-0.48, z], [0.48, z]], rivets: true })
  // Avionics doors, gun bay (port), fuel and spine panels.
  out.push(...both(SIDES, rect(-5.65, -0.14, -5.08, 0.16), true), ...both(SIDES, rect(-4.82, -0.2, -4.1, 0.16), true))
  out.push({ view: 'left', pts: rect(-2.15, 0.06, -1.35, 0.26), rivets: true }, { view: 'right', pts: rect(-2.1, 0.08, -1.6, 0.24), rivets: true })
  out.push({ view: 'top', pts: rect(-0.2, 0.55, 0.2, 1.05), rivets: true }, { view: 'top', pts: rect(-0.26, 2.1, 0.26, 2.95), rivets: true }, { view: 'top', pts: rect(-0.62, -0.9, -0.4, -0.1), rivets: true })
  out.push({ view: 'bottom', pts: rect(-0.4, 3.45, 0.4, 5.1), rivets: true })
  // Wing spars and ribs, tailplane, fin.
  for (const f of [0.38, 0.57]) out.push(...pair([wing(0.95, f), wing(4.5, f)], true))
  for (const s of [1.7, 2.95, 3.85]) out.push(...pair([wing(s, 0.17), wing(s, 0.74)], true))
  out.push(...pair([wing(2.0, 0.42), wing(2.6, 0.42), wing(2.6, 0.53), wing(2.0, 0.53), wing(2.0, 0.42)]))
  out.push(...pair([tail(0.8, 0.3), tail(2.7, 0.3)], true), ...pair([tail(0.8, 0.7), tail(2.7, 0.7)], true), ...pair([tail(1.7, 0.04), tail(1.7, 0.96)]))
  for (const f of [0.22, 0.48]) out.push(...both(SIDES, [fin(0.3, f), fin(2.65, f)], true))
  for (const s of [0.7, 2.02, 2.5]) out.push(...both(SIDES, [fin(s, 0.05), fin(s, 0.68)], true))
  return out
}

const DARK = rgb(0x5f6870), LIGHT = rgb(0x869097), BELLY = rgb(0x9ba3a8), RADOME = rgb(0x6f777c)

/** Share of dark upper-surface paint at a point, 0..1 with a soft sprayed edge. */
function darkShare(view: View, a: number, b: number): number {
  if (view === 'bottom') return 0
  const z = view === 'top' ? b : a
  const wave = (noise(z * 0.55 + 9, 3.5) - 0.5) * 1.3 + (noise(z * 1.7, 8.5) - 0.5) * 0.35
  const nose = smooth(-6.15, -5.85, z + wave * 0.4)
  if (view === 'top') return nose * (1 - smooth(-0.09, 0.09, Math.abs(a) - 2.75 - wave * 1.1))
  if (b > 0.78 && z > 2.4) return 0 // fin
  return nose * smooth(-0.07, 0.07, b - 0.12 - wave * 0.28)
}

export const F16_PAINT: PaintScheme = {
  bounds: { halfW: 5, z0: -8.7, z1: 7.3, yTop: 3.4, yBot: -1.4 },
  colour(view, a, b, out) {
    const plan = view === 'top' || view === 'bottom'
    const d = darkShare(view, a, b), dome = (plan ? b : a) < -6.3
    const under = view === 'bottom' ? 1 : plan ? 0 : 1 - smooth(-0.55, -0.25, b)
    for (let c = 0; c < 3; c++) {
      const lower = LIGHT[c]! + (BELLY[c]! - LIGHT[c]!) * under
      out[c] = dome ? RADOME[c]! : lower + (DARK[c]! - lower) * d
    }
  },
  lines,
  strokes: () => [
    ...sideText('FS', [5.45, 1.95], 0.52), ...sideText('88-421', [5.05, 1.42], 0.17), ...sideText('421', [-5.98, -0.17], 0.15),
    ...text('top', 'USAF', [3.3, 2.05], 0.42, [1, 0], [0, -1]), ...text('bottom', 'USAF', [3.3, 2.05], 0.42, [-1, 0], [0, -1]),
  ],
  badges: () => [
    { view: 'top', at: [-3.3, 2.05], r: 0.3, up: [0, -1], kind: 'usLowVis' },
    { view: 'bottom', at: [-3.3, 2.05], r: 0.3, up: [0, -1], kind: 'usLowVis' },
    { view: 'right', at: [2.5, 0.2], r: 0.17, up: [0, 1], kind: 'usLowVis' },
    { view: 'left', at: [2.5, 0.2], r: 0.17, up: [0, 1], kind: 'usLowVis' },
  ],
  soot: { x: 0, half: 0.8, yMax: 0.85, z0: 4.9, z1: 7.2 },
}
