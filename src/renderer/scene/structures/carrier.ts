import { BLAST_SHIELD, CARRIER, CATAPULTS, DECK_OUTLINE, LANDING_AREA, LANDING_HALF_WIDTH_M, onLine, WIRES_M, type DeckLine } from '../Carrier'
import { Surface, type P3, type StructureKit, type Style } from './StructureKit'

/**
 * The carrier, built around the deck data the flight code uses so the paint is
 * where the wires and catapults really are. Origin on the water datum below
 * amidships, bow to the north (−z).
 */

const DECK = CARRIER.deckM
/** Solid deck ends a little below the painted one: a landing jet touches the deck, never the hull. */
const SOLID_TOP = DECK - 0.3

const HAZE: Style = [0x7f898f, Surface.CLADDING]
const HAZE_DARK: Style = [0x656e74, Surface.PLAIN]
const BOOT: Style = [0x2b2d30, Surface.PLAIN]
const DECKING: Style = [0x3f4346, Surface.ASPHALT]
const WHITE: Style = [0xe3e5e2, Surface.PLAIN]
const YELLOW: Style = [0xe0b030, Surface.PLAIN]
const RED: Style = [0xb03a2c, Surface.PLAIN]
const STEEL: Style = [0x8d9294, Surface.PLAIN]
const DARK: Style = [0x1b1d1f, Surface.PLAIN]
const GLASS: Style = [0x27343c, Surface.WINDOW]
const PAINT_M = 0.05

type Plan = ReadonlyArray<readonly [right: number, fwd: number]>

const LOWER_HULL: Plan = [[0, 156], [9, 125], [17, 80], [20, 30], [20, -125], [15, -156], [-15, -156], [-20, -125], [-20, 30], [-17, 80], [-9, 125]]
const UPPER_HULL: Plan = [[0, 164], [13, 140], [21, 90], [25, 40], [25, -130], [20, -161], [-20, -161], [-25, -130], [-25, 40], [-21, 90], [-13, 140]]

/** Island footprint, clear of the landing area and the bow catapults. */
export const ISLAND = { right: 31, fwd: -52, width: 8, length: 36 }
/** The landing light stands on the port side, abeam the touchdown area. */
export const LIGHT_AT = onLine(LANDING_AREA, 112, -19)

/** Upright block with the given plan, `y0` to `y1`. */
function block(kit: StructureKit, plan: Plan, y0: number, y1: number, style: Style): void {
  // A prism runs along x; turned upright its profile's y becomes −x.
  kit.at(0, 0, 0, () => kit.prism(plan.map(([r, f]) => [-f, -r] as const), y0, y1, style), 0, Math.PI / 2)
}

/** Work in a deck line's own frame: +x to its right, −z along it, y = 0 on the deck. */
function along(kit: StructureKit, line: DeckLine, fn: () => void): void {
  kit.at(line.right, DECK, -line.fwd, fn, -line.headingDeg * Math.PI / 180)
}

const DIGITS: Record<string, string> = { '8': 'abcdefg', '2': 'abged' }
/** Painted number, read from the bow end looking aft as on the real ships. */
function digit(kit: StructureKit, char: string, x: number, z: number, w: number, h: number): void {
  const t = 1.1
  const seg: Record<string, [number, number, number, number]> = {
    a: [0, -h / 2, w, t], g: [0, 0, w, t], d: [0, h / 2, w, t],
    f: [-w / 2, -h / 4, t, h / 2], b: [w / 2, -h / 4, t, h / 2], e: [-w / 2, h / 4, t, h / 2], c: [w / 2, h / 4, t, h / 2],
  }
  for (const s of DIGITS[char] ?? '') {
    const [sx, sz, sw, sd] = seg[s]!
    kit.box(x + sx, DECK, z + sz, sw, PAINT_M, sd, WHITE)
  }
}

export function buildCarrier(kit: StructureKit): void {
  // Hull.
  block(kit, LOWER_HULL, -9, 4.6, BOOT)
  block(kit, LOWER_HULL, 4.6, 12, HAZE)
  block(kit, UPPER_HULL, 12, 18.5, HAZE)
  block(kit, DECK_OUTLINE, 18.5, SOLID_TOP, HAZE_DARK)
  // Flight deck surface: seen, not solid.
  const mid: P3 = [0, DECK, 0]
  DECK_OUTLINE.forEach(([r, f], i) => {
    const [r2, f2] = DECK_OUTLINE[(i + 1) % DECK_OUTLINE.length]!
    const a: P3 = [r, DECK, -f], b: P3 = [r2, DECK, -f2]
    kit.quad(mid, a, b, mid, DECKING, [0, 1, 0])
    const out = Math.hypot(f - f2, r - r2)
    let nx = (f - f2) / out, nz = (r - r2) / out
    if (nx * (r + r2) - nz * (f + f2) < 0) { nx = -nx; nz = -nz }
    kit.quad([a[0], SOLID_TOP, a[2]], [b[0], SOLID_TOP, b[2]], b, a, STEEL, [nx, 0, nz])
  })

  // Aircraft lifts, hangar doors and boat bays in the hull sides.
  for (const f of [70, -10, -100]) {
    kit.box(25.2, 11.5, -f, 0.9, 6.5, 22, DARK)
    kit.box(28.5, 17.4, -f, 7, 1, 21, HAZE_DARK)
  }
  kit.box(-25.2, 11.5, 105, 0.9, 6.5, 22, DARK)
  kit.box(0, 8, 160.6, 26, 7, 1.4, DARK)
  kit.detail(() => {
    for (const side of [-1, 1]) for (let f = -140; f <= 40; f += 18) kit.box(side * 25.1, 14, -f - 7, 0.5, 1.6, 4, DARK)
    // Safety nets below the deck edge.
    DECK_OUTLINE.forEach(([r, f], i) => {
      const [r2, f2] = DECK_OUTLINE[(i + 1) % DECK_OUTLINE.length]!
      if (Math.abs(f) === CARRIER.halfLengthM && Math.abs(f2) === CARRIER.halfLengthM) return
      const s = Math.sign(r + r2)
      kit.beam([r + s * 1.4, DECK - 0.9, -f], [r2 + s * 1.4, DECK - 0.9, -f2], 0.12, STEEL)
    })
  })

  // Landing area: edges, centreline, ramp and wires.
  along(kit, LANDING_AREA, () => {
    const L = LANDING_AREA.lengthM, w = LANDING_HALF_WIDTH_M
    for (const x of [-w, w]) kit.box(x, 0, -L / 2 - 2, 0.6, PAINT_M, L - 8, WHITE)
    for (let a = 8; a < L - 6; a += 12) kit.box(0, 0, -a - 3, 0.7, PAINT_M, 7, YELLOW)
    kit.box(0, 0, -5.5, 2 * w, PAINT_M, 1.2, WHITE)
    for (let i = 0; i < 6; i++) kit.box(-w + 2 + i * 4, 0, -2.6, 2, PAINT_M, 3, i % 2 ? RED : WHITE)
    for (const wire of WIRES_M) {
      kit.box(0, 0.02, -wire, 2 * w + 6, 0.1, 0.14, STEEL)
      for (const x of [-w - 3, w + 3]) kit.box(x, 0, -wire, 1.4, 0.14, 1.4, YELLOW)
    }
    for (let a = 12; a < L; a += 24) {
      kit.lamp(0, 0.1, -a, 0xffffff, 0.22)
      for (const x of [-w, w]) kit.lamp(x, 0.1, -a, 0xfff2cc, 0.22)
    }
  })

  for (const cat of CATAPULTS) {
    along(kit, cat, () => {
      kit.box(0, 0, -cat.lengthM / 2, 1.5, PAINT_M + 0.01, cat.lengthM + 4, STEEL)
      kit.box(0, 0, -cat.lengthM / 2, 0.22, PAINT_M + 0.03, cat.lengthM + 4, DARK)
      for (const x of [-2.6, 2.6]) kit.box(x, 0, 4, 0.3, PAINT_M, 12, YELLOW)
      kit.box(0, 0, 0.6, 5.4, PAINT_M, 0.35, YELLOW)
      // Pit under the blast shield. CarrierVisuals draws the shield, which moves.
      const { behindM, lengthM, widthM } = BLAST_SHIELD
      kit.box(0, 0, behindM + lengthM / 2, widthM, PAINT_M, lengthM, DARK)
      kit.box(0, 0, behindM + lengthM + 0.3, widthM, PAINT_M + 0.02, 0.4, YELLOW)
    })
  }
  digit(kit, '8', -5, -136, 6, 13)
  digit(kit, '2', 5, -136, 6, 13)

  buildIsland(kit)

  // Deck edge lights.
  DECK_OUTLINE.forEach(([r, f], i) => {
    const [r2, f2] = DECK_OUTLINE[(i + 1) % DECK_OUTLINE.length]!
    const n = Math.max(1, Math.round(Math.hypot(r2 - r, f2 - f) / 24))
    for (let k = 0; k < n; k++) kit.lamp((r + (r2 - r) * k / n) * 0.985, DECK + 0.12, -(f + (f2 - f) * k / n) * 0.995, 0x4d8dff, 0.24)
  })
  // Drop line lights down the stern show a night pilot where the centreline is.
  const stern = onLine(LANDING_AREA, 0)
  for (let y = 7; y < DECK - 1; y += 3) kit.lamp(stern.right, y, -stern.fwd + 0.6, 0xff3020, 0.3)
}

function buildIsland(kit: StructureKit): void {
  const { right: x, fwd, width: w, length: l } = ISLAND
  const z = -fwd, base = SOLID_TOP
  kit.box(x, base, z, w, 11.3, l, HAZE)
  kit.box(x, DECK + 11, z - 2, w + 1.6, 4, l - 9, HAZE)
  kit.box(x, DECK + 15, z - 4, w + 0.6, 4, l - 16, HAZE)
  kit.box(x, DECK + 12.4, z - 2, w + 1.9, 1.5, l - 10, GLASS)
  kit.box(x, DECK + 16.2, z - 4, w + 0.9, 1.6, l - 17, GLASS)
  kit.box(x, DECK + 19, z - 3, w - 1, 2, l - 20, HAZE_DARK)
  // Funnel at the back.
  kit.box(x, DECK + 11, z + 13, w - 2, 7, 7, HAZE_DARK)
  kit.box(x, DECK + 18, z + 13, w - 3, 1, 6, DARK)
  // Radars and mast.
  kit.cylinder(x, DECK + 21, z - 1, 1, 0.8, 5, 10, HAZE)
  kit.box(x, DECK + 26, z - 1, 7, 3.4, 0.7, HAZE_DARK)
  kit.lattice(x, DECK + 21, z + 5, 19, 3, 1, 5, 0.3, HAZE)
  for (const [y, half] of [[31, 4.5], [36, 3]] as const) kit.beam([x - half, DECK + y, z + 5], [x + half, DECK + y, z + 5], 0.3, HAZE)
  kit.box(x, DECK + 40, z + 5, 1.6, 1.2, 1.6, HAZE)
  kit.lamp(x, DECK + 42.4, z + 5, 0xff3020, 0.6)
  kit.sphere(x, DECK + 23, z - 10, 1.6, WHITE)
  kit.detail(() => {
    // Hull number, doors and walkways.
    for (const y of [11, 15, 19]) {
      kit.rail([[x - w / 2 - 0.9, DECK + y, z - 14], [x - w / 2 - 0.9, DECK + y, z + 9]], HAZE, 1.1, 2.5)
    }
    for (const dz of [-14, -4, 8]) kit.box(x - w / 2 - 0.05, DECK, z + dz, 0.12, 2.2, 1.2, DARK)
    // Tractors parked against the island.
    for (const dz of [-12, -7, 3]) {
      kit.box(x - w / 2 - 2.4, DECK + 0.3, z + dz, 1.8, 0.9, 3, YELLOW)
      kit.box(x - w / 2 - 2.4, DECK + 1.2, z + dz + 0.8, 1.4, 0.7, 0.9, DARK)
    }
  })
}
