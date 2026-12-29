import { ProceduralAirframe, type AirframeLivery, type HullStation } from '../core/AirframeKit'
import type { JetVariant } from '../core/jetVariant'

export interface FlankerExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean; variant?: JetVariant }

/**
 * Su-27 / Su-35S Flanker. Lifting-body centre section, drooped nose, ogival
 * LEX, 42° wing with tip launch rails, engines in widely spaced nacelles with
 * a tunnel between them, upright fins and stabilators on outboard booms, and a
 * long tail sting. The Su-35S adds a bigger radome, thrust-vectoring nozzles,
 * a shorter sting, squared fin tips and no spine airbrake
 * (it splays its rudders instead).
 * References: Sukhoi Su-27 3-view line drawing (Commons), Su-35S photographs
 * (Commons, "Sukhoi Su-35S Medvedev-1").
 */
abstract class FlankerExterior extends ProceduralAirframe {
  protected buildFlanker(su35: boolean, options: FlankerExteriorOptions): void {
    const b = this.b, m = this.mats
    const nose = su35 ? 1.05 : 1

    b.hullParts([
      { z: -11.3, w: 0.02, top: 0.02, bot: 0.02, y: -0.32 },
      { z: -10.5, w: 0.33 * nose, top: 0.33 * nose, bot: 0.33 * nose, y: -0.26 },
      { z: -9.3, w: 0.57 * nose, top: 0.57 * nose, bot: 0.55 * nose, y: -0.15 },
      { z: -8.0, w: 0.67, top: 0.66, bot: 0.6, y: -0.05 },
      { z: -6.4, w: 0.72, top: 0.7, bot: 0.6, y: 0.05 },
      { z: -4.6, w: 0.85, top: 0.66, bot: 0.55, y: 0.1, n: 2.3 },
      { z: -2.5, w: 1.45, top: 0.56, bot: 0.4, y: 0.15, n: 3 },
      { z: 1.0, w: 1.75, top: 0.5, bot: 0.36, y: 0.15, n: 3.5 },
      { z: 5.0, w: 1.55, top: 0.42, bot: 0.3, y: 0.1, n: 3.2 },
      { z: 8.0, w: 0.65, top: 0.35, bot: 0.28, y: 0.05 },
      { z: 9.0, w: 0.42, top: 0.3, bot: 0.25, y: 0.05 },
    ], [
      { name: 'Radome', toZ: -8.9, mat: m.radome },
      { name: 'Fuselage', toZ: 99 },
    ])
    // The Su-27's tail is a little coarser, to afford its airbrake within the triangle limit.
    b.hull('TailSting', su35 ? [
      { z: 8.3, y: 0.05, w: 0.5, top: 0.32, bot: 0.27 },
      { z: 9.0, y: 0.05, w: 0.44, top: 0.31, bot: 0.26 },
      { z: 9.9, y: 0.05, w: 0.34, top: 0.26, bot: 0.24 },
      { z: 10.25, y: 0.05, w: 0.08, top: 0.08, bot: 0.08 },
    ] : [
      { z: 8.3, y: 0.05, w: 0.5, top: 0.32, bot: 0.27 },
      { z: 9.0, y: 0.05, w: 0.43, top: 0.31, bot: 0.26 },
      { z: 10.3, y: 0.05, w: 0.24, top: 0.2, bot: 0.18 },
      { z: 10.65, y: 0.05, w: 0.05, top: 0.05, bot: 0.05 },
    ], { mat: m.accent, radial: su35 ? 20 : 16 })
    const spine: HullStation[] = [
      // Rises from just behind each cockpit opening.
      { z: su35 ? -4.6 : -4.76, y: 0.35, w: 0.3, top: 0.28, bot: 0.2 },
      { z: -4.2, y: 0.35, w: 0.53, top: 0.52, bot: 0.2 },
      { z: -1.0, y: 0.4, w: 0.6, top: 0.46, bot: 0.2 },
      { z: 3.5, y: 0.35, w: 0.48, top: 0.36, bot: 0.15 },
      { z: 7.0, y: 0.25, w: 0.3, top: 0.2, bot: 0.12 },
    ]
    b.hull('Spine', spine)
    if (!su35) b.airbrake('SpineAirbrake', { over: [spine], z: [-3.3, -0.9], halfW: [0.46, 0.48], face: 'top', openDeg: 54 })

    // Wedge intakes (lower lip forward) running back into the engine nacelles.
    b.intake('Nacelle', [
      { z: -3.7, x: 1.16, y: -0.45, w: 0.5, top: 0.55, bot: 0.42, n: 5, rake: 0.75 },
      { z: -2.6, x: 1.16, y: -0.45, w: 0.52, top: 0.56, bot: 0.45, n: 5 },
      { z: 1.0, x: 1.16, y: -0.42, w: 0.6, top: 0.55, bot: 0.55, n: 3 },
      { z: 6.0, x: 1.16, y: -0.42, w: 0.62, top: 0.6, bot: 0.58, n: 2.3 },
      { z: 8.5, x: 1.16, y: -0.42, w: 0.6, top: 0.6, bot: 0.6 },
    ])
    const exitZ = su35 ? 9.75 : 9.45
    const noz = su35 ? { rIn: 0.62, rOut: 0.54, len: 1.25, petals: 16 } : { rIn: 0.6, rOut: 0.52, len: 0.9, petals: 16 }
    this.nozzleHingeM = noz.len * 0.8
    this.nozzleAnchors.push(
      b.nozzle('LeftEngineNozzle', [-1.16, -0.42, exitZ], noz),
      b.nozzle('RightEngineNozzle', [1.16, -0.42, exitZ], noz),
    )
    if (su35) for (const [side, at] of [['Left', this.nozzleAnchors[0]!], ['Right', this.nozzleAnchors[1]!]] as const) b.nozzleCollar(`${side}VectorCollar`, at, this.nozzleHingeM, 0.59)

    for (const side of [-1, 1] as const) {
      b.hull(side < 0 ? 'LeftTailBoom' : 'RightTailBoom', [
        { z: 3.0, x: side * 1.98, y: -0.12, w: 0.06, top: 0.06, bot: 0.08 },
        { z: 4.6, x: side * 1.98, y: -0.12, w: 0.24, top: 0.24, bot: 0.26 },
        { z: 9.0, x: side * 1.98, y: -0.12, w: 0.2, top: 0.22, bot: 0.22 },
        { z: 9.8, x: side * 1.98, y: -0.12, w: 0.05, top: 0.05, bot: 0.05 },
      ], { radial: su35 ? 16 : 14 })
    }

    b.canopy([
      { z: -7.9, y: 0.6, w: 0.08, top: 0.04, bot: 0.06 },
      { z: -7.3, y: 0.6, w: 0.44, top: 0.4, bot: 0.06 },
      { z: -6.4, y: 0.62, w: 0.54, top: 0.66, bot: 0.06 },
      { z: -5.4, y: 0.64, w: 0.55, top: 0.72, bot: 0.06 },
      { z: -4.5, y: 0.66, w: 0.48, top: 0.56, bot: 0.06 },
      { z: -3.8, y: 0.7, w: 0.28, top: 0.3, bot: 0.05 },
      { z: -3.4, y: 0.74, w: 0.08, top: 0.06, bot: 0.04 },
    ], [-7.1])
    b.sphere('IRSTBall', su35 ? 0.125 : 0.105, [0.22, 0.7, su35 ? -8.25 : -8.0], m.dark)
    b.sphere('IRSTBase', su35 ? 0.15 : 0.13, [0.22, 0.645, su35 ? -8.25 : -8.0], m.dark, [1, 0.5, 1])

    b.surface('LEX', [
      { s: 0.65, le: -6.8, c: 7.2, t: 0.1 },
      { s: 1.6, le: -3.2, c: 4.8, t: 0.14 },
      { s: 2.4, le: -1.2, c: 4.9, t: 0.2 },
    ], { pos: [0, 0.12, 0] })
    b.surface('Wing', [
      { s: 2.2, le: -1.45, c: 5.7, t: 0.3 },
      { s: 7.13, le: 3.02, c: 1.4, t: 0.07 },
    ], { pos: [0, 0.12, 0], angle: -0.035, controls: [
      { role: 'lef', from: 0, to: 0.15 },
      { role: 'flaperon', s0: 2.3, s1: 6.4, from: 0.78, to: 1 },
    ] })
    b.rail('WingtipRail', [7.18, -0.12, 3.4], 2.9)

    b.surface('Stabilator', [
      { s: 2.12, le: 6.55, c: 3.15, t: 0.12 },
      { s: 4.95, le: 8.45, c: 1.25, t: 0.05 },
    ], { pos: [0, -0.15, 0], controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })
    b.surface('VerticalTail', su35 ? [
      { s: 0, le: 4.4, c: 4.2, t: 0.17 },
      { s: 3.4, le: 7.15, c: 1.55, t: 0.06 },
    ] : [
      { s: 0, le: 4.4, c: 4.2, t: 0.17 },
      { s: 3.25, le: 7.05, c: 1.55, t: 0.06 },
      { s: 3.42, le: 7.35, c: 1.3, t: 0.05 },
    ], { pos: [1.98, 0.06, 0], vertical: true, controls: [{ role: 'rudder', s0: 0.6, s1: 3.0, from: 0.72, to: 1, brakeDeg: su35 ? 20 : 0 }] })
    if (!su35) {
      for (const side of [-1, 1] as const) {
        b.hull(side < 0 ? 'LeftFinCap' : 'RightFinCap', [
          { z: 7.1, x: side * 1.98, y: 3.47, w: 0.03, top: 0.03, bot: 0.03 },
          { z: 7.5, x: side * 1.98, y: 3.47, w: 0.06, top: 0.06, bot: 0.06 },
          { z: 8.9, x: side * 1.98, y: 3.47, w: 0.05, top: 0.05, bot: 0.05 },
        ], { mat: m.accent, radial: 10 })
      }
    }
    b.surface('VentralFin', [
      { s: 0, le: 5.4, c: 1.7, t: 0.06 },
      { s: -0.75, le: 6.0, c: 0.9, t: 0.04 },
    ], { pos: [1.85, -0.3, 0], vertical: true, angle: -0.18, mat: m.accent })

    b.probe('NosePitot', [0, -0.32, -11.28], su35 ? 0.4 : 0.65)
    b.navLights([7.2, -0.05, 4.6], [0, 0.05, su35 ? 10.3 : 10.7])


    this.setGear({
      groundY: -2.45,
      nose: { z: -6.1, topY: -0.55, r: 0.34, w: 0.2 },
      main: { z: 1.4, x: 2.2, topY: -0.6, attachX: 1.4, r: 0.53, w: 0.3 },
    }, options.landingGearDown ?? true)

    this.complete(options)
  }
}

const SU27_LIVERY: AirframeLivery = {
  skin: 0xa9bccb, accent: 0x7d98ae, radome: 0xe2e4de,
  camo: { kind: 'soft', colors: [0xa9bccb, 0x7d98ae, 0x5e7790], weights: [0.45, 0.35, 0.2], tileM: 20, seed: 27 },
}

const SU35_LIVERY: AirframeLivery = {
  skin: 0x9fb1bd, accent: 0x5f7383, radome: 0x8b969d,
  camo: { kind: 'splinter', colors: [0x9fb1bd, 0x5f7383, 0x41525f], weights: [0.5, 0.33, 0.17], tileM: 11, seed: 35 },
}

/** Su-27 Flanker-B — 21.94 m long, 14.7 m span, 5.93 m tall. */
export class Su27Exterior extends FlankerExterior {
  constructor(options: FlankerExteriorOptions = {}) {
    super('Su-27 Flanker Exterior', SU27_LIVERY, 'su27', options.variant)
    this.buildFlanker(false, options)
  }
}

/** Su-35S Flanker-E — 21.9 m long, 15.3 m span, 5.9 m tall. */
export class Su35SExterior extends FlankerExterior {
  constructor(options: FlankerExteriorOptions = {}) {
    super('Su-35S Flanker-E Exterior', SU35_LIVERY, 'su35', options.variant)
    this.buildFlanker(true, options)
  }
}
