import * as THREE from 'three'
import { buildMissileMesh, getSharedMissileMaterials } from './MissileSystem'
import { MISSILE_SPECS } from '../data/weapons/catalog'
import { SAM_MISSILE_SPECS } from '../data/weapons/samMissiles'
import { MissileMotor } from '../scene/MissileMotor'
import { getTrailFields, layDetonationCloud, type TrailFields } from '../scene/TrailSmoke'
import type { ExplosionManager } from '../scene/ExplosionEffect'
import { nedToThree } from '../utils/MathUtils'

// Module-level scratch — no per-frame allocation.
const _pos = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _lookAt = new THREE.Vector3()

/** Rocket-motor burn of a missile whose type is unknown. */
const ASSUMED_BURN_SEC = 5
/** How long a missile takes to slide from beside the drawn jet to its true position. */
const CATCH_UP_SEC = 1.5
/** Further than this from its jet's snapshot is a teleport, not render delay. */
const MAX_START_OFFSET_M = 250

/**
 * Client-side visual for a missile owned by a remote player.
 *
 * The network only carries `{ position, velocity }` at the snapshot rate, so
 * without help a remote missile is a dim 2 m dart that teleports ~50 m per
 * packet and vanishes silently on impact. This class gives it:
 *   - velocity extrapolation between packets (smooth motion, no stutter)
 *   - a smoke trail + exhaust plume so an incoming shot is actually readable
 *   - a detonation flash when it leaves the peer's active-missile set
 */
export class RemoteMissileVisual {
  private readonly group: THREE.Group
  private readonly motor: MissileMotor
  private readonly trailFields: TrailFields
  private readonly scene: THREE.Scene

  private netPosNED: [number, number, number]
  private netVelNED: [number, number, number]
  private msSinceNetUpdate = 0
  private ageSec = 0

  /**
   * @param motorSec seconds since its motor lit, negative before; unset means it lights now
   * @param startOffsetNED where to draw it at first, relative to its true position
   */
  constructor(
    scene: THREE.Scene, posNED: [number, number, number], velNED: [number, number, number], weaponId?: string,
    private readonly motorSec = 0, private readonly startOffsetNED: readonly [number, number, number] = [0, 0, 0],
  ) {
    if (Math.hypot(...startOffsetNED) > MAX_START_OFFSET_M) this.startOffsetNED = [0, 0, 0]
    this.scene = scene
    this.netPosNED = [...posNED]
    this.netVelNED = [...velNED]

    const [bodyMat, finMat] = getSharedMissileMaterials()
    this.group = buildMissileMesh(bodyMat, finMat, weaponId)
    this.group.position.copy(nedToThree(posNED))
    scene.add(this.group)

    this.trailFields = getTrailFields(scene)
    const spec = weaponId === undefined ? undefined : MISSILE_SPECS[weaponId] ?? SAM_MISSILE_SPECS[weaponId]
    this.motor = new MissileMotor(this.group, this.trailFields, spec?.burnTimeSec ?? ASSUMED_BURN_SEC)
  }

  /** Fresh network sample for this missile. */
  onNetUpdate(posNED: [number, number, number], velNED: [number, number, number]): void {
    this.netPosNED = [...posNED]
    this.netVelNED = [...velNED]
    this.msSinceNetUpdate = 0
  }

  update(dtSec: number): void {
    this.ageSec += dtSec
    this.msSinceNetUpdate += dtSec * 1000

    // Dead-reckon from the last sample. Clamp so a dropped peer doesn't send
    // the mesh flying off — matches NetworkAircraft's extrapolation budget.
    const extrapSec = Math.min(this.msSinceNetUpdate / 1000, 0.3)
    const lag = 1 - THREE.MathUtils.smoothstep(this.ageSec, 0, CATCH_UP_SEC)
    _pos.set(
      this.netPosNED[1] + this.netVelNED[1] * extrapSec + this.startOffsetNED[1] * lag,
      -(this.netPosNED[2] + this.netVelNED[2] * extrapSec + this.startOffsetNED[2] * lag),
      -(this.netPosNED[0] + this.netVelNED[0] * extrapSec + this.startOffsetNED[0] * lag),
    )
    this.group.position.copy(_pos)

    const speed = Math.hypot(this.netVelNED[0], this.netVelNED[1], this.netVelNED[2])
    if (speed > 1) {
      _dir.set(this.netVelNED[1], -this.netVelNED[2], -this.netVelNED[0]).normalize()
      _lookAt.addVectors(this.group.position, _dir)
      this.group.lookAt(_lookAt)
    }

    this.motor.update(this.motorSec + this.ageSec, this.netVelNED, dtSec)
  }

  /** Detonation flash at the missile's current position. */
  explode(explosions: ExplosionManager): void {
    const p = this.group.position
    explosions.spawn(p.clone())
    layDetonationCloud(this.trailFields, p.x, p.y, p.z)
  }

  dispose(): void {
    this.scene.remove(this.group)
  }
}
