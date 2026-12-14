import * as THREE from 'three'
import type { GroundTargetSpec } from '../types/groundTarget'

/**
 * Low-poly models for ground targets.
 *
 * Local frame: +Y up, forward is -Z. That is the direction a GroundTarget's
 * `mesh.rotation.y = -heading` turns onto its heading (Three's -Z is north), so
 * the hull of anything that moves points the way it is going.
 */
export interface GroundTargetModel {
  group: THREE.Group
  /** Spins continuously (search radar). */
  radarPivot: THREE.Object3D | null
  /** Yaws toward the target; its barrel points down local -Z. */
  turretPivot: THREE.Object3D | null
}

type Mat = THREE.Material

function std(color: number, roughness = 0.85, metalness = 0.15): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness })
}

function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}

/** Box sized width (x) × height (y) × length (z), centred at the given point. */
function box(parent: THREE.Object3D, w: number, h: number, l: number, mat: Mat, x = 0, y = 0, z = 0): THREE.Mesh {
  return add(parent, new THREE.BoxGeometry(w, h, l), mat, x, y, z)
}

/** Cylinder whose axis runs along local X (wheels seen from the side). */
function wheel(parent: THREE.Object3D, r: number, width: number, mat: Mat, x: number, y: number, z: number): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r, r, width, 12)
  g.rotateZ(Math.PI / 2)
  return add(parent, g, mat, x, y, z)
}

/** Cylinder whose axis runs along local -Z (barrels), starting at z and extending forward. */
function barrel(parent: THREE.Object3D, r: number, len: number, mat: Mat, x: number, y: number, z: number): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r, r, len, 10)
  g.rotateX(Math.PI / 2)
  return add(parent, g, mat, x, y, z - len / 2)
}

// ── SA-10 battery ─────────────────────────────────────────────────────────────

/** Eight-wheel truck chassis with a cab at the front. Returns the bed height. */
function truck(parent: THREE.Object3D, length: number, width: number, body: Mat, tyre: Mat, dark: Mat): number {
  const axles = 4
  const wheelR = 0.7
  const bedY = wheelR * 2 + 0.1
  box(parent, width * 0.8, 0.5, length, dark, 0, wheelR + 0.35, 0)
  for (let i = 0; i < axles; i++) {
    const z = -length * 0.36 + (i < 2 ? i * 1.6 : length * 0.5 + (i - 2) * 1.6)
    for (const side of [-1, 1]) wheel(parent, wheelR, 0.55, tyre, side * (width / 2 - 0.25), wheelR, z)
  }
  // Split twin cabs either side of the engine, as on the MAZ-543.
  const cabZ = -length / 2 + 1.1
  for (const side of [-1, 1]) box(parent, width * 0.32, 1.5, 2.2, body, side * width * 0.33, bedY + 0.55, cabZ)
  box(parent, width * 0.3, 1.0, 2.2, dark, 0, bedY + 0.3, cabZ)
  // Windows
  const glass = std(0x1a2228, 0.2, 0.6)
  for (const side of [-1, 1]) box(parent, width * 0.28, 0.5, 0.05, glass, side * width * 0.33, bedY + 0.9, cabZ - 1.12)
  return bedY
}

/** Transporter-erector-launcher with four canisters raised for launch. */
function samTEL(parent: THREE.Object3D, length: number, width: number, body: Mat, tyre: Mat, dark: Mat): void {
  const bedY = truck(parent, length, width, body, tyre, dark)
  box(parent, width * 0.9, 0.6, length * 0.68, body, 0, bedY, length * 0.12)
  // Canisters hinge at the rear of the bed and stand near-vertical.
  const erector = new THREE.Group()
  erector.position.set(0, bedY + 0.3, length / 2 - 0.4)
  erector.rotation.x = 0.1    // lean slightly back over the tailgate
  parent.add(erector)
  const canLen = 7.4
  const canMat = std(0x56603f)
  for (let i = 0; i < 4; i++) {
    const cx = (i % 2 === 0 ? -1 : 1) * 0.5
    const cz = (i < 2 ? -1 : 1) * 0.5 - 0.6
    const c = add(erector, new THREE.CylinderGeometry(0.42, 0.42, canLen, 12), canMat, cx, canLen / 2, cz)
    // Dark end caps make the canisters read as tubes from above.
    add(c, new THREE.CylinderGeometry(0.43, 0.43, 0.15, 12), dark, 0, canLen / 2, 0)
  }
  // Erector frame struts back to the bed.
  for (const side of [-1, 1]) {
    const strut = box(erector, 0.18, 4.5, 0.18, dark, side * 1.05, 2.0, -1.6)
    strut.rotation.x = 0.45
  }
}

/** Search radar: back-to-back planar array on a tall mast, spinning. */
function samRadar(parent: THREE.Object3D, body: Mat, tyre: Mat, dark: Mat): THREE.Object3D {
  const bedY = truck(parent, 8, 2.8, body, tyre, dark)
  box(parent, 2.4, 1.6, 4.5, body, 0, bedY + 0.8, 1.2)   // equipment shelter
  add(parent, new THREE.CylinderGeometry(0.25, 0.35, 7, 8), dark, 0, bedY + 1.6 + 3.5, 1.2)
  const pivot = new THREE.Group()
  pivot.position.set(0, bedY + 1.6 + 7, 1.2)
  parent.add(pivot)
  const panelMat = std(0x8a8f86, 0.6, 0.35)
  const panel = box(pivot, 5.2, 3.2, 0.35, panelMat, 0, 1.4, 0)
  panel.rotation.x = -0.25
  // Grid lines on the face so it reads as an array rather than a billboard.
  for (let i = -2; i <= 2; i++) box(panel, 0.05, 3.1, 0.4, dark, i * 1.0, 0, 0)
  box(pivot, 0.9, 0.9, 0.9, dark, 0, 0, 0)
  return pivot
}

/** Low earth berm on three sides of a vehicle position. */
function revetment(parent: THREE.Object3D, w: number, l: number, x: number, z: number, mat: Mat): void {
  const h = 1.6
  const t = 2.2
  for (const side of [-1, 1]) box(parent, t, h, l, mat, x + side * (w / 2 + t / 2), h / 2, z)
  add(parent, new THREE.BoxGeometry(w + t * 2, h, t), mat, x, h / 2, z + l / 2 + t / 2)
}

function buildSamSite(spec: GroundTargetSpec): GroundTargetModel {
  const group = new THREE.Group()
  const body = std(spec.meshColor)
  const tyre = std(0x1b1b1b, 0.95, 0)
  const dark = std(0x2c2f28, 0.7, 0.4)
  const earth = std(0x5d5440, 1, 0)
  const { lengthM, widthM } = spec.meshSize

  // The launcher the site is scored on sits at the entity's position.
  samTEL(group, lengthM, widthM, body, tyre, dark)
  revetment(group, widthM + 2, lengthM + 2, 0, 0.5, earth)

  // A second launcher and the radar truck spread out around it.
  const tel2 = new THREE.Group()
  tel2.position.set(-16, 0, 6)
  tel2.rotation.y = 0.35
  group.add(tel2)
  samTEL(tel2, lengthM, widthM, body, tyre, dark)
  revetment(group, widthM + 2, lengthM + 2, -16, 6.5, earth)

  const radarTruck = new THREE.Group()
  radarTruck.position.set(15, 0, 9)
  radarTruck.rotation.y = -0.2
  group.add(radarTruck)
  const radarPivot = samRadar(radarTruck, body, tyre, dark)

  // Command post shelter and generator.
  box(group, 2.6, 2.4, 6, body, 4, 1.2, 22)
  box(group, 1.8, 1.4, 2.6, dark, 0, 0.7, 22)

  return { group, radarPivot, turretPivot: null }
}

// ── T-90 ──────────────────────────────────────────────────────────────────────

function buildTank(spec: GroundTargetSpec): GroundTargetModel {
  const group = new THREE.Group()
  const body = std(spec.meshColor)
  const track = std(0x222222, 0.95, 0.2)
  const dark = std(0x1a1a1a, 0.4, 0.8)
  const { lengthM: L, widthM: W } = spec.meshSize
  const hullW = W * 0.68
  const trackW = (W - hullW) / 2 + 0.15

  // Hull: a low box with a sloped glacis wedge at the front.
  box(group, hullW, 0.95, L * 0.92, body, 0, 0.95, 0.15)
  const glacis = box(group, hullW, 0.3, 1.6, body, 0, 1.1, -L / 2 + 0.55)
  glacis.rotation.x = -0.35
  // Fenders over the tracks.
  box(group, W, 0.12, L, body, 0, 1.45, 0)
  // Tracks and road wheels.
  for (const side of [-1, 1]) {
    const x = side * (W / 2 - trackW / 2)
    box(group, trackW, 0.95, L * 0.95, track, x, 0.55, 0)
    for (let i = 0; i < 6; i++) wheel(group, 0.36, 0.1, dark, side * (W / 2 + 0.02), 0.42, -L * 0.36 + i * (L * 0.72 / 5))
    // Drive sprocket at the rear, idler at the front.
    wheel(group, 0.32, 0.1, dark, side * (W / 2 + 0.02), 0.75, L * 0.44)
    wheel(group, 0.3, 0.1, dark, side * (W / 2 + 0.02), 0.75, -L * 0.44)
  }
  // Engine deck detail.
  box(group, hullW * 0.8, 0.15, L * 0.28, dark, 0, 1.5, L * 0.32)

  // Turret: low faceted cone, set a little forward of centre.
  const turret = new THREE.Group()
  turret.position.set(0, 1.5, -0.15)
  group.add(turret)
  add(turret, new THREE.CylinderGeometry(1.05, 1.4, 0.72, 8), body, 0, 0.36, 0)
  // Wedge-shaped front armour ("eyebrows") either side of the gun.
  for (const side of [-1, 1]) {
    const brow = box(turret, 0.75, 0.42, 0.9, body, side * 0.6, 0.42, -1.1)
    brow.rotation.y = side * 0.35
  }
  box(turret, 0.45, 0.45, 0.6, dark, 0, 0.42, -1.25)             // mantlet
  barrel(turret, 0.09, 5.2, dark, 0, 0.42, -1.4)
  barrel(turret, 0.15, 0.7, dark, 0, 0.42, -3.6)                 // fume extractor
  add(turret, new THREE.CylinderGeometry(0.32, 0.36, 0.3, 10), body, 0.45, 0.85, 0.25)   // cupola
  box(turret, 0.25, 0.22, 0.35, dark, -0.55, 0.8, -0.1)          // gunner's sight
  box(turret, 1.6, 0.35, 0.7, body, 0, 0.35, 1.3)                // bustle stowage
  return { group, radarPivot: null, turretPivot: turret }
}

// ── Frigate ───────────────────────────────────────────────────────────────────

function hullGeometry(length: number, beam: number, depth: number): THREE.BufferGeometry {
  // Plan view in (x = across, y = along, bow at +y). Extruded upward below.
  const half = length / 2
  const b = beam / 2
  const s = new THREE.Shape()
  s.moveTo(-b * 0.92, -half)
  s.lineTo(b * 0.92, -half)
  s.lineTo(b, -half * 0.4)
  s.lineTo(b, half * 0.15)
  s.quadraticCurveTo(b * 0.95, half * 0.75, 0, half)
  s.quadraticCurveTo(-b * 0.95, half * 0.75, -b, half * 0.15)
  s.lineTo(-b, -half * 0.4)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 })
  // Shape +y → -z (forward), extrude depth → +y (up).
  g.rotateX(-Math.PI / 2)
  return g
}

function buildFrigate(spec: GroundTargetSpec): GroundTargetModel {
  const group = new THREE.Group()
  // Haze grey: the catalog colour lifted so the hull reads against the sea.
  const grey = std(new THREE.Color(spec.meshColor).lerp(new THREE.Color(0xb8c0c8), 0.45).getHex(), 0.7, 0.3)
  const light = std(0x6d7883, 0.7, 0.3)
  const dark = std(0x23292e, 0.6, 0.5)
  const deck = std(0x3b4248, 0.9, 0.1)
  const { lengthM: L, widthM: B } = spec.meshSize
  const draft = 4
  const freeboard = 7

  add(group, hullGeometry(L, B, draft + freeboard), grey, 0, -draft, 0)
  // Boot-topping band at the waterline.
  add(group, hullGeometry(L * 1.002, B * 1.01, 0.8), dark, 0, -0.4, 0)
  // Deck surface, a hair above the hull top.
  add(group, hullGeometry(L * 0.99, B * 0.97, 0.1), deck, 0, freeboard, 0)

  const d = freeboard
  // Main superstructure block and hangar.
  box(group, B * 0.72, 7, L * 0.3, light, 0, d + 3.5, L * 0.06)
  box(group, B * 0.8, 6, L * 0.14, light, 0, d + 3, L * 0.26)      // hangar
  box(group, B * 0.66, 3.2, L * 0.1, light, 0, d + 8.6, -L * 0.06)  // bridge
  for (const side of [-1, 1]) box(group, 0.2, 1, L * 0.09, dark, side * B * 0.33, d + 8.8, -L * 0.06)  // bridge windows
  box(group, B * 0.66, 0.15, 0.2, dark, 0, d + 8.8, -L * 0.112)

  // Funnel, slightly raked.
  const funnel = box(group, B * 0.32, 6, 7, light, 0, d + 9.5, L * 0.12)
  funnel.rotation.x = 0.08
  box(group, B * 0.3, 0.6, 6.6, dark, 0, d + 12.6, L * 0.125)

  // Mast with a spinning air-search radar.
  add(group, new THREE.CylinderGeometry(0.6, 1.1, 12, 8), light, 0, d + 16, -L * 0.02)
  box(group, 9, 0.3, 0.3, dark, 0, d + 18, -L * 0.02)               // yardarm
  const radar = new THREE.Group()
  radar.position.set(0, d + 22.5, -L * 0.02)
  group.add(radar)
  box(radar, 5.5, 2.2, 0.4, dark, 0, 0.9, 0)
  add(radar, new THREE.CylinderGeometry(0.3, 0.3, 1, 8), dark, 0, -0.3, 0)

  // Forward gun mount and VLS block.
  const gun = new THREE.Group()
  gun.position.set(0, d, -L * 0.33)
  group.add(gun)
  add(gun, new THREE.CylinderGeometry(2.2, 2.4, 0.6, 12), light, 0, 0.3, 0)
  const shield = box(gun, 3.4, 2.2, 4.4, light, 0, 1.6, 0.2)
  shield.rotation.x = 0.12
  barrel(gun, 0.18, 6.2, dark, 0, 1.6, -1.8)
  box(group, B * 0.5, 0.6, 8, dark, 0, d + 0.3, -L * 0.2)
  for (let i = 0; i < 4; i++) box(group, B * 0.48, 0.05, 0.15, light, 0, d + 0.62, -L * 0.2 - 3 + i * 2)

  // CIWS on the hangar roof.
  add(group, new THREE.CylinderGeometry(0.9, 1.1, 1.4, 10), light, 0, d + 6.7, L * 0.25)
  add(group, new THREE.SphereGeometry(0.9, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), light, 0, d + 7.4, L * 0.25)

  // Flight deck marking at the stern.
  const pad = new THREE.Mesh(new THREE.RingGeometry(4.2, 4.6, 24), std(0xdddddd, 0.9, 0))
  pad.rotation.x = -Math.PI / 2
  pad.position.set(0, d + 0.12, L * 0.41)
  group.add(pad)

  return { group, radarPivot: radar, turretPivot: null }
}

// ── Hardened aircraft shelter ─────────────────────────────────────────────────

function buildShelter(spec: GroundTargetSpec): GroundTargetModel {
  const group = new THREE.Group()
  const concrete = std(spec.meshColor, 0.95, 0)
  const darker = std(new THREE.Color(spec.meshColor).multiplyScalar(0.8).getHex(), 0.95, 0.05)
  const steel = std(0x5a5e60, 0.6, 0.6)
  const { lengthM: L, widthM: W, heightM: H } = spec.meshSize
  const r = W / 2

  // Arched roof: half cylinder lying along Z, closed at both ends, squashed to height.
  const arch = new THREE.CylinderGeometry(r, r, L, 20, 1, false, Math.PI / 2, Math.PI)
  arch.rotateX(Math.PI / 2)
  const shell = add(group, arch, concrete, 0, 0, 0)
  shell.scale.y = H / r
  // Thicker ribs so the arch reads at range.
  for (let i = 0; i <= 4; i++) {
    const rib = new THREE.TorusGeometry(r + 0.08, 0.14, 6, 20, Math.PI)
    const m = add(group, rib, darker, 0, 0, -L / 2 + (i * L) / 4)
    m.scale.y = H / r
  }
  // Front blast doors with a centre seam, and the rear exhaust wall.
  const door = new THREE.CylinderGeometry(r * 0.92, r * 0.92, 0.5, 20, 1, false, Math.PI / 2, Math.PI)
  door.rotateX(Math.PI / 2)
  const doorMesh = add(group, door, steel, 0, 0, -L / 2 - 0.2)
  doorMesh.scale.y = H / r
  box(group, 0.15, H * 0.9, 0.6, darker, 0, H * 0.45, -L / 2 - 0.45)
  box(group, W * 0.5, H * 0.4, 1.2, darker, 0, H * 0.2, L / 2 + 0.6)
  // Concrete apron in front.
  box(group, W * 1.3, 0.2, L * 0.6, std(0x7a7a76, 1, 0), 0, 0.1, -L / 2 - L * 0.3)
  return { group, radarPivot: null, turretPivot: null }
}

export function buildGroundTargetModel(spec: GroundTargetSpec): GroundTargetModel {
  switch (spec.category) {
    case 'SAM_SITE': return buildSamSite(spec)
    case 'ARMOR':    return buildTank(spec)
    case 'SHIP':     return buildFrigate(spec)
    case 'STRUCTURE':return buildShelter(spec)
  }
}
