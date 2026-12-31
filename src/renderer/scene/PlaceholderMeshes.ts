import { getAircraftById } from '../data/aircraft/catalog'
import * as THREE from 'three'
import type { GearRig } from '../aircraftmodels/core/AirframeKit'
import { F15CExterior } from '../aircraftmodels/f15c/F15CExterior'
import { F16CExterior } from '../aircraftmodels/f16c/F16CExterior'
import { getJetVariant, type JetVariant } from '../aircraftmodels/core/jetVariant'
import type { DetailedJetId } from '../aircraftmodels/core/JetSpecs'
import { B738Exterior } from '../aircraftmodels/b738/B738Exterior'
import { A10CExterior } from '../aircraftmodels/a10c/A10CExterior'
import { F22ARaptorExterior } from '../aircraftmodels/f22a-raptor/F22ARaptorExterior'
import { F35AExterior } from '../aircraftmodels/f35a/F35AExterior'
import { MiG29AExterior } from '../aircraftmodels/mig29a/MiG29AExterior'
import { Su27Exterior } from '../aircraftmodels/su27/Su27Exterior'
import { Su35SExterior } from '../aircraftmodels/su35s/Su35SExterior'
import { Su57Exterior } from '../aircraftmodels/su57/Su57Exterior'
import { ProceduralAirframe } from '../aircraftmodels/core/AirframeKit'
import { addGunPort } from './GunPorts'
import { addWeaponBays } from './WeaponBays'
import { tagVectorNozzle } from './ControlSurfaces'
import { FA18CExterior, FA18EExterior } from '../aircraftmodels/fa18/HornetFamily'

// Per-aircraft procedural geometry. Fuselage nose points along local +X.
// Aircraft.ts updateMesh applies a +90° Y quaternion bias to align with world -Z (NED North).
// Each aircraft has a distinctive silhouette matching the real-world type.

// ── Material helpers ────────────────────────────────────────────────────────

/** Standard aircraft skin — low-to-medium metalness for a painted-metal look. */
function bm(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color, metalness: 0.35, roughness: 0.62, emissive: 0x000000,
  })
}
/** Metallic / dark-metal parts: nozzles, IRST balls, TVC bells. */
function mm(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color, metalness: 0.88, roughness: 0.22, emissive: 0x000000,
  })
}
function canopyMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x142838, metalness: 0.90, roughness: 0.08,
    transparent: true, opacity: 0.58, emissive: 0x000000,
  })
}

// ── Geometry helpers ────────────────────────────────────────────────────────

function addBox(
  g: THREE.Group, m: THREE.Material,
  w: number, h: number, d: number,
  x = 0, y = 0, z = 0,
  rx = 0, rz = 0
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
  mesh.position.set(x, y, z)
  mesh.rotation.set(rx, 0, rz)
  mesh.castShadow = true
  g.add(mesh)
  return mesh
}

/** Cylinder with long axis along +X (nose cone / nacelle). */
function addCylX(
  g: THREE.Group, m: THREE.Material,
  rt: number, rb: number, len: number,
  x = 0, y = 0, z = 0, segs = 8
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, segs), m)
  // Rotate so the cylinder "top" points toward +X (nose-forward).
  mesh.rotation.z = -Math.PI / 2
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  g.add(mesh)
  return mesh
}

function wingGeom(
  rootChord: number,
  tipChord: number,
  semiSpan: number,
  sweepBack: number,
  thickness: number
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(-rootChord, 0)
  shape.lineTo(-sweepBack - tipChord, semiSpan)
  shape.lineTo(-sweepBack, semiSpan)
  shape.closePath()

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    steps: 1,
  })
  // Center thickness around Y=0 after rotation into XZ planform.
  geom.translate(0, 0, -thickness / 2)
  geom.rotateX(-Math.PI / 2)
  return geom
}

function addWing(
  g: THREE.Group,
  m: THREE.Material,
  side: 1 | -1,
  x: number,
  y: number,
  rootOffsetZ: number,
  rootChord: number,
  tipChord: number,
  semiSpan: number,
  sweepBack: number,
  thickness = 0.10
): THREE.Mesh {
  const baseMat = m.clone() as THREE.MeshStandardMaterial
  baseMat.side = THREE.DoubleSide

  const mesh = new THREE.Mesh(
    wingGeom(rootChord, tipChord, semiSpan, sweepBack, thickness),
    baseMat
  )
  mesh.position.set(x, y, side > 0 ? rootOffsetZ : -rootOffsetZ)
  if (side < 0) mesh.scale.z = -1
  mesh.castShadow = true
  g.add(mesh)
  return mesh
}

function addCanopy(
  g: THREE.Group, x: number, y: number,
  radius = 0.52, arc = 0.5, segs = 12
): void {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, segs, segs - 2, 0, Math.PI * 2, 0, Math.PI * arc),
    canopyMat()
  )
  mesh.position.set(x, y, 0)
  mesh.castShadow = true
  g.add(mesh)
}

/** Uniform fuselage box. Nose at +X, centered on origin. */
function addFuselage(
  g: THREE.Group, m: THREE.Material,
  len: number, h: number, w: number
): void {
  addBox(g, m, len, h, w, 0, 0, 0)
}

function cylFrontX(cx: number, len: number): number { return cx + len / 2 }
function cylRearX(cx: number, len: number): number { return cx - len / 2 }

/** Z center for a part mounted flush on the fuselage side. */
function sideZ(fuseW: number, partD: number): number {
  return fuseW / 2 + partD / 2
}

/** Nose cone; returns X of the forward tip. */
function addNoseCone(
  g: THREE.Group, m: THREE.Material,
  cx: number, len: number, tipR: number
): number {
  addCylX(g, m, 0, tipR, len, cx, 0, 0, 10)
  return cylFrontX(cx, len)
}

/** Short radome cap extending forward from nose tip. */
function addRadomeCap(
  g: THREE.Group, noseTipX: number, radius: number, len = 0.35
): number {
  addCylX(g, mm(0x1a1a22), radius, radius * 0.88, len, noseTipX + len / 2, 0, 0, 10)
  return noseTipX + len
}

/** Circular nozzle bell mounted at nacelle tail; returns exhaust X. */
function addNozzleAt(
  g: THREE.Group, rearX: number, y: number, z: number,
  radius: number, depth: number
): number {
  addCylX(g, mm(0x2a2a2a), radius, radius * 0.90, depth, rearX - depth / 2, y, z, 10)
  return rearX - depth
}

/**
 * Add deployed flap surfaces as a hidden 'flaps-group' child.
 * Flaps are thin trailing-edge panels angled ~35° down from the wing plane.
 * flapX: X position (chord-wise), flapZ: half-span start, flapSpan: panel span.
 */
function addFlapsGroup(
  g: THREE.Group,
  flapX: number,
  flapZ: number,
  flapSpan: number,
  flapChord: number,
  wingY: number
): void {
  const fm = new THREE.MeshStandardMaterial({ color: 0x556677, metalness: 0.2, roughness: 0.75, side: THREE.DoubleSide })
  const flaps = new THREE.Group()
  flaps.name = 'flaps-group'

  const angleRad = 35 * Math.PI / 180
  const halfC = flapChord / 2

  for (const side of [1, -1] as const) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(flapChord, 0.05, flapSpan), fm)
    panel.position.set(flapX - halfC * Math.cos(angleRad), wingY - halfC * Math.sin(angleRad), side * flapZ)
    panel.rotation.z = angleRad  // rotate around span axis: trailing edge deflects down
    flaps.add(panel)
  }

  flaps.visible = false
  g.add(flaps)
}

/**
 * Add retractable landing gear (nose + two main gear) as a hidden 'gear-group' child.
 * Struts extend downward (−Y). All positions are in local mesh space (+X = nose).
 */
function addGearGroup(
  g: THREE.Group,
  noseX: number,
  mainX: number,
  mainZ: number,
  bellyY: number,
  strutH: number,
  wheelR: number
): void {
  const gm = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.7, roughness: 0.4 })
  const gear = new THREE.Group()
  gear.name = 'gear-group'

  // Nose strut + wheel
  const nStrut = new THREE.Mesh(new THREE.BoxGeometry(0.08, strutH, 0.08), gm)
  nStrut.position.set(noseX, bellyY - strutH / 2, 0)
  gear.add(nStrut)
  const nWheel = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, 0.18, 8), gm)
  nWheel.rotation.x = Math.PI / 2
  const swivel = new THREE.Group()
  swivel.name = 'NoseSteering'
  swivel.position.set(noseX, bellyY - strutH - wheelR, 0)
  swivel.add(nWheel)
  gear.add(swivel)

  // Left main strut + wheel
  const lStrut = new THREE.Mesh(new THREE.BoxGeometry(0.10, strutH, 0.10), gm)
  lStrut.position.set(mainX, bellyY - strutH / 2, mainZ)
  gear.add(lStrut)
  const lWheel = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 1.3, wheelR * 1.3, 0.22, 8), gm)
  lWheel.rotation.x = Math.PI / 2
  lWheel.position.set(mainX, bellyY - strutH - wheelR * 1.3, mainZ)
  gear.add(lWheel)

  // Right main strut + wheel
  const rStrut = new THREE.Mesh(new THREE.BoxGeometry(0.10, strutH, 0.10), gm)
  rStrut.position.set(mainX, bellyY - strutH / 2, -mainZ)
  gear.add(rStrut)
  const rWheel = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 1.3, wheelR * 1.3, 0.22, 8), gm)
  rWheel.rotation.x = Math.PI / 2
  rWheel.position.set(mainX, bellyY - strutH - wheelR * 1.3, -mainZ)
  gear.add(rWheel)

  gear.visible = false
  g.add(gear)
}

/** Place one invisible nozzle Object3D per engine exhaust. */
function placeNozzle(g: THREE.Group, positions: [number, number, number][]): void {
  for (let i = 0; i < positions.length; i++) {
    const [x, y, z] = positions[i]!
    const nozzle = new THREE.Object3D()
    nozzle.name = positions.length === 1 ? 'nozzle' : `nozzle-${i}`
    nozzle.position.set(x, y, z)
    g.add(nozzle)
  }
}

/**
 * Wrap a v2 procedural exterior (nose along −Z) for the roster mesh convention.
 * Rotating −90° about Y maps −Z → +X so MESH_BIAS_QUAT orients the nose to NED North.
 */
function buildV2Exterior(ext: ProceduralAirframe, vectoring?: 'pitch' | '3d'): THREE.Group {
  const nozzles = ext.nozzleAnchors
  const g = new THREE.Group()
  ext.rotation.y = -Math.PI / 2
  g.add(ext)

  const gearGroup = new THREE.Group()
  gearGroup.name = 'gear-group'
  ext.add(gearGroup)
  for (const child of [...ext.children]) {
    if (child !== gearGroup && /Strut|Wheel|Gear/.test(child.name)) gearGroup.add(child)
  }
  gearGroup.visible = true
  // Built with legs down but doors shut; show it as it stands on the ramp.
  poseGear(gearGroup, 1)

  // Model (x,y,z) → g-local (−z, y, x) after the −90° Y wrap.
  placeNozzle(g, nozzles.map(([x, y, z]) => [-z, y, x] as [number, number, number]))

  if (vectoring) {
    // The nozzles, the F-22's painted flaps and the flame anchors all sit on the
    // exit plane, so each turns about the same hinge.
    for (const child of ext.children) {
      if (/(EngineNozzle|VectorFlap(Upper|Lower))$/.test(child.name)) tagVectorNozzle(child, vectoring, ext.nozzleHingeM, 'model')
    }
    for (const anchor of createNozzlePoints(g)) tagVectorNozzle(anchor, vectoring, ext.nozzleHingeM, 'group')
  }

  g.rotation.y = Math.PI / 2
  return g
}

// ── Roster builders ─────────────────────────────────────────────────────────
// Each exterior is a ProceduralAirframe at real-world scale (see aircraftmodels/);
// nozzle anchors come from the model's own nozzle meshes.
/** Every type with an exterior. The airliner is built in code only, so it has no Blender bake. */
export type ExteriorId = DetailedJetId | 'b738'

const EXTERIORS: Record<ExteriorId, (o: { landingGearDown: boolean; variant: JetVariant }) => ProceduralAirframe> = {
  f15c: o => new F15CExterior(o),
  f16c: o => new F16CExterior(o),
  fa18c: o => new FA18CExterior(o),
  fa18e: o => new FA18EExterior(o),
  mig29: o => new MiG29AExterior(o),
  su27: o => new Su27Exterior(o),
  su35: o => new Su35SExterior(o),
  f22: o => new F22ARaptorExterior(o),
  f35a: o => new F35AExterior(o),
  su57: o => new Su57Exterior(o),
  a10c: o => new A10CExterior(o),
  b738: o => new B738Exterior(o),
}

/** A type's exterior on its own, gear down (also used by the Blender export). */
export function createExterior(id: ExteriorId, variant: JetVariant = getJetVariant()): ProceduralAirframe {
  return EXTERIORS[id]({ landingGearDown: true, variant })
}

/**
 * Aircraft drawn with another type's exterior until their own model exists.
 * Geometry tests that measure a model against per-aircraft data (hardpoint
 * positions) skip these ids and say so, so the gap is visible rather than
 * silently passing against the wrong airframe. Empty: every roster aircraft
 * now has its own exterior (the A-10C's arrived with plan 06-02).
 */
export const INTERIM_EXTERIOR_STAND_INS: Readonly<Record<string, string>> = {}

/** Ids with a detailed exterior model; exists for rosterCompleteness.test.ts. */
export function exteriorModelIds(): readonly string[] {
  return Object.keys(EXTERIORS)
}

// ── Fallback generic jet ────────────────────────────────────────────────────

function buildGeneric(_nation: 'USA' | 'RUS'): THREE.Group {
  const g = new THREE.Group()
  const C = _nation === 'USA' ? 0x6688aa : 0x887766
  const fm = bm(C), wm = bm(C - 0x111111)
  const fLen = 8.0, fH = 1.0, fW = 1.2

  addFuselage(g, fm, fLen, fH, fW)
  const noseTip = addNoseCone(g, fm, 5.0, 2.0, 0.5)
  addRadomeCap(g, noseTip, 0.5)
  addCanopy(g, 2.8, fH / 2 + 0.05)

  const wingY = -0.20
  addWing(g, wm, 1, 1.5, wingY, sideZ(fW, 0.10), 2.4, 1.0, 2.6, 0.8, 0.13)
  addWing(g, wm, -1, 1.5, wingY, sideZ(fW, 0.10), 2.4, 1.0, 2.6, 0.8, 0.13)

  addBox(g, wm, 0.9, 0.12, 3.2, -3.5, wingY + 0.20, 0)
  addBox(g, wm, 0.9, 1.4, 0.13, -3.5, fH / 2 + 0.70, 0)

  const nLen = 3.5, nCx = -2.5
  addCylX(g, fm, 0.35, 0.42, nLen, nCx, 0, 0, 12)
  const ex = addNozzleAt(g, cylRearX(nCx, nLen), 0, 0, 0.42, 0.24)

  addFlapsGroup(g, 0.0, 0.65, 1.4, 0.9, wingY)
  addGearGroup(g, 3.0, 0.5, 0.8, -fH / 2, 0.5, 0.20)
  placeNozzle(g, [[ex, 0.0, 0]])
  g.rotation.y = Math.PI / 2
  return g
}

// ── Public API ──────────────────────────────────────────────────────────────

const cannonStations = new Map<string, THREE.Vector3>()

export function createPlaceholderAircraftMesh(aircraftId: string, nation: 'USA' | 'RUS'): THREE.Group {
  if (!(aircraftId in EXTERIORS)) return buildGeneric(nation)
  const exterior = createExterior(aircraftId as ExteriorId)
  addWeaponBays(exterior, aircraftId)
  const offset = getAircraftById(aircraftId)?.gunMuzzleBodyM
  if (offset) {
    const port = addGunPort(exterior, aircraftId)
    const anchor = port ?? new THREE.Object3D()
    anchor.name = 'cannon-muzzle'
    const bulge = exterior.getObjectByName('GunBulge')
    const cached = cannonStations.get(aircraftId)
    if (port) { /* already placed */ }
    else if (cached) anchor.position.copy(cached)
    else if (bulge) {
      const bounds = new THREE.Box3().setFromObject(bulge)
      bounds.getCenter(anchor.position)
      anchor.position.z = bounds.min.z
    } else {
      // Project the roster station onto the rendered shoulder, including
      // differences in fuselage height between exterior meshes.
      exterior.updateMatrixWorld(true)
      const ray = new THREE.Raycaster(new THREE.Vector3(offset[1], 5, -offset[0]), new THREE.Vector3(0, -1, 0))
      const hit = ray.intersectObject(exterior, true)[0]
      anchor.position.set(offset[1], hit ? hit.point.y + 0.02 : -offset[2], -offset[0])
    }
    if (!port && !cached) cannonStations.set(aircraftId, anchor.position.clone())
    if (!port && !bulge) {
      const lip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 6), new THREE.MeshStandardMaterial({ color: 0x302e2c }))
      lip.scale.set(1, 0.5, 1.5)
      lip.position.copy(anchor.position)
      lip.position.z += 0.1
      exterior.add(lip)
    }
    exterior.add(anchor)
  }
  return buildV2Exterior(exterior, getAircraftById(aircraftId)?.thrustVectoring)
}

/** All engine nozzle anchor points on an aircraft mesh (1 or 2). */
export function createNozzlePoints(group: THREE.Group): THREE.Object3D[] {
  const points: THREE.Object3D[] = []
  group.traverse(obj => {
    if (obj.name === 'nozzle' || /^nozzle-\d+$/.test(obj.name)) {
      points.push(obj)
    }
  })
  points.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  return points.length > 0 ? points : [group]
}

// Height of the mesh origin above the ground. gearDown = tyre contact (each
// exterior's gearDownClearance); gearUp = lowest point of the airframe itself.
// PlaceholderMeshes.test.ts checks these against the models.
const GEAR_CLEARANCE: Record<string, { gearUp: number; gearDown: number }> = {
  f15c:  { gearUp: 0.60, gearDown: 2.08 },
  f16c:  { gearUp: 1.17, gearDown: 1.68 },
  fa18c: { gearUp: 0.70, gearDown: 1.53 },
  fa18e: { gearUp: 0.70, gearDown: 1.60 },
  mig29: { gearUp: 0.88, gearDown: 1.97 },
  su27:  { gearUp: 1.04, gearDown: 2.45 },
  su35:  { gearUp: 1.04, gearDown: 2.45 },
  f22:   { gearUp: 0.68, gearDown: 1.82 },
  f35a:  { gearUp: 0.66, gearDown: 1.68 },
  su57:  { gearUp: 0.92, gearDown: 2.19 },
  a10c:  { gearUp: 1.22, gearDown: 1.80 },
  b738:  { gearUp: 2.43, gearDown: 3.05 },
}

/** Ids with a measured gear clearance; exists for rosterCompleteness.test.ts. */
export function gearClearanceIds(): readonly string[] {
  return Object.keys(GEAR_CLEARANCE)
}

export function getGroundClearance(aircraftId: string, gearDown: boolean): number {
  const c = GEAR_CLEARANCE[aircraftId] ?? { gearUp: 0.50, gearDown: 1.20 }
  return gearDown ? c.gearDown : c.gearUp
}

export function setGearVisible(group: THREE.Group, visible: boolean): void {
  const gear = group.getObjectByName('gear-group')
  if (gear) gear.visible = visible
}

export function setFlapsVisible(group: THREE.Group, visible: boolean): void {
  const flaps = group.getObjectByName('flaps-group')
  if (flaps) flaps.visible = visible
}

/**
 * Apply damage tint to all mesh children of an aircraft group.
 * damageLevel: 0 = pristine, 1 = destroyed.
 * onFire: adds orange emissive glow.
 */
export function applyDamageTint(group: THREE.Group, damageLevel: number, onFire: boolean): void {
  const fireEmissive   = new THREE.Color(0.6, 0.15, 0.0)
  const damageEmissive = new THREE.Color(0.25, 0.05, 0.0)
  const zero = new THREE.Color(0, 0, 0)

  group.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return
    const mat = obj.material
    if (Array.isArray(mat)) return
    const m = mat as THREE.MeshStandardMaterial
    if (!(m instanceof THREE.MeshStandardMaterial)) return
    if (onFire) {
      m.emissive.copy(fireEmissive)
    } else if (damageLevel > 0.3) {
      m.emissive.copy(damageEmissive).multiplyScalar(damageLevel)
    } else {
      m.emissive.copy(zero)
    }
  })
}

// ── Gear animation ──────────────────────────────────────────────────────────

/**
 * Animate landing gear retraction/deployment.
 * t = 0 → fully retracted (hidden), t = 1 → fully deployed (normal position).
 * Call each frame with a smoothly changing t value.
 */
export function setGearAnimT(group: THREE.Group, t: number, steeringRad = 0): void {
  const gear = group.getObjectByName('gear-group')
  if (!gear) return
  // Fully stowed: doors shut flush, so the clean belly skin is all there is.
  gear.visible = t > 0.005
  if (poseGear(gear, t, steeringRad)) return
  // Generic fallback mesh has no rig: raise the whole group into the fuselage.
  gear.position.y = (1 - t) * GEAR_RETRACT_RISE_M
}

/** Share of the travel the doors take at each end, before the legs move. */
export const GEAR_DOOR_PHASE = 0.25

/**
 * Pose an articulated gear (see AirframeBuilder.gear) for gear position `t`:
 * the first quarter of travel opens the doors, the rest swings the legs down.
 * Retraction is the same in reverse. Returns false when there is no rig.
 */
export function poseGear(gear: THREE.Object3D, t: number, steeringRad = 0): boolean {
  const doorT = Math.min(1, Math.max(0, t / GEAR_DOOR_PHASE))
  const legT = Math.min(1, Math.max(0, (t - GEAR_DOOR_PHASE) / (1 - GEAR_DOOR_PHASE)))
  // Ease the swing so legs start and lock gently, as hydraulic actuators do.
  const legEase = legT * legT * (3 - 2 * legT)
  let rigged = false
  gear.traverse(obj => {
    // Positive pedal turns the nose right, clockwise seen from above.
    if (obj.name === 'NoseSteering') obj.rotation.y = t >= 1 ? -steeringRad : 0
    const rig = obj.userData.gearRig as GearRig | undefined
    if (!rig) return
    rigged = true
    if (rig.kind === 'leg') {
      const stow = 1 - legEase
      obj.rotation.set(0, 0, (rig.twistZ ?? 0) * stow)
      obj.rotation[rig.axis] = rig.angle * stow
      obj.position.y = rig.baseY + rig.lift * stow
    } else if (rig.kind === 'axle') {
      obj.rotation.y = rig.angle * (1 - legEase)
    } else {
      obj.rotation.set(0, 0, 0)
      obj.rotation[rig.axis] = rig.angle * doorT
    }
  })
  return rigged
}

/** How far the gear group rises into the fuselage when stowed, metres. ContactHull uses the same travel. */
export const GEAR_RETRACT_RISE_M = 1.8

// ── Store mesh builder ──────────────────────────────────────────────────────

import type { WeaponCategory } from '../types/aircraft'
import { defaultMissileModelFor, hasMissileModel, missileModelFor } from '../weapons/MissileModels'
import { buildMunition, createMunitionMaterials, isSharedMunitionGeometry, munitionShape, pylonMesh, rackMesh, railMesh, type MunitionMaterials } from '../weapons/munitions/Munitions'
import { MUNITIONS, RAIL_H, rackPlaces, TUBES, type MunitionId } from '../weapons/munitions/MunitionShapes'

/** The model for a store that is not a missile; unknown ids get their category's usual one. */
function storeModel(category: WeaponCategory, weaponId: string | undefined): MunitionId | null {
  const own = weaponId !== undefined && Object.hasOwn(MUNITIONS, weaponId) ? weaponId as MunitionId : undefined
  switch (category) {
    case 'IR_MISSILE': case 'ARH_MISSILE': case 'AGM_MISSILE':
      return missileModelFor(hasMissileModel(weaponId) ? weaponId! : defaultMissileModelFor(category)!)
    case 'BOMB': return own ?? 'mk82'
    case 'LGB': return own ?? 'gbu12'
    case 'FUEL_TANK': return own ?? 'tank370'
    case 'ROCKET_POD': return 'lau131'
    case 'TGP_POD': return 'litening'
    case 'GUN_POD': return 'gunpod'
    default: return null
  }
}

const isMissile = (c: WeaponCategory) => c === 'IR_MISSILE' || c === 'ARH_MISSILE' || c === 'AGM_MISSILE'
/** Tanks hang forward of their station, clear of the flaps and gear. */
const TANK_FORWARD_M = 0.4

/** One store on its own: the munition, with a launch rail if it is a missile. Built nose +Z. */
function hangStore(category: WeaponCategory, id: MunitionId, weaponId: string | undefined, m: MunitionMaterials): THREE.Group {
  const g = new THREE.Group()
  const model = buildMunition(id, m)
  if (category === 'FUEL_TANK') model.position.z = TANK_FORWARD_M
  g.add(model)
  if (isMissile(category)) {
    const rail = railMesh(m, munitionShape(id).radius, munitionShape(id).length * 0.62)
    rail.position.z = 0.05
    g.add(rail)
  }
  if (category === 'ROCKET_POD') {
    // The rockets show in the tubes, and leave them one at a time.
    const round = weaponId === 'hydra70_wp' ? 'hydra70_wp' : 'hydra70_he'
    TUBES.forEach(([x, y], i) => {
      const rocket = buildMunition(round, m)
      rocket.position.set(x, y, 0.17)
      rocket.userData.stationRound = i
      g.add(rocket)
    })
  }
  return g
}

/** Everything in a store is modelled nose +Z; a jet's stations run along +X. */
const alongStation = (g: THREE.Group): THREE.Group => { const out = new THREE.Group(); g.rotation.y = Math.PI / 2; out.add(g); return out }

/**
 * Build the mesh for a store: the munition itself, its rail, pylon and rack.
 * The long axis runs along +X (forward), same as the aircraft fuselage.
 * `pylonM` (the hardpoint's centre-to-structure distance) adds a pylon from the
 * top of the store up to the wing or belly it hangs from.
 * Returns null for EMPTY.
 */
export function buildStoreMesh(
  category: WeaponCategory, pylonM?: number, weaponId?: string, capacity = 1,
): THREE.Group | null {
  const id = storeModel(category, weaponId)
  if (!id) return null
  // Own materials per store: damage tint mutates them per aircraft.
  const m = createMunitionMaterials()
  if (capacity > 1 && category !== 'ROCKET_POD') return buildRackMesh(category, id, pylonM, capacity, m)
  const g = hangStore(category, id, weaponId, m)
  const r = munitionShape(id).radius + (isMissile(category) ? RAIL_H : 0)
  if (pylonM !== undefined && pylonM > r) {
    const pylon = pylonMesh(m, r, pylonM, category === 'FUEL_TANK' ? 1.6 : 1.1, !isMissile(category))
    pylon.position.z = 0.1
    g.add(pylon)
  }
  const out = alongStation(g)
  // Rounds are counted among the store's own children.
  if (category === 'ROCKET_POD') for (const c of [...g.children]) if (typeof c.userData.stationRound === 'number') out.attach(c)
  return out
}

/** A multiple rack: the rack stays, and each round is its own child so it can go. */
function buildRackMesh(category: WeaponCategory, id: MunitionId, pylonM: number | undefined, capacity: number, m: MunitionMaterials): THREE.Group {
  const kind = category === 'AGM_MISSILE' ? 'maverick' : isMissile(category) ? 'missile' : 'bomb'
  const r = munitionShape(id).radius + (isMissile(category) ? RAIL_H : 0)
  const out = alongStation(rackMesh(m, kind, capacity, r, pylonM ?? 0, kind === 'missile' ? 1.3 : 1.7))
  rackPlaces(kind, capacity).forEach((place, i) => {
    const round = alongStation(hangStore(category, id, undefined, m))
    round.position.set(0, place.y, -place.x)
    round.rotation.x = place.roll * Math.PI / 180
    round.userData.stationRound = i
    out.add(round)
  })
  return out
}

export function setStoreMeshRounds(group: THREE.Group, remaining: number): void {
  for (const child of group.children) {
    if (typeof child.userData.stationRound === 'number') child.visible = child.userData.stationRound < remaining
  }
}

export function disposeStoreMesh(group: THREE.Group): void {
  const geometry = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    if (!isSharedMunitionGeometry(object.geometry)) geometry.add(object.geometry)
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material)
  })
  for (const owned of geometry) owned.dispose()
  for (const owned of materials) owned.dispose()
}

// ── Distant LOD mesh ────────────────────────────────────────────────────────

/**
 * Simplified aircraft silhouette for LOD beyond ~5 km.
 * Per-type shapes preserve twin-tail, single-tail, and wide-body distinctions.
 */
export function buildDistantAircraftMesh(aircraftId: string, nation: 'USA' | 'RUS'): THREE.Group {
  if (aircraftId === 'b738') return buildDistantAirliner()
  const g = new THREE.Group()
  const baseColor = nation === 'USA' ? 0x5a6678 : 0x778866
  const mat = new THREE.MeshStandardMaterial({
    color: baseColor, metalness: 0.2, roughness: 0.8, emissive: 0x000000,
  })

  const isFlanker = aircraftId === 'su27' || aircraftId === 'su35' || aircraftId === 'su57'
  const isStealth = aircraftId === 'f22' || aircraftId === 'f35a' || aircraftId === 'su57'
  const isSingleTail = aircraftId === 'f16c'
  const isWideTwin = aircraftId === 'mig29' || aircraftId === 'su57'

  const fuseLen = isFlanker ? 11 : isStealth && aircraftId !== 'f35a' ? 10.5 : 9
  const fuse = new THREE.Mesh(new THREE.BoxGeometry(fuseLen, 0.7, isWideTwin ? 1.1 : 0.9), mat)
  fuse.castShadow = true
  g.add(fuse)

  const wingSpan = isFlanker ? 9.0 : aircraftId === 'f22' ? 8.5 : 7.5
  const wingSweep = isStealth ? 1.2 : 0.5
  // Two halves (local +Z is the right wing) so a wing lost in combat can go
  // missing on the distant model too.
  for (const side of [1, -1] as const) {
    const half = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.12, wingSpan / 2), mat)
    half.name = side > 0 ? 'RightWing' : 'LeftWing'
    half.position.set(wingSweep, -0.05, side * wingSpan / 4)
    half.castShadow = true
    g.add(half)
  }

  if (isSingleTail) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.4, 0.12), mat)
    tail.name = 'VerticalTail'
    tail.position.set(-fuseLen / 2 + 0.8, 0.65, 0)
    tail.castShadow = true
    g.add(tail)
  } else {
    const tailSpacing = isWideTwin ? 0.55 : 0.35
    for (const side of [1, -1] as const) {
      const tail = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 0.12), mat)
      tail.name = side > 0 ? 'RightVerticalTail' : 'LeftVerticalTail'
      tail.position.set(-fuseLen / 2 + 0.8, 0.55, side * tailSpacing)
      if (aircraftId === 'fa18c' || aircraftId === 'f22' || aircraftId === 'f35a') {
        tail.rotation.x = side * 0.3
      }
      tail.castShadow = true
      g.add(tail)
    }
  }

  g.rotation.y = Math.PI / 2
  return g
}

/** The 737 from far off: white tube, swept wings, two engines and a blue fin. */
function buildDistantAirliner(): THREE.Group {
  const g = new THREE.Group()
  const paint = (color: number) => new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.6 })
  const white = paint(0xe8ebed), grey = paint(0xb6bdc3), blue = paint(0x153f86)
  const box = (name: string, mat: THREE.Material, size: [number, number, number], at: [number, number, number], parent: THREE.Object3D = g) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat)
    mesh.name = name
    mesh.position.set(...at)
    mesh.castShadow = true
    parent.add(mesh)
    return mesh
  }
  addCylX(g, white, 1.2, 1.9, 5, 15.5, 0, 0, 10)
  addCylX(g, white, 1.9, 1.9, 21, 2.5, 0.2, 0, 10)
  addCylX(g, white, 1.9, 0.3, 11.5, -13.75, 0.5, 0, 10)
  for (const side of [1, -1] as const) {
    const label = side > 0 ? 'Right' : 'Left'
    // Hung from a point on the centreline, so the sweep turns about the root.
    const wing = new THREE.Group()
    wing.name = `${label}Wing`
    wing.rotation.y = side * 0.43
    g.add(wing)
    box(`${label}WingPanel`, grey, [3.2, 0.3, 18.5], [-0.4, -0.2, side * 9.6], wing)
    box(`${label}Nacelle`, blue, [4.2, 1.9, 1.9], [4.4, -1.4, side * 4.83])
    box(`${label}Tailplane`, grey, [2.2, 0.2, 6.6], [-17, 1.4, side * 3.6])
  }
  box('VerticalTail', blue, [4, 7, 0.4], [-17, 5.4, 0])
  g.rotation.y = Math.PI / 2
  return g
}
