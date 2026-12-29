import * as THREE from 'three'
import { HOOK } from '../../physics/CarrierOps'
import { BAR_STOWED_RAD, type DeckPart } from '../../scene/DeckGearRig'
import { ProceduralAirframe, type HullStation } from '../core/AirframeKit'
import type { JetVariant } from '../core/jetVariant'

/** The hook's black and white bands. */
const hookPaint = (white: boolean): THREE.Material =>
  new THREE.MeshStandardMaterial({ color: white ? 0xd8d8d4 : 0x1c1d1f, roughness: 0.6 })

export interface HornetExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean; variant?: JetVariant }

/**
 * F/A-18 Hornet family. The legacy Hornet (C) and Super Hornet (E) share the
 * layout — long LEX, intakes tucked under it, 20°-canted twin fins mid-body,
 * close-set engines — but the E is ~7 % longer with a bigger wing, a squarer
 * LEX and caret intakes. The C has a speed brake between its fins; the E brakes
 * by splaying its rudders, raising its ailerons and lowering its flaps.
 * References: McDonnell Douglas F/A-18 Hornet 3-view line drawing (Commons),
 * FA-18F Super Hornet photographs (Danish Air Show 2014, Commons).
 */
abstract class HornetExterior extends ProceduralAirframe {
  protected buildHornet(super_: boolean, options: HornetExteriorOptions): void {
    const b = this.b, m = this.mats
    const k = super_ ? 1.07 : 1 // longitudinal stretch

    const body: HullStation[] = [
      { z: -9.0 * k, w: 0.02, top: 0.02, bot: 0.02, y: -0.15 },
      { z: -8.3 * k, w: 0.3, top: 0.3, bot: 0.3, y: -0.12 },
      { z: -7.3 * k, w: 0.47, top: 0.48, bot: 0.46, y: -0.08 },
      { z: -6.2 * k, w: 0.55, top: 0.55, bot: 0.52, y: -0.03 },
      { z: -5.0 * k, w: 0.6, top: 0.6, bot: 0.55 },
      { z: -3.6 * k, w: 0.66, top: 0.64, bot: 0.6 },
      { z: -2.0 * k, w: 0.8, top: 0.62, bot: 0.62, n: 2.4 },
      { z: 0.5, w: 1.05, top: 0.58, bot: 0.6, n: 3 },
      { z: 3.0, w: 1.1, top: 0.52, bot: 0.56, n: 3 },
      { z: 5.5, w: 1.05, top: 0.48, bot: 0.5, n: 3 },
      { z: 7.2 * k, w: 0.9, top: 0.42, bot: 0.44, n: 2.6 },
    ]
    b.hullParts(body, [
      { name: 'Radome', toZ: -7.0 * k, mat: m.radome },
      { name: 'Fuselage', toZ: 99 },
    ])

    // LEX: long ogival strakes from the windscreen to the wing root.
    b.surface('LEX', super_ ? [
      { s: 0.5, le: -6.9, c: 7.5, t: 0.1 },
      { s: 1.25, le: -3.6, c: 4.6, t: 0.12 },
      { s: 2.05, le: -1.25, c: 3.6, t: 0.16 },
    ] : [
      { s: 0.5, le: -6.3, c: 6.9, t: 0.1 },
      { s: 1.2, le: -3.2, c: 4.2, t: 0.12 },
      { s: 1.95, le: -1.0, c: 3.4, t: 0.16 },
    ], { pos: [0, 0.08, 0] })

    // Intakes under the LEX: D-shaped on the C, caret/trapezoid on the E.
    const mouth = super_ ? -2.55 : -2.3
    b.intake('Hornet', [
      { z: mouth, x: 0.98, y: -0.34, w: 0.34, top: 0.38, bot: 0.34, n: super_ ? 6 : 2.8, nb: super_ ? 6 : 2.2, rake: super_ ? -0.45 : 0.2, shear: super_ ? 0.22 : 0 },
      { z: mouth + 0.8, x: 0.98, y: -0.34, w: 0.36, top: 0.4, bot: 0.36, n: 3 },
      { z: 2.0, x: 0.8, y: -0.25, w: 0.4, top: 0.35, bot: 0.35, n: 2.6 },
      { z: 4.0, x: 0.6, y: -0.15, w: 0.4, top: 0.3, bot: 0.3 },
    ])

    for (const side of [-1, 1] as const) {
      const x = side * 0.52
      b.hull(side < 0 ? 'LeftEngineNacelle' : 'RightEngineNacelle', [
        { z: 4.0, x, w: 0.5, top: 0.48, bot: 0.5 },
        { z: 7.0 * k, x, w: 0.5, top: 0.48, bot: 0.48 },
        { z: 7.5 * k, x, w: 0.47, top: 0.46, bot: 0.46 },
      ], { radial: 22 })
    }
    const exitZ = 8.05 * k
    this.nozzleAnchors.push(
      b.nozzle('LeftEngineNozzle', [-0.52, 0, exitZ], { rIn: 0.47, rOut: 0.42, len: 0.65, petals: 14 }),
      b.nozzle('RightEngineNozzle', [0.52, 0, exitZ], { rIn: 0.47, rOut: 0.42, len: 0.65, petals: 14 }),
    )

    b.canopy([
      { z: -6.4 * k, y: 0.42, w: 0.07, top: 0.04, bot: 0.06 },
      { z: -5.8 * k, y: 0.42, w: 0.42, top: 0.38, bot: 0.06 },
      { z: -5.0 * k, y: 0.43, w: 0.5, top: 0.62, bot: 0.06 },
      { z: -4.1 * k, y: 0.45, w: 0.5, top: 0.66, bot: 0.06 },
      { z: -3.3 * k, y: 0.48, w: 0.44, top: 0.5, bot: 0.06 },
      { z: -2.7 * k, y: 0.52, w: 0.22, top: 0.22, bot: 0.05 },
      { z: -2.4 * k, y: 0.55, w: 0.06, top: 0.05, bot: 0.04 },
    ], [-5.6 * k])
    const spine: HullStation[] = [
      { z: -3.35 * k, y: 0.35, w: 0.2, top: 0.2, bot: 0.1 },
      { z: -2.8 * k, y: 0.35, w: 0.36, top: 0.5, bot: 0.2 },
      { z: 0.5, y: 0.35, w: 0.42, top: 0.4, bot: 0.2 },
      { z: 4.5, y: 0.3, w: 0.3, top: 0.28, bot: 0.15 },
      { z: 6.4, y: 0.25, w: 0.1, top: 0.08, bot: 0.06 },
    ]
    b.hull('Spine', spine)
    if (!super_) b.airbrake('SpeedBrake', { over: [spine, body], z: [3.1, 4.8], halfW: [0.44, 0.4], face: 'top', openDeg: 60 })

    const tip = super_ ? 6.7 : 5.72
    b.surface('Wing', super_ ? [
      { s: 1.05, le: -1.15, c: 5.2, t: 0.27 },
      { s: 3.0, le: 0.0, c: 3.85, t: 0.18 },
      { s: 3.05, le: -0.12, c: 3.95, t: 0.18 }, // leading-edge dogtooth
      { s: tip, le: 1.95, c: 1.75, t: 0.07 },
    ] : [
      { s: 1.05, le: -0.9, c: 4.6, t: 0.24 },
      { s: tip, le: 1.45, c: 1.7, t: 0.07 },
    ], { pos: [0, -0.05, 0], controls: super_ ? [
      { role: 'lef', s0: 1.05, s1: 3.0, from: 0, to: 0.15 },
      { role: 'lef', s0: 3.05, s1: tip, from: 0, to: 0.15 },
      { role: 'flap', s0: 1.1, s1: 3.0, from: 0.78, to: 1, brakeDeg: 15 },
      { role: 'aileron', s0: 3.1, s1: tip - 0.3, from: 0.75, to: 1, brakeDeg: -18 },
    ] : [
      { role: 'lef', from: 0, to: 0.15 },
      { role: 'flap', s0: 1.1, s1: 3.0, from: 0.78, to: 1 },
      { role: 'aileron', s0: 3.1, s1: tip - 0.3, from: 0.75, to: 1 },
    ] })
    b.rail('WingtipRail', [tip + 0.06, -0.05, super_ ? 2.75 : 2.25], 2.6)

    b.surface('Stabilator', super_ ? [
      { s: 0.95, le: 5.9, c: 2.95, t: 0.12 },
      { s: 3.55, le: 7.95, c: 1.35, t: 0.05 },
    ] : [
      { s: 0.95, le: 5.5, c: 2.65, t: 0.11 },
      { s: 3.3, le: 7.3, c: 1.3, t: 0.05 },
    ], { pos: [0, -0.1, 0], angle: -0.035, controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })

    const finH = super_ ? 2.95 : 2.8
    b.surface('VerticalTail', [
      { s: 0, le: 2.5 * k, c: 3.75, t: 0.16 },
      { s: finH, le: 4.95 * k, c: 1.4, t: 0.05 },
    ], { pos: [0.85, 0.45, 0], vertical: true, angle: 0.35, controls: [{ role: 'rudder', s0: 0.3, s1: 1.8, from: 0.7, to: 1, brakeDeg: super_ ? 20 : 0 }] })

    // Tailhook, hinged at its front end (see DeckGearRig).
    const hook = new THREE.Group()
    hook.name = 'TailhookPivot'
    hook.position.set(0, -HOOK.downM, HOOK.aftM * k)
    hook.userData.deckPart = 'hook' satisfies DeckPart
    this.add(hook)
    b.box('Tailhook', [0.09, 0.09, HOOK.lengthM], [0, 0, HOOK.lengthM / 2], hookPaint(true), [0, 0, 0], hook)
    b.box('TailhookBand', [0.095, 0.095, 0.3], [0, 0, HOOK.lengthM * 0.55], hookPaint(false), [0, 0, 0], hook)
    b.box('TailhookPoint', [0.16, 0.14, 0.2], [0, 0.03, HOOK.lengthM], m.gear, [0, 0, 0], hook)
    b.box('DorsalAntenna', [0.04, 0.22, 0.32], [0, 0.76, 1.2], m.accent, [-0.3, 0, 0])
    b.navLights([tip - 0.05, -0.02, super_ ? 3.6 : 3.0], [0, 0.44, 7.15 * k])


    this.setGear({
      groundY: super_ ? -1.6 : -1.53,
      nose: { z: -5.6 * k, topY: -0.5, r: 0.23, w: 0.12, twin: true },
      main: { z: 0.95, x: super_ ? 1.6 : 1.55, topY: -0.45, attachX: 1.0, r: 0.39, w: 0.2, fold: 'aft' },
    }, options.landingGearDown ?? true)
    // Launch bar, folded up the front of the nose leg until it is lowered to the shuttle.
    const noseLeg = this.getObjectByName('NoseGearLeg')
    if (noseLeg) {
      const bar = new THREE.Group()
      bar.name = 'LaunchBarPivot'
      bar.position.set(0, (super_ ? -1.6 : -1.53) + 0.26 + 0.5, -0.09)
      bar.rotation.x = BAR_STOWED_RAD
      bar.userData.deckPart = 'bar' satisfies DeckPart
      noseLeg.add(bar)
      for (const x of [-0.05, 0.05]) b.box('LaunchBar', [0.035, 0.05, 0.8], [x, 0, -0.4], m.gear, [0, 0, 0], bar)
      b.box('LaunchBarHead', [0.2, 0.07, 0.1], [0, 0, -0.82], m.gear, [0, 0, 0], bar)
    }

    this.complete(options)
  }
}

/** F/A-18C Hornet — 17.1 m long, 12.3 m span over rails, 4.66 m tall. */
export class FA18CExterior extends HornetExterior {
  constructor(options: HornetExteriorOptions = {}) {
    super('F/A-18C Hornet Exterior', {
      skin: 0x8c939a, accent: 0x737b82, radome: 0x80878d,
      camo: { kind: 'soft', colors: [0x8c939a, 0x6f777f], weights: [0.65, 0.35], tileM: 16, seed: 18 },
    }, 'fa18c', options.variant)
    this.buildHornet(false, options)
  }
}

/** F/A-18E Super Hornet — 18.31 m long, 13.62 m span, 4.88 m tall. */
export class FA18EExterior extends HornetExterior {
  constructor(options: HornetExteriorOptions = {}) {
    super('F/A-18E Super Hornet Exterior', {
      skin: 0x8a9298, accent: 0x6d757c, radome: 0x7e868c,
      camo: { kind: 'soft', colors: [0x8a9298, 0x6c747b], weights: [0.7, 0.3], tileM: 16, seed: 19 },
    }, 'fa18e', options.variant)
    this.buildHornet(true, options)
  }
}
