import * as THREE from 'three'
import type { Vec3 } from '../types/common'
import type { GroundTarget } from '../entities/GroundTarget'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { ExplosionManager, impactSurface } from '../scene/ExplosionEffect'
import { nedToThree, v3add, v3scale, v3len, quatRotateVec } from '../utils/MathUtils'
import type { CombatEventSink } from '../combat/CombatEvents'
import { blastTargets, pointProximity } from '../combat/HitResolver'
import { hittableFromGround, type Hittable } from '../combat/Hittable'
import type { BombSpec } from '../data/weapons/bombs'
import { bombAcceleration, clusterRadiusM, predictBombImpact } from './BombBallistics'
import { AUTO_LASE_SEC, steerAccel } from './laserGuidance'
import { defaultRng, type Rng } from '../combat/rng'

interface BombInstance {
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
  mesh: THREE.Mesh
  active: boolean
}

/** What a laser bomb's seeker sees from where it is now: its spot, or null. */
export type SpotSeeker = (positionNED: Vec3, velocityNED: Vec3) => Vec3 | null

/** How often a falling laser bomb's time to impact is predicted again (s). */
const LASE_CHECK_SEC = 0.25


export class BombSystem {
  private bombs: BombInstance[] = []
  private scene: THREE.Scene
  private explosions: ExplosionManager
  private bombMat = new THREE.MeshPhongMaterial({ color: 0x303a30, shininess: 30 })
  private bombGeo = new THREE.CylinderGeometry(0.14, 0.14, 2.2, 8)
  /** Where RELEASE, HIT and IMPACT drafts go; null emits nothing. */
  private eventSink: CombatEventSink | null = null
  /** Who dropped these bombs, as the events report it. */
  private eventShooterId = ''
  /** Cluster submunitions on their way down. */
  private pendingClusters: Array<{ spec: BombSpec; centre: Vec3; points: Vec3[]; landInSec: number; radius: number }> = []
  /** Random source for bomblet scatter. */
  private rng: Rng = defaultRng
  /** Bombs that hit the ground before their fuze armed. */
  duds = 0

  constructor(scene: THREE.Scene) {
    this.scene = scene
    this.explosions = new ExplosionManager(scene)
    this.bombGeo.rotateX(Math.PI / 2)  // long axis along +Z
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
    const mesh = new THREE.Mesh(this.bombGeo, this.bombMat)
    this.scene.add(mesh)
    this.bombs.push({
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
      shooterState: {
        positionNED: [shooterPos[0], shooterPos[1], shooterPos[2]],
        velocityNED: [shooterVel[0], shooterVel[1], shooterVel[2]],
      },
    })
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

      const speed = v3len(b.velocityNED)
      // Drag and gravity, shared with the CCIP/CCRP predictor (BombBallistics).
      const fall = bombAcceleration(b.spec, b.positionNED, b.velocityNED)

      // A GPS bomb steers for the point it left with. A laser bomb steers only
      // while it sees its spot, and otherwise coasts: the last spot is not kept.
      const aim = b.spec.laserGuided ? seeker?.(b.positionNED, b.velocityNED) ?? null : b.aimNED
      const guideAccel: Vec3 = aim ? steerAccel(b.spec, b.positionNED, b.velocityNED, aim) : [0, 0, 0]

      const totalAccel = v3add(fall, guideAccel)
      b.velocityNED = v3add(b.velocityNED, v3scale(totalAccel, dt)) as Vec3
      b.positionNED = v3add(b.positionNED, v3scale(b.velocityNED, dt)) as Vec3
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
      // Ground impact OR ground-target proximity. A guided bomb has no proximity
      // fuze: it flies to the ground it was aimed at and splashes from there,
      // rather than going off at the edge of its own blast on the way in.
      let detonated = false
      if (armed && !c && !b.spec.gpsGuided && !b.spec.laserGuided) {
        for (let g = 0; g < groundTargets.length; g++) {
          const contact = pointProximity(b.positionNED, groundHittables[g]!, b.spec.lethalRadiusM)
          if (!contact) continue
          const gt = groundTargets[g]!
          const falloff = 1 - contact.missDistanceM / b.spec.lethalRadiusM
          const damage = b.spec.damageAtCenter * falloff
          const dealt = gt.applyDamage(damage, 'BOMB')
          this.emitHit(b, gt.entityId, dealt)
          detonated = true
          break
        }
      }
      if (!detonated && -b.positionNED[2] <= height) {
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
            this.emitHit(b, gt.entityId, dealt)
          }
        }
        this.eventSink?.({
          kind: 'IMPACT',
          shooterId: this.eventShooterId,
          weaponId: b.spec.id,
          weaponClass: 'BOMB',
          impactNED: [b.positionNED[0], b.positionNED[1], b.positionNED[2]],
        })
        if (!armed) {
          this.duds++
          const pos = nedToThree(b.positionNED)
          pos.y = Math.max(pos.y, height)
          this.explosions.spawn(pos, 'cannon', impactSurface(b.positionNED[0], b.positionNED[1]))
          this.scene.remove(b.mesh)
          b.active = false
          this.bombs.splice(i, 1)
          continue
        }
        detonated = true
      }
      if (detonated) {
        const pos = nedToThree(b.positionNED)
        pos.y = Math.max(pos.y, height)
        this.explosions.spawn(pos, 'bomb', impactSurface(b.positionNED[0], b.positionNED[1]))
        this.scene.remove(b.mesh)
        b.active = false
        this.bombs.splice(i, 1)
        continue
      }

      // Update mesh
      b.mesh.position.copy(nedToThree(b.positionNED))
      if (speed > 1) {
        const vDir = nedToThree(b.velocityNED).normalize()
        b.mesh.lookAt(b.mesh.position.clone().add(vDir))
      }

      // Safety timeout
      if (b.ageSec > 60) {
        this.scene.remove(b.mesh)
        b.active = false
        this.bombs.splice(i, 1)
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
    this.pendingClusters.push({ spec: b.spec, centre: impact.impactNED, points, landInSec: impact.timeSec, radius })
    this.eventSink?.({
      kind: 'RELEASE',
      shooterId: this.eventShooterId,
      weaponId: b.spec.id,
      weaponClass: 'BOMB',
      shooterState: {
        positionNED: [b.positionNED[0], b.positionNED[1], b.positionNED[2]],
        velocityNED: [b.velocityNED[0], b.velocityNED[1], b.velocityNED[2]],
      },
    })
  }

  /** Land the bomblets that are due: one HIT per unit they hurt, one IMPACT per dispenser. */
  private stepClusters(dt: number, groundTargets: readonly GroundTarget[]): void {
    for (let i = this.pendingClusters.length - 1; i >= 0; i--) {
      const pc = this.pendingClusters[i]!
      pc.landInSec -= dt
      if (pc.landInSec > 0) continue
      this.pendingClusters.splice(i, 1)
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
          impactNED: [p[0], p[1], p[2]],
        })
      }
      this.eventSink?.({
        kind: 'IMPACT',
        shooterId: this.eventShooterId,
        weaponId: pc.spec.id,
        weaponClass: 'BOMB',
        impactNED: [pc.centre[0], pc.centre[1], pc.centre[2]],
      })
      // A rippling carpet: a couple of dozen of the bomblet bursts are drawn.
      const step = Math.max(1, Math.floor(pc.points.length / 24))
      for (let k = 0; k < pc.points.length; k += step) {
        const q = pc.points[k]!
        this.explosions.spawn(nedToThree(q), 'cannon', impactSurface(q[0], q[1]))
      }
    }
  }

  /** A ground unit damaged by this bomb: one HIT, no zone, at the bomb. */
  private emitHit(b: BombInstance, targetId: string, damage: number): void {
    this.eventSink?.({
      kind: 'HIT',
      shooterId: this.eventShooterId,
      targetId,
      targetKind: 'GROUND',
      weaponId: b.spec.id,
      weaponClass: 'BOMB',
      damage,
      impactNED: [b.positionNED[0], b.positionNED[1], b.positionNED[2]],
    })
  }

  getBombs(): ReadonlyArray<{ positionNED: Vec3; velocityNED: Vec3; spec: BombSpec }> {
    return this.bombs
  }

  clear(): void {
    for (const b of this.bombs) this.scene.remove(b.mesh)
    this.bombs.length = 0
    this.pendingClusters.length = 0
  }

  dispose(): void {
    this.clear()
    this.bombGeo.dispose()
    this.bombMat.dispose()
    this.explosions.dispose()
  }
}
