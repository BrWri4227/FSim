import * as THREE from 'three'
import type { Vec3 } from '../types/common'
import type { GroundTarget } from '../entities/GroundTarget'
import type { RocketSpec } from '../data/weapons/rockets'
import type { CombatEventSink } from '../combat/CombatEvents'
import { blastTargets } from '../combat/HitResolver'
import { hittableFromGround } from '../combat/Hittable'
import { defaultRng, type Rng } from '../combat/rng'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { structureHit } from '../scene/StructureColliders'
import { ExplosionManager, impactSurface } from '../scene/ExplosionEffect'
import { RoundRenderer } from '../scene/RoundRenderer'
import { getTrailFields, layMissileSmoke, PathEmitter } from '../scene/TrailSmoke'
import { nedToThree } from '../utils/MathUtils'
import { buildMunition, getFlyingMunitionMaterials } from './munitions/Munitions'
import { rocketLaunchVelocity, stepRocket } from './RocketBallistics'

/**
 * Unguided rockets in flight (WPN-08): Hydra-70 HE and WP.
 *
 * Each rocket burns its motor for about a second, trailing smoke, then
 * coasts ballistically. On the ground an HE rocket does blast damage with
 * falloff (ROCKET kind in the damage table); a WP rocket barely hurts anything
 * but leaves a tall white plume that stands for about a minute as a mark.
 * The motor's glare is drawn through a pooled renderer, behind the rocket's model.
 */
interface Rocket {
  releaseId: string
  spec: RocketSpec
  positionNED: Vec3
  velocityNED: Vec3
  ageSec: number
  trail: PathEmitter
  /** Its model, once it has been drawn. */
  body?: THREE.Object3D
  /** Another player's rocket, for show: it ends at the ground without an effect. */
  copy?: boolean
}

interface Mark {
  p: Vec3
  ageSec: number
  owed: number
  /** The other player whose rocket made it; unset for this system's own. */
  playerId?: string | undefined
}

/** Nose and tail of the model from the rocket's position (m). */
const HALF_LENGTH_M = 0.69
const _behind: Vec3 = [0, 0, 0]
const _ahead = new THREE.Vector3()

/** How long a white-phosphorus mark keeps smoking (s). */
export const WP_MARK_SEC = 60

export class RocketSystem {
  private readonly rockets: Rocket[] = []
  private readonly marks: Mark[] = []
  private readonly explosions: ExplosionManager
  private readonly renderer: RoundRenderer
  private eventSink: CombatEventSink | null = null
  private shooterId = ''
  /** Rockets fired so far. Never reset, so a rearm or a fresh jet cannot reuse an identity. */
  private releaseCount = 0
  private rng: Rng = defaultRng

  constructor(private readonly scene: THREE.Scene) {
    this.explosions = new ExplosionManager(scene)
    this.renderer = new RoundRenderer(scene, { capacity: 64, color: 0xffe0a0, radiusM: 0.09 })
  }

  setCombatEventSink(sink: CombatEventSink | null, shooterId: string): void {
    this.eventSink = sink
    this.shooterId = shooterId
  }

  setRng(rng: Rng): void {
    this.rng = rng
  }

  /** Fire one rocket from `launchNED` along the nose direction `noseDir` (unit, NED). */
  fire(spec: RocketSpec, launchNED: Vec3, aircraftVel: Vec3, noseDir: Vec3): void {
    const s = spec.dispersionMrad / 1000
    const g = (): number => {
      const a = Math.max(1e-9, this.rng())
      return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * this.rng())
    }
    // Spread across the nose: two axes perpendicular to it.
    let u: Vec3 = [-noseDir[1], noseDir[0], 0]
    const ul = Math.hypot(u[0], u[1]) || 1
    u = [u[0] / ul, u[1] / ul, 0]
    const w: Vec3 = [
      noseDir[1] * u[2] - noseDir[2] * u[1],
      noseDir[2] * u[0] - noseDir[0] * u[2],
      noseDir[0] * u[1] - noseDir[1] * u[0],
    ]
    const eu = g() * s
    const ew = g() * s
    const d: Vec3 = [noseDir[0] + u[0] * eu + w[0] * ew, noseDir[1] + u[1] * eu + w[1] * ew, noseDir[2] + u[2] * eu + w[2] * ew]
    const dl = Math.hypot(d[0], d[1], d[2])
    const dir: Vec3 = [d[0] / dl, d[1] / dl, d[2] / dl]
    const releaseId = `${this.shooterId}:ROCKET:${++this.releaseCount}`
    this.rockets.push({
      releaseId,
      spec,
      positionNED: [launchNED[0], launchNED[1], launchNED[2]],
      velocityNED: rocketLaunchVelocity(aircraftVel, dir),
      ageSec: 0,
      trail: new PathEmitter(),
    })
    this.eventSink?.({
      kind: 'RELEASE',
      shooterId: this.shooterId,
      weaponId: spec.id,
      weaponClass: 'ROCKET',
      releaseId,
      shooterState: {
        positionNED: [launchNED[0], launchNED[1], launchNED[2]],
        velocityNED: [aircraftVel[0], aircraftVel[1], aircraftVel[2]],
      },
    })
  }

  /**
   * Show another player's rocket, as it left his pod: `velocityNED` already has
   * its spread. It raises no event and does not burst; see {@link burst}.
   */
  launchCopy(spec: RocketSpec, releaseId: string, positionNED: Vec3, velocityNED: Vec3): void {
    this.rockets.push({
      releaseId, spec, positionNED: [...positionNED], velocityNED: [...velocityNED], ageSec: 0, trail: new PathEmitter(), copy: true,
    })
  }

  removeCopy(releaseId: string): void {
    const i = this.rockets.findIndex(r => r.releaseId === releaseId)
    if (i >= 0) this.rockets.splice(i, 1)[0]!.body?.removeFromParent()
  }

  /** Draw a warhead going off: a blast, or the start of a white phosphorus mark. */
  burst(spec: RocketSpec, atNED: Vec3, wall: boolean, playerId?: string): void {
    if (spec.marking) this.marks.push({ p: atNED, ageSec: 0, owed: 0, playerId })
    else this.explosions.spawn(nedToThree(atNED), 'missile', wall ? 'skin' : impactSurface(atNED[0], atNED[1]))
  }

  /** Another player's marks stop smoking; what they have laid drifts off. */
  removeMarks(playerId: string): void {
    for (let i = this.marks.length - 1; i >= 0; i--) if (this.marks[i]!.playerId === playerId) this.marks.splice(i, 1)
  }

  getRockets(): ReadonlyArray<Rocket> {
    return this.rockets
  }

  /** The rockets that still have an effect to come; a WP mark's smoke is not one. */
  get unresolvedReleaseIds(): readonly string[] {
    return this.rockets.map(r => r.releaseId)
  }

  getMarks(): ReadonlyArray<{ p: Vec3; ageSec: number }> {
    return this.marks
  }

  update(dt: number, groundTargets: readonly GroundTarget[]): void {
    const hittables = this.rockets.length > 0 ? groundTargets.map(gt => hittableFromGround(gt)) : []
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]!
      const n = stepRocket(r.spec, r.positionNED, r.velocityNED, r.ageSec, dt)
      r.ageSec += dt
      const wall = structureHit(r.positionNED, n.p)
      r.positionNED = wall ? wall.pointNED : n.p
      r.velocityNED = n.v
      const ground = getTerrainHeightAtNED(r.positionNED)
      const onGround = wall !== null || -r.positionNED[2] <= ground
      if (!onGround && r.ageSec < 25) continue
      r.body?.removeFromParent()
      if (!onGround || r.copy) {
        this.rockets.splice(i, 1)
        continue
      }
      const at: Vec3 = [r.positionNED[0], r.positionNED[1], wall ? r.positionNED[2] : -ground]
      if (r.ageSec >= r.spec.armingSec) {
        for (const { target, distanceM } of blastTargets(at, r.spec.lethalRadiusM, hittables, { horizontal: true })) {
          const gt = groundTargets[hittables.indexOf(target)]
          if (!gt) continue
          const raw = r.spec.damageAtCenter * (1 - distanceM / r.spec.lethalRadiusM)
          const dealt = gt.applyDamage(raw, 'ROCKET')
          this.eventSink?.({
            kind: 'HIT',
            shooterId: this.shooterId,
            targetId: gt.entityId,
            targetKind: 'GROUND',
            weaponId: r.spec.id,
            weaponClass: 'ROCKET',
            damage: dealt,
            rawDamage: raw,
            damageKind: 'ROCKET',
            impactNED: at,
            releaseId: r.releaseId,
          })
        }
      }
      this.eventSink?.({
        kind: 'IMPACT',
        shooterId: this.shooterId,
        weaponId: r.spec.id,
        weaponClass: 'ROCKET',
        impactNED: at,
        releaseId: r.releaseId,
      })
      // Unresolved until its effects are out.
      this.rockets.splice(i, 1)
      this.burst(r.spec, at, wall !== null)
    }

    this.stepMarks(dt)
  }

  /** Redraw the rockets and lay motor smoke behind them. Call once per rendered frame. */
  updateMeshes(): void {
    const trails = getTrailFields(this.scene)
    this.renderer.begin()
    for (const r of this.rockets) {
      const p = r.positionNED
      if (r.ageSec < r.spec.burnSec + 0.3) layMissileSmoke(trails, r.trail, p[1], -p[2], -p[0], 0, 0, 0)
      const v = r.velocityNED, speed = Math.hypot(v[0], v[1], v[2]) || 1
      if (!r.body) {
        r.body = buildMunition(r.spec.marking ? 'hydra70_wp' : 'hydra70_he', getFlyingMunitionMaterials())
        this.scene.add(r.body)
      }
      r.body.position.set(p[1], -p[2], -p[0])
      r.body.lookAt(_ahead.set(v[1], -v[2], -v[0]).add(r.body.position))
      for (let k = 0; k < 3; k++) _behind[k] = p[k]! - v[k]! / speed * HALF_LENGTH_M
      this.renderer.push(_behind, v, 1.4)
    }
    this.renderer.end()
  }

  /** White phosphorus: a burst of brilliant white, then a dense column that drifts and thins. */
  private stepMarks(dt: number): void {
    if (this.marks.length === 0) return
    const f = getTrailFields(this.scene)
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i]!
      const first = m.ageSec === 0
      m.ageSec += dt
      if (m.ageSec > WP_MARK_SEC) {
        this.marks.splice(i, 1)
        continue
      }
      if (f.frozen) continue
      const x = m.p[1], y = -m.p[2], z = -m.p[0]
      if (first) {
        for (let k = 0; k < 40; k++) {
          const a = Math.random() * Math.PI * 2
          const up = 8 + Math.random() * 20
          f.smoke.spawn({
            x, y: y + 1, z,
            vx: Math.cos(a) * (6 + Math.random() * 14), vy: up, vz: Math.sin(a) * (6 + Math.random() * 14),
            life: 6 + Math.random() * 6, fadeIn: 0.05, size0: 2, size1: 12,
            r: 0.97, g: 0.97, b: 0.95, alpha: 0.95, drag: 1.2, rise: 0.5,
          })
        }
      }
      const k = 1 - m.ageSec / WP_MARK_SEC
      m.owed += dt * 10 * Math.max(0.2, k)
      while (m.owed >= 1) {
        m.owed -= 1
        f.smoke.spawn({
          x: x + (Math.random() - 0.5) * 4, y: y + 1 + Math.random() * 2, z: z + (Math.random() - 0.5) * 4,
          vx: (Math.random() - 0.5) * 1.5, vy: 4 + Math.random() * 4, vz: (Math.random() - 0.5) * 1.5,
          life: 14 + Math.random() * 8, fadeIn: 0.3, size0: 4, size1: 30 + Math.random() * 20,
          r: 0.95, g: 0.95, b: 0.93, alpha: 0.8, drag: 0.2, rise: 1.5,
        })
      }
    }
  }

  clear(): void {
    for (const r of this.rockets) r.body?.removeFromParent()
    this.rockets.length = 0
    this.marks.length = 0
  }

  dispose(): void {
    this.clear()
    this.renderer.dispose()
    this.explosions.dispose()
  }
}
