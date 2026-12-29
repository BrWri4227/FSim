/**
 * The aircraft carrier: one ship, parked bow north in open water.
 *
 * Everything the flight code needs to know about the deck is here, without
 * three.js. Ship axes: `fwd` metres toward the bow (north) and `right` metres
 * to starboard (east), from amidships at the centreline.
 *
 * The deck is not in FIELDS, which would flatten the sea bed and draw a runway.
 */
import type { Vec3 } from '../types/common'

/** Deck height is above mean sea level like all altitudes; the sea is at 3 m. */
export const CARRIER = { name: 'Carrier', north: 42500, east: 35000, deckM: 22, halfLengthM: 166 }

/** Flight deck edge, clockwise from the port bow, as [right, fwd]. */
export const DECK_OUTLINE: readonly (readonly [number, number])[] = [
  [-17, 166], [17, 166], [22, 110], [27, 70], [37, 40], [38, -95], [31, -140], [25, -166],
  [-22, -166], [-30, -120], [-36, -50], [-45, 0], [-45, 64], [-20, 78], [-19, 120],
]

const DEG = Math.PI / 180

/** A straight line on the deck: its start in ship axes, heading and length. */
export interface DeckLine {
  right: number
  fwd: number
  headingDeg: number
  lengthM: number
}

/** The landing area, angled 9° to port so a jet that misses the wires has clear deck ahead. */
export const LANDING_AREA: DeckLine = { right: 6, fwd: -166, headingDeg: -9, lengthM: 232 }
export const LANDING_HALF_WIDTH_M = 12

/** How far up the landing area each arresting wire lies. */
export const WIRES_M = [50, 62, 74, 86] as const
/** Where the hook should meet the deck: just past the second wire, so a perfect pass takes the third and a slightly long one the fourth. */
export const HOOK_AIM_M = 63

/** The path the landing light marks. */
export const GLIDE_DEG = 3.5
/**
 * Height of the jet's centre above the deck as it passes over the aim point on
 * the glide path: the lowered hook then touches down just there.
 */
export const PATH_HEIGHT_M = 3.5
/** Final starts here, measured back from the touchdown point. */
const APPROACH_M = 6000

/** A point `along` metres up a deck line and `off` metres to its right, in ship axes. */
export function onLine(line: DeckLine, along: number, off = 0): { right: number; fwd: number } {
  const h = line.headingDeg * DEG
  return {
    right: line.right + along * Math.sin(h) + off * Math.cos(h),
    fwd: line.fwd + along * Math.cos(h) - off * Math.sin(h),
  }
}

/** Where a point is relative to a deck line: metres along it and to its right. */
export function alongLine(line: DeckLine, north: number, east: number): { along: number; off: number } {
  const h = line.headingDeg * DEG
  const f = north - CARRIER.north - line.fwd, r = east - CARRIER.east - line.right
  return { along: f * Math.cos(h) + r * Math.sin(h), off: r * Math.cos(h) - f * Math.sin(h) }
}

const waist = (off: number): DeckLine => ({ ...onLine(LANDING_AREA, 132, off), headingDeg: -9, lengthM: 94 })

/** Catapult tracks 1 to 4, starting where the launch bar meets the shuttle: two on the bow, two on the angled deck. */
export const CATAPULTS: readonly DeckLine[] = [
  { right: 10, fwd: 64, headingDeg: 0, lengthM: 94 },
  { right: -9, fwd: 64, headingDeg: 0, lengthM: 94 },
  waist(5),
  waist(-8),
]

/** Blast shield behind each catapult: hinged on its front edge, this far behind the jet's nosewheel. */
export const BLAST_SHIELD = { behindM: 18.5, lengthM: 5, widthM: 11, raisedDeg: 50 }

/** Is this spot inside the flight deck's edge? Ignores height. */
export function overDeck(north: number, east: number): boolean {
  const y = north - CARRIER.north, x = east - CARRIER.east
  if (Math.abs(y) > CARRIER.halfLengthM || Math.abs(x) > 46) return false
  let inside = false
  for (let i = 0, j = DECK_OUTLINE.length - 1; i < DECK_OUTLINE.length; j = i++) {
    const [xi, yi] = DECK_OUTLINE[i]!, [xj, yj] = DECK_OUTLINE[j]!
    if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/**
 * How far above the deck a point must be for the deck to be the ground below
 * it. Lower than this it is level with the hull, which is solid: a jet that
 * comes in short hits the stern instead of being lifted onto the deck.
 */
const DECK_CATCH_M = 0.3

/** Deck height (m MSL) under a point that is above the ship, else null. */
export function deckHeightAt(p: readonly [number, number, number]): number | null {
  return -p[2] >= CARRIER.deckM + DECK_CATCH_M && overDeck(p[0], p[1]) ? CARRIER.deckM : null
}

/** On the deck or close enough that the ship, not the nearest airfield, is what the pilot is using. */
export function nearCarrier(north: number, east: number, rangeM = 9000): boolean {
  return Math.hypot(north - CARRIER.north, east - CARRIER.east) < rangeM
}

/** An approach start on the light's glide path, lined up with the angled deck. */
export function carrierApproachStart(refKts: number): { positionNED: Vec3; velocityNED: Vec3; headingDeg: number } {
  const at = onLine(LANDING_AREA, HOOK_AIM_M - APPROACH_M)
  const h = LANDING_AREA.headingDeg * DEG, v = refKts / 1.94384
  const slope = Math.tan(GLIDE_DEG * DEG)
  return {
    positionNED: [CARRIER.north + at.fwd, CARRIER.east + at.right, -(CARRIER.deckM + PATH_HEIGHT_M + APPROACH_M * slope)],
    velocityNED: [v * Math.cos(h), v * Math.sin(h), v * slope],
    headingDeg: 360 + LANDING_AREA.headingDeg,
  }
}

/**
 * Where jets start on the deck, in order: behind the bow catapults, then in lines
 * behind and beside them, clear of the island and (but for the second) the landing area. One for every
 * pilot a session can hold. Nosewheel position in ship axes; all face the bow.
 */
export const DECK_SPOTS: readonly { right: number; fwd: number }[] = [
  { right: 10, fwd: 50 }, { right: -9, fwd: 50 },
  ...[28, 6, -16, -38, -60].map(fwd => ({ right: 10, fwd })),
  ...[50, 28, 6, -12].map(fwd => ({ right: 26, fwd })),
  { right: 15, fwd: -82 }, { right: 30, fwd: -82 }, { right: 23, fwd: -104 }, { right: 23, fwd: -126 },
  { right: -17, fwd: -138 },
]
const SPOT_CLEAR_M = 12

/** The first free deck spot from `slot` on, given where the other jets are. */
export function freeDeckSpot(slot: number, others: readonly (readonly [number, number, number])[], noseM: number): number {
  for (let i = 0; i < DECK_SPOTS.length; i++) {
    const index = (slot + i) % DECK_SPOTS.length, at = deckSpot(noseM, index)
    if (!others.some(([n, e]) => Math.hypot(n - at.north, e - at.east) < SPOT_CLEAR_M)) return index
  }
  return slot % DECK_SPOTS.length
}

export function deckSpot(noseM: number, index: number): { north: number; east: number; headingDeg: number } {
  const { right, fwd } = DECK_SPOTS[index % DECK_SPOTS.length]!
  return { north: CARRIER.north + fwd - noseM, east: CARRIER.east + right, headingDeg: 0 }
}

/** Behind a catapult, lined up and ready to taxi onto it. `noseM` is from the jet's centre to its nosewheel. */
export function catapultStart(noseM: number, index = 0, backM = 14): { north: number; east: number; headingDeg: number } {
  const cat = CATAPULTS[index]!
  const at = onLine(cat, -backM - noseM)
  return { north: CARRIER.north + at.fwd, east: CARRIER.east + at.right, headingDeg: cat.headingDeg }
}
