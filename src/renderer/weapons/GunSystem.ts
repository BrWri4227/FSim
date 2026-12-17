import * as THREE from 'three'
import { M61A1 } from '../data/weapons/m61a1'
import type { GunSpec, AircraftState } from '../types/aircraft'
import type { GunRoundState } from '../types/weapons'
import type { Aircraft } from '../entities/Aircraft'
import type { DamageZone } from '../types/damage'
import { updateGunRound } from './GunRound'
import { v3add, v3scale, quatRotateVec, quatConjugate, nedToThree } from '../utils/MathUtils'
import { sweepRound } from '../combat/HitResolver'
import { hittableFromAircraft } from '../combat/Hittable'
import type { CombatEventSink } from '../combat/CombatEvents'
import { ExplosionManager, impactSurface } from '../scene/ExplosionEffect'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { reportNearMiss } from './NearMiss'
/** Float slack so an interval that should land exactly on a tick boundary does. */
const FIRE_TIMER_EPS = 1e-9

/**
 * Which part of the airframe a round struck, from where it passed relative to
 * the target's centre in the target's own body frame (+x nose, +y right wing,
 * +z down).
 *
 * This used to read world NED offsets directly — east/west picked "engine",
 * altitude picked "wings" — so the zone hit had nothing to do with the shot.
 */
export function gunHitZoneFromBodyOffset(body: readonly [number, number, number]): DamageZone {
  const [x, y] = body
  if (Math.abs(y) > 2.0) return y < 0 ? 'WING_LEFT' : 'WING_RIGHT'
  if (x > 3.0) return 'COCKPIT'
  if (x < -4.5) return 'TAIL'
  if (x < -1.0) return 'ENGINE'
  return 'FUSELAGE'
}

function makeMuzzleFlashTex(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0,   'rgba(255,255,220,1)')
  g.addColorStop(0.3, 'rgba(255,180,60,0.8)')
  g.addColorStop(0.7, 'rgba(255,100,20,0.3)')
  g.addColorStop(1,   'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

export class GunSystem {
  private impacts: ExplosionManager
  private spec: GunSpec | null
  private rounds: GunRoundState[] = []
  private remainingRounds: number
  /** Seconds until the next round is due while the trigger is held; ≤0 means overdue. */
  private fireTimer = 0
  /** Set by fire() for this tick; update() turns it into however many rounds are due. */
  private trigger: { state: AircraftState; spec: import('../types/aircraft').AircraftSpec } | null = null
  private roundMeshes: THREE.Mesh[] = []
  /** Rounds already heard cracking past the pilot, so a round is reported once. */
  private readonly nearMissed = new WeakSet<GunRoundState>()
  private scene: THREE.Scene
  private onTargetHit: ((target: Aircraft, zone: DamageZone, severity: number) => void) | null = null
  /** HIT sink and canonical owner for new rounds. */
  private eventSink: CombatEventSink | null = null
  private shooterId = ''

  private roundMat = new THREE.MeshBasicMaterial({ color: 0xffdd00 })
  private roundGeo = new THREE.SphereGeometry(0.15, 4, 4)

  private modelMuzzle: [number, number, number] | null = null
  private muzzleFlash: THREE.Sprite
  private muzzleFlashTimer = 0

  get firedRecently(): boolean { return this.muzzleFlashTimer > 0 }

  muzzlePosition(state: AircraftState, spec: import('../types/aircraft').AircraftSpec): [number, number, number] {
    const offset = this.modelMuzzle ?? spec.gunMuzzleBodyM ?? GunSystem.DEFAULT_MUZZLE_BODY_M
    return v3add(state.positionNED, quatRotateVec(state.attitudeQuat, offset))
  }
  private static readonly MUZZLE_FLASH_DURATION = 0.04  // seconds
  // Fallback muzzle position (body frame) when a spec omits gunMuzzleBodyM: 4 m
  // ahead of the CG on the centreline.
  private static readonly DEFAULT_MUZZLE_BODY_M: [number, number, number] = [4, 0, 0]

  constructor(spec: GunSpec | null, scene: THREE.Scene, aircraftMesh?: THREE.Group) {
    this.impacts = new ExplosionManager(scene)
    this.spec = spec
    this.scene = scene
    this.remainingRounds = spec?.totalRounds ?? 0

    const flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeMuzzleFlashTex(),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }))
    flashSprite.scale.setScalar(3.5)
    flashSprite.visible = false
    const anchor = aircraftMesh?.getObjectByName('cannon-muzzle')
    if (anchor && aircraftMesh) {
      const local = aircraftMesh.worldToLocal(anchor.getWorldPosition(new THREE.Vector3()))
      this.modelMuzzle = [local.x, local.z, -local.y]
      anchor.add(flashSprite)
    } else {
      scene.add(flashSprite)
    }
    this.muzzleFlash = flashSprite
  }

  setOnTargetHit(cb: ((target: Aircraft, zone: DamageZone, severity: number) => void) | null): void {
    this.onTargetHit = cb
  }

  /**
   * Set the owner for newly released rounds and the sink for hit reporting.
   */
  setCombatEventSink(sink: CombatEventSink | null, shooterId: string): void {
    this.eventSink = sink
    this.shooterId = shooterId
  }

  /**
   * Hold the trigger for this tick. Rounds are spawned in update(), which knows
   * dt: firing at most one round per call capped every gun at the 60 Hz tick
   * rate, so the 6000 rpm M61 really fired 3600 rpm.
   */
  fire(state: AircraftState, spec: import('../types/aircraft').AircraftSpec): void {
    if (!this.spec || this.remainingRounds <= 0) return
    this.trigger = { state, spec }
  }

  /** Spawn one round, carried `lagSec` along its path to spread a tick's burst. */
  private spawnRound(state: AircraftState, spec: import('../types/aircraft').AircraftSpec, lagSec: number): void {
    const gun = this.spec!
    // Spawn round at the gun muzzle, along body +x direction. The muzzle offset is
    // in body frame (+x fwd, +y right, +z down); rotate it into NED and add to CG.
    const bodyForward: [number,number,number] = [1, 0, 0]
    const forwardNED = quatRotateVec(state.attitudeQuat, bodyForward)
    const muzzlePosNED = this.muzzlePosition(state, spec)
    const vel = v3add(state.velocityNED, v3scale(forwardNED, gun.muzzleVelocityMS))

    const round: GunRoundState = {
      positionNED: v3add(muzzlePosNED, v3scale(vel, lagSec)) as [number, number, number],
      velocityNED: vel,
      ageSec: lagSec,
      active: true,
      shooterEntityId: this.shooterId,
      spec: gun,
    }
    this.rounds.push(round)

    // Muzzle flash at the muzzle
    if (this.muzzleFlash.parent === this.scene) this.muzzleFlash.position.copy(nedToThree(muzzlePosNED))
    this.muzzleFlash.visible = true
    this.muzzleFlashTimer = GunSystem.MUZZLE_FLASH_DURATION

    // Round mesh
    const mesh = new THREE.Mesh(this.roundGeo, this.roundMat)
    mesh.position.copy(nedToThree(round.positionNED))
    this.scene.add(mesh)
    this.roundMeshes.push(mesh)

    this.remainingRounds--
  }

  update(dt: number, enemies: Aircraft[]): void {
    if (this.trigger && this.spec) {
      const interval = 60 / this.spec.rateOfFireRPM
      this.fireTimer -= dt
      while (this.fireTimer <= FIRE_TIMER_EPS && this.remainingRounds > 0) {
        // How long ago this round was due — the earlier in the tick, the
        // further along its path it already is.
        const lagSec = Math.min(dt, Math.max(0, -this.fireTimer))
        this.spawnRound(this.trigger.state, this.trigger.spec, lagSec)
        this.fireTimer += interval
      }
      // Only reachable with the magazine empty: don't let a held trigger bank
      // overdue rounds that would all come out at once after a reload.
      if (this.fireTimer < 0) this.fireTimer = 0
      this.trigger = null
    } else if (this.fireTimer > 0) {
      // Released: let the bolt cycle finish, but never bank time for a burst.
      this.fireTimer = Math.max(0, this.fireTimer - dt)
    }

    // Fade out muzzle flash
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt
      if (this.muzzleFlashTimer <= 0) this.muzzleFlash.visible = false
    }

    // One adapter per enemy per update, not per round.
    const targets = enemies.map(hittableFromAircraft)

    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const round = this.rounds[i]!
      // Capture the pre-integration position for a swept segment test — a round can
      // travel ~20 m per tick at muzzle+aircraft speed, well past the ~5 m hit sphere,
      // so testing only the post-integration point misses roughly half of well-aimed shots.
      const prevPos = round.positionNED
      updateGunRound(round, dt)

      let aircraftHit = false
      // Hit check — swept segment (prevPos -> new position) vs a sphere around each enemy.
      for (let j = 0; j < enemies.length; j++) {
        const enemy = enemies[j]!
        const contact = sweepRound(prevPos, round.positionNED, targets[j]!, dt)
        if (contact) {
          aircraftHit = true
          round.active = false
          // Where the round passed closest to the target, in the target's body frame.
          const centre = contact.targetNED
          const p = contact.impactNED
          this.impacts.spawn(nedToThree(p), 'cannon', 'skin')
          const offsetNED: [number, number, number] = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]]
          const zone = gunHitZoneFromBodyOffset(quatRotateVec(quatConjugate(enemy.state.attitudeQuat), offsetNED))
          const severity = round.spec.id === M61A1.id ? 0.0085 : 0.22
          enemy.applyIncomingHit(zone, severity)
          this.onTargetHit?.(enemy, zone, severity)
          this.eventSink?.({
            kind: 'HIT',
            shooterId: round.shooterEntityId,
            targetId: enemy.entityId,
            targetKind: 'AIR',
            weaponId: round.spec.id,
            weaponClass: 'GUN',
            zone,
            damage: severity,
            impactNED: contact.impactNED,
          })
          // Stop after the first hit so a round can't damage two enemies standing
          // within the hit radius of each other.
          break
        }
      }

      if (!aircraftHit && !this.nearMissed.has(round) &&
          reportNearMiss('round', prevPos, round.positionNED, round.ageSec)) {
        this.nearMissed.add(round)
      }

      if (!aircraftHit && round.ageSec <= 5) {
        const [n, e, down] = round.positionNED
        const height = getTerrainHeightAtNED(round.positionNED)
        if (-down <= height) {
          this.impacts.spawn(new THREE.Vector3(e, height, -n), 'cannon', impactSurface(n, e))
          round.active = false
        }
      }

      // Update mesh
      const mesh = this.roundMeshes[i]!
      if (round.active) {
        mesh.position.copy(nedToThree(round.positionNED))
      } else {
        this.scene.remove(mesh)
        this.rounds.splice(i, 1)
        this.roundMeshes.splice(i, 1)
      }
    }
  }

  getRoundsRemaining(): number { return this.remainingRounds }
  refill(): void { this.remainingRounds = this.spec?.totalRounds ?? 0 }

  dispose(): void {
    for (const m of this.roundMeshes) this.scene.remove(m)
    this.muzzleFlash.removeFromParent()
    ;(this.muzzleFlash.material as THREE.SpriteMaterial).map?.dispose()
    ;(this.muzzleFlash.material as THREE.SpriteMaterial).dispose()
    this.roundGeo.dispose()
    this.roundMat.dispose()
  }
}
