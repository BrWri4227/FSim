import * as THREE from 'three'
import { ProceduralAirframe } from '../core/AirframeKit'
import { skyReflection } from '../core/SkyReflection'
import { applyBakedParts, bakedAssets } from './F16Assets'
import { addSimplePilot, createDetailMaterials } from './F16Details'
import { orientOutward, paintAtlas, projectAtlasUVs } from './F16Paint'
import type { F16Variant } from './f16Variant'

export interface F16CExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean; variant?: F16Variant }

/**
 * F-16C Block 50 — 15.06 m long, 9.45 m span over empty tip rails, 4.88 m tall.
 * Reference: USAF 3-view line drawing (Wikimedia Commons). Blended wing-body,
 * ogive strakes, chin intake, frameless bubble canopy, single fin, ventral fins.
 */
export class F16CExterior extends ProceduralAirframe {
  constructor(options: F16CExteriorOptions = {}) {
    const upgraded = (options.variant ?? 'current') !== 'current'
    super('F-16C Fighting Falcon Exterior', {
      skin: 0x82898e, accent: 0x6c7479, radome: 0x767d82,
      camo: upgraded ? undefined : { kind: 'soft', colors: [0x82898e, 0x6e767b, 0x555c61], weights: [0.55, 0.3, 0.15], tileM: 16, seed: 16 },
    })
    const b = this.b, m = this.mats

    b.hullParts([
      { z: -8.1, w: 0.02, top: 0.02, bot: 0.02, y: -0.05 },
      { z: -7.6, w: 0.2, top: 0.2, bot: 0.2, y: -0.04 },
      { z: -6.8, w: 0.36, top: 0.36, bot: 0.36, y: -0.02 },
      { z: -6.0, w: 0.46, top: 0.45, bot: 0.44 },
      { z: -5.0, w: 0.53, top: 0.5, bot: 0.48, y: 0.02 },
      { z: -4.0, w: 0.57, top: 0.53, bot: 0.5, y: 0.02 },
      { z: -2.8, w: 0.64, top: 0.6, bot: 0.5 },
      { z: -1.4, w: 0.72, top: 0.66, bot: 0.52, n: 2.3 },
      { z: 0.2, w: 0.8, top: 0.62, bot: 0.54, n: 2.6 },
      { z: 2.0, w: 0.8, top: 0.56, bot: 0.55, n: 2.6 },
      { z: 3.8, w: 0.71, top: 0.5, bot: 0.54, n: 2.3 },
      { z: 5.1, w: 0.6, top: 0.5, bot: 0.5 },
      { z: 5.95, w: 0.53, top: 0.52, bot: 0.52 },
    ], [
      { name: 'Radome', toZ: -6.3, mat: upgraded ? m.skin : m.radome },
      { name: 'Fuselage', toZ: 99 },
    ], { capEnd: true })

    // Chin intake: scooped mouth with the upper lip forward, ducting back into the belly.
    b.intake('Chin', [
      { z: -3.35, y: -0.8, w: 0.5, top: 0.3, bot: 0.36, n: 2.8, nb: 2.2, rake: -0.4 },
      { z: -2.6, y: -0.78, w: 0.52, top: 0.32, bot: 0.38, n: 2.8, nb: 2.2 },
      { z: -0.8, y: -0.72, w: 0.5, top: 0.32, bot: 0.35, n: 2.6 },
      { z: 1.0, y: -0.6, w: 0.42, top: 0.3, bot: 0.24 },
      { z: 2.4, y: -0.5, w: 0.28, top: 0.2, bot: 0.08 },
    ], { mirror: false })

    b.canopy([
      { z: -5.6, y: 0.44, w: 0.06, top: 0.03, bot: 0.05 },
      { z: -5.1, y: 0.42, w: 0.36, top: 0.34, bot: 0.06 },
      { z: -4.3, y: 0.42, w: 0.45, top: 0.66, bot: 0.06 },
      { z: -3.5, y: 0.44, w: 0.46, top: 0.76, bot: 0.06 },
      { z: -2.7, y: 0.46, w: 0.42, top: 0.62, bot: 0.06 },
      { z: -2.1, y: 0.5, w: 0.26, top: 0.36, bot: 0.06 },
      { z: -1.75, y: 0.54, w: 0.06, top: 0.06, bot: 0.04 },
    ], [-2.55])

    // Ogive strakes blending into a 40° leading-edge wing.
    b.surface('Strake', [
      { s: 0.45, le: -4.9, c: 5.1, t: 0.08 },
      { s: 0.85, le: -2.6, c: 3.6, t: 0.1 },
      { s: 1.3, le: -0.42, c: 3.7, t: 0.14 },
    ], { pos: [0, -0.04, 0] })
    b.surface('Wing', [
      { s: 0.6, le: -0.98, c: 4.4, t: 0.21 },
      { s: 4.6, le: 2.38, c: 1.0, t: 0.06 },
    ], { pos: [0, -0.08, 0], controls: [
      { role: 'lef', from: 0, to: 0.16 },
      { role: 'flaperon', s0: 0.7, s1: 2.9, from: 0.75, to: 1 },
    ] })
    if (upgraded) this.launchRails()
    else b.rail('WingtipRail', [4.68, -0.08, 2.45], 2.7)

    b.surface('Tailplane', [
      { s: 0.62, le: 4.5, c: 2.45, t: 0.11 },
      { s: 2.8, le: 5.85, c: 0.95, t: 0.04 },
    ], { pos: [0, -0.1, 0], angle: -0.17, controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })

    b.surface('VerticalTail', [
      { s: 0, le: 2.7, c: 3.75, t: 0.16 },
      { s: 0.55, le: 3.45, c: 2.95, t: 0.13 },
      { s: 2.75, le: 5.45, c: 1.18, t: 0.05 },
    ], { pos: [0, 0.42, 0], vertical: true, mirror: false, controls: [{ role: 'rudder', s0: 0.55, s1: 2.4, from: 0.7, to: 1 }] })
    b.hull('ChuteFairing', [
      { z: 5.5, y: 0.62, w: 0.06, top: 0.06, bot: 0.06 },
      { z: 6.0, y: 0.62, w: 0.2, top: 0.18, bot: 0.16 },
      { z: 6.95, y: 0.62, w: 0.2, top: 0.17, bot: 0.15 },
    ], { mat: m.accent, radial: 16 })
    b.surface('VentralFin', [
      { s: 0, le: 3.9, c: 1.05, t: 0.04 },
      { s: -0.55, le: 4.35, c: 0.6, t: 0.03 },
    ], { pos: [0.42, -0.44, 0], vertical: true, angle: -0.3, mat: m.accent })

    this.nozzleAnchors.push(b.nozzle('EngineNozzle', [0, 0, 6.6], { rIn: 0.52, rOut: 0.46, len: 0.8, petals: 16 }))

    b.probe('NosePitot', [0, -0.05, -8.08], 0.55)
    b.hull('AoAProbeFairing', [
      { z: -6.1, y: 0.0, x: 0.47, w: 0.02, top: 0.02, bot: 0.02 },
      { z: -5.8, y: 0.0, x: 0.47, w: 0.03, top: 0.03, bot: 0.03 },
    ], { mat: m.metal, radial: 8, sub: 1 })
    b.box('DorsalAntenna', [0.04, 0.22, 0.3], [0, 0.76, -0.4], m.accent, [-0.3, 0, 0])
    b.navLights([4.6, -0.06, 2.7], [0, 3.12, 6.62])


    this.setGear({
      groundY: -1.68,
      nose: { z: -2.75, topY: -1.05, r: 0.24, w: 0.15, fold: 'aft' },
      main: { z: 0.95, x: 1.18, topY: -0.45, attachX: 0.6, r: 0.36, w: 0.2 },
    }, options.landingGearDown ?? true)

    this.complete(options)
    if (upgraded) this.upgrade(options.variant === 'blender')
  }

  /** The painted skin material (read by the bake export). */
  get skinMaterial(): THREE.Material { return this.mats.skin }

  /** Launch rails with tapered ends, same envelope as the plain ones. */
  private launchRails(): void {
    const stations = [
      { z: -1.35, w: 0.012, top: 0.02, bot: 0.02 },
      { z: -1.1, w: 0.04, top: 0.05, bot: 0.05, n: 4 },
      { z: -0.8, w: 0.05, top: 0.06, bot: 0.06, n: 6 },
      { z: 1.1, w: 0.05, top: 0.06, bot: 0.06, n: 6 },
      { z: 1.35, w: 0.025, top: 0.035, bot: 0.035, n: 4 },
    ]
    this.b.hull('RightWingtipRail', stations, { mat: this.mats.accent, radial: 16, sub: 1, pos: [4.68, -0.08, 2.45] })
    this.b.hull('LeftWingtipRail', stations, { mat: this.mats.accent, radial: 16, sub: 1, pos: [-4.68, -0.08, 2.45] })
  }

  /** Paint, reflections and pilot; then the baked parts when they are loaded. */
  private upgrade(wantBaked: boolean): void {
    const m = this.mats
    const details = createDetailMaterials()
    m.nozzle.color.set(0x8c857c)
    m.nozzle.metalness = 0.7
    m.nozzle.roughness = 0.46
    m.skin.color.set(0xffffff)
    m.skin.map = paintAtlas()
    m.skin.roughness = 0.55
    m.skin.metalness = 0.12
    m.accent.metalness = 0.12
    // Clearer glass, now there is someone to see through it.
    m.glass.color.set(0x9fb0b4)
    m.glass.opacity = 0.2
    this.traverse(o => {
      if (!(o instanceof THREE.Mesh) || (o.material !== m.skin && o.material !== m.accent)) return
      o.userData.f16Bake = true
      // Own copy: mirrored parts share geometry, and turning it twice would undo it.
      o.geometry = o.geometry.clone()
      orientOutward(o.geometry)
    })
    addSimplePilot(this.b, details)

    const baked = wantBaked ? bakedAssets() : null
    if (baked) applyBakedParts(this, m, details, baked)

    this.updateMatrixWorld(true)
    const inv = new THREE.Matrix4().copy(this.matrixWorld).invert()
    const lit = new Set<THREE.MeshStandardMaterial>()
    this.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      if (o.material === m.skin) o.geometry = projectAtlasUVs(o.geometry, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld))
      if (o.material instanceof THREE.MeshStandardMaterial) lit.add(o.material)
    })
    const env = skyReflection()
    for (const mat of lit) {
      mat.envMap = env
      mat.envMapIntensity = mat === m.glass || mat === details.visor ? 1 : mat.metalness > 0.5 ? 0.9 : 0.45
    }
    for (const dark of [m.intake, m.bay, m.tire, m.nozzleInner]) dark.envMapIntensity = 0
  }
}
