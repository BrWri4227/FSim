import * as THREE from 'three'
import { ProceduralAirframe } from '../core/AirframeKit'
import type { JetVariant } from '../core/jetVariant'

export interface A10CExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean; variant?: JetVariant }

/**
 * A-10C Thunderbolt II - 16.26 m long, 17.53 m span, 4.47 m tall (published).
 * Straight, thick, low-mounted wing; two high-mounted podded turbofans on the
 * aft fuselage; a high tailplane carried between twin end-plate fins and
 * rudders; a tall bubble canopy; the GAU-8/A barrels in the nose; main gear
 * that folds forward into pods under the wing.
 *
 * Frame: AirframeKit's (metres, nose along -Z, +X starboard, origin at the
 * centre of gravity). The pilot eye point in the roster data (4.4 m forward,
 * 1.4 m above the CG) sits under the canopy at z = -4.4, y = +1.4, and the
 * hardpoint stations in data/hardpoints/a10c_hardpoints.ts hang from this
 * model (hardpointFit.test.ts holds the two together).
 *
 * Simplifications, stated so nobody mistakes them for measurements: the nose
 * gear sits on the centreline (the real leg is offset to starboard of the
 * gun), the ailerons split to one fixed angle as speed brakes, and the wing
 * has no leading-edge detail. Dimensions come from the published figures; the section
 * shapes are drawn by eye from the type's three-view.
 */
export class A10CExterior extends ProceduralAirframe {
  constructor(options: A10CExteriorOptions = {}) {
    super('A-10C Thunderbolt II Exterior', {
      // Low-visibility grey scheme, two shades of grey in soft blotches.
      skin: 0x666d72, accent: 0x565c61, radome: 0x4a5055,
      camo: { kind: 'soft', colors: [0x6a7176, 0x585f64, 0x4b5156], weights: [0.55, 0.3, 0.15], tileM: 15, seed: 10 },
      roughness: 0.7,
    }, 'a10c', options.variant)
    const b = this.b, m = this.mats

    // Fuselage: slim pointed nose over the gun, tall cockpit section, a broad
    // flat belly through the ammunition drum and wing root, then a boom that
    // tapers to the tail cone.
    b.hullParts([
      { z: -7.05, w: 0.05, top: 0.05, bot: 0.05, y: -0.45 },
      { z: -6.7, w: 0.3, top: 0.3, bot: 0.3, y: -0.45 },
      { z: -6.2, w: 0.5, top: 0.6, bot: 0.5, y: -0.4, n: 2.1 },
      { z: -5.5, w: 0.62, top: 0.8, bot: 0.6, y: -0.3, n: 2.3, nb: 2 },
      { z: -4.6, w: 0.72, top: 0.73, bot: 0.6, y: -0.08, n: 2.5 },
      { z: -3.4, w: 0.85, top: 0.72, bot: 0.66, n: 2.8 },
      { z: -2.0, w: 0.98, top: 0.74, bot: 0.74, n: 3.2 },
      { z: -0.3, w: 1.0, top: 0.72, bot: 0.76, n: 3.5 },
      { z: 1.5, w: 0.95, top: 0.68, bot: 0.7, n: 3 },
      { z: 3.0, w: 0.78, top: 0.6, bot: 0.58 },
      { z: 4.6, w: 0.6, top: 0.5, bot: 0.46, y: 0.05 },
      { z: 6.3, w: 0.45, top: 0.4, bot: 0.36, y: 0.1 },
      { z: 7.6, w: 0.3, top: 0.3, bot: 0.26, y: 0.15 },
      { z: 8.5, w: 0.16, top: 0.18, bot: 0.16, y: 0.2 },
      { z: 8.95, w: 0.05, top: 0.06, bot: 0.06, y: 0.2 },
    ], [
      { name: 'Radome', toZ: -6.2, mat: m.radome },
      { name: 'Fuselage', toZ: 99 },
    ])
    // Dorsal spine from behind the canopy back between the nacelles.
    b.hull('Spine', [
      { z: -2.3, y: 0.62, w: 0.26, top: 0.08, bot: 0.1 },
      { z: 0.5, y: 0.66, w: 0.34, top: 0.16, bot: 0.1 },
      { z: 3.5, y: 0.6, w: 0.3, top: 0.14, bot: 0.1 },
      { z: 5.6, y: 0.5, w: 0.14, top: 0.08, bot: 0.06 },
    ], { mat: m.accent, radial: 16 })

    // GAU-8/A: housing in the nose, seven barrels reaching just past the cone.
    b.rod('GunHousing', [0, -0.45, -6.3], [0, -0.45, -7.0], 0.2, m.dark)
    for (let i = 0; i < 7; i++) {
      const a = i === 0 ? 0 : ((i - 1) / 6) * Math.PI * 2
      const r = i === 0 ? 0 : 0.12
      b.rod(`GunBarrel${i}`, [r * Math.cos(a), -0.45 + r * Math.sin(a), -6.9], [r * Math.cos(a), -0.45 + r * Math.sin(a), -7.3], 0.045, m.metal)
    }
    b.probe('NosePitot', [0, -0.18, -6.6], 0.5, 0.018)

    // Raised carrier the tailplane sits on, closing the space over the tail cone.
    b.hull('TailFairing', [
      { z: 5.0, y: 0.45, w: 0.1, top: 0.04, bot: 0.1 },
      { z: 5.6, y: 0.45, w: 0.26, top: 0.24, bot: 0.15 },
      { z: 6.6, y: 0.45, w: 0.32, top: 0.33, bot: 0.2 },
      { z: 7.8, y: 0.4, w: 0.24, top: 0.28, bot: 0.2 },
      { z: 8.7, y: 0.2, w: 0.06, top: 0.08, bot: 0.06 },
    ], { radial: 16, sub: 2 })

    // Bubble canopy set down into the shoulders, with the windscreen bow and a rear
    // bow; the pilot's eye is at z = -4.4, y = 1.4.
    b.canopy([
      { z: -5.72, y: 0.3, w: 0.08, top: 0.08, bot: 0.06 },
      { z: -5.4, y: 0.3, w: 0.38, top: 0.5, bot: 0.06 },
      { z: -4.9, y: 0.28, w: 0.53, top: 1.0, bot: 0.06 },
      { z: -4.4, y: 0.32, w: 0.59, top: 1.22, bot: 0.06 },
      { z: -3.7, y: 0.42, w: 0.63, top: 1.17, bot: 0.06 },
      { z: -3.1, y: 0.44, w: 0.58, top: 1.03, bot: 0.06 },
      { z: -2.5, y: 0.46, w: 0.45, top: 0.71, bot: 0.06 },
      { z: -2.0, y: 0.5, w: 0.28, top: 0.4, bot: 0.06 },
      { z: -1.6, y: 0.55, w: 0.1, top: 0.16, bot: 0.05 },
    ], [-4.75, -2.95])

    // Straight wing: constant 3 m chord inboard, tapering outboard, drooped tip.
    b.surface('Wing', [
      { s: 0.5, le: -1.15, c: 3.0, t: 0.5 },
      { s: 4.9, le: -1.15, c: 3.0, t: 0.42 },
      { s: 8.0, le: -0.88, c: 1.9, t: 0.26 },
      { s: 8.765, le: -0.8, c: 1.7, t: 0.22, h: -0.12 },
    ], { pos: [0, -0.38, 0], controls: [
      { role: 'flap', s0: 0.9, s1: 4.7, from: 0.7, to: 1 },
      { role: 'aileron', s0: 5.2, s1: 8.0, from: 0.72, to: 1, splitDeg: 50 },
    ] })

    // Main gear pods under the wing: the legs fold forward into these.
    for (const side of [-1, 1] as const) {
      b.hull(side < 0 ? 'LeftMainPod' : 'RightMainPod', [
        { z: -2.38, x: side * 2.2, y: -0.82, w: 0.04, top: 0.03, bot: 0.04 },
        { z: -2.28, x: side * 2.2, y: -0.81, w: 0.16, top: 0.11, bot: 0.16 },
        { z: -2.1, x: side * 2.2, y: -0.8, w: 0.28, top: 0.2, bot: 0.3 },
        { z: -1.3, x: side * 2.2, y: -0.8, w: 0.46, top: 0.3, bot: 0.4 },
        { z: -0.2, x: side * 2.2, y: -0.8, w: 0.5, top: 0.3, bot: 0.42 },
        { z: 0.8, x: side * 2.2, y: -0.8, w: 0.44, top: 0.28, bot: 0.36 },
        { z: 1.6, x: side * 2.2, y: -0.8, w: 0.3, top: 0.2, bot: 0.22 },
        { z: 2.05, x: side * 2.2, y: -0.76, w: 0.05, top: 0.04, bot: 0.05 },
      ], { radial: 20 })
    }

    // Engine nacelles: high on the aft fuselage, open intake at the front.
    b.intake('Engine', [
      { z: 1.3, x: 1.4, y: 0.55, w: 0.6, top: 0.6, bot: 0.6 },
      { z: 1.8, x: 1.4, y: 0.55, w: 0.62, top: 0.62, bot: 0.62 },
      { z: 3.6, x: 1.4, y: 0.55, w: 0.62, top: 0.6, bot: 0.6 },
      { z: 4.5, x: 1.4, y: 0.55, w: 0.56, top: 0.56, bot: 0.56 },
      // Stops where the exhaust duct starts, so the duct is open from behind.
      { z: 4.92, x: 1.4, y: 0.55, w: 0.52, top: 0.52, bot: 0.52 },
    ])
    // Rounded lip closing the cowling onto its duct, and the fan behind it.
    const lip = new THREE.LatheGeometry(Array.from({ length: 9 }, (_, i) => {
      const a = i / 8 * Math.PI * 2
      return new THREE.Vector2(0.547 + 0.066 * Math.cos(a), 0.08 * Math.sin(a))
    }), 24).rotateX(Math.PI / 2)
    const fan = fanGeometry(0.505, 22)
    for (const side of [-1, 1] as const) {
      const label = side < 0 ? 'Left' : 'Right'
      b.add(`${label}EngineLip`, lip, m.skin, [side * 1.4, 0.55, 1.31])
      b.add(`${label}EngineFan`, fan, m.dark, [side * 1.4, 0.55, 2.05])
    }
    for (const side of [-1, 1] as const) {
      b.box(side < 0 ? 'LeftNacellePylon' : 'RightNacellePylon', [0.6, 0.28, 2.4], [side * 0.85, 0.32, 4.1], m.skin)
    }
    this.nozzleAnchors.push(
      b.nozzle('LeftEngineNozzle', [-1.4, 0.55, 5.35], { rIn: 0.5, rOut: 0.44, len: 0.5, petals: 20 }),
      b.nozzle('RightEngineNozzle', [1.4, 0.55, 5.35], { rIn: 0.5, rOut: 0.44, len: 0.5, petals: 20 }),
    )

    // High tailplane with hinged elevators, carrying a twin end-plate fin with a rudder at each tip.
    b.surface('Tailplane', [
      { s: 0, le: 5.65, c: 2.8, t: 0.28 },
      { s: 0.45, le: 5.65, c: 2.8, t: 0.28 },
      { s: 2.75, le: 5.9, c: 2.2, t: 0.16 },
    ], { pos: [0, 0.62, 0], controls: [{ role: 'elevator', s0: 0.45, from: 0.62, to: 1 }] })
    b.surface('VerticalTail', [
      { s: 0, le: 5.8, c: 2.7, t: 0.16 },
      { s: 0.5, le: 5.85, c: 2.6, t: 0.14 },
      { s: 2.1, le: 6.35, c: 1.7, t: 0.07 },
    ], { pos: [2.75, 0.55, 0], vertical: true, controls: [{ role: 'rudder', s0: 0.2, s1: 1.95, from: 0.66, to: 1 }] })

    b.navLights([8.7, -0.5, -0.5], [0, 0.2, 8.95])

    // Gear: main legs fold forward into the pods, the nose leg folds aft under the cockpit.
    this.setGear({
      groundY: -1.8,
      nose: { z: -5.0, topY: -0.62, r: 0.28, w: 0.16, fold: 'aft' },
      main: { z: 0.0, x: 2.2, topY: -0.55, attachX: 2.2, stowLift: -0.45, flatStow: true, r: 0.45, w: 0.28 },
    }, options.landingGearDown ?? true)

    this.complete(options)
  }
}

/** Fan face seen down the intake: twisted blades round a pointed spinner, facing −Z. */
function fanGeometry(r: number, blades: number): THREE.BufferGeometry {
  const pos: number[] = []
  const at = (rad: number, a: number, z: number) => [rad * Math.cos(a), rad * Math.sin(a), z]
  const step = Math.PI * 2 / blades
  for (let i = 0; i < blades; i++) {
    const a = i * step
    const p = at(0.14, a, 0), q = at(0.14, a + step * 0.9, 0.09), u = at(r, a + step * 0.35, 0), v = at(r, a + step * 1.15, 0.05)
    pos.push(...p, ...q, ...u, ...u, ...q, ...v)
  }
  const seg = 16, cone: [number, number][] = [[0.004, -0.26], [0.09, -0.14], [0.16, 0.02]]
  for (let j = 0; j < cone.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = i / seg * Math.PI * 2, c = (i + 1) / seg * Math.PI * 2
    const [r0, z0] = cone[j]!, [r1, z1] = cone[j + 1]!
    const p = at(r0, a, z0), q = at(r0, c, z0), u = at(r1, a, z1), v = at(r1, c, z1)
    pos.push(...p, ...u, ...q, ...q, ...u, ...v)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}
