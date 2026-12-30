import * as THREE from 'three'
import { ProceduralAirframe, ringLoftGeometry, smoothStations, type HullStation } from '../core/AirframeKit'
import { fanGeometry } from '../core/FanGeometry'
import { paintAirframe } from '../core/JetDetails'
import { B738_PAINT } from './B738Paint'

/**
 * Body stations, nose to tail cone. The doubled stations at each end of the
 * straight cabin keep the spacing even: smoothing over a long gap folds the skin.
 */
const BODY: HullStation[] = [
  { z: -18.3, y: -0.45, w: 0.05, top: 0.05, bot: 0.05 },
  { z: -18.1, y: -0.45, w: 0.42, top: 0.42, bot: 0.36 },
  { z: -17.6, y: -0.42, w: 0.8, top: 0.74, bot: 0.66 },
  { z: -16.9, y: -0.35, w: 1.12, top: 1.15, bot: 0.9 },
  { z: -16.0, y: -0.2, w: 1.42, top: 1.75, bot: 1.15 },
  { z: -15.0, y: 0, w: 1.65, top: 2.0, bot: 1.4 },
  { z: -13.5, y: 0.15, w: 1.83, top: 2.08, bot: 1.75 },
  { z: -12.0, y: 0.25, w: 1.88, top: 2.05, bot: 1.95 },
  { z: -10.5, y: 0.25, w: 1.88, top: 2.05, bot: 1.95 },
  { z: 6.0, y: 0.25, w: 1.88, top: 2.05, bot: 1.95 },
  { z: 8.0, y: 0.25, w: 1.88, top: 2.05, bot: 1.95 },
  { z: 10.0, y: 0.28, w: 1.84, top: 2.02, bot: 1.75 },
  { z: 13.0, y: 0.4, w: 1.6, top: 1.85, bot: 1.15 },
  { z: 16.0, y: 0.65, w: 1.1, top: 1.4, bot: 0.75 },
  { z: 18.5, y: 0.95, w: 0.5, top: 0.75, bot: 0.45 },
  { z: 19.7, y: 1.1, w: 0.18, top: 0.22, bot: 0.2 },
]
const SMOOTH = smoothStations(BODY, 4)

/** Everything ahead of this is the flight deck, left out of the view from inside it. */
const BULKHEAD_Z = -13.5
const ENGINE_X = 4.83, ENGINE_Y = -1.45

/** Body section at z: centre height, half-width and extents. */
function section(z: number): { y: number; w: number; top: number; bot: number } {
  const i = Math.max(0, SMOOTH.findIndex((s, k) => k < SMOOTH.length - 1 && z <= SMOOTH[k + 1]!.z))
  const a = SMOOTH[i]!, b = SMOOTH[i + 1]!, t = (z - a.z) / (b.z - a.z)
  const mix = (k: 'y' | 'w' | 'top' | 'bot') => a[k] + (b[k] - a[k]) * t
  return { y: mix('y'), w: mix('w'), top: mix('top'), bot: mix('bot') }
}

/** Starboard skin point `lift` proud of the body, `deg` above the widest line. */
function skinPoint(z: number, deg: number, lift: number): THREE.Vector3 {
  const s = section(z), a = deg * Math.PI / 180
  return new THREE.Vector3((s.w + lift) * Math.cos(a), s.y + ((a >= 0 ? s.top : s.bot) + lift) * Math.sin(a), z)
}

type Corner = readonly [z: number, deg: number]

/** Flight deck glazing, one side: windscreen, sliding window, aft window. Corners run round each pane. */
const PANES: readonly (readonly [Corner, Corner, Corner, Corner])[] = [
  [[-16.78, 86.5], [-16.45, 47], [-15.85, 56], [-16.02, 86.5]],
  [[-16.38, 45], [-15.55, 33], [-15.5, 52], [-15.78, 55]],
  [[-15.47, 33], [-14.85, 31], [-14.95, 46], [-15.42, 51.5]],
]

/** Glass laid on the skin, both sides in one mesh. */
function paneGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], n = 6
  for (const [a, b, c, d] of PANES) for (const side of [1, -1]) {
    const base = pos.length / 3
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = i / n, v = j / n
      const at = (k: 0 | 1) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v
      const p = skinPoint(at(0), at(1), 0.018)
      pos.push(p.x * side, p.y, p.z)
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const p = base + j * (n + 1) + i, q = p + 1, r = q + n + 1, s = r - 1
      if (side > 0) idx.push(p, r, q, p, s, r); else idx.push(p, q, r, p, r, s)
    }
  }
  return indexed(pos, idx)
}

/** Cabin windows, 20 inches apart as on the real frames, both sides in one mesh. */
function cabinWindowGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], CORNERS = 10, PITCH = 0.508, Y = 0.75
  for (let z = -11.9; z < 10.6; z += PITCH) for (const side of [1, -1]) {
    const base = pos.length / 3
    for (let k = 0; k <= CORNERS; k++) {
      const a = k / CORNERS * Math.PI * 2, rim = k === CORNERS ? 0 : 1
      const soft = (v: number) => Math.sign(v) * Math.sqrt(Math.abs(v))
      const pz = z + rim * 0.115 * soft(Math.cos(a)), y = Y + rim * 0.17 * soft(Math.sin(a))
      const s = section(pz)
      pos.push(side * ((s.w + 0.014) * Math.sqrt(1 - ((y - s.y) / s.top) ** 2)), y, pz)
    }
    for (let k = 0; k < CORNERS; k++) {
      const p = base + k, q = base + (k + 1) % CORNERS
      if (side > 0) idx.push(base + CORNERS, q, p); else idx.push(base + CORNERS, p, q)
    }
  }
  return indexed(pos, idx)
}

function indexed(pos: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/**
 * Boeing 737-800 with blended winglets - 39.5 m long, 35.8 m span, 12.5 m tall
 * (published). The one airliner in the roster, there for fun.
 *
 * Frame: AirframeKit's (metres, nose along -Z, +X starboard, origin at the
 * centre of gravity). The stations in data/hardpoints/b738_hardpoints.ts hang
 * from this wing (hardpointFit.test.ts holds the two together). Section shapes
 * are drawn by eye from the type's three-view, and the nose is modelled as
 * `FlightDeckShell` so the first-person view can leave it out.
 */
export class B738Exterior extends ProceduralAirframe {
  constructor(options: { landingGearDown?: boolean } = {}) {
    super('Boeing 737-800 Exterior', {
      skin: 0xffffff, accent: 0x153f86, radome: 0xe6e9eb, roughness: 0.38, metalness: 0.08, gear: 0xc9cdcf,
    })
    const b = this.b, m = this.mats
    const glass = new THREE.MeshStandardMaterial({ color: 0x0b1016, roughness: 0.12, metalness: 0.35, side: THREE.DoubleSide })

    // ── Body ────────────────────────────────────────────────────────────────
    const [deck] = b.hullParts(BODY, [
      { name: 'FlightDeckShell', toZ: BULKHEAD_Z },
      { name: 'Fuselage', toZ: 99 },
    ], { radial: 40 })
    b.add('FlightDeckGlass', paneGeometry(), glass, undefined, undefined, deck)
    b.add('CabinWindows', cabinWindowGeometry(), glass)
    // Closes the cabin behind the pilot once the shell is hidden.
    const ring = Array.from({ length: 28 }, (_, i) => skinPoint(BULKHEAD_Z + 0.05, i / 28 * 360 - (i > 14 ? 360 : 0), -0.03))
    const back = ring.map(p => p.clone().setZ(BULKHEAD_Z + 0.1))
    b.add('CabinBulkhead', ringLoftGeometry([ring, back]), m.dark)
    // Keel fairing over the wing box and the main gear bays.
    b.hull('KeelFairing', [
      { z: -6.4, y: -1.2, w: 0.7, top: 0.2, bot: 0.35 },
      { z: -5.2, y: -1.15, w: 1.8, top: 0.35, bot: 0.65, n: 2.4 },
      { z: -3.4, y: -1.1, w: 2.45, top: 0.45, bot: 0.82, n: 3 },
      { z: 2.8, y: -1.1, w: 2.45, top: 0.45, bot: 0.82, n: 3 },
      { z: 5.0, y: -1.1, w: 1.7, top: 0.35, bot: 0.65, n: 2.4 },
      { z: 6.8, y: -1.15, w: 0.5, top: 0.15, bot: 0.3 },
    ], { radial: 28 })
    b.box('DorsalAntenna', [0.03, 0.34, 0.5], [0, 2.42, -7.5])
    b.box('VentralAntenna', [0.03, 0.3, 0.45], [0, -1.8, -9.5])

    // ── Wings and winglets ──────────────────────────────────────────────────
    b.surface('Wing', [
      { s: 1.0, le: -4.2, c: 7.0, t: 1.0 },
      { s: 5.8, le: -1.7, c: 4.2, t: 0.56 },
      { s: 17.0, le: 4.15, c: 1.55, t: 0.17 },
      { s: 17.3, le: 4.35, c: 1.42, t: 0.14, h: 0.07 },
    ], { pos: [0, -1.0, 0], angle: 0.105, chordPts: 16, controls: [
      { role: 'flap', s0: 2.1, s1: 5.6, from: 0.76, to: 1 },
      { role: 'flap', s0: 5.9, s1: 11.2, from: 0.74, to: 1 },
      { role: 'aileron', s0: 11.6, s1: 15.8, from: 0.75, to: 1 },
    ] })
    b.surface('Winglet', [
      { s: 0, le: 4.33, c: 1.42, t: 0.13 },
      { s: 0.5, le: 4.75, c: 1.2, t: 0.1 },
      { s: 2.4, le: 6.3, c: 0.55, t: 0.05 },
    ], { pos: [17.15, 0.87, 0], angle: 1.33 })
    // Flap track fairings.
    for (const [i, x, z] of [[1, 3.6, 2.6], [2, 7.4, 3.0], [3, 10.4, 4.1]] as const) for (const side of [-1, 1]) {
      const y = -1.0 + x * 0.105 - 0.28
      b.hull(`${side < 0 ? 'Left' : 'Right'}TrackFairing${i}`, [
        { z: z - 1.2, x: side * x, y: y + 0.1, w: 0.03, top: 0.03, bot: 0.03 },
        { z: z - 0.5, x: side * x, y, w: 0.13, top: 0.16, bot: 0.16 },
        { z: z + 0.3, x: side * x, y, w: 0.12, top: 0.14, bot: 0.14 },
        { z: z + 1.0, x: side * x, y: y + 0.08, w: 0.02, top: 0.02, bot: 0.02 },
      ], { radial: 12, sub: 2 })
    }

    // ── Tail ────────────────────────────────────────────────────────────────
    b.surface('VerticalTail', [
      { s: 0, le: 9.0, c: 9.4, t: 0.4 },
      { s: 1.3, le: 12.7, c: 6.0, t: 0.6 },
      { s: 7.8, le: 18.9, c: 2.3, t: 0.22 },
    ], { pos: [0, 1.65, 0], vertical: true, mirror: false, controls: [{ role: 'rudder', s0: 1.4, s1: 7.4, from: 0.7, to: 1 }] })
    b.surface('Tailplane', [
      { s: 0.3, le: 14.2, c: 4.2, t: 0.42 },
      { s: 7.17, le: 18.8, c: 1.5, t: 0.13 },
    ], { pos: [0, 1.0, 0], angle: 0.122, controls: [{ role: 'elevator', s0: 1.3, s1: 6.8, from: 0.7, to: 1 }] })

    // ── Engines ─────────────────────────────────────────────────────────────
    const at = { x: ENGINE_X, y: ENGINE_Y, nb: 2.5 }
    b.intake('Engine', [
      { z: -6.6, ...at, w: 0.94, top: 0.94, bot: 0.88 },
      { z: -6.1, ...at, w: 1.04, top: 1.02, bot: 0.95 },
      { z: -5.0, ...at, w: 1.07, top: 1.04, bot: 0.98 },
      { z: -3.8, ...at, w: 0.99, top: 0.97, bot: 0.93 },
      { z: -2.8, ...at, w: 0.82, top: 0.82, bot: 0.8 },
    ], { mat: m.accent, radial: 32 })
    // Bare-metal lip closing the cowling onto its duct.
    const lip = new THREE.LatheGeometry(Array.from({ length: 11 }, (_, i) => {
      const a = i / 10 * Math.PI * 2
      return new THREE.Vector2(0.872 + 0.085 * Math.cos(a), 0.15 * Math.sin(a))
    }), 36).rotateX(Math.PI / 2)
    const fan = fanGeometry(0.505, 24).scale(1.6, 1.6, 1.6)
    for (const side of [-1, 1] as const) {
      const label = side < 0 ? 'Left' : 'Right', x = side * ENGINE_X
      b.add(`${label}EngineLip`, lip, m.metal, [x, ENGINE_Y + 0.02, -6.58])
      b.add(`${label}EngineFan`, fan, m.dark, [x, ENGINE_Y, -5.65])
      b.hull(`${label}EngineCore`, [
        { z: -3.0, x, y: ENGINE_Y, w: 0.62, top: 0.62, bot: 0.62 },
        { z: -2.3, x, y: ENGINE_Y, w: 0.56, top: 0.56, bot: 0.56 },
        { z: -1.75, x, y: ENGINE_Y, w: 0.47, top: 0.47, bot: 0.47 },
      ], { mat: m.metal, radial: 24, sub: 2 })
      b.hull(`${label}EnginePylon`, [
        { z: -5.4, x, y: -0.55, w: 0.03, top: 0.03, bot: 0.1 },
        { z: -4.2, x, y: -0.52, w: 0.17, top: 0.1, bot: 0.35 },
        { z: -2.2, x, y: -0.6, w: 0.2, top: 0.2, bot: 0.6 },
        { z: -0.6, x, y: -0.72, w: 0.18, top: 0.2, bot: 0.42 },
        { z: 1.2, x, y: -0.72, w: 0.03, top: 0.1, bot: 0.05 },
      ], { radial: 16, sub: 2 })
    }
    this.nozzleAnchors.push(
      b.nozzle('LeftEngineNozzle', [-ENGINE_X, ENGINE_Y, -1.35], { rIn: 0.48, rOut: 0.38, len: 0.45, petals: 28 }),
      b.nozzle('RightEngineNozzle', [ENGINE_X, ENGINE_Y, -1.35], { rIn: 0.48, rOut: 0.38, len: 0.45, petals: 28 }),
    )

    b.navLights([17.2, 0.86, 4.6], [0, 1.1, 19.72])

    this.setGear({
      groundY: -3.05,
      nose: { z: -14.3, topY: -0.95, r: 0.34, w: 0.2, twin: true, fold: 'forward', bayY: -1.3 },
      main: { z: 1.2, x: 2.86, topY: -1.0, attachX: 2.5, r: 0.56, w: 0.38, twin: 'abreast', fold: 'inward' },
    }, options.landingGearDown ?? true)

    this.complete()
    paintAirframe(this, 'b738', B738_PAINT, [glass])
  }
}
