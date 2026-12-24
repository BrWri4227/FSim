import type { JetSpec } from '../core/JetSpecs'
import { autoLines, both, camo, flip, noise, onPart, PLAN, rect, rgb, SIDES, sideText, smooth, text, type Badge, type Line, type P, type PaintScheme, type Stroke, type View } from '../core/JetPaint'
import type { Shapes } from './common'

/** Two-grey "Mod Eagle" scheme of the 48th Fighter Wing. */
const LIGHT = 0x788187, DARK = 0x545d65, LETTERS = 0x2c3136
const light = rgb(LIGHT), dark = rgb(DARK)

const pattern = camo({
  tones: [{ color: LIGHT, above: 0 }, { color: DARK, above: 0.5 }], pattern: 'soft', size: 4.6, seed: 15, edge: 0.03,
  under: LIGHT, underY: -0.35, radome: { z: -8.5, color: 0x6c747a },
})

/** Unpainted engine bays, in sections of slightly different metal. */
const METAL_Z = 6.2
const METAL = [0x5b5a58, 0x686663, 0x52504e].map(rgb)

const colour: PaintScheme['colour'] = (view, a, b, out) => {
  pattern(view, a, b, out)
  const plan = view === 'top' || view === 'bottom', z = plan ? b : a
  if (!plan && b > 0.41 && z > 4.4) {
    // Fins: light round the codes, dark at the tip and the forward root.
    const wave = (noise(z * 0.9 + 3, b * 0.9 + 7) - 0.5) * 0.7
    const k = Math.max(smooth(2.72, 2.9, b + wave), 1 - smooth(1.0, 1.2, b + (z - 5.9) * 0.9 + wave))
    for (let i = 0; i < 3; i++) out[i] = light[i]! + (dark[i]! - light[i]!) * k
    return
  }
  // From the side the painted tail booms cover the middle of the bays.
  const bay = plan ? Math.abs(a) < 1.24 : b > 0.07 || b < -0.315
  if (z > METAL_Z && bay) {
    const m = METAL[z < 6.95 ? 0 : z < 7.6 ? 1 : 2]!, heat = 0.9 + 0.2 * noise(a * 3 + 5, b * 3)
    for (let i = 0; i < 3; i++) out[i] = m[i]! * heat
  }
}

/** Joints drawn on the port side too. */
const pair = (views: View[], pts: P[], rivets = false): Line[] => [...both(views, pts, rivets), ...both(views, flip(pts), rivets)]
const across = (view: View, z: number, w: number): Line => ({ view, pts: [[-w, z], [w, z]], rivets: true })

function lines(s: Shapes): Line[] {
  const wing = (a: number, f: number) => onPart(s, 'Wing', a, f), tail = (a: number, f: number) => onPart(s, 'VerticalTail', a, f)
  return [
    ...autoLines(s.filter(o => o.kind === 'surface' && o.name === 'Stabilator'), { seed: 15 }),
    // Wing: spars and ribs leave room for the markings.
    ...[0.1, 0.24, 0.64].flatMap(f => pair(PLAN, [wing(1.8, f), wing(6.0, f)], true)),
    ...[2.6, 3.36].flatMap(a => pair(PLAN, [wing(a, 0.1), wing(a, 0.78)], true)),
    ...pair(PLAN, [wing(5.45, 0.1), wing(5.45, 0.73)], true),
    ...pair(PLAN, [wing(6.0, 0.03), wing(6.0, 0.97)]),
    ...pair(PLAN, [wing(1.8, 0.99), wing(1.8, 0.8), wing(3.9, 0.8), wing(3.9, 0.99)]),
    ...pair(PLAN, [wing(4.0, 0.99), wing(4.0, 0.75), wing(5.9, 0.75), wing(5.9, 0.99)]),
    ...pair(PLAN, [wing(1.95, 0.32), wing(2.45, 0.32), wing(2.45, 0.5), wing(1.95, 0.5), wing(1.95, 0.32)], true),
    // Fins.
    ...both(SIDES, [tail(0.5, 0.99), tail(0.5, 0.72), tail(2.3, 0.72), tail(2.3, 0.99)]),
    ...both(SIDES, [tail(0.12, 0.09), tail(2.95, 0.09)], true),
    ...both(SIDES, [tail(0.12, 0.66), tail(2.9, 0.66)], true),
    ...[0.5, 1.38, 2.36].flatMap(a => both(SIDES, [tail(a, 0.09), tail(a, 0.66)], true)),
    // Nose: radome joint, radar and avionics doors, cockpit section.
    across('top', -8.5, 0.6), across('bottom', -8.5, 0.6), ...both(SIDES, [[-8.5, -0.55], [-8.5, 0.55]]),
    across('bottom', -7.35, 0.6), ...both(SIDES, [[-7.35, -0.52], [-7.35, 0.42]], true),
    ...both(SIDES, rect(-8.3, -0.3, -7.55, 0.24), true),
    ...both(SIDES, rect(-7.15, -0.36, -6.35, 0.06), true),
    ...both(SIDES, [[-7.35, 0.27], [-5.5, 0.3]]),
    // Intake trunks: ramp hinge along the raked lip, then frames.
    ...both(SIDES, [[-4.78, 0.36], [-4.34, -0.44]], true),
    ...[-3.72, -2.2, -0.9, 0.5].flatMap(z => both(SIDES, [[z, -0.46], [z, 0.36]], true)),
    ...both(SIDES, [[-3.72, -0.34], [0.5, -0.32]]),
    ...both(SIDES, rect(-2.02, -0.2, -1.15, 0.12), true),
    ...[-4.0, -2.75].flatMap(z => pair(PLAN, [[0.98, z], [1.74, z]], true)),
    // Body: shoulders, engine bay doors.
    ...[-1.75, 0.35, 2.3, 4.2].map(z => across('top', z, 1.5)),
    ...pair(['top'], [[1.02, -1.75], [1.02, 4.2], [0.98, METAL_Z]]),
    ...pair(['top'], rect(0.62, 0.65, 0.92, 1.5), true),
    ...pair(['top'], rect(0.45, 2.6, 0.9, 3.8), true),
    ...[2.1, 3.7, 5.1].flatMap(z => both(SIDES, [[z, -0.36], [z, 0.28]], true)),
    ...both(SIDES, rect(2.4, -0.22, 3.35, 0.1), true),
    ...[-3.4, 2.4, 4.1].map(z => across('bottom', z, 1.45)),
    ...pair(['bottom'], [[0.12, 2.4], [0.12, 7.9]]),
    ...pair(['bottom'], [[1.08, 2.4], [1.08, METAL_Z]]),
    ...pair(['bottom'], rect(0.3, 4.35, 0.9, 5.7), true),
    ...[METAL_Z, 6.95, 7.6].flatMap(z => [across('top', z, 1.18), across('bottom', z, 1.18), ...both(SIDES, [[z, 0.1], [z, 0.4]], true)]),
    // Refuelling receptacle on the port shoulder.
    { view: 'top', pts: rect(-1.5, -0.85, -1.16, 0.05) }, { view: 'top', pts: [[-1.33, -0.6], [-1.33, -0.1]] },
  ]
}

const WORD = 0.52
const starboard = (s: Shapes) => onPart(s, 'Wing', 4.4, 0.44)

function strokes(s: Shapes): Stroke[] {
  const at = starboard(s), port: P = [-at[0], at[1]]
  const code = onPart(s, 'VerticalTail', 1.72, 0.39), serial = onPart(s, 'VerticalTail', 1.02, 0.4)
  const strip = (view: View, pts: P[]): Stroke => ({ view, pts, w: 0.065, color: 0xa3a98a, alpha: 0.9 })
  return [
    ...text('top', 'USAF', at, WORD, [1, 0], [0, -1], LETTERS), ...text('bottom', 'USAF', port, WORD, [-1, 0], [0, -1], LETTERS),
    ...sideText('LN', code, 0.52, LETTERS),
    // Small "AF" over the year, then the last three large, reading aft to fore or fore to aft.
    ...(['right', 'left'] as const).flatMap(view => {
      const d = view === 'right' ? -1 : 1, z = serial[0], y = serial[1]
      const put = (word: string, along: number, up: number, h: number) => text(view, word, [z + d * along, y + up], h, [d, 0], [0, 1], LETTERS)
      return [...put('AF', -0.37, 0.08, 0.12), ...put('86', -0.37, -0.08, 0.12), ...put('172', 0.12, 0, 0.26)]
    }),
    // Formation light strips.
    ...SIDES.map(view => strip(view, [[-7.05, 0.165], [-6.35, 0.165]])),
    ...PLAN.flatMap(view => [1, -1].map(k => { const p = (a: number): P => { const q = onPart(s, 'Wing', a, 0.5); return [q[0] * k, q[1]] }; return strip(view, [[p(6.2)[0], p(6.2)[1] - 0.25], [p(6.2)[0], p(6.2)[1] + 0.25]]) })),
  ]
}

function badges(s: Shapes): Badge[] {
  const at = starboard(s), r = 0.4
  return [
    // Upper port and lower starboard wing.
    { view: 'top', at: [-at[0], at[1]], r, up: [0, -1], kind: 'usLowVis' },
    { view: 'bottom', at, r, up: [0, -1], kind: 'usLowVis' },
    ...SIDES.map((view): Badge => ({ view, at: [-2.96, 0.0], r: 0.24, up: [0, 1], kind: 'usLowVis' })),
  ]
}

export const spec: JetSpec = {
  paint: { colour, lines, strokes, badges, soot: { x: 0.66, half: 0.6, yMax: 0.35, z0: 6.6, z1: 8.9 }, jointContrast: 0.8 },
  seat: [0.12, -1.95], wide: 1.18, nozzle: { style: 'petals', petals: 15 },
}
