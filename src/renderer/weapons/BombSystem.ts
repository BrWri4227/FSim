import * as THREE from 'three'
import type { Vec3 } from '../types/common'
import type { GroundTarget } from '../entities/GroundTarget'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { structureHit } from '../scene/StructureColliders'
import { ExplosionManager, impactSurface } from '../scene/ExplosionEffect'
import { nedToThree, v3add, v3scale, v3len, quatRotateVec } from '../utils/MathUtils'
import type { CombatEventSink } from '../combat/CombatEvents'
import { blastTargets } from '../combat/HitResolver'
import { hittableFromGround, type Hittable } from '../combat/Hittable'
import type { BombSpec } from '../data/weapons/bombs'
import { bombAcceleration, clusterRadiusM, predictBombImpact } from './BombBallistics'
import { buildMunition, getFlyingMunitionMaterials } from './munitions/Munitions'
import type { MunitionId } from './munitions/MunitionShapes'
import { AUTO_LASE_SEC, steerAccel } from './laserGuidance'
import { defaultRng, type Rng } from '../combat/rng'

interface BombInstance {
  releaseId: string
  spec: BombSpec
  positionNED: Vec3
  velocityNED: Vec3
  ageSec: number
  /** The point a GPS bomb left with. A laser bomb holds none: it follows what it sees. */
  aimNED: Vec3 | null
  /** A laser bomb within {@link AUTO_LASE_SEC} of the ground: it wants the laser. */
  terminal: boolean
  /** Time until the next look at how long a laser bomb has left. */
  laseCheckSec: number
  mesh: THREE.Object3D
  active: boolean
  /** Another player's bomb, for show: it ends at the ground without an effect. */
  copy?: boolean
}

/** What a laser bomb's seeker sees from where it is now: its spot, or null. */
export type SpotSeeker = (positionNED: Vec3, velocityNED: Vec3) => Vec3 | null

/** How often a falling laser bomb's time to impact is predicted again (s). */
const LASE_CHECK_SEC = 0.25

/** How each bomb looks once dropped; a Paveway's wings have sprung open. */
const FALLING: Record<string, MunitionId> = { mk82: 'mk82', gbu12: 'gbu12_open', gbu38: 'gbu38', cbu87: 'cbu87' }

export class BombSystem {
  private bombs: BombInstance[] = []
  private scene: THREE.Scene
  private explosions: ExplosionManager
  /** Where RELEASE, HIT and IMPACT drafts go; null emits nothing. */
  private eventSink: CombatEventSink | null = null
  /** Who dropped these bombs, as the events report it. */
  private eventShooterId = ''
  /** Cluster submunitions on their way down. */
  private pendingClusters: Array<{
    releaseId: string
    spec: BombSpec
    centre: Vec3
    points: Vec3[]
    landInSec: number
    radius: number
  }> = []
  /** Drops so far. Never reset, so a rearm or a fresh jet cannot reuse an identity. */
  private releaseCount = 0
  /** Random source for bomblet scatter. */
  private rng: Rng = defaultRng
  /** Bombs that hit the ground before their fuze armed. */
  duds = 0

  constructor(scene: THREE.Scene) {
    this.scene = scene
    this.explosions = new ExplosionManager(scene)
  }

  /**
   * Publish this system's drops, hits and terrain impacts as combat events,
   * credited to `shooterId` (the system's owner). Null disconnects.
   */
  setCombatEventSink(sink: CombatEventSink | null, shooterId: string): void {
    this.eventSink = sink
    this.eventShooterId = shooterId
  }

  setRng(rng: Rng): void {
    this.rng = rng
  }

  /** Drop a bomb — initial velocity equals shooter velocity, no separation impulse. */
  drop(
    spec: BombSpec,
    shooterPos: Vec3,
    shooterVel: Vec3,
    shooterQuat: [number, number, number, number],
    hardpointBodyOffset?: Vec3,
    aimNED: Vec3 | null = null,
  ): void {
    const hpNED = hardpointBodyOffset
      ? quatRotateVec(shooterQuat, hardpointBodyOffset)
      : ([0, 0, 0] as Vec3)
    const initPos: Vec3 = [
      shooterPos[0] + hpNED[0],
      shooterPos[1] + hpNED[1],
      shooterPos[2] + hpNED[2],
    ]
    const mesh = buildMunition(FALLING[spec.id] ?? 'mk82', getFlyingMunitionMaterials())
    this.scene.add(mesh)
    const releaseId = `${this.eventShooterId}:BOMB:${++this.releaseCount}`
    this.bombs.push({
      releaseId,
      spec,
      positionNED: initPos,
      velocityNED: [...shooterVel] as Vec3,
      ageSec: 0,
      aimNED: spec.gpsGuided && aimNED ? [...aimNED] as Vec3 : null,
      terminal: false,
      laseCheckSec: 0,
      mesh,
      active: true,
    })
    this.eventSink?.({
      kind: 'RELEASE',
      shooterId: this.eventShooterId,
      weaponId: spec.id,
      weaponClass: 'BOMB',
      releaseId,
      shooterState: {
        positionNED: [shooterPos[0], shooterPos[1], shooterPos[2]],
        velocityNED: [shooterVel[0], shooterVel[1], shooterVel[2]],
      },
    })
  }

  /**
   * Show another player's bomb, from where it left his jet. It raises no event
   * and does not burst: its owner says where and when it did ({@link burst}).
   */
  launchCopy(spec: BombSpec, releaseId: string, positionNED: Vec3, velocityNED: Vec3, aimNED: Vec3 | null = null): void {
    const mesh = buildMunition(FALLING[spec.id] ?? 'mk82', getFlyingMunitionMaterials())
    this.scene.add(mesh)
    this.bombs.push({
      releaseId, spec, positionNED: [...positionNED], velocityNED: [...velocityNED], ageSec: 0,
      aimNED: spec.gpsGuided && aimNED ? [...aimNED] : null, terminal: false, laseCheckSec: 0, mesh, active: true, copy: true,
    })
  }

  /** Take a copy away, or the bomblets it has let go. */
  removeCopy(releaseId: string): void {
    const i = this.bombs.findIndex(b => b.releaseId === releaseId)
    if (i >= 0) this.scene.remove(this.bombs.splice(i, 1)[0]!.mesh)
    const open = this.pendingClusters.findIndex(c => c.releaseId === releaseId)
    if (open >= 0) this.pendingClusters.splice(open, 1)
  }

  /** Draw a bomb going off, or burying itself when its fuze had not armed. */
  burst(atNED: Vec3, armed: boolean, wall: boolean): void {
    const pos = nedToThree(atNED)
    pos.y = Math.max(pos.y, getTerrainHeightAtNED(atNED))
    this.explosions.spawn(pos, armed ? 'bomb' : 'cannon', wall ? 'skin' : impactSurface(atNED[0], atNED[1]))
  }

  /** Bombs still falling, and dispensers whose bomblets have yet to land. */
  get outstandingCount(): number {
    return this.bombs.length + this.pendingClusters.length
  }

  /** The drops that still have an effect to come. */
  get unresolvedReleaseIds(): readonly string[] {
    return [...this.bombs, ...this.pendingClusters].map(b => b.releaseId)
  }

  /** True while a falling laser bomb is near enough to the ground to need the laser. */
  needsLaser(): boolean {
    return this.bombs.some(b => b.terminal)
  }

  update(dt: number, groundTargets: GroundTarget[], seeker?: SpotSeeker): void {
    // Explosion particle pool is shared per-scene and stepped once per tick from
    // FlightSession.tick() via stepExplosionPool — see the note in MissileSystem.update.
    this.stepClusters(dt, groundTargets)
    // How the resolver sees the ground units: built once, read live.
    const groundHittables: Hittable[] = this.bombs.length > 0 ? groundTargets.map(hittableFromGround) : []
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i]!
      if (!b.active) continue
      b.ageSec += dt

      // Drag and gravity, shared with the CCIP/CCRP predictor (BombBallistics).
      const fall = bombAcceleration(b.spec, b.positionNED, b.velocityNED)

      // A GPS bomb steers for the point it left with. A laser bomb steers only
      // while it sees its spot, and otherwise coasts: the last spot is not kept.
      const aim = b.spec.laserGuided ? seeker?.(b.positionNED, b.velocityNED) ?? null : b.aimNED
      const guideAccel: Vec3 = aim ? steerAccel(b.spec, b.positionNED, b.velocityNED, aim) : [0, 0, 0]

      const totalAccel = v3add(fall, guideAccel)
      b.velocityNED = v3add(b.velocityNED, v3scale(totalAccel, dt)) as Vec3
      const prevPos = b.positionNED
      b.positionNED = v3add(b.positionNED, v3scale(b.velocityNED, dt)) as Vec3
      const wall = structureHit(prevPos, b.positionNED)
      if (wall) b.positionNED = wall.pointNED
      const height = getTerrainHeightAtNED(b.positionNED)

      if (b.spec.laserGuided && !b.terminal && (b.laseCheckSec -= dt) <= 0) {
        b.laseCheckSec = LASE_CHECK_SEC
        b.terminal = predictBombImpact(
          b.spec, b.positionNED, b.velocityNED, getTerrainHeightAtNED, 0.1, AUTO_LASE_SEC) !== null
      }

      // A cluster dispenser opens at its function height and is gone; the
      // submunitions land a moment later (stepClusters).
      const c = b.spec.cluster
      if (c && b.ageSec >= (b.spec.armingSec ?? 0) && -b.positionNED[2] - height <= c.functionAglM) {
        this.openCluster(b)
        this.scene.remove(b.mesh)
        b.active = false
        this.bombs.splice(i, 1)
        continue
      }

      const armed = b.ageSec >= (b.spec.armingSec ?? 0)
      // Bombs have contact fuzes: they fly to the ground and splash from there,
      // rather than going off at the edge of their own blast on the way in.
      if (wall || -b.positionNED[2] <= height) {
        if (b.copy) {
          this.scene.remove(b.mesh)
          this.bombs.splice(i, 1)
          continue
        }
        // Apply splash damage to nearby ground targets too — unless the fuze
        // never armed, when the bomb just buries itself.
        if (armed && !c) {
          const splash = blastTargets(b.positionNED, b.spec.lethalRadiusM, groundHittables, { horizontal: true })
          for (const { target: h, distanceM: d } of splash) {
            const gt = groundTargets[groundHittables.indexOf(h)]
            if (!gt) continue
            const falloff = 1 - d / b.spec.lethalRadiusM
            const damage = b.spec.damageAtCenter * falloff * 0.85
            const dealt = gt.applyDamage(damage, 'BOMB')
            this.emitHit(b, gt.entityId, dealt, damage)
          }
        }
        this.eventSink?.({
          kind: 'IMPACT',
          shooterId: this.eventShooterId,
          weaponId: b.spec.id,
          weaponClass: 'BOMB',
          impactNED: [b.positionNED[0], b.positionNED[1], b.positionNED[2]],
          releaseId: b.releaseId,
        })
        if (!armed) this.duds++
        this.burst(b.positionNED, armed, wall !== null)
        this.scene.remove(b.mesh)
        b.active = false
        this.bombs.splice(i, 1)
        continue
      }

      // Safety timeout
      if (b.ageSec > 60) {
        this.scene.remove(b.mesh)
        b.active = false
        this.bombs.splice(i, 1)
      }
    }
  }

  /** Place the models. Call once per rendered frame. */
  updateMeshes(): void {
    for (const b of this.bombs) {
      b.mesh.position.copy(nedToThree(b.positionNED))
      if (v3len(b.velocityNED) > 1) {
        const vDir = nedToThree(b.velocityNED).normalize()
        b.mesh.lookAt(b.mesh.position.clone().add(vDir))
      }
    }
  }

  /**
   * The dispenser has opened: scatter the bomblets over a disc around where the
   * canister would have landed. They land when the canister would have.
   */
  private openCluster(b: BombInstance): void {
    const c = b.spec.cluster!
    const impact = predictBombImpact(b.spec, b.positionNED, b.velocityNED, getTerrainHeightAtNED, 1 / 30)
    if (!impact) return
    const agl = -b.positionNED[2] - getTerrainHeightAtNED(b.positionNED)
    const radius = clusterRadiusM(b.spec, agl)
    const points: Vec3[] = []
    for (let k = 0; k < c.bomblets; k++) {
      // Uniform over the disc, slightly stretched along the track.
      const r = radius * Math.sqrt(this.rng())
      const a = this.rng() * Math.PI * 2
      const vN = impact.velocityNED[0], vE = impact.velocityNED[1]
      const gs = Math.max(1, Math.hypot(vN, vE))
      const along = Math.cos(a) * r * 1.3
      const across = Math.sin(a) * r * 0.85
      const n = impact.impactNED[0] + (vN / gs) * along - (vE / gs) * across
      const e = impact.impactNED[1] + (vE / gs) * along + (vN / gs) * across
      points.push([n, e, -getTerrainHeightAtNED([n, e, 0])])
    }
    this.pendingClusters.push({
      releaseId: b.releaseId, spec: b.spec, centre: impact.impactNED, points, landInSec: impact.timeSec, radius,
    })
  }

  /** Land the bomblets that are due: one HIT per unit they hurt, one IMPACT per dispenser. */
  private stepClusters(dt: number, groundTargets: readonly GroundTarget[]): void {
    for (let i = this.pendingClusters.length - 1; i >= 0; i--) {
      const pc = this.pendingClusters[i]!
      pc.landInSec -= dt
      if (pc.landInSec > 0) continue
      const c = pc.spec.cluster!
      for (const gt of groundTargets) {
        if (gt.state.destroyed) continue
        const p = gt.state.positionNED
        // Cheap reject: the unit is nowhere near the footprint.
        if (Math.hypot(p[0] - pc.centre[0], p[1] - pc.centre[1]) > pc.radius * 1.4 + c.bombletRadiusM) continue
        let raw = 0
        for (const q of pc.points) {
          const d = Math.hypot(q[0] - p[0], q[1] - p[1])
          if (d < c.bombletRadiusM) raw += c.bombletDamage * (1 - d / c.bombletRadiusM)
        }
        if (raw <= 0) continue
        const dealt = gt.applyDamage(raw, 'CLUSTER')
        this.eventSink?.({
          kind: 'HIT',
          shooterId: this.eventShooterId,
          targetId: gt.entityId,
          targetKind: 'GROUND',
          weaponId: pc.spec.id,
          weaponClass: 'BOMB',
          damage: dealt,
          rawDamage: raw,
          damageKind: 'CLUSTER',
          impactNED: [p[0], p[1], p[2]],
          releaseId: pc.releaseId,
        })
      }
      this.eventSink?.({
        kind: 'IMPACT',
        shooterId: this.eventShooterId,
        weaponId: pc.spec.id,
        weaponClass: 'BOMB',
        impactNED: [pc.centre[0], pc.centre[1], pc.centre[2]],
        releaseId: pc.releaseId,
      })
      // Unresolved until its effects are out.
      this.pendingClusters.splice(i, 1)
      // A rippling carpet: a couple of dozen of the bomblet bursts are drawn.
      const step = Math.max(1, Math.floor(pc.points.length / 24))
      for (let k = 0; k < pc.points.length; k += step) {
        const q = pc.points[k]!
        this.explosions.spawn(nedToThree(q), 'cannon', impactSurface(q[0], q[1]))
      }
    }
  }

  /** A ground unit damaged by this bomb: one HIT, no zone, at the bomb. */
  private emitHit(b: BombInstance, targetId: string, damage: number, rawDamage: number): void {
    this.eventSink?.({
      kind: 'HIT',
      shooterId: this.eventShooterId,
      targetId,
      targetKind: 'GROUND',
      weaponId: b.spec.id,
      weaponClass: 'BOMB',
      damage,
      rawDamage,
      damageKind: 'BOMB',
      impactNED: [b.positionNED[0], b.positionNED[1], b.positionNED[2]],
      releaseId: b.releaseId,
    })
  }

  getBombs(): ReadonlyArray<{ releaseId: string; positionNED: Vec3; velocityNED: Vec3; aimNED: Vec3 | null; spec: BombSpec }> {
    return this.bombs
  }

  clear(): void {
    for (const b of this.bombs) this.scene.remove(b.mesh)
    this.bombs.length = 0
    this.pendingClusters.length = 0
  }

  dispose(): void {
    this.clear()
    this.explosions.dispose()
  }
}
