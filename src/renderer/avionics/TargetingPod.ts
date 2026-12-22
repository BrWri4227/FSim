import type { Vec3 } from '../types/common'
import type { GroundTarget } from '../entities/GroundTarget'
import { quatRotateVec, v3dot, v3norm, RAD2DEG } from '../utils/MathUtils'
import { bodyBlocks, type PodMount } from '../battlefield/podMask'
import { raycastTerrain } from '../battlefield/raycastTerrain'
import { hasTerrainLOS, LosCache, type HeightAt } from '../battlefield/TerrainLOS'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { DEFAULT_LASER_CODE, POD_LASER_SOURCE, stepLaserCode, type LaserDigit, type Marks } from '../battlefield/Marks'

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
  /** What the pod is holding: a vehicle or a ground point. Null when free. */
  track: PodTrack | null
  /** The view is blocked: no lasing until it clears. */
  masked: boolean
  maskReason: PodMaskReason | null
  /** TGP control mode: the mouse and right stick slew the pod. */
  controlMode: boolean
  /** Index into {@link POD_ZOOM_FOV_DEG}. */
  zoomIndex: number
  /** Control hints shown on the pod picture. */
  helpVisible: boolean
  /** The laser code, preset from the 9-line and stepped by the pilot. Every laser weapon follows it. */
  laserCode: number
  /** The laser switch. It emits only on a track the pod can see: see {@link isLasing}. */
  laserOn: boolean
  /** A falling bomb wants the laser though the switch is off (D-09). */
  autoLase: boolean
  /** A spot on another code is in view and nobody else's spot matches this one. */
  noSpot: boolean
}

/** The laser is emitting: wanted, on a track, and the view of it clear. */
export function isLasing(pod: TargetingPodState): boolean {
  return pod.active && (pod.laserOn || pod.autoLase) && pod.track !== null && !pod.masked
}

/** The fixed zoom levels, as picture field of view in degrees. */
export const POD_ZOOM_FOV_DEG = [12, 6, 3, 1.5] as const

export interface PodTrack {
  kind: 'VEHICLE' | 'POINT'
  /** The tracked vehicle; null for a ground point. */
  entityId: string | null
  /** The point held, or where the vehicle was last seen. */
  pointNED: Vec3
}

export type PodMaskReason = 'TERRAIN' | 'BODY' | 'GIMBAL'

/** What the pod needs to know about the world to lock or snap. */
export interface PodSight {
  ownNED: Vec3
  attitude: Quat
  targets: readonly GroundTarget[]
  /** Where the pod hangs and what of the aircraft can get in its way. */
  mount?: PodMount
  heightAt?: HeightAt
  /** The 9-line target on the ground, when one is briefed. */
  cueNED?: Vec3 | null
}

type Quat = [number, number, number, number]

const MAX_AZ_DEG = 150     // ±150° from nose
const MIN_EL_DEG = -10     // a little above the aircraft's own level
const MAX_EL_DEG = 90      // 0..-90° below horizon (we store positive depression)
/** Past this depression the azimuth limit no longer bites: the pod looks over the top. */
const NADIR_CONE_DEG = 75
const POD_MAX_RANGE_M = 30_000
/** Look at a vehicle's hull, not the ground under its tracks. */
const VEHICLE_AIM_M = 1.5
// Sight lines end a little above the ground and may skim it closely; the
// radar's wider clearance would call a shallow ground point masked.
const SIGHT_RAISE_M = 2
const SIGHT_CLEARANCE_M = 0.5
const NO_AIRFRAME: PodMount = { eyeBody: [0, 0, 0], boxes: [] }

/** Where the pod's eye is in the world. */
export function podEyeNED(ownNED: Vec3, attitude: Quat, mount: PodMount): Vec3 {
  const offset = quatRotateVec(attitude, mount.eyeBody)
  return [ownNED[0] + offset[0], ownNED[1] + offset[1], ownNED[2] + offset[2]]
}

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
    laserCode: DEFAULT_LASER_CODE,
    laserOn: false,
    autoLase: false,
    noSpot: false,
    track: null,
    masked: false,
    maskReason: null,
  }

  /** Terrain line of sight to the track, refreshed a few times a second. */
  private readonly los = new LosCache(0.2)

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
      this.clearTrack()
      this.laserOff()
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

  /**
   * A tasking begins or ends: preset its code, or the default without one.
   * Called once per tasking, so the pilot's own setting stands until the next.
   */
  loadCode(code: number | null): void {
    this.laserOff()
    this.state.laserCode = code ?? DEFAULT_LASER_CODE
  }

  /** Flip the laser switch. Refused while the pod is off. */
  toggleLaser(): boolean {
    if (!this.state.active) return false
    this.state.laserOn = !this.state.laserOn
    return true
  }

  laserOff(): void {
    this.state.laserOn = false
    this.state.autoLase = false
    this.state.noSpot = false
  }

  /** Step one digit of the code, from the pod page keys. */
  stepCodeDigit(digit: LaserDigit): void {
    if (this.state.active) this.state.laserCode = stepLaserCode(this.state.laserCode, digit)
  }

  /** Where the laser spot is on the ground now; null while it is not emitting. */
  get laserSpotNED(): Vec3 | null {
    return isLasing(this.state) ? [...this.state.track!.pointNED] : null
  }

  /** Look for coded spots in the picture and note a code that does not match (D-11). */
  matchSpots(marks: Marks, sight: PodSight): void {
    if (!this.state.active || this.state.masked) {
      this.state.noSpot = false
      return
    }
    const query = {
      code: this.state.laserCode,
      positionNED: podEyeNED(sight.ownNED, sight.attitude, sight.mount ?? NO_AIRFRAME),
      axisNED: quatRotateVec(sight.attitude, bodyVecFromGimbal(this.state.gimbalAzDeg, this.state.gimbalElDeg)),
      halfFovDeg: this.fovDeg / 2,
      maxRangeM: POD_MAX_RANGE_M,
      sees: (p: Vec3) => this.blockedBy(sight, p) === null,
    }
    // The pod's own spot is on its code by definition, so it does not count as a match.
    this.state.noSpot = marks.hasOtherCode(query) &&
      !marks.visibleLaser({ ...query, ignoreSourceId: POD_LASER_SOURCE })
  }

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
   * The lock key: hold the vehicle under the crosshair, or failing that the
   * ground point there. Pressed again, it lets go.
   */
  toggleLock(sight: PodSight): void {
    if (!this.state.active) return
    if (this.state.track) {
      this.unlock()
      return
    }
    const mount = sight.mount ?? NO_AIRFRAME
    const eye = podEyeNED(sight.ownNED, sight.attitude, mount)
    const los = quatRotateVec(sight.attitude, bodyVecFromGimbal(this.state.gimbalAzDeg, this.state.gimbalElDeg))
    if (bodyBlocks(mount, toBody(los, sight.attitude))) {
      this.say('MASKED')
      return
    }
    let best: GroundTarget | null = null
    let bestOff = Infinity
    for (const gt of sight.targets) {
      if (gt.state.destroyed) continue
      const aim = raised(gt.state.positionNED, VEHICLE_AIM_M)
      const to: Vec3 = [aim[0] - eye[0], aim[1] - eye[1], aim[2] - eye[2]]
      const range = Math.hypot(...to)
      const off = Math.acos(Math.min(1, v3dot(v3norm(to), los))) * RAD2DEG
      // Forgiving of a near miss: a few metres on the ground, or a slice of the picture.
      const limit = Math.max(this.fovDeg * 0.06, Math.atan(5 / Math.max(range, 1)) * RAD2DEG)
      if (range > POD_MAX_RANGE_M || off > limit || off >= bestOff ||
          this.blockedBy(sight, gt.state.positionNED) !== null) continue
      best = gt
      bestOff = off
    }
    if (best) {
      this.setTrack('VEHICLE', best.entityId, best.state.positionNED, sight)
      return
    }
    const ground = raycastTerrain(eye, los, sight.heightAt ?? getTerrainHeightAtNED, POD_MAX_RANGE_M)
    if (ground) this.setTrack('POINT', null, ground, sight)
    else this.say('NO GROUND UNDER CROSSHAIR')
  }

  /**
   * The snap key: the 9-line point, then hostile vehicles nearest first, and
   * round again. Only what the pod can see is offered.
   */
  snap(sight: PodSight): void {
    if (!this.state.active) return
    const choices: { id: string | null; pointNED: Vec3 }[] = []
    if (sight.cueNED) choices.push({ id: null, pointNED: sight.cueNED })
    const range = (p: Vec3) => Math.hypot(p[0] - sight.ownNED[0], p[1] - sight.ownNED[1], p[2] - sight.ownNED[2])
    const hostiles = sight.targets
      .filter(g => !g.state.destroyed && g.team === 'RED')
      .sort((a, b) => range(a.state.positionNED) - range(b.state.positionNED))
    for (const g of hostiles) choices.push({ id: g.entityId, pointNED: g.state.positionNED })
    const visible = choices.filter(c =>
      range(c.pointNED) <= POD_MAX_RANGE_M && this.blockedBy(sight, c.pointNED) === null)

    const held = this.state.track
    const current = !held ? -1 : visible.findIndex(c => held.kind === 'VEHICLE'
      ? c.id === held.entityId
      : c.id === null && Math.hypot(c.pointNED[0] - held.pointNED[0], c.pointNED[1] - held.pointNED[1]) < 1)
    const next = visible[(current + 1) % visible.length]
    if (!next) {
      this.say('NO VISIBLE TARGET')
      return
    }
    this.setTrack(next.id === null ? 'POINT' : 'VEHICLE', next.id, next.pointNED, sight)
  }

  /** Lock a specific live ground target by id (used to slave the pod to the radar). */
  lockEntity(entityId: string, groundTargets: readonly GroundTarget[]): boolean {
    if (!this.state.active) return false
    const gt = groundTargets.find(g => g.entityId === entityId && !g.state.destroyed)
    if (!gt) return false
    this.setTrack('VEHICLE', gt.entityId, gt.state.positionNED)
    return true
  }

  /**
   * A world point on the pod's line of sight, for HUD symbology: the tracked
   * point (where it was last seen), or a point a few kilometres down the gimbal
   * direction. Null while the pod is off.
   */
  lookPointNED(
    ownPositionNED: Vec3,
    ownAttitudeQuat: Quat,
    _groundTargets: readonly GroundTarget[],
  ): Vec3 | null {
    if (!this.state.active) return null
    if (this.state.track) return [...this.state.track.pointNED]
    const d = quatRotateVec(ownAttitudeQuat, bodyVecFromGimbal(this.state.gimbalAzDeg, this.state.gimbalElDeg))
    const r = 5000
    return [ownPositionNED[0] + d[0] * r, ownPositionNED[1] + d[1] * r, ownPositionNED[2] + d[2] * r]
  }

  unlock(): void {
    if (this.state.track) this.holdPending = true
    this.clearTrack()
  }

  /**
   * Each tick: follow the tracked vehicle or point, and say whether the view of
   * it (or, with no track, the view along the gimbal) is blocked. A hidden
   * track keeps the last point it was seen at and never follows.
   */
  update(
    ownPositionNED: Vec3,
    ownAttitudeQuat: Quat,
    groundTargets: readonly GroundTarget[],
    opts: { dt?: number; mount?: PodMount; heightAt?: HeightAt } = {},
  ): void {
    if (!this.state.active) return
    const mount = opts.mount ?? NO_AIRFRAME
    const track = this.state.track
    if (!track) {
      this.holdLineOfSight(ownAttitudeQuat)
      const dirBody = bodyVecFromGimbal(this.state.gimbalAzDeg, this.state.gimbalElDeg)
      this.setMask(bodyBlocks(mount, dirBody) ? 'BODY' : null)
      return
    }
    const sight: PodSight = {
      ownNED: ownPositionNED, attitude: ownAttitudeQuat, targets: groundTargets, mount, heightAt: opts.heightAt,
    }
    let vehicle: GroundTarget | undefined
    if (track.kind === 'VEHICLE') {
      vehicle = groundTargets.find(g => g.entityId === track.entityId)
      if (!vehicle) {
        this.unlock()
        return
      }
    }
    const live = vehicle ? vehicle.state.positionNED : track.pointNED
    const blocked = this.blockedBy(sight, live, this.los, opts.dt ?? 1)
    this.setMask(blocked)
    if (!blocked) {
      if (vehicle?.state.destroyed) {
        this.unlock()
        return
      }
      track.pointNED = [...live]
    }
    this.state.designatedNED = [...track.pointNED]
    this.state.tracking = blocked === null
    this.pointAt(track.pointNED, sight)
  }

  /** What stands between the pod and a ground point, or null when it can see it. */
  private blockedBy(sight: PodSight, pointNED: Vec3, cache?: LosCache, dt = 0): PodMaskReason | null {
    const mount = sight.mount ?? NO_AIRFRAME
    const eye = podEyeNED(sight.ownNED, sight.attitude, mount)
    const aim = raised(pointNED, SIGHT_RAISE_M)
    const dirBody = toBody(v3norm([aim[0] - eye[0], aim[1] - eye[1], aim[2] - eye[2]]), sight.attitude)
    const angles = bodyAngles(dirBody)
    const reach = clampGimbal(angles.az, angles.el)
    if (reach.az !== angles.az || reach.el !== angles.el) return 'GIMBAL'
    if (bodyBlocks(mount, dirBody)) return 'BODY'
    const clear = (): boolean =>
      hasTerrainLOS(eye, aim, sight.heightAt ?? getTerrainHeightAtNED, { clearanceM: SIGHT_CLEARANCE_M })
    return (cache ? cache.step(dt, clear) : clear()) ? null : 'TERRAIN'
  }

  private setTrack(kind: PodTrack['kind'], entityId: string | null, pointNED: Vec3, sight?: PodSight): void {
    this.state.track = { kind, entityId, pointNED: [...pointNED] }
    this.state.lockedEntityId = entityId
    this.state.designatedNED = [...pointNED]
    this.state.tracking = true
    this.setMask(null)
    this.holdDirNED = null
    this.holdPending = false
    this.los.invalidate()
    if (sight) this.pointAt(pointNED, sight)
  }

  private clearTrack(): void {
    this.state.track = null
    this.state.lockedEntityId = null
    this.state.designatedNED = null
    this.state.tracking = false
    this.setMask(null)
  }

  private setMask(reason: PodMaskReason | null): void {
    this.state.masked = reason !== null
    this.state.maskReason = reason
  }

  /** Turn the gimbal to a ground point, as far as it will go. */
  private pointAt(pointNED: Vec3, sight: PodSight): void {
    const eye = podEyeNED(sight.ownNED, sight.attitude, sight.mount ?? NO_AIRFRAME)
    const angles = gimbalAngles(
      [pointNED[0] - eye[0], pointNED[1] - eye[1], pointNED[2] - eye[2]], sight.attitude)
    const reach = clampGimbal(angles.az, angles.el)
    this.state.gimbalAzDeg = reach.az
    this.state.gimbalElDeg = reach.el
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

function raised(pointNED: Vec3, m: number): Vec3 {
  return [pointNED[0], pointNED[1], pointNED[2] - m]
}

function toBody(dirNED: Vec3, attitude: Quat): Vec3 {
  return quatRotateVec([attitude[0], -attitude[1], -attitude[2], -attitude[3]], dirNED)
}

/** Body-frame gimbal angles that point along a world direction. */
function gimbalAngles(dirNED: Vec3, attitude: Quat): { az: number; el: number } {
  return bodyAngles(toBody(dirNED, attitude))
}

function bodyAngles(body: Vec3): { az: number; el: number } {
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
