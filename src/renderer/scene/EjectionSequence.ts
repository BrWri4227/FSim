import * as THREE from 'three'
import { cloneUnclipped } from './ClonedMaterial'
import { getTerrainHeightAtNED } from './Terrain'
import type { PoseVisitor } from './DrawPoses'
import { getTrailFields, layMissileSmoke, PathEmitter, type TrailFields } from './TrailSmoke'
import { getWeather } from '../physics/WeatherState'
import { nedToThree, quatRotateVec } from '../utils/MathUtils'

/**
 * The pilot's ride out of the jet: canopy jettison, catapult and rocket, the
 * parachute opening, and the descent to the ground in the seat.
 *
 * Purely local and visual — the sortie's outcome only waits on it. Stepped on
 * the fixed physics tick (like {@link JettisonedStores}), so pausing freezes it.
 *
 * Positions are in Three.js world space (x = east, y = up, z = south).
 */

type Vec3 = [number, number, number]
type Quat = [number, number, number, number]

const G = 9.81

// ── Timeline (seconds after the handle is pulled) ────────────────────────────
/** Canopy goes first; the seat fires once it is clear. */
export const CATAPULT_AT_SEC = 0.3
/** Catapult stroke: instantaneous gain along the rails (m/s). */
const CATAPULT_KICK_MS = 12
/** Under-seat rocket: acceleration (m/s²) and burn time. */
const ROCKET_ACCEL = 9 * G
const ROCKET_BURN_SEC = 0.35
/** Earliest the main chute is pulled, and the fastest airspeed it is pulled at. */
const CHUTE_EARLIEST_SEC = CATAPULT_AT_SEC + ROCKET_BURN_SEC + 0.85
const CHUTE_MAX_DEPLOY_MS = 95
/** Pulled regardless after this, however fast the seat is still going. */
const CHUTE_LATEST_SEC = 4
/** From pull to a fully open canopy. */
const CHUTE_INFLATE_SEC = 1.1

// ── Aerodynamics ─────────────────────────────────────────────────────────────
/** Seat + pilot drag factor k in a = -k·ρ·|v|·v: ~59 m/s terminal at sea level. */
const SEAT_DRAG_K = 0.0028
/** Open canopy: ~6.5 m/s steady descent. */
const CHUTE_DRAG_K = G / (6.5 * 6.5)
/** Opening shock limit; real seats reef the canopy to keep it near this. */
const MAX_DECEL = 16 * G

// ── Landing ──────────────────────────────────────────────────────────────────
/** Seat centre above the ground when sitting on it. */
const SEAT_GROUND_CLEARANCE_M = 0.45
/** Anything harder than this (m/s) is not a parachute landing. */
const SURVIVABLE_IMPACT_MS = 12
const SURVIVABLE_INFLATION = 0.85
/** How long the landing (or the impact) is held on screen before it is over. */
const LANDED_HOLD_SEC = 2.2
const IMPACT_HOLD_SEC = 1.2

// ── Descent cut ──────────────────────────────────────────────────────────────
/**
 * A real descent from altitude takes many minutes. After this long under an
 * open canopy, a fade-to-black cut drops the pilot to {@link CUT_TO_AGL_M} and
 * the last few seconds play out in real time.
 */
const CUT_AFTER_SEC = 5
const CUT_MIN_AGL_M = 160
const CUT_TO_AGL_M = 60
const CUT_FADE_OUT_SEC = 0.45
const CUT_JUMP_AT_SEC = 0.55
const CUT_END_SEC = 1.2

/** Canopy glass: light and broad, so it stops quickly and flutters away. */
const CANOPY_KICK_MS = 18
const CANOPY_DRAG_K = 0.006
const CANOPY_LIFE_SEC = 25

export type EjectionPhase = 'canopy' | 'rocket' | 'freefall' | 'chute' | 'landed' | 'impact'
export type EjectionOutcome = 'survived' | 'killed'

export interface EjectionStart {
  /** Jet position, velocity and attitude at the pull (NED, body→NED quaternion). */
  positionNED: Vec3
  velocityNED: Vec3
  attitudeQuat: Quat
  /** Pilot's eye in the body frame (x fwd, y right, z down), metres. */
  pilotEyePointM: Vec3
  /**
   * The jet's own canopy, already placed in world space. The sequence takes a
   * copy and flies it away; the caller hides the original. Null builds a
   * generic bubble.
   */
  canopy?: { source: THREE.Object3D; position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 } | null
}

function nedVecToThree(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v[1], -v[2], -v[0])
}

function groundYAt(p: THREE.Vector3): number {
  return getTerrainHeightAtNED([-p.z, p.x, -p.y])
}

/** Air density relative to sea level (exponential atmosphere). */
function densityRatio(altM: number): number {
  return Math.exp(-Math.max(0, altM) / 9000)
}

const smooth01 = (x: number): number => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const _UP = new THREE.Vector3(0, 1, 0)

/** Orientation whose +Y is `up` and whose −Z faces as close to `fwd` as `up` allows. */
function basisQuat(up: THREE.Vector3, fwd: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const y = up.clone().normalize()
  let back = fwd.clone().multiplyScalar(-1)
  back.addScaledVector(y, -back.dot(y))
  if (back.lengthSq() < 1e-6) {
    back = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z)
    if (back.lengthSq() < 1e-6) back.set(1, 0, 0)
  }
  back.normalize()
  const x = new THREE.Vector3().crossVectors(y, back).normalize()
  _m.makeBasis(x, y, back)
  return out.setFromRotationMatrix(_m)
}

// ── Meshes ───────────────────────────────────────────────────────────────────

interface Owned { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] }

function std(owned: Owned, color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...opts })
  owned.materials.push(m)
  return m
}

function box(owned: Owned, parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rotX = 0): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d)
  owned.geometries.push(geo)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  mesh.rotation.x = rotX
  mesh.castShadow = true
  parent.add(mesh)
  return mesh
}

/** ACES-style seat with the pilot strapped in. Origin at the seat pan; +Y up, −Z forward. */
function buildSeat(owned: Owned): THREE.Group {
  const g = new THREE.Group()
  g.name = 'EjectionSeat'
  const frame = std(owned, 0x2b2f33, { metalness: 0.3, roughness: 0.6 })
  const cushion = std(owned, 0x3b3f2c)
  const pack = std(owned, 0x4a4d35)
  const yellow = std(owned, 0xd8b400)
  const suit = std(owned, 0x5b6145)
  const vest = std(owned, 0x3c4030)
  const dark = std(owned, 0x1c1c1c)
  const helmet = std(owned, 0xd9d9d0, { roughness: 0.4 })
  const visor = std(owned, 0x15181c, { roughness: 0.15, metalness: 0.6 })

  // Seat.
  box(owned, g, frame, 0.52, 0.12, 0.52, 0, -0.06, 0)
  box(owned, g, cushion, 0.46, 0.06, 0.46, 0, 0.03, 0)
  box(owned, g, frame, 0.52, 0.95, 0.12, 0, 0.48, 0.28)
  box(owned, g, cushion, 0.44, 0.85, 0.05, 0, 0.48, 0.2)
  box(owned, g, pack, 0.44, 0.38, 0.3, 0, 1.12, 0.27)
  for (const s of [-1, 1]) box(owned, g, frame, 0.05, 1.25, 0.09, s * 0.28, 0.5, 0.3)
  const nozzleGeo = new THREE.CylinderGeometry(0.07, 0.1, 0.22, 10)
  owned.geometries.push(nozzleGeo)
  const nozzle = new THREE.Mesh(nozzleGeo, frame)
  nozzle.position.set(0, -0.2, 0.18)
  g.add(nozzle)
  // Handle between the knees, yellow and black like the real one.
  box(owned, g, yellow, 0.16, 0.05, 0.04, 0, 0.06, -0.3)

  // Pilot.
  box(owned, g, suit, 0.38, 0.56, 0.24, 0, 0.42, 0.08)
  box(owned, g, vest, 0.4, 0.32, 0.27, 0, 0.5, 0.07)
  const headGeo = new THREE.SphereGeometry(0.15, 16, 12)
  owned.geometries.push(headGeo)
  const head = new THREE.Mesh(headGeo, helmet)
  head.position.set(0, 0.86, 0.06)
  head.castShadow = true
  g.add(head)
  const visorMesh = new THREE.Mesh(headGeo, visor)
  visorMesh.position.set(0, 0.85, -0.02)
  visorMesh.scale.set(0.88, 0.5, 0.62)
  g.add(visorMesh)
  for (const s of [-1, 1]) {
    box(owned, g, suit, 0.15, 0.14, 0.46, s * 0.1, 0.12, -0.14)        // thigh
    box(owned, g, suit, 0.13, 0.44, 0.13, s * 0.1, -0.12, -0.38)       // shin
    box(owned, g, dark, 0.13, 0.08, 0.22, s * 0.1, -0.36, -0.42)       // boot
    box(owned, g, suit, 0.1, 0.3, 0.1, s * 0.24, 0.5, 0.08)            // upper arm
    box(owned, g, suit, 0.09, 0.09, 0.3, s * 0.18, 0.3, -0.12, 0.35)   // forearm, to the handle
    box(owned, g, dark, 0.08, 0.08, 0.08, s * 0.08, 0.1, -0.3)         // glove
  }
  return g
}

const GORES = 14
/** Polar angle where the canopy skirt sits on the unit dome. */
const SKIRT_THETA = 1.15
const LINE_LENGTH_M = 6.5
const CHUTE_RADIUS_M = 3.8

interface ChuteParts {
  group: THREE.Group
  dome: THREE.Group
  lines: THREE.LineSegments
  linePositions: Float32Array
}

/** Round canopy in alternating orange and white gores, with its rigging lines. */
function buildChute(owned: Owned): ChuteParts {
  const group = new THREE.Group()
  group.name = 'Parachute'
  const dome = new THREE.Group()
  group.add(dome)
  const orange = std(owned, 0xe8641e, { side: THREE.DoubleSide, roughness: 0.95 })
  const white = std(owned, 0xf2efe6, { side: THREE.DoubleSide, roughness: 0.95 })
  const step = (Math.PI * 2) / GORES
  for (let i = 0; i < GORES; i++) {
    const geo = new THREE.SphereGeometry(1, 3, 8, i * step, step, 0, SKIRT_THETA)
    owned.geometries.push(geo)
    const gore = new THREE.Mesh(geo, i % 2 === 0 ? orange : white)
    gore.castShadow = true
    dome.add(gore)
  }
  const linePositions = new Float32Array(GORES * 2 * 3)
  const lineGeo = new THREE.BufferGeometry()
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3))
  owned.geometries.push(lineGeo)
  const lineMat = new THREE.LineBasicMaterial({ color: 0xd8d4c8, transparent: true, opacity: 0.85 })
  owned.materials.push(lineMat)
  const lines = new THREE.LineSegments(lineGeo, lineMat)
  lines.frustumCulled = false
  group.add(lines)
  group.visible = false
  return { group, dome, lines, linePositions }
}

/** Generic bubble for airframes without a named canopy. */
function buildGenericCanopy(owned: Owned): THREE.Object3D {
  const geo = new THREE.SphereGeometry(0.55, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)
  owned.geometries.push(geo)
  const mat = new THREE.MeshStandardMaterial({
    color: 0x7f9fb3, transparent: true, opacity: 0.6, roughness: 0.1, metalness: 0.3, side: THREE.DoubleSide,
  })
  owned.materials.push(mat)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.scale.set(1, 0.8, 2.6)
  const group = new THREE.Group()
  group.add(mesh)
  return group
}

// ── Sequence ─────────────────────────────────────────────────────────────────

export class EjectionSequence {
  phase: EjectionPhase = 'canopy'
  outcome: EjectionOutcome | null = null
  /** True once the sequence has played out and the sortie may end. */
  finished = false
  /** 0..1 black over the screen during the descent cut. */
  fade = 0
  /** World position the camera should follow (the seat). */
  readonly focus = new THREE.Vector3()

  private t = 0
  private readonly pos = new THREE.Vector3()
  private readonly vel = new THREE.Vector3()
  private readonly seatQuat = new THREE.Quaternion()
  /** Direction the seat is fired along (body up, raked aft). */
  private readonly railDir = new THREE.Vector3()
  /** The jet's velocity at the pull: the seat rides with it until it fires. */
  private readonly jetVel = new THREE.Vector3()
  private readonly wind = new THREE.Vector3()

  private chutePulledAt: number | null = null
  private inflation = 0
  private openSec = 0
  private readonly chuteUp = new THREE.Vector3(0, 1, 0)
  private cutT: number | null = null
  private cutDone = false
  private endT = 0

  private readonly owned: Owned = { geometries: [], materials: [] }
  private readonly seat: THREE.Group
  private readonly chute: ChuteParts
  private canopy: { mesh: THREE.Object3D; vel: THREE.Vector3; axis: THREE.Vector3; age: number } | null = null
  private readonly trails: TrailFields
  private readonly smoke = new PathEmitter()

  constructor(private readonly scene: THREE.Scene, start: EjectionStart) {
    const q = start.attitudeQuat
    const eye = start.pilotEyePointM
    // Seat pan sits below and a little behind the pilot's eye.
    const seatBody: Vec3 = [eye[0] - 0.3, eye[1], eye[2] + 0.85]
    const off = quatRotateVec(q, seatBody)
    const p = start.positionNED
    this.pos.copy(nedToThree([p[0] + off[0], p[1] + off[1], p[2] + off[2]]))
    this.jetVel.copy(nedVecToThree(start.velocityNED))
    this.vel.copy(this.jetVel)

    const up = nedVecToThree(quatRotateVec(q, [0, 0, -1]))
    const fwd = nedVecToThree(quatRotateVec(q, [1, 0, 0]))
    // ACES II rails are raked aft so the seat clears the fin.
    this.railDir.copy(up).multiplyScalar(Math.cos(0.26)).addScaledVector(fwd, -Math.sin(0.26)).normalize()
    basisQuat(up, fwd, this.seatQuat)

    const w = getWeather()
    const toRad = ((w.surfaceWindFromDeg + 180) * Math.PI) / 180
    // Wind blows toward (from + 180°); NED north/east → Three −z / x.
    this.wind.set(Math.sin(toRad) * w.surfaceWindMS, 0, -Math.cos(toRad) * w.surfaceWindMS)

    this.seat = buildSeat(this.owned)
    this.scene.add(this.seat)
    this.chute = buildChute(this.owned)
    this.scene.add(this.chute.group)
    this.trails = getTrailFields(scene)
    this.releaseCanopy(start, up, fwd)
    this.syncMeshes()
  }

  /** Seconds since the handle was pulled. */
  get elapsedSec(): number { return this.t }
  get chuteInflation(): number { return this.inflation }
  get position(): THREE.Vector3 { return this.pos }
  get velocity(): THREE.Vector3 { return this.vel }
  /** Whether the player may skip ahead to the debrief. */
  get canSkip(): boolean {
    return !this.finished && (this.phase === 'landed' || (this.phase === 'chute' && this.inflation >= 1))
  }

  /** Jump to the end of a successful descent. */
  skip(): void {
    if (!this.canSkip) return
    this.outcome = 'survived'
    this.finished = true
  }

  private releaseCanopy(start: EjectionStart, up: THREE.Vector3, fwd: THREE.Vector3): void {
    let mesh: THREE.Object3D
    if (start.canopy) {
      mesh = start.canopy.source.clone(true)
      // Own the materials: the originals can carry the first-person clip planes.
      mesh.traverse(o => {
        o.layers.set(0)
        if (!(o instanceof THREE.Mesh)) return
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        const copies = mats.map(m => {
          const c = cloneUnclipped(m)
          this.owned.materials.push(c)
          return c
        })
        o.material = Array.isArray(o.material) ? copies : copies[0]!
      })
      mesh.position.copy(start.canopy.position)
      mesh.quaternion.copy(start.canopy.quaternion)
      mesh.scale.copy(start.canopy.scale)
    } else {
      mesh = buildGenericCanopy(this.owned)
      mesh.position.copy(this.pos).addScaledVector(up, 1.1)
      basisQuat(up, fwd, mesh.quaternion)
    }
    mesh.visible = true
    this.scene.add(mesh)
    const vel = this.jetVel.clone().addScaledVector(up, CANOPY_KICK_MS).addScaledVector(fwd, -3)
    const axis = new THREE.Vector3().crossVectors(fwd, up).normalize()
    this.canopy = { mesh, vel, axis, age: 0 }
  }

  update(dt: number): void {
    if (dt <= 0) return
    this.t += dt
    this.updateCanopy(dt)
    if (this.finished) return

    if (this.phase === 'landed' || this.phase === 'impact') {
      this.endT += dt
      if (this.phase === 'landed') this.collapseChute(dt)
      const hold = this.phase === 'landed' ? LANDED_HOLD_SEC : IMPACT_HOLD_SEC
      if (this.endT >= hold) this.finished = true
      this.syncMeshes()
      return
    }

    if (this.t < CATAPULT_AT_SEC) {
      // Still strapped into the jet while the canopy goes.
      this.pos.addScaledVector(this.jetVel, dt)
      this.syncMeshes()
      return
    }

    if (this.phase === 'canopy') {
      this.phase = 'rocket'
      this.vel.addScaledVector(this.railDir, CATAPULT_KICK_MS)
    }

    const burning = this.t < CATAPULT_AT_SEC + ROCKET_BURN_SEC
    if (!burning && this.phase === 'rocket') {
      this.phase = 'freefall'
    }

    // Pull the chute once the seat has slowed enough not to shred it.
    const relSpeed = _v.copy(this.vel).sub(this.wind).length()
    if (this.chutePulledAt === null && this.t >= CHUTE_EARLIEST_SEC &&
        (relSpeed <= CHUTE_MAX_DEPLOY_MS || this.t >= CHUTE_LATEST_SEC)) {
      this.chutePulledAt = this.t
      this.phase = 'chute'
      // The canopy streams out along the relative wind.
      this.chuteUp.copy(_v.copy(this.wind).sub(this.vel)).normalize()
    }
    if (this.chutePulledAt !== null) {
      this.inflation = smooth01((this.t - this.chutePulledAt) / CHUTE_INFLATE_SEC)
      if (this.inflation >= 1) this.openSec += dt
    }

    this.integrate(dt, burning)
    this.orientSeat(dt)
    this.updateCut(dt)

    // Ground.
    const groundY = groundYAt(this.pos) + SEAT_GROUND_CLEARANCE_M
    if (this.pos.y <= groundY) {
      this.pos.y = groundY
      const impact = this.vel.length()
      const survived = this.inflation >= SURVIVABLE_INFLATION && impact < SURVIVABLE_IMPACT_MS
      this.vel.set(0, 0, 0)
      this.phase = survived ? 'landed' : 'impact'
      this.outcome = survived ? 'survived' : 'killed'
      this.endT = 0
      this.fade = 0
      if (survived) {
        // Sit upright on the ground, facing downwind.
        basisQuat(_UP, this.wind.lengthSq() > 0.01 ? this.wind : _w.set(0, 0, -1), this.seatQuat)
      } else {
        this.chute.group.visible = false
        this.layDust()
      }
    }
    this.syncMeshes()
  }

  private integrate(dt: number, burning: boolean): void {
    const rel = _v.copy(this.vel).sub(this.wind)
    const speed = rel.length()
    const rho = densityRatio(this.pos.y)
    const k = (SEAT_DRAG_K + (CHUTE_DRAG_K - SEAT_DRAG_K) * this.inflation * this.inflation) * rho
    let decel = k * speed * speed
    if (this.inflation > 0) decel = Math.min(decel, MAX_DECEL)
    if (speed > 1e-6) this.vel.addScaledVector(rel, (-decel / speed) * dt)
    this.vel.y -= G * dt
    if (burning) {
      this.vel.addScaledVector(this.railDir, ROCKET_ACCEL * dt)
    }
    this.pos.addScaledVector(this.vel, dt)
  }

  /** Seat swings to hang under the lines; before the chute it settles upright. */
  private orientSeat(dt: number): void {
    const relDown = _v.copy(this.wind).sub(this.vel)
    let up: THREE.Vector3
    let rate: number
    if (this.inflation > 0 && relDown.lengthSq() > 1e-4) {
      // The dome trails the relative wind; the pilot hangs along the risers.
      const target = relDown.normalize()
      this.chuteUp.lerp(target, 1 - Math.exp(-dt * 3)).normalize()
      up = this.chuteUp
      rate = 2.5
    } else {
      up = _UP
      rate = this.phase === 'rocket' ? 0.4 : 1.2
    }
    const fwd = _w.set(this.vel.x, 0, this.vel.z)
    if (fwd.lengthSq() < 0.25) fwd.set(0, 0, -1).applyQuaternion(this.seatQuat)
    basisQuat(up, fwd, _q)
    this.seatQuat.slerp(_q, 1 - Math.exp(-dt * rate))
  }

  /** Fade-to-black time skip for long descents. */
  private updateCut(dt: number): void {
    if (this.cutDone) return
    if (this.cutT === null) {
      if (this.openSec < CUT_AFTER_SEC) return
      if (this.pos.y - groundYAt(this.pos) < CUT_MIN_AGL_M) { this.cutDone = true; return }
      this.cutT = 0
    }
    const before = this.cutT
    this.cutT += dt
    if (before < CUT_JUMP_AT_SEC && this.cutT >= CUT_JUMP_AT_SEC) {
      // Drift with the wind for the time the drop would have taken.
      const drop = this.pos.y - groundYAt(this.pos) - CUT_TO_AGL_M
      const sec = drop / 6.5
      this.pos.x += this.wind.x * sec
      this.pos.z += this.wind.z * sec
      this.pos.y = groundYAt(this.pos) + CUT_TO_AGL_M
      this.vel.copy(this.wind).setY(-6.5)
      this.chuteUp.set(0, 1, 0)
      basisQuat(_UP, _w.set(this.wind.x, 0, this.wind.z).lengthSq() > 0.01 ? _w : _w.set(0, 0, -1), this.seatQuat)
    }
    if (this.cutT < CUT_FADE_OUT_SEC) this.fade = this.cutT / CUT_FADE_OUT_SEC
    else if (this.cutT < CUT_JUMP_AT_SEC + 0.05) this.fade = 1
    else this.fade = Math.max(0, 1 - (this.cutT - CUT_JUMP_AT_SEC - 0.05) / (CUT_END_SEC - CUT_JUMP_AT_SEC - 0.05))
    if (this.cutT >= CUT_END_SEC) {
      this.fade = 0
      this.cutDone = true
    }
  }

  /** After touchdown the canopy sags, then lies down downwind. */
  private collapseChute(dt: number): void {
    if (!this.chute.group.visible) return
    const down = _v.set(this.wind.x, 0, this.wind.z)
    if (down.lengthSq() < 0.01) down.set(0, 0, -1).applyQuaternion(this.seatQuat)
    down.normalize().setY(0.12).normalize()
    this.chuteUp.lerp(down, 1 - Math.exp(-dt * 1.6)).normalize()
    this.inflation = Math.max(0.25, this.inflation - dt * 0.6)
  }

  private layDust(): void {
    const f = this.trails
    if (f.frozen) return
    for (let k = 0; k < 18; k++) {
      const a = Math.random() * Math.PI * 2
      const sp = 2 + Math.random() * 6
      const shade = 0.45 + Math.random() * 0.15
      f.smoke.spawn({
        x: this.pos.x, y: this.pos.y, z: this.pos.z,
        vx: Math.cos(a) * sp, vy: 1 + Math.random() * 3, vz: Math.sin(a) * sp,
        life: 4 + Math.random() * 3,
        fadeIn: 0.05,
        size0: 1.5,
        size1: 7 + Math.random() * 4,
        r: shade, g: shade * 0.9, b: shade * 0.75,
        alpha: 0.6,
        drag: 2,
        rise: 0.2,
      })
    }
  }

  private updateCanopy(dt: number): void {
    const c = this.canopy
    if (!c) return
    c.age += dt
    const speed = c.vel.length()
    const rho = densityRatio(c.mesh.position.y)
    if (speed > 1e-6) c.vel.addScaledVector(c.vel, -CANOPY_DRAG_K * rho * speed * dt)
    c.vel.y -= G * dt
    c.mesh.position.addScaledVector(c.vel, dt)
    _q.setFromAxisAngle(c.axis, -4 * dt)
    c.mesh.quaternion.premultiply(_q)
    if (c.mesh.position.y <= groundYAt(c.mesh.position) || c.age > CANOPY_LIFE_SEC) {
      this.scene.remove(c.mesh)
      this.canopy = null
    }
  }

  visitMovers(v: PoseVisitor): void {
    v.object(this.seat, this.vel)
    v.object(this.chute.group, this.vel)
    v.object(this.chute.dome)
    if (this.canopy) v.object(this.canopy.mesh, this.canopy.vel)
  }

  /** The focus and motor smoke, from where the seat is drawn. Call once per rendered frame. */
  draw(): void {
    const { seat } = this
    if (seat.matrixAutoUpdate) seat.updateMatrix()
    this.focus.set(0, 0.6, 0).applyMatrix4(seat.matrix)
    if (this.phase !== 'rocket') return this.smoke.reset()
    const nozzle = _w.set(0, -0.3, 0.18).applyMatrix4(seat.matrix)
    layMissileSmoke(this.trails, this.smoke, nozzle.x, nozzle.y, nozzle.z, this.vel.x, this.vel.y, this.vel.z, 0.9)
  }

  private syncMeshes(): void {
    this.seat.position.copy(this.pos)
    this.seat.quaternion.copy(this.seatQuat)
    this.focus.copy(this.pos).addScaledVector(_v.set(0, 0.6, 0).applyQuaternion(this.seatQuat), 1)

    const chute = this.chute
    if (this.chutePulledAt === null || this.phase === 'impact') {
      chute.group.visible = false
      return
    }
    chute.group.visible = true
    // Risers meet at the pilot's shoulders.
    chute.group.position.copy(this.pos).addScaledVector(_v.set(0, 0.72, 0.17).applyQuaternion(this.seatQuat), 1)
    chute.group.quaternion.setFromUnitVectors(_UP, this.chuteUp)

    const pulled = this.t - this.chutePulledAt
    // The pack pays out the lines first, then the canopy fills.
    const lineLen = LINE_LENGTH_M * Math.min(1, 0.15 + pulled / 0.35)
    const infl = this.inflation
    // A little overshoot as it snaps open; a landed canopy has sagged flat.
    const overshoot = this.phase === 'landed' ? 0 : Math.sin(Math.min(1, infl) * Math.PI) * 0.08
    const radius = CHUTE_RADIUS_M * (0.08 + 0.92 * infl + overshoot)
    const height = radius * (this.phase === 'landed' ? 0.35 : 0.75 + 0.6 * (1 - infl))
    const skirtY = Math.cos(SKIRT_THETA)
    const skirtR = Math.sin(SKIRT_THETA)
    chute.dome.scale.set(radius, height, radius)
    chute.dome.position.set(0, lineLen - skirtY * height, 0)

    const p = chute.linePositions
    const step = (Math.PI * 2) / GORES
    for (let i = 0; i < GORES; i++) {
      // SphereGeometry: x = −cos(φ)·sinθ, z = sin(φ)·sinθ.
      const phi = i * step
      p[i * 6] = -Math.cos(phi) * skirtR * radius
      p[i * 6 + 1] = lineLen
      p[i * 6 + 2] = Math.sin(phi) * skirtR * radius
      p[i * 6 + 3] = Math.sign(p[i * 6]!) * 0.18
      p[i * 6 + 4] = 0
      p[i * 6 + 5] = 0
    }
    chute.lines.geometry.attributes['position']!.needsUpdate = true
  }

  dispose(): void {
    this.scene.remove(this.seat)
    this.scene.remove(this.chute.group)
    if (this.canopy) this.scene.remove(this.canopy.mesh)
    this.canopy = null
    for (const g of this.owned.geometries) g.dispose()
    for (const m of this.owned.materials) m.dispose()
  }
}
