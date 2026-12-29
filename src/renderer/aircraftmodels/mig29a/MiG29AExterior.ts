import { ProceduralAirframe, type HullStation } from '../core/AirframeKit'
import type { JetVariant } from '../core/jetVariant'

export interface MiG29AExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean; variant?: JetVariant }

/**
 * MiG-29A Fulcrum — 17.32 m long, 11.36 m span, 4.73 m tall.
 * Reference: Mikoyan MiG-29 3-view (Wikimedia Commons). Slim drooped nose
 * with a long pitot, humped spine, flat lifting-body centre, wedge intakes
 * under the LEX feeding widely spaced nacelles, outward-canted fins on booms.
 */
export class MiG29AExterior extends ProceduralAirframe {
  constructor(options: MiG29AExteriorOptions = {}) {
    super('MiG-29A Fulcrum Exterior', {
      skin: 0x8f989d, accent: 0x6f7b82, radome: 0xcfd2cb,
      camo: { kind: 'soft', colors: [0x8f989d, 0x6f7b82, 0xa6aeb1], weights: [0.5, 0.3, 0.2], tileM: 15, seed: 29 },
    }, 'mig29', options.variant)
    const b = this.b, m = this.mats

    const body: HullStation[] = [
      { z: -9.4, w: 0.02, top: 0.02, bot: 0.02, y: -0.18 },
      { z: -8.7, w: 0.26, top: 0.26, bot: 0.26, y: -0.14 },
      { z: -7.6, w: 0.43, top: 0.43, bot: 0.42, y: -0.06 },
      { z: -6.4, w: 0.52, top: 0.52, bot: 0.5 },
      { z: -5.0, w: 0.58, top: 0.58, bot: 0.55, y: 0.05, nb: 2.6 },
      { z: -3.4, w: 0.72, top: 0.58, bot: 0.58, y: 0.1, n: 2.3, nb: 3 },
      { z: -1.5, w: 1.25, top: 0.5, bot: 0.3, y: 0.15, n: 3 },
      { z: 1.5, w: 1.4, top: 0.45, bot: 0.28, y: 0.15, n: 3.5 },
      { z: 4.5, w: 1.1, top: 0.35, bot: 0.24, y: 0.12, n: 3 },
      { z: 6.6, w: 0.42, top: 0.25, bot: 0.2, y: 0.08 },
      { z: 7.35, w: 0.12, top: 0.1, bot: 0.1, y: 0.06 },
    ]
    b.hullParts(body, [
      { name: 'Radome', toZ: -7.35, mat: m.radome },
      { name: 'Fuselage', toZ: 99 },
    ])
    b.hull('Spine', [
      { z: -3.66, y: 0.38, w: 0.27, top: 0.26, bot: 0.2 },
      { z: -3.2, y: 0.39, w: 0.44, top: 0.5, bot: 0.2 },
      { z: -1.5, y: 0.42, w: 0.5, top: 0.46, bot: 0.2 },
      { z: 2.0, y: 0.35, w: 0.42, top: 0.32, bot: 0.15 },
      { z: 5.0, y: 0.25, w: 0.2, top: 0.15, bot: 0.1 },
    ])

    // Speed brake: a panel above and one below the tail, between the engines.
    b.airbrake('AirbrakeUpper', { over: [body], z: [5.2, 6.8], halfW: [0.44, 0.24], face: 'top', openDeg: 56 })
    b.airbrake('AirbrakeLower', { over: [body], z: [5.2, 6.8], halfW: [0.42, 0.24], face: 'bottom', openDeg: 60 })

    b.intake('Nacelle', [
      { z: -2.7, x: 1.0, y: -0.46, w: 0.38, top: 0.42, bot: 0.34, n: 5, rake: 0.7 },
      { z: -1.8, x: 1.0, y: -0.46, w: 0.4, top: 0.44, bot: 0.36, n: 5 },
      { z: 1.0, x: 1.0, y: -0.4, w: 0.5, top: 0.48, bot: 0.46, n: 3 },
      { z: 5.0, x: 1.0, y: -0.38, w: 0.52, top: 0.5, bot: 0.5, n: 2.3 },
      { z: 6.9, x: 1.0, y: -0.38, w: 0.5, top: 0.5, bot: 0.5 },
    ])
    this.nozzleAnchors.push(
      b.nozzle('LeftEngineNozzle', [-1.0, -0.38, 7.65], { rIn: 0.5, rOut: 0.45, len: 0.85, petals: 16 }),
      b.nozzle('RightEngineNozzle', [1.0, -0.38, 7.65], { rIn: 0.5, rOut: 0.45, len: 0.85, petals: 16 }),
    )
    for (const side of [-1, 1] as const) {
      b.hull(side < 0 ? 'LeftTailBoom' : 'RightTailBoom', [
        { z: 2.2, x: side * 1.62, y: -0.05, w: 0.05, top: 0.05, bot: 0.06 },
        { z: 3.6, x: side * 1.62, y: -0.05, w: 0.2, top: 0.2, bot: 0.22 },
        { z: 7.3, x: side * 1.62, y: -0.05, w: 0.17, top: 0.18, bot: 0.18 },
        { z: 7.8, x: side * 1.62, y: -0.05, w: 0.04, top: 0.04, bot: 0.04 },
      ], { radial: 16 })
    }

    b.canopy([
      { z: -6.2, y: 0.5, w: 0.07, top: 0.04, bot: 0.06 },
      { z: -5.7, y: 0.5, w: 0.4, top: 0.36, bot: 0.06 },
      { z: -4.9, y: 0.52, w: 0.46, top: 0.56, bot: 0.06 },
      { z: -4.1, y: 0.54, w: 0.44, top: 0.55, bot: 0.06 },
      { z: -3.5, y: 0.58, w: 0.32, top: 0.38, bot: 0.05 },
      { z: -3.1, y: 0.62, w: 0.1, top: 0.08, bot: 0.04 },
    ], [-5.2, -3.72])
    b.sphere('IRSTBall', 0.12, [0.22, 0.52, -6.35], m.glass)
    b.sphere('IRSTBase', 0.13, [0.22, 0.4, -6.35], m.dark, [1, 1.1, 1.4])

    b.surface('LEX', [
      { s: 0.55, le: -5.3, c: 5.6, t: 0.1 },
      { s: 1.4, le: -2.4, c: 3.8, t: 0.14 },
      { s: 2.0, le: -0.7, c: 3.9, t: 0.18 },
    ], { pos: [0, 0.08, 0] })
    b.surface('Wing', [
      { s: 1.9, le: -0.6, c: 4.1, t: 0.22 },
      { s: 5.68, le: 2.82, c: 1.05, t: 0.06 },
    ], { pos: [0, 0.08, 0], angle: -0.035, controls: [
      { role: 'lef', from: 0, to: 0.15 },
      { role: 'flap', s0: 2.0, s1: 3.9, from: 0.75, to: 1 },
      { role: 'aileron', s0: 4.0, s1: 5.5, from: 0.75, to: 1 },
    ] })
    b.surface('Stabilator', [
      { s: 1.7, le: 5.15, c: 2.4, t: 0.1 },
      { s: 3.89, le: 6.55, c: 0.95, t: 0.04 },
    ], { pos: [0, -0.1, 0], controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })
    b.surface('VerticalTail', [
      { s: 0, le: 3.0, c: 3.85, t: 0.15 },
      { s: 0.35, le: 3.55, c: 3.3, t: 0.13 },
      { s: 2.65, le: 5.95, c: 1.25, t: 0.05 },
    ], { pos: [1.62, 0.12, 0], vertical: true, angle: 0.1, controls: [{ role: 'rudder', s0: 0.4, s1: 2.4, from: 0.72, to: 1 }] })

    b.probe('NosePitot', [0, -0.18, -9.38], 0.85, 0.02)
    b.navLights([5.6, 0.1, 3.4], [0, 0.12, 7.4])


    this.setGear({
      groundY: -1.97,
      nose: { z: -4.7, topY: -0.4, r: 0.25, w: 0.13, twin: true },
      main: { z: 0.55, x: 1.55, topY: -0.55, attachX: 1.25, r: 0.38, w: 0.2 },
    }, options.landingGearDown ?? true)

    this.complete(options)
  }
}
