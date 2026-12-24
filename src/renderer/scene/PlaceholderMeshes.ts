import { getAircraftById } from '../data/aircraft/catalog'
import * as THREE from 'three'
import type { GearRig } from '../aircraftmodels/core/AirframeKit'
import { F15CExterior } from '../aircraftmodels/f15c/F15CExterior'
import { F16CExterior } from '../aircraftmodels/f16c/F16CExterior'
import { getJetVariant, type JetVariant } from '../aircraftmodels/core/jetVariant'
import type { DetailedJetId } from '../aircraftmodels/core/JetSpecs'
import { A10CExterior } from '../aircraftmodels/a10c/A10CExterior'
import { F22ARaptorExterior } from '../aircraftmodels/f22a-raptor/F22ARaptorExterior'
import { F35AExterior } from '../aircraftmodels/f35a/F35AExterior'
import { MiG29AExterior } from '../aircraftmodels/mig29a/MiG29AExterior'
import { Su27Exterior } from '../aircraftmodels/su27/Su27Exterior'
import { Su35SExterior } from '../aircraftmodels/su35s/Su35SExterior'
import { Su57Exterior } from '../aircraftmodels/su57/Su57Exterior'
import { ProceduralAirframe } from '../aircraftmodels/core/AirframeKit'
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
  nWheel.position.set(noseX, bellyY - strutH - wheelR, 0)
  gear.add(nWheel)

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
function buildV2Exterior(ext: ProceduralAirframe): THREE.Group {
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

  g.rotation.y = Math.PI / 2
  return g
}

// ── Roster builders ─────────────────────────────────────────────────────────
// Each exterior is a ProceduralAirframe at real-world scale (see aircraftmodels/);
// nozzle anchors come from the model's own nozzle meshes.
const EXTERIORS: Record<DetailedJetId, (o: { landingGearDown: boolean; variant: JetVariant }) => ProceduralAirframe> = {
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
}

/** A type's exterior on its own, gear down (also used by the Blender export). */
export function createExterior(id: DetailedJetId, variant: JetVariant = getJetVariant()): ProceduralAirframe {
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
  const exterior = createExterior(aircraftId as DetailedJetId)
  const offset = getAircraftById(aircraftId)?.gunMuzzleBodyM
  if (offset) {
    const anchor = new THREE.Object3D()
    anchor.name = 'cannon-muzzle'
    const port = exterior.getObjectByName('GunPort')
    const bulge = exterior.getObjectByName('GunBulge')
    const cached = cannonStations.get(aircraftId)
    if (cached) anchor.position.copy(cached)
    else if (port || bulge) {
      const bounds = new THREE.Box3().setFromObject((port ?? bulge)!)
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
    if (!cached) cannonStations.set(aircraftId, anchor.position.clone())
    if (!port && !bulge) {
      const lip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 6), new THREE.MeshStandardMaterial({ color: 0x302e2c }))
      lip.scale.set(1, 0.5, 1.5)
      lip.position.copy(anchor.position)
      lip.position.z += 0.1
      exterior.add(lip)
    }
    exterior.add(anchor)
  }
  return buildV2Exterior(exterior)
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
export function setGearAnimT(group: THREE.Group, t: number): void {
  const gear = group.getObjectByName('gear-group')
  if (!gear) return
  // Fully stowed: doors shut flush, so the clean belly skin is all there is.
  gear.visible = t > 0.005
  if (poseGear(gear, t)) return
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
export function poseGear(gear: THREE.Object3D, t: number): boolean {
  const doorT = Math.min(1, Math.max(0, t / GEAR_DOOR_PHASE))
  const legT = Math.min(1, Math.max(0, (t - GEAR_DOOR_PHASE) / (1 - GEAR_DOOR_PHASE)))
  // Ease the swing so legs start and lock gently, as hydraulic actuators do.
  const legEase = legT * legT * (3 - 2 * legT)
  let rigged = false
  gear.traverse(obj => {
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
import { buildMissileModel, createMissileModelMaterials, defaultMissileModelFor, hasMissileModel, isSharedMissileGeometry, missileModelLength, missileModelRadius } from '../weapons/MissileModels'

/** Body radius of each store mesh (m), for sizing the pylon above it. */
const STORE_RADIUS: Partial<Record<WeaponCategory, number>> = {
  IR_MISSILE: 0.09, ARH_MISSILE: 0.12, AGM_MISSILE: 0.2, LGB: 0.22, BOMB: 0.22, FUEL_TANK: 0.25, GUN_POD: 0.175,
}

/**
 * Build a recognisable store mesh for the given weapon category; missiles use
 * the per-weapon model from MissileModels when `weaponId` names one.
 * The long axis of the store runs along +X (forward), same as aircraft fuselage.
 * `pylonM` (the hardpoint's centre-to-structure distance) adds a pylon from the
 * top of the store up to the wing or belly it hangs from.
 * Returns null for EMPTY.
 */
export function buildStoreMesh(
  category: WeaponCategory, pylonM?: number, weaponId?: string, capacity = 1,
): THREE.Group | null {
  if (capacity > 1 && category !== 'ROCKET_POD') return buildRackMesh(category, pylonM, weaponId, capacity)
  const g = new THREE.Group()
  let storeR: number | undefined
  switch (category) {
    case 'IR_MISSILE':
    case 'ARH_MISSILE':
    case 'AGM_MISSILE': {
      const id = hasMissileModel(weaponId) ? weaponId! : defaultMissileModelFor(category)!
      // Own materials per store: damage tint mutates them per aircraft.
      const model = buildMissileModel(id, createMissileModelMaterials())
      model.rotation.y = Math.PI / 2 // model nose +Z → store forward +X
      g.add(model)
      storeR = missileModelRadius(id)
      if (category !== 'AGM_MISSILE') {
        // Launch rail (LAU-7/-127 style) along the top of the missile.
        const len = missileModelLength(id) * 0.55
        const railMat = new THREE.MeshStandardMaterial({ color: 0x6e7479, metalness: 0.35, roughness: 0.6 })
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.08), railMat)
        rail.name = 'Rail'
        rail.position.set(0.05, storeR + 0.035, 0)
        rail.castShadow = true
        g.add(rail)
        storeR += 0.07
      }
      break
    }
    case 'LGB':
    case 'BOMB': {
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x334433, metalness: 0.3, roughness: 0.75 })
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.8, 8), bodyMat)
      body.rotation.z = -Math.PI / 2
      body.castShadow = true
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 8), bodyMat)
      nose.rotation.z = -Math.PI / 2
      nose.position.x = 1.7
      nose.castShadow = true
      // Tail fin group
      const finMat = new THREE.MeshStandardMaterial({ color: 0x556655, metalness: 0.3, roughness: 0.7 })
      for (let i = 0; i < 4; i++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.015, 0.35), finMat)
        fin.rotation.x = i * (Math.PI / 2)
        fin.position.x = -1.1
        g.add(fin)
      }
      g.add(body, nose)
      break
    }
    case 'FUEL_TANK': {
      const mat = new THREE.MeshStandardMaterial({ color: 0x999988, metalness: 0.4, roughness: 0.6 })
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 4.5, 10), mat)
      body.rotation.z = -Math.PI / 2
      body.castShadow = true
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.8, 10), mat)
      nose.rotation.z = -Math.PI / 2
      nose.position.x = 2.65
      nose.castShadow = true
      g.add(body, nose)
      break
    }
    case 'ROCKET_POD':
    case 'TGP_POD': {
      const material = new THREE.MeshStandardMaterial({ color: 0x555c62, roughness: 0.7 })
      const geometry = category === 'TGP_POD'
        ? new THREE.CapsuleGeometry(0.13, 1.05, 4, 8)
        : new THREE.CylinderGeometry(0.15, 0.15, 1.2, 10)
      const pod = new THREE.Mesh(geometry, material)
      pod.rotation.z = -Math.PI / 2
      pod.castShadow = true
      g.add(pod)
      storeR = 0.13
      break
    }
    case 'GUN_POD': {
      const mat = new THREE.MeshStandardMaterial({ color: 0x445544, metalness: 0.4, roughness: 0.65 })
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 0.35), mat)
      body.castShadow = true
      g.add(body)
      break
    }
    case 'EMPTY':
    default:
      return null
  }
  const r = storeR ?? STORE_RADIUS[category] ?? 0.15
  if (pylonM !== undefined && pylonM > r) {
    // Pylon runs from inside the store body up into the structure above it.
    const h = pylonM - r + 0.08
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x7a8085, metalness: 0.3, roughness: 0.7 })
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(category === 'FUEL_TANK' ? 1.6 : 1.1, h, 0.07), pylonMat)
    pylon.name = 'Pylon'
    pylon.position.set(0.1, r - 0.04 + h / 2, 0)
    pylon.castShadow = true
    g.add(pylon)
  }
  return g
}

/** Keep the fictional rack visible and remove only individual round meshes. */
function buildRackMesh(category: WeaponCategory, pylonM: number | undefined, weaponId: string | undefined, capacity: number): THREE.Group {
  const group = new THREE.Group()
  const height = Math.max(pylonM ?? 0, 0.12)
  const material = new THREE.MeshStandardMaterial({ color: 0x737a7d, roughness: 0.65 })
  const adapter = new THREE.Mesh(new THREE.BoxGeometry(0.8, height, 0.16), material)
  adapter.position.y = height / 2
  adapter.name = 'Rack'
  adapter.castShadow = true
  group.add(adapter)
  for (let index = 0; index < capacity; index++) {
    const round = buildStoreMesh(category, undefined, weaponId)
    if (!round) continue
    const middle = capacity === 3 && index === 1
    round.position.set(0, middle ? -0.40 : -0.22, (index - (capacity - 1) / 2) * (capacity === 3 ? 0.29 : 0.58))
    round.userData.stationRound = index
    group.add(round)
  }
  return group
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
    if (!isSharedMissileGeometry(object.geometry)) geometry.add(object.geometry)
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
