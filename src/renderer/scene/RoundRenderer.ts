import * as THREE from 'three'
import type { Vec3 } from '../types/common'

/**
 * Pooled renderer for gun rounds and tracers (HIT-08).
 *
 * One InstancedMesh per renderer: a unit streak, stretched along each round's
 * velocity and drawn additively. Rounds are pushed fresh every frame between
 * begin() and end(); nothing is added to or removed from the scene per round,
 * so a 65 rounds-per-second gun or a battery of AAA costs one draw call.
 *
 * Positions come in as NED and are converted inline (x = east, y = up,
 * z = south), without allocating.
 */
export interface RoundRendererOptions {
  /** Most streaks drawn at once; extra pushes in a frame are dropped. */
  capacity?: number
  /** Streak colour. */
  color?: number
  /** Streak radius (m). */
  radiusM?: number
}

const _m = new THREE.Matrix4()
const _pos = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _scale = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

export class RoundRenderer {
  readonly mesh: THREE.InstancedMesh
  private readonly capacity: number
  private count = 0

  constructor(private readonly scene: THREE.Scene, opts: RoundRendererOptions = {}) {
    this.capacity = opts.capacity ?? 512
    const r = opts.radiusM ?? 0.12
    // A cylinder along +Y, from y = -1 to y = 0: the streak trails behind the round.
    const geo = new THREE.CylinderGeometry(r, r * 0.6, 1, 5, 1, true)
    geo.translate(0, -0.5, 0)
    const mat = new THREE.MeshBasicMaterial({
      color: opts.color ?? 0xffb347,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    this.mesh = new THREE.InstancedMesh(geo, mat, this.capacity)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.name = 'round-renderer'
    scene.add(this.mesh)
  }

  begin(): void {
    this.count = 0
  }

  /**
   * Draw one streak ending at `positionNED`, trailing back along
   * `velocityNED` for `lengthM` metres. Returns false once the pool is full.
   */
  push(positionNED: Vec3, velocityNED: Vec3, lengthM: number): boolean {
    if (this.count >= this.capacity) return false
    const speed = Math.hypot(velocityNED[0], velocityNED[1], velocityNED[2])
    if (speed < 1e-3) return true
    _pos.set(positionNED[1], -positionNED[2], -positionNED[0])
    _dir.set(velocityNED[1] / speed, -velocityNED[2] / speed, -velocityNED[0] / speed)
    _q.setFromUnitVectors(UP, _dir)
    // Width stays constant; scale only along the streak.
    _scale.set(1, Math.max(0.5, lengthM), 1)
    _m.compose(_pos, _q, _scale)
    this.mesh.setMatrixAt(this.count++, _m)
    return true
  }

  end(): void {
    this.mesh.count = this.count
    this.mesh.instanceMatrix.needsUpdate = true
  }

  get drawnCount(): number {
    return this.count
  }

  dispose(): void {
    this.scene.remove(this.mesh)
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
