import * as THREE from 'three'
import { ProceduralAirframe } from '../core/AirframeKit'
import type { JetVariant } from '../core/jetVariant'

export interface Su57ExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean; variant?: JetVariant }

/**
 * Su-57 Felon — 20.1 m long, 14.1 m span, 4.6 m tall.
 * Reference: Sukhoi T-50 3-view (Wikimedia Commons). Chined nose, gold
 * canopy with IRST ball, very wide flat lifting body, LEVCONs, 48° wing,
 * widely spaced nacelles with trapezoidal intakes, small canted all-moving
 * fins, stabilators on booms and a long central sting.
 */
export class Su57Exterior extends ProceduralAirframe {
  constructor(options: Su57ExteriorOptions = {}) {
    super('Su-57 Felon Exterior', {
      skin: 0x8f9ba3, accent: 0x6d7a84, radome: 0x5d6870, goldCanopy: true, roughness: 0.7,
      camo: { kind: 'splinter', colors: [0x8f9ba3, 0x6d7a84, 0xb0b9be, 0x4f5b64], weights: [0.35, 0.3, 0.2, 0.15], tileM: 9, seed: 57 },
    }, 'su57', options.variant)
    const b = this.b, m = this.mats

    b.hullParts([
      { z: -10.4, w: 0.02, top: 0.01, bot: 0.01, y: -0.12 },
      { z: -9.6, w: 0.38, top: 0.24, bot: 0.22, y: -0.1, n: 1.6, nb: 1.8 },
      { z: -8.3, w: 0.66, top: 0.44, bot: 0.4, y: -0.04, n: 1.7, nb: 2 },
      { z: -6.8, w: 0.86, top: 0.56, bot: 0.48, n: 1.9, nb: 2.3 },
      { z: -5.2, w: 1.05, top: 0.58, bot: 0.45, y: 0.05, n: 2.2, nb: 2.6 },
      { z: -3.2, w: 1.75, top: 0.5, bot: 0.32, y: 0.1, n: 2.8, nb: 3 },
      { z: 0, w: 2.3, top: 0.45, bot: 0.3, y: 0.1, n: 3.2, nb: 3.5 },
      { z: 3.5, w: 2.25, top: 0.4, bot: 0.28, y: 0.1, n: 3.2 },
      { z: 6.5, w: 1.35, top: 0.32, bot: 0.25, y: 0.05 },
      { z: 8.0, w: 0.5, top: 0.27, bot: 0.24, y: 0.05 },
      { z: 9.4, w: 0.24, top: 0.18, bot: 0.17, y: 0.05 },
      { z: 9.75, w: 0.05, top: 0.05, bot: 0.05, y: 0.05 },
    ], [
      { name: 'Radome', toZ: -8.6, mat: m.radome },
      { name: 'Fuselage', toZ: 99 },
    ])

    b.intake('Nacelle', [
      { z: -3.3, x: 1.45, y: -0.36, w: 0.5, top: 0.4, bot: 0.38, n: 6, rake: 0.55, shear: 0.18 },
      { z: -2.4, x: 1.45, y: -0.36, w: 0.52, top: 0.42, bot: 0.4, n: 5, shear: 0.1 },
      { z: 1.0, x: 1.45, y: -0.34, w: 0.58, top: 0.48, bot: 0.5, n: 3 },
      { z: 6.0, x: 1.45, y: -0.34, w: 0.6, top: 0.55, bot: 0.55, n: 2.3 },
      { z: 7.9, x: 1.45, y: -0.34, w: 0.57, top: 0.55, bot: 0.55 },
    ])
    this.nozzleHingeM = 0.75
    this.nozzleAnchors.push(
      b.nozzle('LeftEngineNozzle', [-1.45, -0.34, 8.75], { rIn: 0.58, rOut: 0.52, len: 0.95, petals: 16 }),
      b.nozzle('RightEngineNozzle', [1.45, -0.34, 8.75], { rIn: 0.58, rOut: 0.52, len: 0.95, petals: 16 }),
    )
    for (const [side, at] of [['Left', this.nozzleAnchors[0]!], ['Right', this.nozzleAnchors[1]!]] as const) b.nozzleCollar(`${side}VectorCollar`, at, this.nozzleHingeM, 0.55)
    for (const side of [-1, 1] as const) {
      b.hull(side < 0 ? 'LeftTailBoom' : 'RightTailBoom', [
        { z: 3.5, x: side * 2.2, y: -0.02, w: 0.08, top: 0.06, bot: 0.08, n: 3 },
        { z: 5.0, x: side * 2.2, y: -0.02, w: 0.3, top: 0.18, bot: 0.22, n: 3 },
        { z: 8.6, x: side * 2.2, y: -0.02, w: 0.2, top: 0.15, bot: 0.17, n: 3 },
        { z: 9.4, x: side * 2.2, y: -0.02, w: 0.04, top: 0.04, bot: 0.04 },
      ], { radial: 16 })
    }

    b.canopy([
      { z: -7.9, y: 0.45, w: 0.08, top: 0.04, bot: 0.06 },
      { z: -7.3, y: 0.45, w: 0.42, top: 0.36, bot: 0.06 },
      { z: -6.4, y: 0.47, w: 0.5, top: 0.6, bot: 0.06 },
      { z: -5.5, y: 0.5, w: 0.48, top: 0.6, bot: 0.06 },
      { z: -4.8, y: 0.54, w: 0.34, top: 0.38, bot: 0.06 },
      { z: -4.3, y: 0.58, w: 0.1, top: 0.08, bot: 0.04 },
    ], [-7.05])
    b.hull('Spine', [
      { z: -4.6, y: 0.4, w: 0.4, top: 0.36, bot: 0.2, n: 2.5 },
      { z: -0.5, y: 0.38, w: 0.7, top: 0.28, bot: 0.2, n: 3 },
      { z: 5.0, y: 0.3, w: 0.45, top: 0.16, bot: 0.12, n: 3 },
    ])
    // Infra-red sensor: a dark glass ball half sunk in its fairing.
    const lens = new THREE.MeshStandardMaterial({ color: 0x12171b, roughness: 0.12, metalness: 0.4 })
    b.sphere('IRSTBall', 0.1, [0.24, 0.41, -8.17], lens)
    b.sphere('IRSTBase', 0.135, [0.24, 0.335, -8.1], m.skin, [1, 0.72, 1.5])
    // Fixed roots the all-moving fins turn on.
    for (const side of [-1, 1] as const) {
      b.hull(side < 0 ? 'LeftFinRoot' : 'RightFinRoot', [
        { z: 3.7, x: side * 1.96, y: 0.08, w: 0.03, top: 0.03, bot: 0.1, n: 2.5 },
        { z: 4.9, x: side * 1.96, y: 0.08, w: 0.17, top: 0.24, bot: 0.2, n: 2.5 },
        { z: 7.2, x: side * 1.96, y: 0.08, w: 0.16, top: 0.24, bot: 0.2, n: 2.5 },
        { z: 8.3, x: side * 1.99, y: 0.04, w: 0.03, top: 0.05, bot: 0.08, n: 2.5 },
      ], { radial: 16 })
    }

    b.surface('LEVCON', [
      { s: 0.95, le: -5.9, c: 3.5, t: 0.1 },
      { s: 2.4, le: -3.0, c: 1.7, t: 0.08 },
    ], { pos: [0, 0.13, 0], mat: m.accent, chordPts: 8, controls: [{ role: 'levcon', from: 0, to: 1, hinge: 0.95 }] })
    b.surface('Wing', [
      { s: 2.05, le: -2.1, c: 7.1, t: 0.3 },
      { s: 7.05, le: 3.45, c: 1.4, t: 0.06 },
    ], { pos: [0, 0.1, 0], chordPts: 10, controls: [
      { role: 'lef', from: 0, to: 0.12 },
      { role: 'flaperon', s0: 2.2, s1: 5.0, from: 0.8, to: 1 },
      { role: 'aileron', s0: 5.1, s1: 6.8, from: 0.8, to: 1 },
    ] })
    b.surface('Stabilator', [
      { s: 2.0, le: 5.45, c: 3.0, t: 0.12 },
      { s: 4.85, le: 8.25, c: 1.05, t: 0.04 },
    ], { pos: [0, -0.02, 0], chordPts: 10, controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })
    b.surface('VerticalTail', [
      { s: 0, le: 4.6, c: 3.1, t: 0.13 },
      { s: 2.35, le: 6.75, c: 1.15, t: 0.05 },
    ], { pos: [1.92, 0.3, 0], vertical: true, angle: 0.45, chordPts: 10, controls: [{ role: 'rudder', from: 0, to: 1, hinge: 0.4, brakeDeg: 12 }] })

    b.probe('NosePitot', [0, -0.12, -10.38], 0.35, 0.018)
    b.navLights([7.0, 0.12, 4.4], [0, 0.1, 9.7])

    this.setGear({
      groundY: -2.19,
      nose: { z: -6.2, topY: -0.38, r: 0.3, w: 0.15, twin: true },
      main: { z: 1.0, x: 1.95, topY: -0.5, attachX: 1.5, r: 0.5, w: 0.26 },
    }, options.landingGearDown ?? true)

    this.complete(options)
  }
}
