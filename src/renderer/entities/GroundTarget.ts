import * as THREE from 'three'
import type { GroundTargetSpec, GroundTargetState } from '../types/groundTarget'
import { nedToThree } from '../utils/MathUtils'
import { SPAWN_FIRE_DELAY_SEC } from '../mission/spawnRules'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { buildGroundTargetModel } from '../scene/GroundTargetModels'

let _gtCounter = 0

/**
 * A static or slow-moving ground entity. Receives damage from missiles / bombs
 * but has no flight model. Discriminated from Aircraft via `readonly type`.
 */
export class GroundTarget {
  readonly type = 'GROUND' as const
  readonly entityId: string
  readonly spec: GroundTargetSpec
  state: GroundTargetState
  mesh: THREE.Group
  private scene: THREE.Scene
  private healthBarSprite: THREE.Sprite | null = null
  /**
   * Seconds until this site may launch again.
   *
   * Seeded so a SAM cannot fire on the frame it spawns. Strike Package puts an
   * SA-10 8 km along the player's route, and it used to loose its first round on
   * tick zero — the mission opened with a missile already in the air, from well
   * inside its own no-escape zone, before the player had touched anything. Same
   * spawn artifact the BVR bandits had.
   */
  private samCooldownRemainingSec = SPAWN_FIRE_DELAY_SEC
  private radarDish: THREE.Object3D | null = null   // SAM rotating dish
  private turret:    THREE.Object3D | null = null   // ARMOR turret + barrel group
  private radarRotSpeed = 1.2 + Math.random() * 0.6  // rad/s, slightly randomised

  constructor(spec: GroundTargetSpec, scene: THREE.Scene, positionNED: [number, number, number], headingDeg = 0, entityId?: string) {
    this.entityId = entityId ?? `ground_${++_gtCounter}`
    this.spec = spec
    this.scene = scene
    this.state = {
      // Ground units sit on the terrain whatever altitude the spawner passed
      // (scenario offsets inherit the player's altitude).
      positionNED: [positionNED[0], positionNED[1], -getTerrainHeightAtNED(positionNED)],
      velocityNED: [0, 0, 0],
      attitudeQuat: [1, 0, 0, 0],
      headingDeg,
      hp: spec.hpMax,
      invincible: false,
      destroyed: false,
    }
    this.mesh = this.buildMesh()
    scene.add(this.mesh)
    this.updateMesh()
  }

  private buildMesh(): THREE.Group {
    const model = buildGroundTargetModel(this.spec)
    this.radarDish = model.radarPivot
    this.turret = model.turretPivot
    return model.group
  }

  applyDamage(amount: number): void {
    if (this.state.destroyed || this.state.invincible) return
    this.state.hp = Math.max(0, this.state.hp - amount)
    if (this.state.hp <= 0) this.state.destroyed = true
  }

  /** Simple integration: ships drift along heading, statics do nothing. */
  update(dt: number, targetNED?: [number, number, number]): void {
    if (this.state.destroyed) return
    if (this.spec.speedMS > 0) {
      const hdgRad = this.state.headingDeg * (Math.PI / 180)
      const vN = Math.cos(hdgRad) * this.spec.speedMS
      const vE = Math.sin(hdgRad) * this.spec.speedMS
      this.state.velocityNED = [vN, vE, 0]
      this.state.positionNED[0] += vN * dt
      this.state.positionNED[1] += vE * dt
    }
    if (this.samCooldownRemainingSec > 0) this.samCooldownRemainingSec = Math.max(0, this.samCooldownRemainingSec - dt)

    // Rotate SAM radar dish continuously
    if (this.radarDish) {
      this.radarDish.rotation.y += this.radarRotSpeed * dt
    }

    // Point tank turret roughly toward target
    if (this.turret && targetNED) {
      const myPos = this.state.positionNED
      const dEast = targetNED[1] - myPos[1]
      const dNorth = targetNED[0] - myPos[0]
      // Compass bearing to the target, then relative to the hull. The barrel
      // points down local -Z and a positive Y rotation turns it left, so the
      // turret's rotation is the negative of the relative bearing.
      const bearing = Math.atan2(dEast, dNorth)
      const localAz = -(bearing - this.state.headingDeg * (Math.PI / 180))
      const diff = ((localAz - this.turret.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI
      this.turret.rotation.y += Math.sign(diff) * Math.min(Math.abs(diff), 0.8 * dt)
    }
  }

  updateMesh(): void {
    if (this.state.destroyed) {
      this.mesh.visible = false
      return
    }
    const p = nedToThree(this.state.positionNED)
    this.mesh.position.set(p.x, p.y, p.z)
    this.mesh.rotation.y = -this.state.headingDeg * (Math.PI / 180)
  }

  /** True if SAM ready to fire (called by EntityManager when GMTI/SAM logic lands). */
  samReadyToFire(): boolean {
    return (
      this.spec.category === 'SAM_SITE' &&
      !this.state.destroyed &&
      this.samCooldownRemainingSec <= 0
    )
  }

  triggerSamCooldown(): void {
    this.samCooldownRemainingSec = this.spec.samReloadSec ?? 8
  }

  dispose(): void {
    this.scene.remove(this.mesh)
    if (this.healthBarSprite) this.scene.remove(this.healthBarSprite)
    this.mesh.traverse(o => {
      if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose()
      const m = (o as THREE.Mesh).material
      if (Array.isArray(m)) m.forEach(mat => mat.dispose())
      else if (m) m.dispose()
    })
  }
}
