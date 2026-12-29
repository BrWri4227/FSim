import * as THREE from 'three'
import type { ControlSurfaceTag } from '../aircraftmodels/core/AirframeKit'
import type { Quat, Vec3 } from '../types/common'
import { quatConjugate, quatMul, quatRotateVec } from '../utils/MathUtils'

/**
 * Drives the hinged panels the exteriors cut out of their lifting surfaces
 * (see AirframeBuilder.surface `controls`). Each panel's tag says its role and
 * side; this maps the FCS command axes onto a physical deflection per role and
 * moves it at a finite actuator rate so the surfaces read as hydraulics, not
 * as a snapped mesh.
 *
 * Deflection sign is physical (AirframeKit.ControlSurfaceTag): positive = TE
 * down (LE droop for leading-edge devices) or rudder TE to starboard.
 */

const DEG = Math.PI / 180

/** Flap handle position → trailing-edge flap deflection (deg): up / takeoff / landing. */
const FLAP_DEG = [0, 20, 35] as const

/** Actuator slew rates (rad/s). Flaps are slow screw-jacks; flight controls are fast hydraulics. */
const RATE_FLIGHT = 60 * DEG
const RATE_FLAP = 12 * DEG
const RATE_BRAKE = 30 * DEG

export interface ControlSurfaceCommand {
  /** −1 push … +1 pull. */
  pitch: number
  /** −1 left … +1 right. */
  roll: number
  /** −1 left … +1 right. */
  yaw: number
  flaps: 0 | 1 | 2
  alphaDeg: number
  speedBrake: boolean
  /** Some speed brakes open less far with the gear down. */
  gearDown?: boolean
}

interface Panel {
  mesh: THREE.Object3D
  tag: ControlSurfaceTag
  /** Flight-control share of the deflection (rad), driven at hydraulic rate. */
  flight: number
  /** Flap share (rad), driven at the slower flap rate so flaps visibly run out. */
  flap: number
  /** Speed-brake share (rad). */
  brake: number
  /** Total physical deflection (rad) currently shown. */
  angle: number
}

/** Full nozzle travel; the same 17° the flight model gives thrust vectoring. */
const NOZZLE_TRAVEL = 17 * DEG

/** Stored as `userData.vectorNozzle` on everything that swings with a vectoring nozzle. */
interface VectorNozzleTag {
  axes: 'pitch' | '3d'
  /** Hinge to exit plane at rest, pointing aft, in the parent's frame. */
  arm: THREE.Vector3
  hinge: THREE.Vector3
  /** Starboard direction in the parent's frame. */
  lateral: THREE.Vector3
}

interface VectorNozzle {
  obj: THREE.Object3D
  tag: VectorNozzleTag
  /** Jet deflection shown (rad): up, and to starboard. */
  up: number
  right: number
}

/**
 * Let `obj`, whose origin is on a nozzle's exit plane, swing about a hinge
 * `hingeM` ahead of it. `frame` is its parent's: 'model' has the nose along −Z,
 * 'group' (the roster mesh, which holds the flame anchors) along +X.
 */
export function tagVectorNozzle(obj: THREE.Object3D, axes: 'pitch' | '3d', hingeM: number, frame: 'model' | 'group'): void {
  const arm = frame === 'model' ? new THREE.Vector3(0, 0, hingeM) : new THREE.Vector3(-hingeM, 0, 0)
  const lateral = frame === 'model' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)
  const tag: VectorNozzleTag = { axes, arm, hinge: obj.position.clone().sub(arm), lateral }
  obj.userData.vectorNozzle = tag
}

export interface ControlSurfaceRig {
  panels: Panel[]
  nozzles: VectorNozzle[]
}

export function createControlSurfaceRig(root: THREE.Object3D): ControlSurfaceRig {
  const panels: Panel[] = []
  const nozzles: VectorNozzle[] = []
  root.traverse(obj => {
    const tag = obj.userData.controlSurface as ControlSurfaceTag | undefined
    if (tag) panels.push({ mesh: obj, tag, flight: 0, flap: 0, brake: 0, angle: 0 })
    const nozzle = obj.userData.vectorNozzle as VectorNozzleTag | undefined
    if (nozzle) nozzles.push({ obj, tag: nozzle, up: 0, right: 0 })
  })
  return { panels, nozzles }
}

const UP = new THREE.Vector3(0, 1, 0)
const _pitchQ = new THREE.Quaternion()

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * Commanded physical deflection (rad) for one panel, split into the flight
 * control share, the flap share (only flaps and flaperons have one) and the
 * speed-brake share, plus the travel limits of the sum.
 */
export function targetDeflection(tag: ControlSurfaceTag, c: ControlSurfaceCommand): { flight: number; flap: number; brake: number; min: number; max: number } {
  // Right roll: right-side surfaces TE up, left-side TE down.
  const rollTE = -tag.side * c.roll
  const flap = (FLAP_DEG[c.flaps] ?? 0) * DEG
  const brake = c.speedBrake ? ((c.gearDown ? tag.brakeGearDownDeg : undefined) ?? tag.brakeDeg ?? 0) * DEG : 0
  const out = (flight: number, flapShare: number, min: number, max: number) => ({ flight: flight * DEG, flap: flapShare, brake, min: min * DEG, max: max * DEG })
  switch (tag.role) {
    case 'stabilator':
      // Pull = TE up; tailerons add differential for roll.
      return out(-c.pitch * 22 + rollTE * 8, 0, -25, 25)
    case 'elevator':
      // Pull = TE up. Hinged panel on a fixed tailplane: pitch only, no roll mixing.
      return out(-c.pitch * 25, 0, -25, 25)
    case 'aileron':
      return out(rollTE * 20, 0, -20, 20)
    case 'flaperon':
      return out(rollTE * 20, flap, -22, 40)
    case 'flap':
      return out(0, flap, 0, 40)
    case 'rudder':
      return out(c.yaw * 25, 0, -25, 25)
    case 'lef':
      // AoA-scheduled leading-edge flaps: faired at cruise AoA, drooping as it builds.
      return out(1.2 * (c.alphaDeg - 2), 0, -2, 25)
    case 'levcon':
      return out(0.8 * (c.alphaDeg - 3), 0, -3, 18)
    case 'airbrake':
      return out(0, 0, -90, 90)
  }
}

export function updateControlSurfaceRig(rig: ControlSurfaceRig, c: ControlSurfaceCommand, dt: number): void {
  const t = Math.max(0, dt)
  for (const p of rig.panels) {
    const target = targetDeflection(p.tag, c)
    p.flight += clamp(target.flight - p.flight, -RATE_FLIGHT * t, RATE_FLIGHT * t)
    p.flap += clamp(target.flap - p.flap, -RATE_FLAP * t, RATE_FLAP * t)
    p.brake += clamp(target.brake - p.brake, -RATE_BRAKE * t, RATE_BRAKE * t)
    p.angle = clamp(p.flight + p.flap + p.brake, target.min, target.max)
    p.mesh.rotation.x = p.tag.sign * p.angle
  }
  // Pull turns the jet up, pushing the tail down; right rudder turns it to starboard.
  // Roll is left out because the flight model has no differential vectoring.
  for (const n of rig.nozzles) {
    const up = clamp(c.pitch, -1, 1) * NOZZLE_TRAVEL
    const right = n.tag.axes === '3d' ? clamp(c.yaw, -1, 1) * NOZZLE_TRAVEL : 0
    n.up += clamp(up - n.up, -RATE_FLIGHT * t, RATE_FLIGHT * t)
    n.right += clamp(right - n.right, -RATE_FLIGHT * t, RATE_FLIGHT * t)
    n.obj.quaternion.setFromAxisAngle(UP, n.right).multiply(_pitchQ.setFromAxisAngle(n.tag.lateral, -n.up))
    n.obj.position.copy(n.tag.arm).applyQuaternion(n.obj.quaternion).add(n.tag.hinge)
  }
}

// ── Remote aircraft ──────────────────────────────────────────────────────────

/** Body rate (rad/s) that reads as full stick: ~230°/s roll, ~9 G-ish pitch, a firm rudder kick. */
const FULL_ROLL_RATE = 4.0
const FULL_PITCH_RATE = 0.4
const FULL_YAW_RATE = 0.25
/** Smoothing on the estimate, s — snapshot interpolation makes raw rates steppy. */
const ESTIMATE_TAU = 0.12
const G = 9.81

/**
 * Peers send pose only, not stick inputs, so a remote jet's surfaces are
 * inferred from how its interpolated pose moves: body rates from successive
 * attitudes (p → roll, q → pitch, yaw rate beyond what a coordinated turn
 * needs → rudder) and AoA from velocity in the body frame.
 */
export class RemoteControlEstimator {
  private prevQuat: Quat | null = null
  private axes = { pitch: 0, roll: 0, yaw: 0 }

  /** attitudeQuat is body→NED [w, x, y, z]; velocityNED in m/s. */
  update(attitudeQuat: Quat, velocityNED: Vec3, dt: number): { pitch: number; roll: number; yaw: number; alphaDeg: number } {
    const q = attitudeQuat
    const [vu, , vw] = quatRotateVec(quatConjugate(q), velocityNED)
    const speed = Math.hypot(...velocityNED)
    const alphaDeg = speed > 20 ? Math.atan2(vw, vu) * 180 / Math.PI : 0

    const prev = this.prevQuat
    this.prevQuat = [...q]
    if (prev && dt > 1e-4) {
      // Body-frame increment: conj(q0) · q1.
      let [w, x, y, z] = quatMul(quatConjugate(prev), q)
      if (w < 0) { w = -w; x = -x; y = -y; z = -z }
      // A big jump means a gap (LOD, respawn), not a rate: keep the old estimate.
      if (w < Math.cos(0.25)) return { ...this.axes, alphaDeg }
      const p = 2 * x / dt, qr = 2 * y / dt, r = 2 * z / dt
      // Yaw rate a coordinated turn needs at this bank and climb angle.
      const rollRad = Math.atan2(2 * (q[0] * q[1] + q[2] * q[3]), 1 - 2 * (q[1] * q[1] + q[2] * q[2]))
      const pitchRad = Math.asin(clamp(2 * (q[0] * q[2] - q[3] * q[1]), -1, 1))
      const rCoord = speed > 20 ? G * Math.sin(rollRad) * Math.cos(pitchRad) / speed : 0
      const k = 1 - Math.exp(-dt / ESTIMATE_TAU)
      const ease = (cur: number, target: number) => cur + (clamp(target, -1, 1) - cur) * k
      this.axes.roll = ease(this.axes.roll, p / FULL_ROLL_RATE)
      this.axes.pitch = ease(this.axes.pitch, qr / FULL_PITCH_RATE)
      this.axes.yaw = ease(this.axes.yaw, (r - rCoord) / FULL_YAW_RATE)
    }
    return { ...this.axes, alphaDeg }
  }
}
