import { ProceduralAirframe } from '../core/AirframeKit'

export interface F22ARaptorExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean }

/**
 * F-22A Raptor — 18.92 m long, 13.56 m span, 5.08 m tall.
 * Reference: Lockheed Martin F-22A Raptor 3-view (Wikimedia Commons).
 * Chined diamond-section nose, frameless gold canopy, raked caret intakes,
 * 42° diamond wing with forward-swept trailing edge, 28°-canted fins,
 * stabilators overhanging the flat two-dimensional vectoring nozzles.
 */
export class F22ARaptorExterior extends ProceduralAirframe {
  constructor(options: F22ARaptorExteriorOptions = {}) {
    super('F-22A Raptor Exterior', {
      skin: 0x737a81, accent: 0x666d74, radome: 0x6d747b, goldCanopy: true, roughness: 0.7,
      camo: { kind: 'soft', colors: [0x737a81, 0x676e75, 0x7f858b], weights: [0.5, 0.25, 0.25], tileM: 14, seed: 22 },
    })
    const b = this.b, m = this.mats

    b.hullParts([
      { z: -9.8, w: 0.02, top: 0.01, bot: 0.01, y: -0.12 },
      { z: -9.0, w: 0.42, top: 0.26, bot: 0.22, y: -0.1, n: 1.5, nb: 1.7 },
      { z: -7.8, w: 0.72, top: 0.46, bot: 0.4, y: -0.05, n: 1.6, nb: 1.9 },
      { z: -6.4, w: 0.92, top: 0.58, bot: 0.48, n: 1.7, nb: 2 },
      { z: -4.8, w: 1.15, top: 0.6, bot: 0.5, n: 1.9, nb: 2.6 },
      { z: -3.0, w: 1.6, top: 0.6, bot: 0.5, n: 2.4, nb: 3.5 },
      { z: 0, w: 1.85, top: 0.56, bot: 0.5, n: 3, nb: 4 },
      { z: 3.5, w: 1.75, top: 0.52, bot: 0.48, n: 3, nb: 4 },
      { z: 5.8, w: 1.4, top: 0.44, bot: 0.44, n: 3 },
      { z: 6.9, w: 1.2, top: 0.36, bot: 0.38, n: 3.5 },
    ], [
      { name: 'Radome', toZ: -8.2, mat: m.radome },
      { name: 'Fuselage', toZ: 99 },
    ])

    // Caret intakes: parallelogram mouths leaning outboard, swept back at the top.
    b.intake('Caret', [
      { z: -4.3, x: 1.38, y: -0.12, w: 0.46, top: 0.55, bot: 0.55, n: 7, shear: 0.35, rake: -0.55 },
      { z: -3.3, x: 1.42, y: -0.12, w: 0.5, top: 0.56, bot: 0.56, n: 6, shear: 0.3 },
      { z: -0.5, x: 1.35, y: -0.1, w: 0.5, top: 0.5, bot: 0.5, n: 5, shear: 0.15 },
      { z: 2.0, x: 1.15, y: -0.05, w: 0.45, top: 0.4, bot: 0.42, n: 4 },
    ])

    for (const side of [-1, 1] as const) {
      b.hull(side < 0 ? 'LeftTailBoom' : 'RightTailBoom', [
        { z: 3.5, x: side * 1.4, y: -0.05, w: 0.15, top: 0.15, bot: 0.2, n: 3 },
        { z: 5.0, x: side * 1.45, y: -0.05, w: 0.32, top: 0.25, bot: 0.3, n: 3 },
        { z: 8.2, x: side * 1.45, y: -0.05, w: 0.22, top: 0.18, bot: 0.2, n: 3 },
        { z: 8.8, x: side * 1.45, y: -0.05, w: 0.05, top: 0.05, bot: 0.05 },
      ], { radial: 16 })
    }
    // Aft deck between the nozzles.
    b.hull('AftDeck', [
      { z: 6.5, w: 0.95, top: 0.34, bot: 0.3, n: 5 },
      { z: 7.5, w: 0.75, top: 0.2, bot: 0.2, n: 5 },
      { z: 7.8, w: 0.3, top: 0.06, bot: 0.06, n: 4 },
    ], { sub: 1 })
    this.nozzleAnchors.push(
      b.nozzle2D('LeftEngineNozzle', [-0.6, 0, 7.55], { w: 0.5, wIn: 0.52, hIn: 0.42, hOut: 0.25, len: 1.0 }),
      b.nozzle2D('RightEngineNozzle', [0.6, 0, 7.55], { w: 0.5, wIn: 0.52, hIn: 0.42, hOut: 0.25, len: 1.0 }),
    )

    b.canopy([
      { z: -7.3, y: 0.42, w: 0.08, top: 0.04, bot: 0.06 },
      { z: -6.6, y: 0.42, w: 0.42, top: 0.36, bot: 0.06 },
      { z: -5.6, y: 0.44, w: 0.5, top: 0.6, bot: 0.06 },
      { z: -4.5, y: 0.46, w: 0.5, top: 0.64, bot: 0.06 },
      { z: -3.6, y: 0.5, w: 0.42, top: 0.48, bot: 0.06 },
      { z: -3.0, y: 0.55, w: 0.18, top: 0.18, bot: 0.05 },
      { z: -2.7, y: 0.58, w: 0.05, top: 0.04, bot: 0.04 },
    ])
    b.hull('Spine', [
      { z: -3.2, y: 0.35, w: 0.4, top: 0.42, bot: 0.2, n: 2.5 },
      { z: 0.5, y: 0.35, w: 0.6, top: 0.36, bot: 0.2, n: 3 },
      { z: 5.0, y: 0.3, w: 0.5, top: 0.2, bot: 0.15, n: 3 },
    ])

    b.surface('Wing', [
      { s: 1.6, le: -2.1, c: 7.2, t: 0.34 },
      { s: 6.7, le: 2.58, c: 1.45, t: 0.06 },
      { s: 6.78, le: 2.68, c: 1.3, t: 0.05 },
    ], { pos: [0, 0.05, 0], chordPts: 10, controls: [
      { role: 'lef', s0: 1.6, s1: 6.7, from: 0, to: 0.12 },
      { role: 'flaperon', s0: 1.8, s1: 4.2, from: 0.8, to: 1 },
      { role: 'aileron', s0: 4.3, s1: 6.3, from: 0.8, to: 1 },
    ] })
    b.surface('Stabilator', [
      { s: 1.45, le: 5.7, c: 2.95, t: 0.12 },
      { s: 4.4, le: 8.35, c: 0.8, t: 0.04 },
    ], { pos: [0, -0.02, 0], chordPts: 10, controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })
    b.surface('VerticalTail', [
      { s: 0, le: 4.1, c: 3.75, t: 0.15 },
      { s: 3.2, le: 6.65, c: 1.4, t: 0.05 },
    ], { pos: [1.55, 0.45, 0], vertical: true, angle: 0.49, chordPts: 10, controls: [{ role: 'rudder', s0: 0.2, s1: 2.6, from: 0.7, to: 1 }] })

    b.navLights([6.7, 0.07, 3.6], [0, 0.4, 7.7])

    this.setGear({
      groundY: -1.82,
      nose: { z: -6.0, topY: -0.45, r: 0.26, w: 0.15 },
      main: { z: 0.85, x: 1.6, topY: -0.45, attachX: 1.3, r: 0.42, w: 0.22, fold: 'inward' },
    }, options.landingGearDown ?? true)

    this.complete(options)
  }
}
