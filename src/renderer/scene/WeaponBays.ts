import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { hullRing, mirrorGeometryX, ringLoftGeometry, smoothStations, type ProceduralAirframe } from '../aircraftmodels/core/AirframeKit'
import { weaponBaysOf, type WeaponBaySpec } from '../data/weaponBays'
import { inset, pan, rebuild, sampled, splitByOutline, type Corner, type XZ } from './GunPorts'

/**
 * Weapon bays cut out of a finished exterior, after the baked parts are in
 * place. Like the F-22's gun door, each door is the very piece of skin that was
 * cut out, so a shut bay is flush and painted.
 *
 * Each bay is cut in a frame turned about the airframe's Z so that the opening
 * faces +Y; Z (nose at −Z) stays as it is.
 */
interface BuiltDoor { hinge: THREE.Vector3; opens: 1 | -1; skin: Map<string, THREE.BufferGeometry>; back: THREE.BufferGeometry }
interface BuiltBay { recess: THREE.BufferGeometry; ribs: THREE.BufferGeometry; doors: BuiltDoor[] }
interface Built { skins: Map<string, THREE.BufferGeometry>; bays: BuiltBay[] }

/** Finished bays by the fuselage they were cut from: that geometry is shared by every jet of a type. */
const cache = new WeakMap<THREE.BufferGeometry, Built>()

const DOOR_GAP_M = 0.006
const DOOR_THICKNESS_M = 0.03
const DOOR_OPEN_RAD = 95 * Math.PI / 180
const RIM_STEP_M = 0.2

const TURN = { DOWN: Math.PI, RIGHT: Math.PI / 2, LEFT: -Math.PI / 2 } as const
const turnOf = (bay: WeaponBaySpec) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), TURN[bay.facing])

/** `across` limits in the turned frame, lowest first, and whether that swapped the two edges. */
function acrossTurned({ facing, across: [a, b] }: WeaponBaySpec): { x0: number; x1: number; swapped: boolean } {
  return facing === 'LEFT' ? { x0: a, x1: b, swapped: false } : { x0: -b, x1: -a, swapped: true }
}

const rect = (x0: number, x1: number, z0: number, z1: number): XZ[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]

function cutBay(jet: ProceduralAirframe, bay: WeaponBaySpec, shells: THREE.Mesh[], skinCount: number, skins: Map<string, THREE.BufferGeometry>): BuiltBay {
  const turn = new THREE.Matrix4().makeRotationFromQuaternion(turnOf(bay))
  const toBay = turn.clone().multiply(new THREE.Matrix4().copy(jet.matrixWorld).invert())
  const { x0, x1, swapped } = acrossTurned(bay), [z0, z1] = bay.along
  const outline = rect(x0, x1, z0, z1)

  // Everything over the opening, in the bay's frame.
  const parts = shells.map(mesh => {
    const src = skins.get(mesh.name) ?? mesh.geometry as THREE.BufferGeometry
    const m = new THREE.Matrix4().multiplyMatrices(toBay, mesh.matrixWorld)
    const pos = src.getAttribute('position'), index = src.index
    const ids = (t: number) => [0, 1, 2].map(k => index ? index.getX(t * 3 + k) : t * 3 + k)
    const points = Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m))
    const over: number[] = [], clear: number[] = []
    for (let t = 0; t < (index ?? pos).count / 3; t++) {
      const v = ids(t).map(i => points[i]!)
      const off = v.every(p => p.x <= x0) || v.every(p => p.x >= x1) || v.every(p => p.z <= z0) || v.every(p => p.z >= z1)
      ;(off ? clear : over).push(t)
    }
    return { mesh, src, m, ids, points, over, clear }
  })
  const near = new THREE.BufferGeometry()
  near.setAttribute('position', new THREE.Float32BufferAttribute(
    parts.slice(0, skinCount).flatMap(p => p.over.flatMap(t => p.ids(t).flatMap(i => p.points[i]!.toArray()))), 3))
  const surface = new THREE.Mesh(near, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
  const ray = new THREE.Raycaster(), inwards = new THREE.Vector3(0, -1, 0), heights = new Map<string, number>()
  const skinY = ([x, z]: XZ): number => {
    const key = `${x},${z}`
    let y = heights.get(key)
    if (y === undefined) {
      // A hair inside the opening, so a ray down its very edge still finds the skin.
      ray.set(new THREE.Vector3(THREE.MathUtils.clamp(x, x0 + 1e-4, x1 - 1e-4), 5, THREE.MathUtils.clamp(z, z0 + 1e-4, z1 - 1e-4)), inwards)
      heights.set(key, y = ray.intersectObject(surface, false)[0]?.point.y ?? 0)
    }
    return y
  }

  const midX = (x0 + x1) / 2, midZ = (z0 + z1) / 2
  const floorY = skinY([midX, midZ]) - bay.depthM
  const rim = sampled(outline, RIM_STEP_M)
  const recess = pan(rim, p => skinY(p) - 0.002, p => Math.min(skinY(p) - 0.004, floorY))

  // Frames round the inside, so the bay reads as structure rather than a plain box.
  const frames: THREE.BufferGeometry[] = []
  const bars = Math.round((z1 - z0) / 0.6)
  for (let i = 1; i < bars; i++) {
    const z = z0 + (z1 - z0) * i / bars
    frames.push(new THREE.BoxGeometry(x1 - x0, 0.035, 0.04).translate(midX, floorY + 0.017, z))
    for (const [x, s] of [[x0, 1], [x1, -1]] as const) {
      const h = skinY([x, z]) - 0.03 - floorY
      if (h > 0.05) frames.push(new THREE.BoxGeometry(0.03, h, 0.04).translate(x + s * 0.015, floorY + h / 2, z))
    }
  }

  // Doors: outlines first, because their backs need the skin's height before it is cut.
  const mid = bay.doors === 'PAIR' ? [[x0, midX, true], [midX, x1, false]] as const
    : [[x0, x1, (bay.doors === 'FIRST') !== swapped]] as const
  const doors = mid.map(([a, b, hingeLow]) => {
    const shape = inset(rect(a, b, z0, z1), DOOR_GAP_M)
    const hinge = new THREE.Vector3(hingeLow ? a : b, skinY([hingeLow ? a : b, midZ]), midZ)
    const back = pan(sampled(shape, RIM_STEP_M), p => skinY(p) - 0.001, p => skinY(p) - DOOR_THICKNESS_M).translate(-hinge.x, -hinge.y, -hinge.z)
    return { shape, hinge, back, opens: hingeLow ? 1 as const : -1 as const, skin: new Map<string, THREE.BufferGeometry>() }
  })

  parts.forEach(({ mesh, src, m, ids, points, over, clear }, n) => {
    const keep = [...clear], around: { t: number; corners: Corner[] }[] = [], pieces = doors.map((): typeof around => [])
    for (const t of over) {
      const v = ids(t).map(i => points[i]!) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]
      if (Math.max(v[0].y, v[1].y, v[2].y) < floorY - 0.02) { keep.push(t); continue }
      const corners = v.map((p, k): Corner => ({ w: [+(k === 0), +(k === 1), +(k === 2)], x: p.x, z: p.z }))
      const { outside, inside } = splitByOutline(corners, outline)
      if (inside.length === 0) { keep.push(t); continue }
      for (const c of outside) around.push({ t, corners: c })
      if (n >= skinCount) continue
      doors.forEach((door, d) => {
        const piece = splitByOutline(inside, door.shape).inside
        if (piece.length === 0) return
        // Only the outermost skin makes the door; anything under it is simply gone.
        const mean = (f: (c: Corner) => number) => piece.reduce((s, c) => s + f(c), 0) / piece.length
        const y = mean(c => c.w[0] * v[0].y + c.w[1] * v[1].y + c.w[2] * v[2].y)
        if (y > skinY([mean(c => c.x), mean(c => c.z)]) - 0.004) pieces[d]!.push({ t, corners: piece })
      })
    }
    if (keep.length === clear.length + over.length) return
    skins.set(mesh.name, rebuild(src, ids, keep, around))
    doors.forEach((door, d) => {
      if (pieces[d]!.length > 0) door.skin.set(mesh.name, rebuild(src, ids, [], pieces[d]!).applyMatrix4(m).translate(-door.hinge.x, -door.hinge.y, -door.hinge.z))
    })
  })
  near.dispose()
  surface.material.dispose()
  return { recess, ribs: mergeGeometries(frames), doors }
}

/** The Su-57's side bays are pods under the wing roots, which the baked exterior does not have. */
function addSidePods(jet: ProceduralAirframe): THREE.Mesh[] {
  const at = { x: 2.45, n: 2.6, nb: 3, rake: 0, shear: 0 }
  const pod = ringLoftGeometry(smoothStations([
    { ...at, z: -2.0, y: 0.02, w: 0.03, top: 0.04, bot: 0.03 },
    { ...at, z: -1.4, y: 0.02, w: 0.3, top: 0.1, bot: 0.3 },
    { ...at, z: -0.8, y: 0.02, w: 0.35, top: 0.1, bot: 0.38 },
    { ...at, z: 1.2, y: 0.02, w: 0.35, top: 0.1, bot: 0.38 },
    { ...at, z: 1.8, y: 0.02, w: 0.3, top: 0.1, bot: 0.3 },
    { ...at, z: 2.7, y: 0.02, w: 0.03, top: 0.04, bot: 0.03 },
  ], 2).map(s => hullRing(s, 16)))
  // The underside's blue-grey, which the baked paint does not cover here.
  const paint = new THREE.MeshStandardMaterial({ color: 0x7e919e, roughness: 0.7, metalness: 0.15, side: THREE.DoubleSide })
  return ([['RightBayPod', pod], ['LeftBayPod', mirrorGeometryX(pod)]] as const).map(([name, geometry]) => {
    const mesh = new THREE.Mesh(geometry, paint)
    mesh.name = name
    mesh.castShadow = true
    jet.add(mesh)
    return mesh
  })
}

/** Cut this type's weapon bays into its exterior and fit their insides and doors. */
export function addWeaponBays(jet: ProceduralAirframe, aircraftId: string): void {
  const specs = weaponBaysOf(aircraftId)
  if (specs.length === 0) return
  const { mats } = jet, skins: THREE.Mesh[] = [], ducts: THREE.Mesh[] = []
  jet.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    if (o.material === mats.skin || o.material === mats.radome) skins.push(o)
    else if (o.material === mats.intake) ducts.push(o)
  })
  const key = skins.find(o => o.name === 'Fuselage')!.geometry as THREE.BufferGeometry
  if (aircraftId === 'su57') skins.push(...addSidePods(jet))
  // Inlet ducts run through the bays: they are cut away there, but are no part of a door.
  const shells = [...skins, ...ducts]
  let built = cache.get(key)
  if (!built) {
    jet.updateMatrixWorld(true)
    const cut = new Map<string, THREE.BufferGeometry>()
    built = { skins: cut, bays: specs.map(bay => cutBay(jet, bay, shells, skins.length, cut)) }
    cache.set(key, built)
  }

  const add = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    mesh.castShadow = true
    parent.add(mesh)
  }
  const { bays } = built
  specs.forEach((spec, i) => {
    const frame = new THREE.Group()
    frame.name = `WeaponBay${i}`
    frame.quaternion.copy(turnOf(spec)).invert()
    add('WeaponBayRecess', bays[i]!.recess, mats.bay, frame)
    add('WeaponBayFrames', bays[i]!.ribs, mats.dark, frame)
    for (const d of bays[i]!.doors) {
      const door = new THREE.Group()
      door.name = 'WeaponBayDoor'
      door.position.copy(d.hinge)
      door.userData.openRad = d.opens * DOOR_OPEN_RAD
      for (const [name, geometry] of d.skin) add('WeaponBayDoorSkin', geometry, skins.find(o => o.name === name)!.material as THREE.Material, door)
      add('WeaponBayDoorBack', d.back, mats.accent, door)
      frame.add(door)
    }
    jet.add(frame)
  })
  for (const o of shells) o.geometry = built.skins.get(o.name) ?? o.geometry
}

/** Poses the doors of one jet. Types without bays do nothing. */
export class WeaponBayRig {
  private readonly bays: THREE.Object3D[][] = []

  constructor(exterior: THREE.Object3D) {
    for (let i = 0; ; i++) {
      const frame = exterior.getObjectByName(`WeaponBay${i}`)
      if (!frame) break
      this.bays.push(frame.children.filter(c => c.name === 'WeaponBayDoor'))
    }
  }

  /** `open` is each bay's travel, 0 shut to 1 open. */
  pose(open: readonly number[]): void {
    this.bays.forEach((doors, i) => {
      const t = open[i] ?? 0
      for (const door of doors) door.rotation.z = (door.userData.openRad as number) * t * t * (3 - 2 * t)
    })
  }
}
