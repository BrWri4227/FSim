import type { AirframeShape } from '../core/AirframeKit'
import { onPart, sideText, text, type Badge, type P, type Stroke } from '../core/JetPaint'

/** Marking layouts and schemes used by more than one jet. */
export type Shapes = readonly AirframeShape[]

/** Low-visibility star on the port wing above and the starboard wing below, service name opposite, plus the flanks. */
export function usWings(shapes: Shapes, word: string, s: number, f: number, h: number, side: P, sideR = 0.2): { strokes: Stroke[]; badges: Badge[] } {
  const at = onPart(shapes, 'Wing', s, f), port: P = [-at[0], at[1]]
  return {
    strokes: [...text('top', word, at, h, [1, 0], [0, -1]), ...text('bottom', word, port, h, [-1, 0], [0, -1])],
    badges: [
      ...([['top', port], ['bottom', at]] as const).map(([view, p]): Badge => ({ view, at: p, r: h * 0.75, up: [0, -1], kind: 'usLowVis' })),
      ...(['right', 'left'] as const).map((view): Badge => ({ view, at: side, r: sideR, up: [0, 1], kind: 'usLowVis' })),
    ],
  }
}

/** Red stars above and below both wings and on the fins. */
export function redStars(shapes: Shapes, wing: P, fin: P, r: number): Badge[] {
  const w = onPart(shapes, 'Wing', ...wing), t = onPart(shapes, 'VerticalTail', ...fin)
  return [
    ...(['top', 'bottom'] as const).flatMap((view): Badge[] => [-1, 1].map(s => ({ view, at: [s * w[0], w[1]], r, up: [0, -1], kind: 'russian' }))),
    ...(['right', 'left'] as const).map((view): Badge => ({ view, at: t, r: r * 0.95, up: [0, 1], kind: 'russian' })),
  ]
}

/** Words on both fins, at span `s` and chord fraction `f`. */
export const fin = (shapes: Shapes, s: number, f: number, word: string, h: number, color?: number) => sideText(word, onPart(shapes, 'VerticalTail', s, f), h, color)
