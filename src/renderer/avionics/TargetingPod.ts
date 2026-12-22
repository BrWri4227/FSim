import type { Vec3 } from '../types/common'
import type { GroundTarget } from '../entities/GroundTarget'
import { quatRotateVec, v3norm, RAD2DEG } from '../utils/MathUtils'

export interface TargetingPodState {
  /** Pod power state. */
  active: boolean
  /** Body-relative azimuth (deg, +right). */
  gimbalAzDeg: number
  /** Body-relative depression (deg, +down). Pod points below the aircraft when slewing forward to a ground point. */
  gimbalElDeg: number
  /** Currently locked ground entity, if any. */
  lockedEntityId: string | null
  /** Designated ground point in NED (used by LGB guidance). */
  designatedNED: Vec3 | null
  /** True if the pod has a stable track on the locked target. */
  tracking: boolean
  /** TGP control mode: the mouse and right stick slew the pod. */
  controlMode: boolean
  /** Index into {@link POD_ZOOM_FOV_DEG}. */
  zoomIndex: number
  /** Control hints shown on the pod picture. */
  helpVisible: boolean
}

/** The fixed zoom levels, as picture field of view in degrees. */
export const POD_ZOOM_FOV_DEG = [12, 6, 3, 1.5] as const

type Quat = [number, number, number, number]

const MAX_AZ_DEG = 150     // ±150° from nose
const MIN_EL_DEG = -10     // a little above the aircraft's own level
const MAX_EL_DEG = 90      // 0..-90° below horizon (we store positive depression)
/** Past this depression the azimuth limit no longer bites: the pod looks over the top. */
const NADIR_CONE_DEG = 75

export class TargetingPod {
  state: TargetingPodState = {
    active: false,
    gimbalAzDeg: 0,
    gimbalElDeg: 30,    // start looking 30° down by default
    lockedEntityId: null,
    designatedNED: null,
    tracking: false,
    controlMode: false,
    zoomIndex: 0,
    helpVisible: false,
  }

  /** Line of sight held in the world (NED) once slewed; null while fixed to the body. */
  private holdDirNED: Vec3 | null = null
  /** A track was dropped: hold the current line of sight from the next update. */
  private holdPending = false
  private caption: string | null = null

  /** Picture field of view at the current zoom, degrees. */
  get fovDeg(): number { return POD_ZOOM_FOV_DEG[this.state.zoomIndex]! }

  toggle(): void {
    this.state.active = !this.state.active
    if (!this.state.active) {
      this.state.lockedEntityId = null
      this.state.designatedNED = null
      this.state.tracking = false
      this.state.controlMode = false
      this.holdDirNED = null
      this.holdPending = false
    }
  }

  /** Enter or leave control mode. Refused while the pod is off. */
  setControlMode(on: boolean): boolean {
    if (on && !this.state.active) return false
    this.state.controlMode = on
    return true
  }

  /** Step the zoom: + in, - out, one fixed level per step. */
  zoom(steps: number): void {
    this.state.zoomIndex = Math.max(0, Math.min(POD_ZOOM_FOV_DEG.length - 1, this.state.zoomIndex + steps))
  }

  toggleHelp(): void { this.state.helpVisible = !this.state.helpVisible }

  /** Face forward along the aircraft's boresight again. Zoom is kept. */
  recenter(): void {
    if (!this.state.active) return
    this.unlock()
    this.holdDirNED = null
    this.holdPending = false
    this.state.gimbalAzDeg = 0
    this.state.gimbalElDeg = 0
  }

  /** Leave a one-line message for the pilot. */
  say(text: string): void { this.caption = text }

  /** The pending message, once. */
  takeCaption(): string | null {
    const text = this.caption
    this.caption = null
    return text
  }

  /**
   * Pan from stick deflection (-1..1, + right and down): full deflection
   * crosses one field of view a second.
   */
  slew(dx: number, dy: number, dt: number, attitude: Quat): void {
    const rate = this.fovDeg * dt
    this.slewBy(dx * rate, dy * rate, attitude)
  }

  /**
   * Move the picture by these angles, + right and down as seen on screen. The
   * line of sight is then held in the world, so banking does not swing it.
   * Slewing lets go of a track.
   */
  slewBy(rightDeg: number, downDeg: number, attitude: Quat): void {
    if (!this.state.active || (rightDeg === 0 && downDeg === 0)) return
    this.unlock()
    const los = quatRotateVec(attitude, bodyVecFromGimbal(this.state.gimbalAzDeg, this.state.gimbalElDeg))
    // The picture's own axes, level with the world except looking almost straight down.
    const upRef: Vec3 = Math.abs(los[2]) > 0.98 ? quatRotateVec(attitude, [1, 0, 0]) : [0, 0, -1]
    const right = v3norm(cross(los, upRef))
    const up = cross(right, los)
    const r = Math.tan(rightDeg * Math.PI / 180)
    const d = Math.tan(downDeg * Math.PI / 180)
    const wanted = v3norm([
      los[0] + right[0] * r - up[0] * d,
      los[1] + right[1] * r - up[1] * d,
      los[2] + right[2] * r - up[2] * d,
    ])
    // Stop at the gimbal limits rather than slewing into them.
    const angles = gimbalAngles(wanted, attitude)
    const reach = clampGimbal(angles.az, angles.el)
    this.state.gimbalAzDeg = reach.az
    this.state.gimbalElDeg = reach.el
    this.holdDirNED = reach.az === angles.az && reach.el === angles.el
      ? wanted
      : quatRotateVec(attitude, bodyVecFromGimbal(reach.az, reach.el))
    this.holdPending = false
  }

  /**
   * Auto-lock the closest ground target whose center is within `coneDeg` of the
   * pod boresight. Returns the locked target if any.
   */
  lockClosest(
    ownPositionNED: Vec3,
    ownAttitudeQuat: [number, number, number, number],
    groundTargets: GroundTarget[],
    coneDeg = 5,
  ): GroundTarget | null {
    if (!this.state.active) return null
    const boresightBody: Vec3 = bodyVecFromGimbal(this.state.gimbalAzDeg, this.state.gimbalElDeg)
    const boresightNED = quatRotateVec(ownAttitudeQuat, boresightBody)

    let best: GroundTarget | null = null
    let bestCos = Math.cos(coneDeg * Math.PI / 180)
    for (const gt of groundTargets) {
      if (gt.state.destroyed) continue
      const dx = gt.state.positionNED[0] - ownPositionNED[0]
      const dy = gt.state.positionNED[1] - ownPositionNED[1]
      const dz = gt.state.positionNED[2] - ownPositionNED[2]
      const d = Math.hypot(dx, dy, dz)
      if (d < 1) continue
      const cos = (dx * boresightNED[0] + dy * boresightNED[1] + dz * boresightNED[2]) / d
      if (cos > bestCos) { bestCos = cos; best = gt }
    }
    if (best) {
      this.state.lockedEntityId = best.entityId
      this.state.designatedNED = [...best.state.positionNED] as Vec3
      this.state.tracking = true
    }
    return best
  }

  /** Lock a specific live ground target by id (used to slave the pod to the radar). */
  lockEntity(entityId: string, groundTargets: GroundTarget[]): boolean {
    if (!this.state.active) return false
    const gt = groundTargets.find(g => g.entityId === entityId && !g.state.destroyed)
    if (!gt) return false
    this.state.lockedEntityId = gt.entityId
    this.state.designatedNED = [...gt.state.positionNED] as Vec3
    this.state.tracking = true
    return true
  }

  /**
   * Step the lock to the next live ground target, nearest first, wrapping round.
   * With no current lock this takes the nearest. Returns the new target, if any.
   */
  cycleTarget(ownPositionNED: Vec3, groundTargets: GroundTarget[]): GroundTarget | null {
    if (!this.state.active) return null
    const live = groundTargets
      .filter(g => !g.state.destroyed)
      .map(g => ({
        g,
        d: Math.hypot(
          g.state.positionNED[0] - ownPositionNED[0],
          g.state.positionNED[1] - ownPositionNED[1],
          g.state.positionNED[2] - ownPositionNED[2],
        ),
      }))
      .sort((a, b) => a.d - b.d)
    if (live.length === 0) return null
    const idx = live.findIndex(e => e.g.entityId === this.state.lockedEntityId)
    const next = live[(idx + 1) % live.length]!.g
    this.lockEntity(next.entityId, groundTargets)
    return next
  }

  /**
   * A world point on the pod's line of sight, for HUD symbology: the locked
   * target itself, or a point a few kilometres down the gimbal direction.
   * Null while the pod is off.
   */
  lookPointNED(
    ownPositionNED: Vec3,
    ownAttitudeQuat: [number, number, number, number],
    groundTargets: readonly GroundTarget[],
  ): Vec3 | null {
    if (!this.state.active) return null
    if (this.state.lockedEntityId) {
      const t = groundTargets.find(g => g.entityId === this.state.lockedEntityId)
      if (t) return [...t.state.positionNED] as Vec3
    }
    const d = quatRotateVec(ownAttitudeQuat, bodyVecFromGimbal(this.state.gimbalAzDeg, this.state.gimbalElDeg))
    const r = 5000
    return [ownPositionNED[0] + d[0] * r, ownPositionNED[1] + d[1] * r, ownPositionNED[2] + d[2] * r]
  }

  unlock(): void {
    if (this.state.lockedEntityId || this.state.designatedNED) this.holdPending = true
    this.state.lockedEntityId = null
    this.state.designatedNED = null
    this.state.tracking = false
  }

  /** Each tick: keep gimbal pointed at the locked target's actual position. */
  update(
    ownPositionNED: Vec3,
    ownAttitudeQuat: [number, number, number, number],
    groundTargets: GroundTarget[],
  ): void {
    if (!this.state.active) return
    if (!this.state.lockedEntityId) {
      this.holdLineOfSight(ownAttitudeQuat)
      return
    }
    this.holdDirNED = null
    this.holdPending = false
    const tgt = groundTargets.find(g => g.entityId === this.state.lockedEntityId)
    if (!tgt || tgt.state.destroyed) {
      this.unlock()
      return
    }
    const dx = tgt.state.positionNED[0] - ownPositionNED[0]
    const dy = tgt.state.positionNED[1] - ownPositionNED[1]
    const dz = tgt.state.positionNED[2] - ownPositionNED[2]
    // World→body
    const conjQ: [number, number, number, number] = [ownAttitudeQuat[0], -ownAttitudeQuat[1], -ownAttitudeQuat[2], -ownAttitudeQuat[3]]
    const bodyVec = quatRotateVec(conjQ, [dx, dy, dz])
    const az = Math.atan2(bodyVec[1], bodyVec[0]) * RAD2DEG
    const el = Math.atan2(bodyVec[2], Math.hypot(bodyVec[0], bodyVec[1])) * RAD2DEG
    this.state.gimbalAzDeg = clampAz(az)
    this.state.gimbalElDeg = clampEl(el)
    this.state.designatedNED = [...tgt.state.positionNED] as Vec3
    this.state.tracking = true
  }

  /** Untracked: keep the gimbal on the held world direction, if there is one. */
  private holdLineOfSight(attitude: Quat): void {
    if (this.holdPending) {
      this.holdDirNED = quatRotateVec(attitude, bodyVecFromGimbal(this.state.gimbalAzDeg, this.state.gimbalElDeg))
      this.holdPending = false
    }
    if (!this.holdDirNED) return
    const angles = gimbalAngles(this.holdDirNED, attitude)
    const reach = clampGimbal(angles.az, angles.el)
    this.state.gimbalAzDeg = reach.az
    this.state.gimbalElDeg = reach.el
  }
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/** Body-frame gimbal angles that point along a world direction. */
function gimbalAngles(dirNED: Vec3, attitude: Quat): { az: number; el: number } {
  const body = quatRotateVec([attitude[0], -attitude[1], -attitude[2], -attitude[3]], dirNED)
  return {
    az: Math.atan2(body[1], body[0]) * RAD2DEG,
    el: Math.atan2(body[2], Math.hypot(body[0], body[1])) * RAD2DEG,
  }
}

/** The nearest angles the gimbal can reach. */
function clampGimbal(az: number, el: number): { az: number; el: number } {
  const reachEl = clampEl(el)
  return { az: reachEl >= NADIR_CONE_DEG ? az : clampAz(az), el: reachEl }
}

function clampAz(a: number): number {
  return Math.max(-MAX_AZ_DEG, Math.min(MAX_AZ_DEG, a))
}

function clampEl(e: number): number {
  return Math.max(MIN_EL_DEG, Math.min(MAX_EL_DEG, e))
}

/** Convert pod gimbal angles to a unit body-frame vector pointing at the look-at point. */
export function bodyVecFromGimbal(azDeg: number, elDeg: number): Vec3 {
  const az = azDeg * Math.PI / 180
  const el = elDeg * Math.PI / 180
  // Body +x = nose, +y = right, +z = down. Az rotates +x toward +y; el tilts toward +z.
  const ce = Math.cos(el), se = Math.sin(el)
  return [Math.cos(az) * ce, Math.sin(az) * ce, se]
}
