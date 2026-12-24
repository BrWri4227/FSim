/**
 * A fictional JTAC 9-line: one authored record from which the comms text, the
 * voice clips and (in 08-03) the kneeboard, map and HUD cues are all derived.
 *
 * Map-local convention: points are metres from the airbase, `north` and `east`
 * (the NED x and y the simulator flies in). Bearings are degrees clockwise from
 * north. Grid references are read easting first, then northing.
 *
 * Every spoken line has its own clip. After changing a tasking, copy the new
 * `phrase` and `spoken` values into tools/tts/catalog.json (tools/tts/cas11.json
 * for a CAS mission) and regenerate; Brief.test.ts fails until they agree.
 */

export interface MapPoint {
  north: number
  east: number
}

export interface NamedPoint extends MapPoint {
  name: string
}

/** Line 7. `none` leaves the grid as all there is. */
export type BriefMark = 'none' | 'red smoke' | 'white WP' | 'laser'

export interface CasBrief {
  /** Names the tasking and its clips. */
  id: string
  /** Speaker label on the comms text. */
  jtac: string
  /** Line 1. */
  ip: NamedPoint
  /** Line 2: the side of the IP-to-target line to offset to. */
  offset: 'left' | 'right'
  /** Lines 4 to 6. `radiusM` is the target area drawn on the map. */
  target: MapPoint & { elevationFt: number; count: number; kind: string; radiusM: number }
  mark: BriefMark
  /**
   * The code the JTAC's laser and the pod work on. On the kneeboard card and
   * preset into the pod; said in Line 7 when the mark is a laser.
   */
  laserCode: number
  /** Line 8. `radiusM` is the friendly zone drawn on the map. Left out when there are none nearby. */
  friendlies?: MapPoint & { radiusM: number }
  /** Line 9: where to go after the attack. */
  egress: NamedPoint
  /** Attack headings allowed in the final run, clockwise `from` to `to`. */
  finalAttackHeadingDeg?: { from: number; to: number }
  /** No overflight within this half angle and range of the friendlies' bearing from the target. */
  restrictedSector?: { halfAngleDeg: number; radiusM: number }
  /** Altitudes to stay between in the target area, feet above sea level. */
  altitudeLimitsFt?: { floor: number; ceiling: number }
  /** Headings advised on the way out, clockwise `from` to `to`. Only the restricted sector is judged. */
  egressHeadingDeg?: { from: number; to: number }
  remarks: readonly string[]
}

export interface BriefLine {
  /** 1 to 9. */
  number: number
  /** Kneeboard row heading. */
  label: string
  /** Kneeboard row value. */
  value: string
  /** Full comms line, speaker included. */
  text: string
  /** Comms line without the speaker; the clip says exactly this. */
  phrase: string
  /** `phrase` written the way the voice has to be given it. */
  spoken: string
  /** Id in radioManifest.json. */
  clipId: string
}

/** A tasking flown with friendlies close by, so with every restriction. */
export type RestrictedBrief = CasBrief &
  Required<Pick<CasBrief, 'friendlies' | 'finalAttackHeadingDeg' | 'restrictedSector'>>

/** The development tasking: four parked trucks, friendlies to the south west. */
export const DEV_TASKING: RestrictedBrief = {
  id: 'dev',
  jtac: 'Axe 21',
  ip: { name: 'Copper', north: 2000, east: 1500 },
  offset: 'right',
  target: { north: 12500, east: -3200, elevationFt: 430, count: 4, kind: 'trucks', radiusM: 200 },
  mark: 'none',
  laserCode: 1511,
  friendlies: { north: 11864, east: -3836, radiusM: 150 },
  egress: { name: 'Copper', north: 2000, east: 1500 },
  finalAttackHeadingDeg: { from: 300, to: 10 },
  restrictedSector: { halfAngleDeg: 30, radiusM: 1500 },
  remarks: ['No known air defences', 'Trucks are parked'],
}

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'fife', 'six', 'seven', 'eight', 'niner']
export const COMPASS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west']
const METRES_PER_NM = 1852

/** Line 7 as the card shows it, as comms text and as it is said. */
function markLine({ mark, laserCode }: CasBrief): [value: string, phrase: string, spoken: string] {
  switch (mark) {
    case 'none': return ['None, grid only', 'No mark, grid only', 'No mark, grid only']
    case 'red smoke': return ['Red smoke', 'Mark is red smoke', 'Mark is red smoke']
    case 'white WP': return ['White WP', 'Mark is white WP', 'Mark is white W P']
    case 'laser': return [`Laser, code ${laserCode}`, `Mark is laser, code ${laserCode}`,
      `Mark is laser, code ${sayDigits(String(laserCode))}`]
  }
}

/** The 100 km grid square centred on the airbase. */
const GRID_SQUARE = { letters: 'FS', spoken: 'Foxtrot Sierra', halfSizeM: 50000 }

export function bearingDeg(from: MapPoint, to: MapPoint): number {
  const deg = (Math.atan2(to.east - from.east, to.north - from.north) * 180) / Math.PI
  return (deg + 360) % 360
}

export function distanceM(from: MapPoint, to: MapPoint): number {
  return Math.hypot(to.north - from.north, to.east - from.east)
}

function gridDigits(point: MapPoint): [string, string] {
  const [easting, northing] = [point.east, point.north].map(metres => {
    const fromCorner = metres + GRID_SQUARE.halfSizeM
    if (fromCorner < 0 || fromCorner >= 2 * GRID_SQUARE.halfSizeM) {
      throw new Error(`Point is outside grid square ${GRID_SQUARE.letters}`)
    }
    return String(Math.floor(fromCorner / 100)).padStart(3, '0')
  })
  return [easting!, northing!]
}

/** Six-figure reference to 100 m, for example "FS 468 625". */
export function mapGrid(point: MapPoint): string {
  return `${GRID_SQUARE.letters} ${gridDigits(point).join(' ')}`
}

/** A bearing as it is briefed: whole degrees, 001 to 360. */
export function briefedBearing(deg: number): string {
  return String(((Math.round(deg) + 359) % 360) + 1).padStart(3, '0')
}

/** The nearest of the eight compass points, as said. */
export function compass(deg: number): string {
  return COMPASS[Math.round(deg / 45) % 8]!
}

function sayDigits(value: string): string {
  return [...value].map(c => {
    const word = c === '.' ? 'point' : c === '-' ? 'minus' : DIGITS[Number(c)]
    if (!word) throw new Error(`Cannot say "${value}" on the radio`)
    return word
  }).join(' ')
}

/** A whole number of hundreds, as said on the radio. */
export function sayHundreds(value: number): string {
  if (!(value >= 100) || value % 100) throw new Error(`Cannot say ${value} in hundreds`)
  const thousands = Math.floor(value / 1000)
  const hundreds = (value % 1000) / 100
  return [
    thousands ? `${sayDigits(String(thousands))} thousand` : '',
    hundreds ? `${DIGITS[hundreds]} hundred` : '',
  ].filter(Boolean).join(' ')
}

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export interface RestrictedBearings { fromDeg: number; toDeg: number; radiusM: number }

/** The area no attack should overfly, as bearings from the target; null when there is none. */
export function restrictedBearings(brief: RestrictedBrief): RestrictedBearings
export function restrictedBearings(brief: CasBrief): RestrictedBearings | null
export function restrictedBearings(brief: CasBrief): RestrictedBearings | null {
  if (!brief.friendlies || !brief.restrictedSector) return null
  const centre = bearingDeg(brief.target, brief.friendlies)
  const { halfAngleDeg, radiusM } = brief.restrictedSector
  return {
    fromDeg: Math.round(centre - halfAngleDeg + 360) % 360,
    toDeg: Math.round(centre + halfAngleDeg) % 360,
    radiusM,
  }
}

/** Restrictions as kneeboard text. They are on the card and are not spoken. */
export function briefRestrictions(brief: CasBrief): string[] {
  const restrictions: string[] = []
  const heading = brief.finalAttackHeadingDeg
  if (heading) {
    restrictions.push(`Final attack heading ${briefedBearing(heading.from)} to ${briefedBearing(heading.to)}`)
  }
  const sector = restrictedBearings(brief)
  if (sector) {
    restrictions.push(
      `No overflight ${briefedBearing(sector.fromDeg)} to ${briefedBearing(sector.toDeg)} from target, ${sector.radiusM} m`)
  }
  const altitude = brief.altitudeLimitsFt
  if (altitude) restrictions.push(`Altitude ${altitude.floor} to ${altitude.ceiling} ft`)
  const out = brief.egressHeadingDeg
  if (out) restrictions.push(
    `Egress heading ${briefedBearing(out.from)} to ${briefedBearing(out.to)}, advisory only`)
  return restrictions.length ? restrictions : ['No restrictions']
}

/** The nine lines, in order. */
export function briefLines(brief: CasBrief): BriefLine[] {
  const { ip, target, friendlies, egress } = brief
  const heading = briefedBearing(bearingDeg(ip, target))
  const distance = (distanceM(ip, target) / METRES_PER_NM).toFixed(1)
  const elevation = String(target.elevationFt)
  const [easting, northing] = gridDigits(target)
  // Line 8: where they are from the target, or that there is nobody to brief.
  let friendlyRow = ['None nearby', 'No friendlies nearby', 'No friendlies nearby'] as [string, string, string]
  if (friendlies) {
    const direction = compass(bearingDeg(target, friendlies))
    const metres = Math.round(distanceM(target, friendlies) / 100) * 100
    friendlyRow = [
      `${capitalise(direction)} ${metres} m`,
      `Friendlies ${direction} ${metres} metres`,
      `Friendlies ${direction}, ${sayHundreds(metres)} metres`,
    ]
  }
  const egressDirection = compass(bearingDeg(target, egress))

  // [label, kneeboard value, comms phrase, spoken form]
  const rows: [string, string, string, string][] = [
    ['IP', ip.name, `IP ${ip.name}`, `I P ${ip.name}`],
    ['Heading', `${heading}°, offset ${brief.offset}`,
      `Heading ${heading}, offset ${brief.offset}`,
      `Heading ${sayDigits(heading)}, offset ${brief.offset}`],
    ['Distance', `${distance} nm`,
      `Distance ${distance} miles`,
      `Distance ${sayDigits(distance)} miles`],
    ['Elevation', `${elevation} ft`,
      `Elevation ${elevation} feet`,
      `Elevation ${sayDigits(elevation)} feet`],
    ['Description', `${target.count} ${target.kind}`,
      `Target is ${target.count} ${target.kind}`,
      `Target is ${sayDigits(String(target.count))} ${target.kind}`],
    ['Location', mapGrid(target),
      `Grid ${mapGrid(target)}`,
      `Grid, ${GRID_SQUARE.spoken}, ${sayDigits(easting)}, ${sayDigits(northing)}`],
    ['Mark', ...markLine(brief)],
    ['Friendlies', ...friendlyRow],
    ['Egress', `${capitalise(egressDirection)} to IP ${egress.name}`,
      `Egress ${egressDirection} to IP ${egress.name}`,
      `Egress ${egressDirection}, to I P ${egress.name}`],
  ]

  return rows.map(([label, value, phrase, spoken], index) => {
    const number = index + 1
    const line = `Line ${number}. ${phrase}`
    return {
      number,
      label,
      value,
      text: `${brief.jtac}: ${line}`,
      phrase: line,
      spoken: `Line ${DIGITS[number]}. ${spoken}.`,
      clipId: `jtac.brief_${brief.id}_line${number}`,
    }
  })
}
