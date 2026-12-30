import { autoLines, rect, rgb, sideText, type Line, type PaintScheme, type Stroke } from '../core/JetPaint'

const WHITE = rgb(0xeef1f3), GREY = rgb(0xa9b1b8), WING = rgb(0xb6bdc3), BLUE = rgb(0x153f86), SKY = rgb(0x3d9bdc)
const DOOR = 0x8b949b

/** Where the blue of the tail starts on the flank at height `y`; it rakes forward as it climbs. */
const sweep = (y: number) => 12.4 - 0.95 * y

/** Forward and aft cabin doors, as [front edge z, sill height, width, height]. */
const DOORS = [[-13.35, -0.55, 0.86, 1.83], [11.0, -0.4, 0.76, 1.65]] as const

/**
 * House colours of an airline that does not exist: white hull, grey belly,
 * blue tail with a light-blue leading stripe.
 */
export const B738_PAINT: PaintScheme = {
  colour(view, a, b, out) {
    const plan = view === 'top' || view === 'bottom'
    const z = plan ? b : a
    // The plan views see the crown and the keel, whose heights are known well enough.
    const y = plan ? (view === 'top' ? 2 : -1.4) : b
    const hull = !plan || Math.abs(a) < 2
    let c = plan && !hull ? WING : y < -0.75 ? GREY : WHITE
    // The fin, clear of the crown, is blue from its root; so are the winglets.
    if (hull && (z > sweep(y) || (!plan && y > 2.35 && z > 3))) c = BLUE
    else if (hull && z > sweep(y) - 0.55) c = SKY
    out[0] = c[0]; out[1] = c[1]; out[2] = c[2]
  },
  lines: (shapes): Line[] => autoLines(shapes, { seed: 737, frameStep: 2.6, ribStep: 2.4 }),
  strokes: (): Stroke[] => [
    ...sideText('FSIM AIR', [-8.6, 1.36], 0.66, 0x153f86),
    ...sideText('B738', [8.7, -0.15], 0.3, 0x153f86),
    ...(['right', 'left'] as const).flatMap(view => [
      ...DOORS.map(([z, y, w, h]) => ({ view, pts: rect(z, y, z + w, y + h), w: 0.05, color: DOOR })),
      // Overwing exits.
      ...[-1.7, -0.7].map(z => ({ view, pts: rect(z, 0.15, z + 0.51, 1.12), w: 0.045, color: DOOR })),
    ]),
  ],
  badges: () => [],
  soot: { x: 4.83, half: 0.2, yMax: -1.2, z0: -1, z1: 1 },
  jointContrast: 0.35,
}
