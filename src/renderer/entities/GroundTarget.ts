import * as THREE from 'three'
import { armourOf, type ArmourClass, type GroundTargetSpec, type GroundTargetState, type GroundTeam } from '../types/groundTarget'
import type { GroundSpawnRole } from '../types/mission'
import { armouredDamage, type GroundDamageKind } from '../combat/DamageTable'
import { nedToThree } from '../utils/MathUtils'
import { SPAWN_FIRE_DELAY_SEC } from '../mission/spawnRules'
import type { PoseVisitor } from '../scene/DrawPoses'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { shelterSolids, type Solid } from '../scene/StructureColliders'
import { buildGroundTargetModel } from '../scene/GroundTargetModels'

let _gtCounter = 0

/** Signal orange, unlit, so it reads the same from any side of the sun. */
const PANEL_COLOUR = 0xff5a00

/**
 * A static or slow-moving ground entity. Receives damage from missiles / bombs
 * but has no flight model. Discriminated from Aircraft via `readonly type`.
 */
export class GroundTarget {
  readonly type = 'GROUND' as const
  readonly entityId: string
  readonly spec: GroundTargetSpec
  readonly armour: ArmourClass
  /** Side the unit fights for; RED units engage the player, BLUE ones do not. */
  team: GroundTeam = 'RED'
  /** Part the scenario gives the unit, for briefs and BDA; null where it gives none. */
  role: GroundSpawnRole | null = null
  /** Scenario group (a layered-defence cluster, a column), for briefs and BDA. */
  groupId: string | null = null
  /** Shared ground units apply only health changes confirmed by the server. */
  serverOwned = false
  state: GroundTargetState
  /** SAM missiles left in the launcher (Infinity when the spec sets none). */
  samRoundsRemaining: number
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
  private meshDetached = false

  constructor(spec: GroundTargetSpec, scene: THREE.Scene, positionNED: [number, number, number], headingDeg = 0, entityId?: string) {
    this.entityId = entityId ?? `ground_${++_gtCounter}`
    this.spec = spec
    this.armour = armourOf(spec)
    this.samRoundsRemaining = spec.samRounds ?? Infinity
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

  private solidsCache: Solid[] | null = null
  /** The arched shelter jets can fly into. Only meaningful for a STRUCTURE, which never moves. */
  get solids(): Solid[] {
    const { lengthM, widthM, heightM } = this.spec.meshSize
    return this.solidsCache ??= shelterSolids(this.state.positionNED, this.state.headingDeg, lengthM, widthM, heightM)
  }

  private buildMesh(): THREE.Group {
    const model = buildGroundTargetModel(this.spec)
    this.radarDish = model.radarPivot
    this.turret = model.turretPivot
    return model.group
  }

  /**
   * Orange recognition panels on the roof and sides, so a pilot can tell a
   * friendly vehicle from the enemy's of the same model. Each unit gets its own
   * geometry and material: a wreck chars them and dispose() frees them.
   */
  addRecognitionPanels(): void {
    const { lengthM, widthM, heightM } = this.spec.meshSize
    const panel = (w: number, h: number, l: number, x: number, y: number): void => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), new THREE.MeshBasicMaterial({ color: PANEL_COLOUR }))
      mesh.name = 'recognition-panel'
      // Over the load bed, behind the cab.
      mesh.position.set(x, y, lengthM * 0.18)
      this.mesh.add(mesh)
    }
    panel(widthM, 0.1, lengthM * 0.5, 0, heightM + 0.2)
    for (const side of [-1, 1]) panel(0.1, heightM * 0.3, lengthM * 0.45, side * (widthM / 2 + 0.06), heightM * 0.72)
  }

  /**
   * Take damage. With a damage kind the amount is scaled by the weapon-vs-armour
   * table (combat/DamageTable); without one it is applied as given. Returns the
   * armoured loss. Server-owned units keep their local health until confirmed.
   */
  applyDamage(amount: number, kind?: GroundDamageKind): number {
    if (this.state.destroyed || this.state.invincible) return 0
    const dealt = Math.min(this.state.hp, Math.max(0, armouredDamage(amount, kind, this.armour)))
    if (this.serverOwned) return dealt
    this.state.hp -= dealt
    if (this.state.hp <= 0) this.state.destroyed = true
    return dealt
  }

  /** Simple integration: ships drift along heading, statics do nothing. */
  update(dt: number, targetNED?: [number, number, number]): void {
    if (this.state.destroyed) return
    if (!this.serverOwned && this.spec.speedMS > 0) {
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

  visitMovers(v: PoseVisitor): void {
    if (this.state.destroyed || this.meshDetached) return
    if (this.spec.speedMS > 0) v.body(this.state)
    if (this.radarDish) v.object(this.radarDish)
    if (this.turret) v.object(this.turret)
  }

  updateMesh(): void {
    if (this.meshDetached) return
    if (this.state.destroyed) {
      this.mesh.visible = false
      return
    }
    const p = nedToThree(this.state.positionNED)
    this.mesh.position.set(p.x, p.y, p.z)
    this.mesh.rotation.y = -this.state.headingDeg * (Math.PI / 180)
  }

  /** True for any unit that launches SAMs (a SAM site or a MANPADS team). */
  get isSamLauncher(): boolean {
    return this.spec.samMissileId !== undefined || this.spec.category === 'SAM_SITE'
  }

  /** True if the launcher is reloaded, alive and has a round left. */
  samReadyToFire(): boolean {
    return (
      this.isSamLauncher &&
      !this.state.destroyed &&
      this.samRoundsRemaining > 0 &&
      this.samCooldownRemainingSec <= 0
    )
  }

  /** True for a live gun unit once its spawn hold-fire delay has run out. */
  gunReadyToFire(): boolean {
    return this.spec.aaa !== undefined && !this.state.destroyed && this.samCooldownRemainingSec <= 0
  }

  triggerSamCooldown(): void {
    this.samCooldownRemainingSec = this.spec.samReloadSec ?? 8
    this.samRoundsRemaining = Math.max(0, this.samRoundsRemaining - 1)
  }

  /**
   * Hand the model over to a wreck (scene/GroundWrecks): the unit stops being
   * an entity, its mesh stays in the scene. After this, dispose() leaves the
   * mesh alone.
   */
  detachWreckMesh(): THREE.Group {
    const mesh = this.mesh
    this.meshDetached = true
    this.radarDish = null
    this.turret = null
    // updateMesh hid it when it was destroyed; the wreck shows it again.
    mesh.visible = true
    return mesh
  }

  dispose(): void {
    if (this.healthBarSprite) this.scene.remove(this.healthBarSprite)
    if (this.meshDetached) return
    this.scene.remove(this.mesh)
    this.mesh.traverse(o => {
      if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose()
      const m = (o as THREE.Mesh).material
      if (Array.isArray(m)) m.forEach(mat => mat.dispose())
      else if (m) m.dispose()
    })
  }
}
