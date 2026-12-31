import * as THREE from 'three'
import { ThrusterEffect } from './ThrusterEffect'
import { layIgnitionBurst, layMissileSmoke, PathEmitter, type TrailFields } from './TrailSmoke'

/** The shared thruster's size cut down to a missile's nozzle. */
const FLAME_SCALE = 0.6
const TAIL_OFF_SEC = 0.6
const AFTERGLOW_SEC = 0.4
/** Output left at the moment of burnout. */
const BURNOUT_LEVEL = 0.35

/** Motor output `t` seconds after it lit: a flash, a steady burn, then a tail-off. */
export function motorLevel(t: number, burnSec: number): number {
  if (t <= 0) return 0
  if (t >= burnSec) return BURNOUT_LEVEL * Math.max(0, 1 - (t - burnSec) / AFTERGLOW_SEC)
  const flash = 1 + 0.8 * Math.exp(-t / 0.12)
  return flash * (1 - (1 - BURNOUT_LEVEL) * THREE.MathUtils.smoothstep(t, burnSec - TAIL_OFF_SEC, burnSec))
}

const _nozzle = new THREE.Vector3()
const _nose = new THREE.Vector3()

/** Flame, ignition burst and smoke of one flying missile (model nose at +Z). */
export class MissileMotor {
  private readonly thruster: ThrusterEffect
  private readonly trail = new PathEmitter()
  private readonly tailZ: number
  /** The motor has been seen unlit or lighting, so the burst is still owed. */
  private burstOwed = true

  constructor(private readonly mesh: THREE.Group, private readonly fields: TrailFields | null, private readonly burnSec: number) {
    this.tailZ = mesh.userData.tailZ as number | undefined ?? -1.2
    const mount = new THREE.Object3D()
    mount.position.z = this.tailZ - 0.12
    // The thruster streams along its parent's −X; the missile's tail is at −Z.
    mount.rotation.y = -Math.PI / 2
    mount.scale.setScalar(FLAME_SCALE)
    mesh.add(mount)
    this.thruster = new ThrusterEffect(mount, 1.4)
  }

  /** Call once per frame, after the missile's mesh is placed. `litSec` is negative before ignition. */
  update(litSec: number, velocityNED: readonly [number, number, number], dt: number): void {
    const level = motorLevel(litSec, this.burnSec)
    this.thruster.update(level, false, dt)
    if (!this.fields || this.fields.frozen) return
    if (level <= 0 || litSec >= this.burnSec) { this.trail.reset(); return }

    _nose.set(0, 0, 1).applyQuaternion(this.mesh.quaternion)
    _nozzle.copy(this.mesh.position).addScaledVector(_nose, this.tailZ)
    const vx = velocityNED[1], vy = -velocityNED[2], vz = -velocityNED[0]
    if (this.burstOwed) {
      this.burstOwed = false
      // Not for one first seen well into its burn, as when joining a match.
      if (litSec < 0.5) layIgnitionBurst(this.fields, _nozzle.x, _nozzle.y, _nozzle.z, vx, vy, vz, _nose.x, _nose.y, _nose.z)
    }
    layMissileSmoke(this.fields, this.trail, _nozzle.x, _nozzle.y, _nozzle.z, vx, vy, vz, Math.min(1.3, level))
  }
}
