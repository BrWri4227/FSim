import * as THREE from 'three'
import type { Vec3 } from '../types/common'

/**
 * Draws the world between two simulation steps.
 *
 * The world steps at 60 Hz whatever the display does, so at 144 Hz a picture of
 * the latest step holds still for two or three frames and then jumps. Instead
 * every frame shows the pose part of the way from the previous step to the
 * current one:
 *
 *   record()   just before a step: where everything is now
 *   apply()    before drawing: put the blended poses in place
 *   restore()  after drawing: put the simulation's own back
 *
 * Blended poses go into the live objects, so everything that draws (camera,
 * HUD, cockpit, pod picture, smoke) agrees without knowing about this. The
 * simulation's own arrays are set aside, never written to, and come back as the
 * same objects, so nothing drawn can change the flight.
 *
 * All of it must be handed over by the same `visit` each time. One left out is
 * drawn up to a step ahead of the rest: metres, next to a jet.
 */

type Quat = [number, number, number, number]

/** Something simulated by position and velocity, NED: a jet, missile, round, flare. */
export interface MovingBody {
  positionNED: Vec3
  velocityNED: Vec3
  attitudeQuat?: Quat
  pitchDeg?: number
  rollDeg?: number
  headingDeg?: number
  altitudeM?: number
}

/** A cue computed each step for a point in the world, such as the gun lead. */
export interface AimCue {
  aimPointNED: Vec3
}

export interface PoseVisitor {
  body(b: MovingBody): void
  /** A model moved directly by the simulation. `velocity` (m/s, world) places it on its first step. */
  object(o: THREE.Object3D, velocity?: THREE.Vector3): void
  /** `owner` is the same object from step to step; the cue itself is a new one each time. */
  cue(owner: object, cue: AimCue | null): void
}

/** Calls the visitor with everything that moves. */
export type VisitMovers = (v: PoseVisitor) => void

/** This far in one step, and this far off the path its velocity gives: it was moved, not flown (m). */
const JUMP_M = 10
/** The same for things with no known velocity (m); 1500 m/s is 25 m a step. */
const JUMP_NO_VELOCITY_M = 40
/** An Euler angle turning more than this in a step has flipped over the vertical. */
const FLIP_DEG = 45

interface BodyPose {
  step: number
  pos: Vec3
  vel: Vec3
  quat: Quat
  pitch: number
  roll: number
  heading: number
  altitude: number
  /** The body's own values, set aside while it is drawn. */
  own: Omit<Required<MovingBody>, 'attitudeQuat'> & { attitudeQuat: Quat | undefined }
  turned: boolean
  // What is lent to the body while it is drawn; reused every frame.
  drawnPos: Vec3
  drawnVel: Vec3
  drawnQuat: Quat
}

interface ObjectPose {
  step: number
  pos: THREE.Vector3
  quat: THREE.Quaternion
  scale: THREE.Vector3
}

const _pos = new THREE.Vector3()
const _quat = new THREE.Quaternion()
const _scale = new THREE.Vector3()

const mix = (a: number, b: number, t: number): number => a + (b - a) * t

function mix3(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>, t: number): void {
  for (let i = 0; i < 3; i++) out[i] = mix(a[i]!, b[i]!, t)
}

function set3(out: Vec3, v: Readonly<Vec3>): void {
  out[0] = v[0]; out[1] = v[1]; out[2] = v[2]
}

/** Shortest way round between two headings or angles that wrap at 360. */
function mixDeg(a: number, b: number, t: number): number {
  const turn = ((b - a + 540) % 360 + 360) % 360 - 180
  return Math.abs(turn) > FLIP_DEG ? b : b - turn * (1 - t)
}

/** Turns between two steps are small, so a normalised lerp is as even as a slerp. */
function mixQuat(out: Quat, a: Readonly<Quat>, b: Readonly<Quat>, t: number): void {
  const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1
  for (let i = 0; i < 4; i++) out[i] = mix(sign * a[i]!, b[i]!, t)
  const n = Math.hypot(out[0], out[1], out[2], out[3])
  for (let i = 0; i < 4; i++) out[i]! /= n
}

/** Where a top-level model is on screen this frame, which `position` is not while a blended pose is applied. */
export function drawnPosition(o: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  if (o.matrixAutoUpdate) return out.copy(o.position)
  return out.setFromMatrixPosition(o.matrix)
}

export class DrawPoses {
  /** Counts steps; a pose recorded for an older one is out of date. */
  private step = 0
  private readonly bodies = new WeakMap<MovingBody, BodyPose>()
  private readonly objects = new WeakMap<THREE.Object3D, ObjectPose>()
  private readonly cues = new WeakMap<object, { step: number; pos: Vec3 }>()
  /** Bodies drawn with a lent pose right now. */
  private readonly lent: MovingBody[] = []
  private readonly undo: (() => void)[] = []
  private alpha = 1

  constructor(private readonly stepSec: number) {}

  /** Seconds the picture is behind the latest step. */
  get behindSec(): number {
    return (1 - this.alpha) * this.stepSec
  }

  /** Remember where everything is; call right before the step that moves it. */
  record(visit: VisitMovers): void {
    this.step++
    visit(this.recorder)
  }

  /** Show everything `alpha` (0..1) of the way through the latest step. */
  apply(alpha: number, visit: VisitMovers): void {
    this.restore()
    this.alpha = Math.min(1, Math.max(0, alpha))
    visit(this.blender)
  }

  /** Give the simulation its own poses back. */
  restore(): void {
    for (let i = this.undo.length - 1; i >= 0; i--) this.undo[i]!()
    this.undo.length = 0
    for (const b of this.lent) {
      const { own, turned } = this.bodies.get(b)!
      b.positionNED = own.positionNED
      b.velocityNED = own.velocityNED
      if (!turned) continue
      b.attitudeQuat = own.attitudeQuat
      if (b.pitchDeg !== undefined) b.pitchDeg = own.pitchDeg
      if (b.rollDeg !== undefined) b.rollDeg = own.rollDeg
      if (b.headingDeg !== undefined) b.headingDeg = own.headingDeg
      if (b.altitudeM !== undefined) b.altitudeM = own.altitudeM
    }
    this.lent.length = 0
    this.alpha = 1
  }

  private bodyPose(b: MovingBody): BodyPose {
    let p = this.bodies.get(b)
    if (!p) {
      p = {
        step: -1, pos: [0, 0, 0], vel: [0, 0, 0], quat: [1, 0, 0, 0], pitch: 0, roll: 0, heading: 0, altitude: 0,
        own: { positionNED: b.positionNED, velocityNED: b.velocityNED, attitudeQuat: undefined, pitchDeg: 0, rollDeg: 0, headingDeg: 0, altitudeM: 0 },
        turned: false,
        drawnPos: [0, 0, 0], drawnVel: [0, 0, 0], drawnQuat: [1, 0, 0, 0],
      }
      this.bodies.set(b, p)
    }
    return p
  }

  private readonly recorder: PoseVisitor = {
    body: b => {
      const p = this.bodyPose(b)
      p.step = this.step
      set3(p.pos, b.positionNED)
      set3(p.vel, b.velocityNED)
      const q = b.attitudeQuat
      if (q) for (let i = 0; i < 4; i++) p.quat[i] = q[i]!
      p.pitch = b.pitchDeg ?? 0
      p.roll = b.rollDeg ?? 0
      p.heading = b.headingDeg ?? 0
      p.altitude = b.altitudeM ?? 0
    },
    object: o => {
      let p = this.objects.get(o)
      if (!p) {
        p = { step: 0, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: new THREE.Vector3() }
        this.objects.set(o, p)
      }
      p.step = this.step
      p.pos.copy(o.position)
      p.quat.copy(o.quaternion)
      p.scale.copy(o.scale)
    },
    cue: (owner, cue) => {
      if (cue) this.cues.set(owner, { step: this.step, pos: [...cue.aimPointNED] })
      else this.cues.delete(owner)
    },
  }

  private readonly blender: PoseVisitor = {
    body: b => {
      const p = this.bodyPose(b)
      const { positionNED: pos, velocityNED: vel } = b
      const t = this.alpha
      const back = this.behindSec
      const dn = pos[0] - p.pos[0], de = pos[1] - p.pos[1], dd = pos[2] - p.pos[2]
      const sec = this.stepSec
      // Not moving at all is no jump either: a round left hanging when its jet stops updating.
      const flown = p.step === this.step && (Math.hypot(dn, de, dd) < JUMP_M ||
        Math.hypot(dn - vel[0] * sec, de - vel[1] * sec, dd - vel[2] * sec) < JUMP_M)
      if (flown) {
        mix3(p.drawnPos, p.pos, pos, t)
        mix3(p.drawnVel, p.vel, vel, t)
      } else {
        // New this step, or put somewhere else: it has no path from where it was.
        // Back along its own velocity keeps it level with everything around it.
        for (let i = 0; i < 3; i++) p.drawnPos[i] = pos[i]! - vel[i]! * back
        set3(p.drawnVel, vel)
      }
      const { attitudeQuat, pitchDeg, rollDeg, headingDeg, altitudeM } = b
      const { own } = p
      own.positionNED = pos
      own.velocityNED = vel
      own.attitudeQuat = attitudeQuat
      own.pitchDeg = pitchDeg ?? 0
      own.rollDeg = rollDeg ?? 0
      own.headingDeg = headingDeg ?? 0
      own.altitudeM = altitudeM ?? 0
      p.turned = flown && attitudeQuat !== undefined
      this.lent.push(b)
      b.positionNED = p.drawnPos
      b.velocityNED = p.drawnVel
      if (flown && attitudeQuat) {
        mixQuat(p.drawnQuat, p.quat, attitudeQuat, t)
        b.attitudeQuat = p.drawnQuat
        if (pitchDeg !== undefined) b.pitchDeg = mixDeg(p.pitch, pitchDeg, t)
        if (rollDeg !== undefined) b.rollDeg = mixDeg(p.roll, rollDeg, t)
        if (headingDeg !== undefined) b.headingDeg = mixDeg(p.heading, headingDeg, t)
        if (altitudeM !== undefined) b.altitudeM = mix(p.altitude, altitudeM, t)
      }
    },
    object: (o, velocity) => {
      const p = this.objects.get(o)
      const known = p?.step === this.step
      _pos.copy(o.position)
      _quat.copy(o.quaternion)
      _scale.copy(o.scale)
      const moved = known ? _pos.distanceTo(p.pos) : 0
      const jumped = known && (velocity
        ? moved >= JUMP_M && _pos.addScaledVector(velocity, -this.stepSec).distanceTo(p.pos) >= JUMP_M
        : moved >= JUMP_NO_VELOCITY_M)
      _pos.copy(o.position)
      if (known && !jumped) {
        _pos.lerpVectors(p.pos, o.position, this.alpha)
        _quat.slerpQuaternions(p.quat, o.quaternion, this.alpha)
        _scale.lerpVectors(p.scale, o.scale, this.alpha)
      } else if (velocity) {
        _pos.addScaledVector(velocity, -this.behindSec)
      }
      // Only the matrix is changed. Position and rotation are the simulation's own
      // here, and three rounds an Euler angle that goes through a quaternion and back.
      const auto = o.matrixAutoUpdate
      o.matrixAutoUpdate = false
      o.matrix.compose(_pos, _quat, _scale)
      o.matrixWorldNeedsUpdate = true
      this.undo.push(() => {
        o.matrixAutoUpdate = auto
        o.updateMatrix()
        o.matrixWorldNeedsUpdate = true
      })
    },
    cue: (owner, cue) => {
      const p = this.cues.get(owner)
      if (!cue || p?.step !== this.step) return
      const own = cue.aimPointNED
      // A new target, not the same one moving.
      if (Math.hypot(own[0] - p.pos[0], own[1] - p.pos[1], own[2] - p.pos[2]) >= JUMP_NO_VELOCITY_M) return
      const drawn: Vec3 = [0, 0, 0]
      mix3(drawn, p.pos, own, this.alpha)
      cue.aimPointNED = drawn
      this.undo.push(() => { cue.aimPointNED = own })
    },
  }
}
