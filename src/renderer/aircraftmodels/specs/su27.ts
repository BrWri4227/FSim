import type { JetSpec } from '../core/JetSpecs'
import { autoLines, both, camo, noise, rect, rgb, sideText, smooth, type Line, type P, type PaintScheme } from '../core/JetPaint'
import { redStars } from './common'

const blues = camo({
  tones: [{ color: 0x7390a7, above: 0 }, { color: 0x4e6d89, above: 0.46 }, { color: 0x394f66, above: 0.6 }], pattern: 'soft', size: 3.1, seed: 5, edge: 0.014,
  under: 0x7f9bb0, underY: -0.35, radome: { z: -8.9, color: 0xa4a8a0 }, finTip: { y: 2.98, color: 0xa6aba4 },
})

const METAL = rgb(0x6f6a64), METAL_Z = 6.7
/** Half-width of the lifting body over the engines, which keeps its paint. */
const bodyHalf = (z: number) => z < 8 ? 1.55 - (z - 5) * 0.3 : Math.max(0.42, 0.65 - (z - 8) * 0.23)

/** Bare metal on the nacelles only: the tail booms and the sting between them are painted. */
const colour: PaintScheme['colour'] = (view, a, b, out) => {
  blues(view, a, b, out)
  const plan = view === 'top' || view === 'bottom', z = plan ? b : a
  if (z < METAL_Z) return
  const across = Math.abs(a)
  const inside = plan ? across < 1.73 && across > (view === 'top' ? bodyHalf(z) : 0.5) : b < -0.36
  if (!inside) return
  const heat = 0.88 + 0.24 * noise(a * 3 + 5, b * 3), k = smooth(METAL_Z, METAL_Z + 0.05, z)
  for (let i = 0; i < 3; i++) out[i] = out[i]! + (METAL[i]! * heat - out[i]!) * k
}

const RADOME_Z = -8.9
/** The radome is one moulding: seams stop at its joint and no frame crosses it. */
const offRadome = (lines: Line[]): Line[] => lines.flatMap(l => {
  const plan = l.view === 'top' || l.view === 'bottom', z = (p: P) => plan ? p[1] : p[0]
  if (l.pts.every(p => z(p) < RADOME_Z)) return []
  return [{ ...l, pts: l.pts.map((p): P => z(p) >= RADOME_Z ? p : plan ? [p[0], RADOME_Z] : [RADOME_Z, p[1]]) }]
})

export const spec: JetSpec = {
  paint: {
    colour,
    lines: s => [
      ...offRadome(autoLines(s, { seed: 27, frameStep: 1.45, ribStep: 1.25 })),
      // Radar bay joint behind the radome.
      ...both(['right', 'left'], rect(-8.72, -0.42, -8.2, 0.12), true),
    ],
    strokes: () => sideText('36', [-7.35, 0.02], 0.56, 0x9e2322, 0xdadcd6),
    badges: s => redStars(s, [5.2, 0.42], [1.95, 0.34], 0.36),
    soot: { x: 1.16, half: 0.6, yMax: -0.36, z0: 6.8, z1: 9.6 },
    jointContrast: 0.8,
  },
  seat: [0.14, -2.12], wide: 1.18, nozzle: { style: 'petals', petals: 16 },
}
