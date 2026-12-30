/**
 * The home airbase, as data.
 *
 * Everything here is NED metres from the runway centre (north, east) and free
 * of three.js, so the layout can be tested — every taxi route connected, no
 * building on a taxiway, everything on the levelled pad — and so spawns and
 * the renderer read the same numbers.
 *
 * The field: one 5 km runway (36/18) with a full-length parallel taxiway on
 * its east side and six connectors. East of that, a main apron with nine
 * stands, three maintenance hangars, tower and ops, fire station and fuel
 * farm; to the south-east a loop taxiway serving eight hardened aircraft
 * shelters. Lighting follows ICAO practice closely enough to fly by at night:
 * edge, centreline and touchdown-zone lights, an approach light system with
 * sequenced flashers on 36, PAPI on both ends (drawn by PapiLights), blue taxiway edges, red stop
 * bars at every hold-short, apron floodlights and a rotating beacon.
 */
import { RUNWAY_HALF_LEN_M } from '../TerrainHeight'

/** Axis-aligned rectangle, NED metres. */
export interface Rect { n0: number; n1: number; e0: number; e1: number }

export type PavementKind = 'runway' | 'taxiway' | 'apron'
export interface Pavement extends Rect { kind: PavementKind; name: string }

export type MarkingColor = 'white' | 'yellow'
export interface Marking extends Rect { color: MarkingColor }

export type LightColor = 'white' | 'red' | 'green' | 'blue' | 'yellow' | 'sodium'
/**
 * steady: always on. strobe: sequenced flasher (seq = order, 0 first).
 */
export interface AirfieldLight {
  n: number
  e: number
  /** Height above ground, metres. */
  h: number
  color: LightColor
  kind: 'steady' | 'strobe'
  seq?: number
}

export type StructureKind =
  | 'hangar' | 'shelter' | 'tower' | 'ops' | 'fireStation' | 'fuelTank'
  | 'radar' | 'floodPole' | 'windsock'
/** Footprint rect plus height; doors face `facing` (compass, NED). */
export interface Structure extends Rect { kind: StructureKind; h: number; facing: 'N' | 'S' | 'E' | 'W' }

export const RWY_HALF_LEN = RUNWAY_HALF_LEN_M
export const RWY_HALF_W = 30
const TWY_HALF_W = 11.5

/** Parallel taxiway A centreline. */
const TWY_A_E = 190
/** Connector stations along the runway. */
export const CONNECTORS_N = [-2440, -1500, -500, 500, 1500, 2440]
/** Hold-short line distance from the runway centreline. */
const HOLD_SHORT_E = 75

/** Main apron. */
const APRON: Rect = { n0: -300, n1: 700, e0: 260, e1: 580 }
const APRON_LINKS_N = [-150, 550]
/** Taxi lane along the apron's west side. */
const APRON_LANE_E = 300
export const STANDS_N = [-220, -120, -20, 80, 180, 280, 380, 480, 580]
/** Where a parked jet's origin sits on a stand. */
export const STAND_E = 470

/** Shelter loop: B leaves A at the south, runs east, north along the lane, back to A. */
const TWY_B_SOUTH_N = -1900
const TWY_B_NORTH_N = -900
const TWY_B_LANE_E = 420
export const SHELTERS_N = [-1840, -1720, -1600, -1480, -1360, -1240, -1120, -1000]
const SHELTER_E0 = 470
const SHELTER_DEPTH = 35
const SHELTER_HALF_W = 13
/** Parked origin inside a shelter, nose at the door. */
export const SHELTER_PARK_E = SHELTER_E0 + 15

/** PAPI glide angles, unit nearest the runway first (deg). */
export const PAPI_SETTINGS_DEG = [3.5, 3.1667, 2.8333, 2.5]
/** PAPI boxes stand this far past each threshold, on the pilot's left. */
export const PAPI_FROM_THRESHOLD_M = 330

export interface AirbaseLayout {
  pavements: Pavement[]
  markings: Marking[]
  lights: AirfieldLight[]
  structures: Structure[]
  /** Apron floodlit area, for the night-time glow. */
  floodlitAreas: Rect[]
}

const rect = (n0: number, n1: number, e0: number, e1: number): Rect =>
  ({ n0: Math.min(n0, n1), n1: Math.max(n0, n1), e0: Math.min(e0, e1), e1: Math.max(e0, e1) })

/** A rect around a centreline segment that runs along N or E. */
function band(nA: number, eA: number, nB: number, eB: number, halfW: number): Rect {
  return nA === nB
    ? rect(nA - halfW, nA + halfW, eA, eB)
    : rect(nA, nB, eA - halfW, eA + halfW)
}

// ── Seven-segment digits for runway designators and stand numbers ─────────
const SEGMENTS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc',
  '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
}

/**
 * Painted digits as rects. The reader stands at (n, e) looking along `facing`;
 * the text starts at their feet and grows away from them, left to right.
 */
export function digitRects(
  text: string, n: number, e: number, facing: 'N' | 'S' | 'E' | 'W',
  heightM: number, widthM: number, strokeM: number,
): Rect[] {
  // fwd/right unit vectors in (n, e) for a reader facing that way.
  const fwd = { N: [1, 0], S: [-1, 0], E: [0, 1], W: [0, -1] }[facing]!
  const right = { N: [0, 1], S: [0, -1], E: [-1, 0], W: [1, 0] }[facing]!
  const gap = widthM * 0.5
  const totalW = text.length * widthM + (text.length - 1) * gap
  const out: Rect[] = []
  const H = heightM, W = widthM, t = strokeM
  const seg: Record<string, [number, number, number, number]> = {
    a: [0, W, H - t, H], b: [W - t, W, H / 2, H], c: [W - t, W, 0, H / 2], d: [0, W, 0, t],
    e: [0, t, 0, H / 2], f: [0, t, H / 2, H], g: [0, W, H / 2 - t / 2, H / 2 + t / 2],
  }
  for (let i = 0; i < text.length; i++) {
    const u0 = -totalW / 2 + i * (W + gap)
    for (const s of SEGMENTS[text[i]!] ?? '') {
      const [ua, ub, va, vb] = seg[s]!
      const p = (u: number, v: number) => [n + (u0 + u) * right[0]! + v * fwd[0]!, e + (u0 + u) * right[1]! + v * fwd[1]!]
      const [na, ea] = p(ua, va), [nb, eb] = p(ub, vb)
      out.push(rect(na!, nb!, ea!, eb!))
    }
  }
  return out
}

/** Which PAPI units show white for a viewer at `elevDeg` above the boxes. */
export function papiWhite(elevDeg: number): boolean[] {
  return PAPI_SETTINGS_DEG.map(s => elevDeg > s)
}

// ── Build ──────────────────────────────────────────────────────────────────

export function buildAirbaseLayout(): AirbaseLayout {
  const pavements: Pavement[] = []
  const markings: Marking[] = []
  const lights: AirfieldLight[] = []
  const structures: Structure[] = []
  const pave = (kind: PavementKind, name: string, r: Rect) => pavements.push({ kind, name, ...r })
  const paint = (color: MarkingColor, r: Rect) => markings.push({ color, ...r })
  const light = (n: number, e: number, color: LightColor, h = 0.4, extra: Partial<AirfieldLight> = {}) =>
    lights.push({ n, e, h, color, kind: 'steady', ...extra })

  const L = RWY_HALF_LEN, W = RWY_HALF_W
  const thr = L - 6  // painted threshold edge, inside the pavement end

  // ── Runway ──────────────────────────────────────────────────────────────
  pave('runway', 'RWY 18/36', rect(-L, L, -W, W))
  // Side stripes
  paint('white', rect(-thr, thr, W - 1.5, W - 0.6))
  paint('white', rect(-thr, thr, -W + 0.6, -W + 1.5))
  // Centreline dashes
  for (let n = -L + 80; n + 36 <= L - 80; n += 60) paint('white', rect(n, n + 36, -0.45, 0.45))
  for (const end of [-1, 1] as const) {
    const t0 = end * thr          // threshold edge
    const inward = -end           // +1 from south end going north
    // Piano keys: eight bars each side of the centreline
    for (let i = 0; i < 8; i++) {
      const eIn = 3 + i * 3.4
      for (const side of [-1, 1]) paint('white', rect(t0, t0 + inward * 30, side * eIn, side * (eIn + 1.8)))
    }
    // Designator: "36" read approaching from the south, "18" from the north
    for (const r of digitRects(end < 0 ? '36' : '18', t0 + inward * 42, 0, end < 0 ? 'N' : 'S', 18, 6, 1.5)) paint('white', r)
    // Aiming point at 400 m and touchdown-zone bars
    const at = (d: number) => t0 + inward * d
    for (const side of [-1, 1]) paint('white', rect(at(370), at(430), side * 9, side * 19))
    const tdz: Array<[number, number]> = [[150, 3], [550, 2], [700, 2], [850, 1]]
    for (const [d, bars] of tdz) {
      for (let i = 0; i < bars; i++) {
        for (const side of [-1, 1]) {
          const eIn = 9 + i * 3.4
          paint('white', rect(at(d), at(d + 22.5), side * eIn, side * (eIn + 1.8)))
        }
      }
    }
  }

  // Runway lights: white edges every 60 m.
  for (let n = -L; n <= L; n += 60) for (const s of [-1, 1]) light(n, s * (W + 1.5), 'white')
  // Centreline every 30 m, coloured for RWY 36: alternate red/white from
  // 900 m to go, red for the last 300 m.
  let k = 0
  for (let n = -L + 30; n <= L - 30; n += 30, k++) {
    const toGo = L - n
    light(n, 0, toGo <= 300 ? 'red' : toGo <= 900 ? (k % 2 ? 'red' : 'white') : 'white', 0.1)
  }
  // Touchdown zone, RWY 36: barrettes either side for the first 900 m.
  for (let n = -L + 30; n <= -L + 900; n += 30) {
    for (const s of [-1, 1]) for (const e of [9, 10.5, 12]) light(n, s * e, 'white', 0.1)
  }
  // Threshold (green, with wing bars) on 36; runway end (red) on the north.
  for (let e = -W; e <= W; e += 3) { light(-L - 1, e, 'green'); light(L + 1, e, 'red') }
  for (const s of [-1, 1]) for (let e = W + 3; e <= W + 15; e += 3) light(-L - 1, s * e, 'green')

  // Approach lights, RWY 36: 900 m centreline of five-light barrettes, a
  // crossbar at 300 m, and sequenced flashers running in toward the runway.
  for (let d = 30; d <= 900; d += 30) for (let e = -2; e <= 2; e++) light(-L - d, e, 'white', 1.2)
  for (let e = -15; e <= 15; e += 1.5) if (Math.abs(e) > 2.5) light(-L - 300, e, 'white', 1.2)
  const flashers = []
  for (let d = 900; d >= 330; d -= 30) flashers.push(d)
  flashers.forEach((d, i) => light(-L - d, 0, 'white', 2, { kind: 'strobe', seq: i }))
  // Short approach lights on 18.
  for (let d = 60; d <= 420; d += 60) for (let e = -2; e <= 2; e++) light(L + d, e, 'white', 1.2)

  // ── Taxiways ────────────────────────────────────────────────────────────
  const taxi = (name: string, nA: number, eA: number, nB: number, eB: number) => {
    pave('taxiway', name, band(nA, eA, nB, eB, TWY_HALF_W))
    paint('yellow', band(nA, eA, nB, eB, 0.15))
  }
  const aEnd = CONNECTORS_N[CONNECTORS_N.length - 1]!
  taxi('A', -aEnd - TWY_HALF_W, TWY_A_E, aEnd + TWY_HALF_W, TWY_A_E)
  CONNECTORS_N.forEach((n, i) => {
    taxi(`A${i + 1}`, n, W, n, TWY_A_E)
    // Hold-short: two solid lines on the taxiway side, two dashed toward the runway.
    for (const [de, dashed] of [[0, true], [0.9, true], [1.8, false], [2.7, false]] as const) {
      const e0 = HOLD_SHORT_E + de
      if (!dashed) paint('yellow', rect(n - TWY_HALF_W, n + TWY_HALF_W, e0, e0 + 0.3))
      else for (let m = n - TWY_HALF_W; m < n + TWY_HALF_W; m += 1.8) paint('yellow', rect(m, Math.min(m + 0.9, n + TWY_HALF_W), e0, e0 + 0.3))
    }
    // Red stop bar across the hold-short, green lead-on lights to the runway.
    for (let m = -9; m <= 9; m += 3) light(n + m, HOLD_SHORT_E - 1, 'red', 0.3)
    for (let e = W + 8; e < TWY_A_E; e += 15) light(n, e, 'green', 0.1)
  })
  for (const n of APRON_LINKS_N) taxi(`AP${n}`, n, TWY_A_E, n, APRON.e0 + 2)
  // Shelter loop B
  taxi('B', TWY_B_SOUTH_N, TWY_A_E, TWY_B_SOUTH_N, TWY_B_LANE_E)
  taxi('B lane', TWY_B_SOUTH_N - TWY_HALF_W, TWY_B_LANE_E, TWY_B_NORTH_N + TWY_HALF_W, TWY_B_LANE_E)
  taxi('B north', TWY_B_NORTH_N, TWY_A_E, TWY_B_NORTH_N, TWY_B_LANE_E)

  // Blue edge lights: every 60 m along A, both sides, clear of the junctions.
  const junctionsWest = CONNECTORS_N
  const junctionsEast = [...APRON_LINKS_N, TWY_B_SOUTH_N, TWY_B_NORTH_N]
  const clear = (n: number, js: number[]) => js.every(j => Math.abs(n - j) > TWY_HALF_W + 6)
  for (let n = -aEnd; n <= aEnd; n += 60) {
    if (clear(n, junctionsWest)) light(n, TWY_A_E - TWY_HALF_W - 1, 'blue', 0.35)
    if (clear(n, junctionsEast)) light(n, TWY_A_E + TWY_HALF_W + 1, 'blue', 0.35)
  }
  const edgeAlongE = (n: number, e0: number, e1: number) => {
    for (let e = e0 + 20; e <= e1 - 15; e += 40) for (const s of [-1, 1]) light(n + s * (TWY_HALF_W + 1), e, 'blue', 0.35)
  }
  for (const n of CONNECTORS_N) edgeAlongE(n, W, TWY_A_E - TWY_HALF_W)
  for (const n of APRON_LINKS_N) edgeAlongE(n, TWY_A_E + TWY_HALF_W, APRON.e0)
  edgeAlongE(TWY_B_SOUTH_N, TWY_A_E + TWY_HALF_W, TWY_B_LANE_E - TWY_HALF_W)
  edgeAlongE(TWY_B_NORTH_N, TWY_A_E + TWY_HALF_W, TWY_B_LANE_E - TWY_HALF_W)
  for (let n = TWY_B_SOUTH_N + 30; n <= TWY_B_NORTH_N - 30; n += 40) {
    light(n, TWY_B_LANE_E - TWY_HALF_W - 1, 'blue', 0.35)
    if (SHELTERS_N.every(s => Math.abs(n - s) > SHELTER_HALF_W + 4)) light(n, TWY_B_LANE_E + TWY_HALF_W + 1, 'blue', 0.35)
  }

  // ── Main apron ──────────────────────────────────────────────────────────
  pave('apron', 'Main apron', APRON)
  paint('yellow', band(APRON_LINKS_N[0]!, APRON_LANE_E, APRON_LINKS_N[1]!, APRON_LANE_E, 0.15))
  paint('yellow', band(APRON_LINKS_N[0]!, APRON.e0 + 2, APRON_LINKS_N[0]!, APRON_LANE_E, 0.15))
  paint('yellow', band(APRON_LINKS_N[1]!, APRON.e0 + 2, APRON_LINKS_N[1]!, APRON_LANE_E, 0.15))
  STANDS_N.forEach((n, i) => {
    // Lead-in from the lane, a stop bar, and the stand number at its head.
    paint('yellow', band(n, APRON_LANE_E, n, STAND_E, 0.15))
    paint('yellow', rect(n - 4, n + 4, STAND_E - 0.3, STAND_E))
    for (const r of digitRects(String(i + 1), n, STAND_E + 16, 'W', 4, 2.2, 0.45)) paint('yellow', r)
    // Wingtip clearance lines between stands
    if (i > 0) paint('yellow', band(n - 50, APRON_LANE_E + 40, n - 50, APRON.e1 - 25, 0.1))
  })
  // Blue apron edge lights, gaps where the links come in.
  for (let n = APRON.n0; n <= APRON.n1; n += 60) {
    if (clear(n, APRON_LINKS_N)) light(n, APRON.e0 - 1, 'blue', 0.35)
  }
  for (let e = APRON.e0; e <= APRON.e1; e += 60) { light(APRON.n0 - 1, e, 'blue', 0.35); light(APRON.n1 + 1, e, 'blue', 0.35) }

  // Floodlight poles along the apron's west and north/south edges.
  const poles: Array<[number, number]> = [
    [-260, APRON.e0 - 8], [0, APRON.e0 - 8], [260, APRON.e0 - 8], [520, APRON.e0 - 8],
    [APRON.n0 - 8, 420], [APRON.n1 + 8, 420],
  ]
  for (const [n, e] of poles) {
    structures.push({ kind: 'floodPole', ...rect(n - 0.4, n + 0.4, e - 0.4, e + 0.4), h: 25, facing: 'E' })
    light(n, e, 'sodium', 25)
    light(n, e + 1.2, 'red', 26)
  }

  // ── Shelters ────────────────────────────────────────────────────────────
  for (const n of SHELTERS_N) {
    pave('apron', `HAS ${n}`, rect(n - SHELTER_HALF_W, n + SHELTER_HALF_W, TWY_B_LANE_E + TWY_HALF_W, SHELTER_E0 + SHELTER_DEPTH))
    paint('yellow', band(n, TWY_B_LANE_E, n, SHELTER_PARK_E, 0.15))
    structures.push({
      kind: 'shelter', ...rect(n - SHELTER_HALF_W, n + SHELTER_HALF_W, SHELTER_E0, SHELTER_E0 + SHELTER_DEPTH),
      h: 11, facing: 'W',
    })
    light(n, SHELTER_E0 + SHELTER_DEPTH - 2, 'red', 11.5)
  }

  // ── Buildings ───────────────────────────────────────────────────────────
  for (const n of [40, 160, 280]) {
    structures.push({ kind: 'hangar', ...rect(n - 50, n + 50, APRON.e1, APRON.e1 + 60), h: 20, facing: 'W' })
    for (const s of [-1, 1]) light(n + s * 48, APRON.e1 + 58, 'red', 21)
  }
  structures.push({ kind: 'tower', ...rect(-406, -394, 604, 616), h: 38, facing: 'W' })
  light(-400, 610, 'red', 40.5)
  structures.push({ kind: 'ops', ...rect(-560, -430, 590, 640), h: 10, facing: 'W' })
  structures.push({ kind: 'fireStation', ...rect(760, 820, APRON.e0, APRON.e0 + 50), h: 9, facing: 'W' })
  pave('apron', 'Fire station ramp', rect(APRON.n1, 760, APRON.e0, APRON.e0 + 50))
  for (let i = 0; i < 4; i++) {
    const n = 900 + i * 26
    structures.push({ kind: 'fuelTank', ...rect(n - 9, n + 9, 631, 649), h: 12, facing: 'W' })
  }
  structures.push({ kind: 'radar', ...rect(-1153, -1147, 637, 643), h: 22, facing: 'W' })
  light(-1153.3, 643.3, 'red', 21)  // under the platform corner, clear of the antenna
  structures.push({ kind: 'windsock', ...rect(-L + 150 - 0.3, -L + 150 + 0.3, -W - 30.3, -W - 29.7), h: 6, facing: 'N' })

  return {
    pavements,
    markings,
    lights,
    structures,
    floodlitAreas: [APRON],
  }
}

/** Stand and shelter parking spots: origin position and heading (deg). */
export interface ParkingSpot { name: string; n: number; e: number; headingDeg: number }

/** Clear of the shelter walls by this much at each wingtip. */
const SHELTER_WING_ROOM_M = 1.5

export function fitsShelter(wingspanM: number): boolean {
  return wingspanM / 2 + SHELTER_WING_ROOM_M < SHELTER_HALF_W
}

/** Where an aircraft of this span is parked to start a sortie: shelter 1, or the first open stand if it is too wide. */
export function startingSpot(wingspanM: number): ParkingSpot {
  return parkingSpots()[fitsShelter(wingspanM) ? 0 : SHELTERS_N.length]!
}

export function parkingSpots(): ParkingSpot[] {
  return [
    ...SHELTERS_N.map((n, i) => ({ name: `Shelter ${i + 1}`, n, e: SHELTER_PARK_E, headingDeg: 270 })),
    ...STANDS_N.map((n, i) => ({ name: `Stand ${i + 1}`, n, e: STAND_E, headingDeg: 270 })),
  ]
}
