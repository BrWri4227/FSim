import * as THREE from 'three'
import { hullRing, mirrorGeometryX, ProceduralAirframe, ringLoftGeometry, type HullStation } from '../core/AirframeKit'
import { bakedJet } from '../core/JetAssets'
import type { JetVariant } from '../core/jetVariant'

export interface F22ARaptorExteriorOptions { landingGearDown?: boolean; canopyOpen?: boolean; variant?: JetVariant }

/** Thrust-vectoring nozzles: half-width, hinge height, edge height and length of each. */
const NOZZLE = { w: 0.49, hIn: 0.345, hOut: 0.2, len: 1.0 }

/**
 * Outer skin of one nozzle flap (`s` +1 upper, −1 lower): a wedge from the hinge to
 * an arrowhead edge, round the nozzle's exit point. flat_nozzle() in
 * scripts/blender/bake_jet.py builds the duct and side walls to the same shape.
 */
function flapSkin(s: 1 | -1): THREE.BufferGeometry {
  const { w, hIn, hOut } = NOZZLE, hinge = -0.6
  const outer = (z: number) => hIn + (hOut - hIn) * Math.max(0, (z - hinge) / -hinge)
  const xs = [-1, -0.93, 0, 0.93, 1]
  const row = (at: (x: number) => number) => {
    const top = xs.map(f => new THREE.Vector3(f * w, s * (outer(at(f)) - (Math.abs(f) === 1 ? 0.07 : 0)), at(f)))
    const under = xs.map(f => new THREE.Vector3(f * w, s * (0.162 + 0.03 * (1 + at(f))), at(f))).reverse()
    return [...top, ...under]
  }
  const g = ringLoftGeometry([row(() => -0.85), row(() => hinge), row(f => -0.22 * Math.abs(f))], true, true).toNonIndexed()
  g.computeVertexNormals() // crisp edges
  return g
}

const splitDucts = new WeakMap<THREE.BufferGeometry, { liner: THREE.BufferGeometry; walls: THREE.BufferGeometry }>()

/**
 * The baked duct is one mesh, but only its liner moves with the flaps: the side
 * walls are fixed to the airframe. flat_nozzle() puts the walls outboard of
 * 0.865 half-widths; every liner triangle reaches further in than that.
 */
function splitDuct(duct: THREE.BufferGeometry): { liner: THREE.BufferGeometry; walls: THREE.BufferGeometry } {
  const done = splitDucts.get(duct)
  if (done) return done
  const pos = duct.getAttribute('position'), index = duct.index
  const liner: number[] = [], walls: number[] = []
  for (let t = 0; t < (index ?? pos).count; t += 3) {
    const tri = [t, t + 1, t + 2].map(i => index ? index.getX(i) : i)
    const isWall = tri.every(i => Math.abs(pos.getX(i)) > 0.85 * NOZZLE.w)
    ;(isWall ? walls : liner).push(...tri)
  }
  const part = (ids: number[]) => {
    const g = new THREE.BufferGeometry()
    for (const [name, attr] of Object.entries(duct.attributes)) g.setAttribute(name, attr)
    g.setIndex(ids)
    return g
  }
  const out = { liner: part(liner), walls: part(walls) }
  splitDucts.set(duct, out)
  return out
}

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
    }, 'f22', options.variant)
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
      { z: 5.8, w: 1.4, top: 0.44, bot: 0.44, n: 4 },
      { z: 6.9, w: 1.16, top: 0.38, bot: 0.38, n: 9 },
    ], [
      { name: 'Radome', toZ: -8.2, mat: m.radome },
      { name: 'Fuselage', toZ: 99 },
    ])

    // Caret intakes: parallelogram mouths leaning outboard, swept back at the top.
    const mouth: HullStation = { z: -4.3, x: 1.38, y: -0.12, w: 0.46, top: 0.38, bot: 0.55, n: 7, shear: 0.35, rake: -0.55 }
    b.intake('Caret', [
      mouth,
      { z: -3.3, x: 1.42, y: -0.12, w: 0.5, top: 0.5, bot: 0.56, n: 6, shear: 0.3 },
      { z: -0.5, x: 1.35, y: -0.1, w: 0.5, top: 0.5, bot: 0.5, n: 5, shear: 0.15 },
      { z: 2.0, x: 1.15, y: -0.05, w: 0.45, top: 0.4, bot: 0.42, n: 4 },
    ])
    // Lip closing the gap between the intake's skin and its duct.
    const rim = (k: number, kh: number) => hullRing({ x: 0, y: 0, n: 7, nb: 7, rake: 0, shear: 0, ...mouth, w: mouth.w * k, top: mouth.top * kh, bot: mouth.bot * kh }, 24)
    const lip = ringLoftGeometry([rim(1, 1), rim(0.86, 0.82)], false, false)
    b.add('RightCaretIntakeLip', lip, m.skin)
    b.add('LeftCaretIntakeLip', mirrorGeometryX(lip), m.skin)

    for (const side of [-1, 1] as const) {
      b.hull(side < 0 ? 'LeftTailBoom' : 'RightTailBoom', [
        { z: 3.5, x: side * 1.4, y: -0.05, w: 0.15, top: 0.15, bot: 0.2, n: 3 },
        { z: 5.0, x: side * 1.45, y: -0.05, w: 0.32, top: 0.28, bot: 0.3, n: 3.5 },
        { z: 7.2, x: side * 1.45, y: -0.05, w: 0.28, top: 0.25, bot: 0.26, n: 4 },
        { z: 8.8, x: side * 1.45, y: -0.05, w: 0.015, top: 0.035, bot: 0.035, n: 2 },
      ], { radial: 20 })
    }
    // Fairing between the nozzles.
    b.hull('AftDeck', [
      { z: 6.4, w: 0.1, top: 0.34, bot: 0.34, n: 5 },
      { z: 6.95, w: 0.1, top: 0.335, bot: 0.335, n: 5 },
      { z: 7.55, w: 0.08, top: 0.15, bot: 0.15, n: 4 },
      { z: 7.8, w: 0.03, top: 0.05, bot: 0.05, n: 3 },
    ], { sub: 1, radial: 16 })
    this.nozzleHingeM = 0.6
    this.nozzleAnchors.push(
      b.nozzle2D('LeftEngineNozzle', [-0.6, 0, 7.55], NOZZLE),
      b.nozzle2D('RightEngineNozzle', [0.6, 0, 7.55], NOZZLE),
    )

    // Not named "exhaust" or "nozzle": those are counted as engines.
    if (this.detail) for (const [side, x] of [['Left', -0.6], ['Right', 0.6]] as const) {
      b.add(`${side}VectorFlapUpper`, flapSkin(1), m.skin, [x, 0, 7.55])
      b.add(`${side}VectorFlapLower`, flapSkin(-1), m.skin, [x, 0, 7.55])
    }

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
      { z: -3.9, y: 0.35, w: 0.2, top: 0.2, bot: 0.2, n: 2.5 },
      { z: -3.1, y: 0.35, w: 0.4, top: 0.36, bot: 0.2, n: 2.5 },
      { z: 0.5, y: 0.35, w: 0.6, top: 0.36, bot: 0.2, n: 3 },
      { z: 5.0, y: 0.3, w: 0.5, top: 0.2, bot: 0.15, n: 3 },
      { z: 6.4, y: 0.15, w: 0.35, top: 0.18, bot: 0.1, n: 3 },
    ])

    b.surface('Wing', [
      { s: 1.6, le: -2.1, c: 7.2, t: 0.34 },
      { s: 6.7, le: 2.58, c: 1.45, t: 0.06 },
      { s: 6.78, le: 2.68, c: 1.3, t: 0.05 },
    ], { pos: [0, 0.05, 0], chordPts: 10, controls: [
      { role: 'lef', s0: 1.6, s1: 6.7, from: 0, to: 0.12 },
      { role: 'flaperon', s0: 1.8, s1: 4.2, from: 0.8, to: 1, brakeDeg: 20 },
      { role: 'aileron', s0: 4.3, s1: 6.3, from: 0.8, to: 1, brakeDeg: -20 },
    ] })
    b.surface('Stabilator', [
      { s: 1.45, le: 5.7, c: 2.95, t: 0.12 },
      { s: 4.4, le: 8.35, c: 0.8, t: 0.04 },
    ], { pos: [0, -0.02, 0], chordPts: 10, controls: [{ role: 'stabilator', from: 0, to: 1, hinge: 0.35 }] })
    b.surface('VerticalTail', [
      { s: -0.45, le: 3.74, c: 4.08, t: 0.16 }, // root, inside the body
      { s: 0, le: 4.1, c: 3.75, t: 0.15 },
      { s: 3.2, le: 6.65, c: 1.4, t: 0.05 },
    ], { pos: [1.55, 0.45, 0], vertical: true, angle: 0.49, chordPts: 10, controls: [{ role: 'rudder', s0: 0.2, s1: 2.6, from: 0.7, to: 1, brakeDeg: 20 }] })

    b.navLights([6.7, 0.07, 3.6], [0, 0, 7.83])

    this.getObjectByName('TailNavLight')!.scale.setScalar(0.65)

    this.setGear({
      groundY: -1.82,
      nose: { z: -6.0, topY: -0.45, r: 0.26, w: 0.15 },
      main: { z: 0.85, x: 1.6, topY: -0.45, attachX: 1.3, r: 0.42, w: 0.22, fold: 'inward' },
    }, options.landingGearDown ?? true)

    this.complete(options)
    // Only the ducts keep the nozzle metal here (the flaps are painted): sooty, hardly shiny.
    if (this.detail) {
      m.nozzle.color.set(0x5a524a)
      m.nozzle.metalness = 0.3
      m.nozzle.roughness = 0.75
    }
    for (const side of ['Left', 'Right']) {
      const duct = this.getObjectByName(`${side}EngineNozzle`) as THREE.Mesh
      if (duct.geometry !== bakedJet('f22')?.meshes.get(duct.name)?.geometry) continue
      const { liner, walls } = splitDuct(duct.geometry)
      duct.geometry = liner
      b.add(`${side}VectorSideWalls`, walls, m.nozzle, duct.position.toArray())
    }
  }
}
