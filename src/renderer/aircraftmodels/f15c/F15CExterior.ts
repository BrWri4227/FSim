import { ProceduralAirframe } from '../core/AirframeKit'

export interface F15CExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean }

/**
 * F-15C Eagle — 19.43 m long, 13.05 m span, 5.63 m tall.
 * Reference: McDonnell Douglas F-15 Eagle 3-view (Wikimedia Commons).
 * Wide flat body, raked box intakes beside the cockpit, shoulder-mounted 45°
 * wing with cropped tips, twin upright fins and stabilators carried on booms.
 */
export class F15CExterior extends ProceduralAirframe {
  constructor(options: F15CExteriorOptions = {}) {
    super('F-15C Eagle Exterior', {
      skin: 0x8a9097, accent: 0x737a82, radome: 0x949aa0,
      camo: { kind: 'soft', colors: [0x8a9097, 0x656c74], weights: [0.6, 0.4], tileM: 18, seed: 15 },
    })
    const b = this.b, m = this.mats

    b.hullParts([
      { z: -10.6, w: 0.02, top: 0.02, bot: 0.02, y: -0.1 },
      { z: -10.0, w: 0.3, top: 0.3, bot: 0.3, y: -0.08 },
      { z: -9.0, w: 0.52, top: 0.52, bot: 0.5, y: -0.05 },
      { z: -8.0, w: 0.6, top: 0.6, bot: 0.56 },
      { z: -6.8, w: 0.66, top: 0.64, bot: 0.6 },
      { z: -5.4, w: 0.76, top: 0.66, bot: 0.6 },
      { z: -4.0, w: 0.95, top: 0.62, bot: 0.56, n: 2.5 },
      { z: -2.6, w: 1.15, top: 0.55, bot: 0.5, n: 3 },
    ], [
      { name: 'Radome', toZ: -8.5, mat: m.radome },
      { name: 'ForwardFuselage', toZ: 99 },
    ])
    b.hull('CentreBody', [
      { z: -4.8, w: 0.9, top: 0.45, bot: 0.45, n: 3.5 },
      { z: -3.0, w: 1.55, top: 0.5, bot: 0.48, n: 4 },
      { z: 1.0, w: 1.72, top: 0.52, bot: 0.5, n: 4.5 },
      { z: 4.0, w: 1.55, top: 0.5, bot: 0.48, n: 3.5 },
      { z: 6.5, w: 1.25, top: 0.42, bot: 0.45, n: 3 },
      { z: 7.6, w: 1.1, top: 0.36, bot: 0.4, n: 3 },
    ])
    b.hull('Spine', [
      { z: -4.6, y: 0.2, w: 0.48, top: 0.6, bot: 0.2 },
      { z: -1.0, y: 0.25, w: 0.55, top: 0.52, bot: 0.2 },
      { z: 3.0, y: 0.25, w: 0.45, top: 0.42, bot: 0.2 },
      { z: 6.0, y: 0.2, w: 0.2, top: 0.2, bot: 0.1 },
    ])
    b.box('SpeedBrake', [0.9, 0.03, 2.2], [0, 0.78, -1.6], m.accent, [-0.04, 0, 0])

    // Raked rectangular intakes with the upper ramp lip forward.
    b.intake('Side', [
      { z: -5.3, x: 1.27, y: -0.05, w: 0.48, top: 0.55, bot: 0.48, n: 6, rake: -0.55 },
      { z: -4.3, x: 1.3, y: -0.05, w: 0.5, top: 0.56, bot: 0.5, n: 6 },
      { z: -1.5, x: 1.26, y: -0.05, w: 0.5, top: 0.5, bot: 0.48, n: 5 },
      { z: 1.0, x: 1.1, y: -0.05, w: 0.45, top: 0.4, bot: 0.42, n: 4 },
    ])

    for (const side of [-1, 1] as const) {
      const x = side * 0.66
      b.hull(side < 0 ? 'LeftEngineNacelle' : 'RightEngineNacelle', [
        { z: 4.5, x, w: 0.56, top: 0.5, bot: 0.5 },
        { z: 7.2, x, w: 0.56, top: 0.52, bot: 0.52 },
        { z: 8.05, x, w: 0.53, top: 0.53, bot: 0.53 },
      ], { radial: 24 })
      b.hull(side < 0 ? 'LeftTailBoom' : 'RightTailBoom', [
        { z: 2.8, x: side * 1.55, y: -0.12, w: 0.08, top: 0.08, bot: 0.1 },
        { z: 4.2, x: side * 1.55, y: -0.12, w: 0.24, top: 0.26, bot: 0.22 },
        { z: 8.6, x: side * 1.55, y: -0.12, w: 0.2, top: 0.22, bot: 0.2 },
        { z: 9.2, x: side * 1.55, y: -0.12, w: 0.04, top: 0.04, bot: 0.04 },
      ], { radial: 16 })
    }
    this.nozzleAnchors.push(
      b.nozzle('LeftEngineNozzle', [-0.66, 0, 8.85], { rIn: 0.53, rOut: 0.47, len: 0.85 }),
      b.nozzle('RightEngineNozzle', [0.66, 0, 8.85], { rIn: 0.53, rOut: 0.47, len: 0.85 }),
    )

    b.canopy([
      { z: -7.9, y: 0.5, w: 0.08, top: 0.04, bot: 0.06 },
      { z: -7.3, y: 0.5, w: 0.44, top: 0.38, bot: 0.06 },
      { z: -6.4, y: 0.52, w: 0.55, top: 0.7, bot: 0.06 },
      { z: -5.4, y: 0.54, w: 0.56, top: 0.76, bot: 0.06 },
      { z: -4.5, y: 0.56, w: 0.5, top: 0.6, bot: 0.06 },
      { z: -3.8, y: 0.6, w: 0.3, top: 0.32, bot: 0.06 },
      { z: -3.4, y: 0.64, w: 0.08, top: 0.06, bot: 0.04 },
    ], [-7.1])

    b.surface('Wing', [
      { s: 1.55, le: -2.4, c: 6.7, t: 0.34 },
      { s: 6.0, le: 2.0, c: 2.1, t: 0.08 },
      { s: 6.52, le: 2.95, c: 1.1, t: 0.05 },
    ], { pos: [0, 0.32, 0], angle: -0.02, controls: [
      { role: 'flap', s0: 1.8, s1: 3.9, from: 0.8, to: 1 },
      { role: 'aileron', s0: 4.0, s1: 5.9, from: 0.75, to: 1 },
    ] })
    b.surface('Stabilator', [
      { s: 1.62, le: 6.55, c: 2.65, t: 0.12 },
      { s: 2.3, le: 6.75, c: 2.45, t: 0.1 },
      { s: 4.3, le: 8.25, c: 0.95, t: 0.04 },
    ], { pos: [0, -0.12, 0], controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })
    b.surface('VerticalTail', [
      { s: 0, le: 4.6, c: 3.6, t: 0.16 },
      { s: 0.5, le: 5.0, c: 3.2, t: 0.13 },
      { s: 3.05, le: 7.05, c: 1.35, t: 0.05 },
    ], { pos: [1.32, 0.42, 0], vertical: true, angle: 0.02, controls: [{ role: 'rudder', s0: 0.5, s1: 2.3, from: 0.72, to: 1 }] })

    for (const side of [-1, 1] as const) {
      b.probe(side < 0 ? 'LeftPitot' : 'RightPitot', [side * 0.5, 0.1, -8.2], 0.45, 0.018)
    }
    b.box('DorsalAntenna', [0.04, 0.24, 0.35], [0, 1.0, -2.6], m.accent, [-0.3, 0, 0])
    b.navLights([6.35, 0.32, 3.55], [1.36, 3.55, 8.45])


    this.setGear({
      groundY: -2.08,
      nose: { z: -5.7, topY: -0.58, r: 0.29, w: 0.17 },
      main: { z: 0.95, x: 1.38, topY: -0.5, attachX: 1.15, r: 0.44, w: 0.25 },
    }, options.landingGearDown ?? true)

    this.complete(options)
  }
}
