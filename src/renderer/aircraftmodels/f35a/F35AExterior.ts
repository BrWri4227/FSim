import { ProceduralAirframe } from '../core/AirframeKit'

export interface F35AExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean }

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
    })
    const b = this.b, m = this.mats

    b.hull('Fuselage', [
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
    ])
    b.intake('Caret', [
      { z: -3.9, x: 1.14, y: 0.02, w: 0.4, top: 0.5, bot: 0.45, n: 5, shear: 0.32, rake: -0.35 },
      { z: -3.0, x: 1.18, y: 0.02, w: 0.42, top: 0.52, bot: 0.47, n: 5, shear: 0.25 },
      { z: -0.5, x: 1.15, y: 0.02, w: 0.42, top: 0.48, bot: 0.45, n: 4 },
      { z: 1.8, x: 1.0, y: 0.02, w: 0.38, top: 0.38, bot: 0.38, n: 3 },
    ])
    // Diverterless (DSI) bumps just ahead of each intake.
    for (const side of [-1, 1] as const) {
      b.sphere(side < 0 ? 'LeftDSIBump' : 'RightDSIBump', 0.35, [side * 0.92, 0.1, -4.25], m.skin, [0.55, 0.9, 1.4])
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
    ], [-3.55])
    b.hull('Spine', [
      { z: -2.6, y: 0.4, w: 0.45, top: 0.45, bot: 0.2, n: 2.5 },
      { z: 1.0, y: 0.45, w: 0.85, top: 0.34, bot: 0.2, n: 3 },
      { z: 4.6, y: 0.4, w: 0.5, top: 0.24, bot: 0.15, n: 3 },
    ])
    b.hull('GunBulge', [
      { z: -1.6, x: -0.98, y: 0.52, w: 0.04, top: 0.03, bot: 0.03 },
      { z: -0.9, x: -0.98, y: 0.52, w: 0.17, top: 0.15, bot: 0.1 },
      { z: 1.4, x: -0.98, y: 0.52, w: 0.16, top: 0.14, bot: 0.1 },
      { z: 1.9, x: -0.98, y: 0.52, w: 0.04, top: 0.03, bot: 0.03 },
    ], { radial: 14 })
    b.sphere('EOTSWindow', 0.2, [0, -0.42, -5.6], m.glass, [0.9, 0.55, 1.4])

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
    ], { pos: [1.1, 0.58, 0], vertical: true, angle: 0.44, chordPts: 10, controls: [{ role: 'rudder', s0: 0.2, s1: 2.0, from: 0.7, to: 1 }] })

    b.navLights([5.3, 0.02, 2.4], [0, 0.65, 5.2])

    this.setGear({
      groundY: -1.68,
      nose: { z: -4.9, topY: -0.5, r: 0.25, w: 0.15 },
      main: { z: 0.9, x: 1.45, topY: -0.5, attachX: 1.1, r: 0.4, w: 0.22 },
    }, options.landingGearDown ?? true)

    this.complete(options)
  }
}
