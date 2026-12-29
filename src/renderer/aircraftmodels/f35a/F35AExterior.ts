import * as THREE from 'three'
import { hullRing, mirrorGeometryX, ProceduralAirframe, ringLoftGeometry, smoothStations, type HullStation } from '../core/AirframeKit'
import type { JetVariant } from '../core/jetVariant'

export interface F35AExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean; variant?: JetVariant }

const FUSELAGE: HullStation[] = [
  { z: -8.1, w: 0.02, top: 0.01, bot: 0.01, y: -0.1 },
  { z: -7.4, w: 0.36, top: 0.22, bot: 0.2, y: -0.08, n: 1.6, nb: 1.8 },
  { z: -6.3, w: 0.62, top: 0.42, bot: 0.38, y: -0.04, n: 1.7, nb: 2 },
  { z: -5.0, w: 0.82, top: 0.56, bot: 0.5, n: 1.9, nb: 2.4 },
  { z: -3.4, w: 1.2, top: 0.62, bot: 0.56, n: 2.3, nb: 3 },
  { z: -1.4, w: 1.55, top: 0.66, bot: 0.6, n: 2.8, nb: 3.5 },
  { z: 1.2, w: 1.62, top: 0.64, bot: 0.6, n: 3, nb: 3.5 },
  { z: 3.6, w: 1.4, top: 0.58, bot: 0.56, n: 2.8 },
  { z: 4.8, w: 0.98, top: 0.56, bot: 0.56, n: 2.4 },
  { z: 5.35, w: 0.7, top: 0.62, bot: 0.62, n: 2 },
]

const FUSELAGE_SUB = 5

/** The inboard wall is buried in the body, so only the cowl shows. */
const INTAKE: HullStation[] = [
  { z: -3.9, x: 1.0, y: 0.02, w: 0.54, top: 0.5, bot: 0.45, n: 5, shear: 0.32, rake: -0.35 },
  { z: -3.0, x: 1.07, y: 0.02, w: 0.53, top: 0.52, bot: 0.47, n: 5, shear: 0.25 },
  { z: -0.5, x: 1.15, y: 0.02, w: 0.42, top: 0.48, bot: 0.45, n: 4 },
  { z: 1.8, x: 1.0, y: 0.02, w: 0.38, top: 0.38, bot: 0.38, n: 3 },
]

function stationAt(stations: HullStation[], sub: number, z: number): Required<HullStation> {
  const st = smoothStations(stations, sub)
  const i = Math.max(0, Math.min(st.length - 2, st.findIndex(s => s.z > z) - 1))
  const a = st[i]!, c = st[i + 1]!, t = (z - a.z) / (c.z - a.z)
  const out = { ...a }
  for (const k of Object.keys(a) as (keyof HullStation)[]) out[k] = a[k] + (c[k] - a[k]) * t
  return out
}

/** Starboard intake lip (a closed shell) and the capped dark duct behind it. */
function intakeMouth(): { lip: THREE.BufferGeometry; duct: THREE.BufferGeometry } {
  const ring = (z: number, inset: number) => {
    const s = stationAt(INTAKE, 2, z)
    return hullRing({ ...s, w: s.w - inset, top: s.top - inset, bot: s.bot - inset }, 24)
  }
  const z0 = INTAKE[0]!.z, deep = z0 + 0.5
  const lip = ringLoftGeometry([ring(deep, 0.06), ring(z0 + 0.06, 0.025), ring(z0, 0.005), ring(z0, 0), ring(z0 + 0.05, 0.004), ring(deep, 0.02), ring(deep, 0.06)], false, false)
  return { lip, duct: ringLoftGeometry([ring(deep - 0.01, 0.055), ring(-2.6, 0.08)], true, true) }
}

/** Diverterless (DSI) bump: how far the fuselage flank swells out at a point, peaking in the intake mouth. */
const BUMP = { z0: -5.35, peak: -3.95, z1: -2.95, y: 0.02, half: 0.5, height: 0.17 }
function bumpAt(y: number, z: number): number {
  const ease = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c) }
  const along = z < BUMP.peak ? ease((z - BUMP.z0) / (BUMP.peak - BUMP.z0)) : ease((BUMP.z1 - z) / (BUMP.z1 - BUMP.peak))
  const v = (y - BUMP.y) / BUMP.half
  return BUMP.height * along * Math.max(0, 1 - v * v) ** 2
}

/** Swell the fuselage skin itself, so the bump has no edge. */
function swellFlanks(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    if (Math.abs(x) > 0.3) pos.setX(i, x + Math.sign(x) * bumpAt(pos.getY(i), pos.getZ(i)))
  }
  geo.computeVertexNormals()
}

/** Raised rear of the bump inside the starboard duct, where it meets the throat. */
function throatFairing(): THREE.BufferGeometry {
  const rings = [-3.62, -3.5, -3.3, -3.1].map((z, j) => {
    const s = stationAt(FUSELAGE, FUSELAGE_SUB, z)
    const at = (v: number, out: number) => {
      const dy = v * 0.36
      const skin = s.w * Math.pow(1 - Math.pow(Math.abs(dy) / (dy >= 0 ? s.top : s.bot), dy >= 0 ? s.n : s.nb), 1 / (dy >= 0 ? s.n : s.nb))
      return new THREE.Vector3(skin + bumpAt(s.y + dy, z) + out, s.y + dy, z)
    }
    const vs = [-1, -0.6, -0.2, 0.2, 0.6, 1]
    return [...vs.map(v => at(v, j === 0 || Math.abs(v) === 1 ? -0.03 : 0.012)), at(1, -0.12), at(-1, -0.12)]
  })
  return ringLoftGeometry(rings)
}

/**
 * F-35A Lightning II — 15.67 m long, 10.7 m span, 4.38 m tall.
 * Reference: Lockheed Martin F-35A Lightning II 3-view drawing (Commons).
 * Chined nose with the EOTS window under the chin, gold canopy with one bow,
 * diverterless caret intakes, deep wide centre body, diamond wing, canted
 * fins, a single round serrated nozzle and the gun bulge on the left shoulder.
 */
export class F35AExterior extends ProceduralAirframe {
  constructor(options: F35AExteriorOptions = {}) {
    super('F-35A Lightning II Exterior', {
      skin: 0x60666c, accent: 0x565c62, radome: 0x5c6268, goldCanopy: true, roughness: 0.75, metalness: 0.15,
      camo: { kind: 'soft', colors: [0x62686e, 0x5a6066], weights: [0.55, 0.45], tileM: 6, seed: 35 },
    }, 'f35a', options.variant)
    const b = this.b, m = this.mats

    swellFlanks(b.hull('Fuselage', FUSELAGE, { radial: 48, sub: FUSELAGE_SUB }).geometry)
    b.intake('Caret', INTAKE)
    // Lip with real thickness, a skin-coloured throat and the dark duct behind it.
    const { lip, duct } = intakeMouth()
    const fairing = throatFairing()
    for (const side of ['Right', 'Left'] as const) {
      const own = (g: THREE.BufferGeometry) => side === 'Right' ? g : mirrorGeometryX(g)
      const dark = this.getObjectByName(`${side}CaretIntakeDuct`) as THREE.Mesh
      dark.geometry.dispose()
      dark.geometry = own(duct)
      b.add(`${side}IntakeLip`, own(lip), m.skin)
      b.add(`${side}DSIBump`, own(fairing), m.skin)
    }

    this.nozzleAnchors.push(b.nozzle('EngineNozzle', [0, 0, 6.05], { rIn: 0.66, rOut: 0.55, len: 0.85, petals: 14 }))

    b.canopy([
      { z: -6.3, y: 0.42, w: 0.07, top: 0.04, bot: 0.06 },
      { z: -5.7, y: 0.42, w: 0.42, top: 0.38, bot: 0.06 },
      { z: -4.8, y: 0.44, w: 0.5, top: 0.6, bot: 0.06 },
      { z: -3.9, y: 0.48, w: 0.5, top: 0.62, bot: 0.06 },
      { z: -3.1, y: 0.54, w: 0.4, top: 0.44, bot: 0.06 },
      { z: -2.5, y: 0.6, w: 0.15, top: 0.14, bot: 0.05 },
      { z: -2.25, y: 0.63, w: 0.05, top: 0.04, bot: 0.04 },
    ], [-4.72])
    b.hull('Spine', [
      { z: -2.95, y: 0.4, w: 0.2, top: 0.14, bot: 0.1, n: 2.2 },
      { z: -2.6, y: 0.4, w: 0.36, top: 0.3, bot: 0.2, n: 2.2 },
      { z: -2.3, y: 0.4, w: 0.47, top: 0.4, bot: 0.2, n: 2.3 },
      { z: -1.9, y: 0.4, w: 0.58, top: 0.46, bot: 0.2, n: 2.5 },
      { z: 1.0, y: 0.45, w: 0.85, top: 0.34, bot: 0.2, n: 3 },
      { z: 4.2, y: 0.4, w: 0.55, top: 0.25, bot: 0.15, n: 2.8 },
      { z: 5.3, y: 0.4, w: 0.3, top: 0.17, bot: 0.1, n: 2.2 },
    ])
    // Shelves either side of the nozzle that carry the fins and stabilators.
    for (const side of [1, -1]) {
      b.hull(side > 0 ? 'RightTailBoom' : 'LeftTailBoom', [
        { z: 2.0, x: 1.05, y: 0.25, w: 0.1, top: 0.1, bot: 0.1 },
        { z: 3.2, x: 1.1, y: 0.25, w: 0.27, top: 0.37, bot: 0.34, n: 3 },
        { z: 4.6, x: 1.1, y: 0.25, w: 0.28, top: 0.37, bot: 0.4, n: 3 },
        { z: 5.9, x: 1.1, y: 0.22, w: 0.24, top: 0.39, bot: 0.3, n: 2.8 },
        { z: 6.85, x: 1.1, y: 0.06, w: 0.05, top: 0.02, bot: 0.03, n: 2.4 },
      ].map(s => ({ ...s, x: s.x * side })), { radial: 20 })
    }
    b.hull('GunBulge', [
      { z: -1.6, x: -0.98, y: 0.52, w: 0.04, top: 0.03, bot: 0.03 },
      { z: -0.9, x: -0.98, y: 0.52, w: 0.17, top: 0.15, bot: 0.1 },
      { z: 1.4, x: -0.98, y: 0.52, w: 0.16, top: 0.14, bot: 0.1 },
      { z: 1.9, x: -0.98, y: 0.52, w: 0.04, top: 0.03, bot: 0.03 },
    ], { radial: 14 })
    // Faceted sensor window under the nose.
    const eots = b.hull('EOTSWindow', [
      { z: -6.95, y: -0.3, w: 0.05, top: 0.03, bot: 0.04 },
      { z: -6.65, y: -0.32, w: 0.17, top: 0.04, bot: 0.17 },
      { z: -6.3, y: -0.34, w: 0.18, top: 0.04, bot: 0.18 },
      { z: -5.9, y: -0.38, w: 0.06, top: 0.04, bot: 0.05 },
    ], { radial: 8, sub: 1, mat: new THREE.MeshStandardMaterial({ color: 0x4a3a20, roughness: 0.16, metalness: 0.6, side: THREE.DoubleSide }) })
    eots.geometry = eots.geometry.toNonIndexed()
    eots.geometry.computeVertexNormals()

    b.surface('Wing', [
      { s: 1.4, le: -1.05, c: 5.65, t: 0.3 },
      { s: 5.35, le: 1.65, c: 1.5, t: 0.06 },
    ], { pos: [0, 0.0, 0], chordPts: 10, controls: [
      { role: 'lef', from: 0, to: 0.12 },
      { role: 'flaperon', s0: 1.5, s1: 4.6, from: 0.78, to: 1 },
    ] })
    b.surface('Stabilator', [
      { s: 1.0, le: 4.15, c: 2.75, t: 0.11 },
      { s: 3.42, le: 6.2, c: 1.3, t: 0.04 },
    ], { pos: [0, 0.05, 0], chordPts: 10, controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })
    b.surface('VerticalTail', [
      { s: 0, le: 2.85, c: 3.05, t: 0.13 },
      { s: 2.35, le: 4.9, c: 1.3, t: 0.05 },
    ], { pos: [1.1, 0.58, 0], vertical: true, angle: 0.44, chordPts: 10, controls: [{ role: 'rudder', s0: 0.2, s1: 2.0, from: 0.7, to: 1, brakeDeg: 20 }] })

    b.navLights([5.3, 0.02, 2.4], [0, 0.65, 5.2])

    this.setGear({
      groundY: -1.68,
      nose: { z: -4.9, topY: -0.5, r: 0.25, w: 0.15 },
      main: { z: 0.9, x: 1.45, topY: -0.5, attachX: 1.1, r: 0.4, w: 0.22 },
    }, options.landingGearDown ?? true)

    this.complete(options)
  }
}
