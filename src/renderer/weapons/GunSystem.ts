import * as THREE from 'three'
import { M61A1 } from '../data/weapons/m61a1'
import { GAU8 } from '../data/weapons/gau8'
import type { GunSpec, AircraftState } from '../types/aircraft'
import type { GunRoundState } from '../types/weapons'
import type { Aircraft } from '../entities/Aircraft'
import type { DamageZone } from '../types/damage'
import { updateGunRound } from './GunRound'
import { v3add, v3dot, v3scale, v3sub, quatRotateVec, quatConjugate, nedToThree, nedQuatToThree } from '../utils/MathUtils'
import { sweepRound } from '../combat/HitResolver'
import { hittableFromAircraft, hittableFromGround, type Hittable } from '../combat/Hittable'
import { gunGroundDamageKind, gunRoundGroundDamage } from '../combat/DamageTable'
import { defaultRng, type Rng } from '../combat/rng'
import type { GroundTarget } from '../entities/GroundTarget'
import { RoundRenderer } from '../scene/RoundRenderer'
import { MuzzleFlash } from '../scene/MuzzleFlash'
import { getTrailFields, layGunSmoke, PathEmitter } from '../scene/TrailSmoke'
import type { CombatEventSink } from '../combat/CombatEvents'
import { ExplosionManager, impactSurface, type Family } from '../scene/ExplosionEffect'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { structureHit } from '../scene/StructureColliders'
import { shellBurst } from '../scene/ShellBurst'
import { dragCoefficient, stepProjectile } from '../physics/Ballistics'
import { reportNearMiss } from './NearMiss'
/** Float slack so an interval that should land exactly on a tick boundary does. */
const FIRE_TIMER_EPS = 1e-9
/** Fraction of the full rate a spinning-up gun starts at. */
const SPIN_START_FRACTION = 0.25
/** Drawn length of a round's tracer streak (m). */
export const ROUND_STREAK_M = 7
/** Every this many rounds is a tracer; the ones between are drawn dimmer. */
export const TRACER_EVERY = 4
export const DIM_ROUND_GAIN = 0.6
/** For this long a round's streak is kept in front of the muzzle it left (s). */
const LEAVING_SEC = 0.1

/** How a gun's rounds are drawn. */
export function roundStyle(spec: GunSpec | null): { color: number; radiusM: number } {
  return { color: 0xff9a30, radiusM: spec && spec.roundDiameterM >= 0.025 ? 0.2 : 0.15 }
}

/** How a gun's rounds look and sound where they strike. */
export function gunImpactFamily(spec: GunSpec | null): Family {
  return spec?.id === GAU8.id ? 'heavyCannon' : 'cannon'
}

/** A ground unit's hit sphere for gun rounds: most of its footprint. */
export function groundGunHitRadiusM(gt: GroundTarget): number {
  const { lengthM, widthM, heightM } = gt.spec.meshSize
  return Math.max(1.5, 0.45 * Math.hypot(lengthM, widthM, heightM))
}

/** Damage-model severity one round of this gun does to an aircraft zone. */
export function gunAirSeverity(spec: GunSpec): number {
  if (spec.airSeverity !== undefined) return spec.airSeverity
  return spec.id === M61A1.id ? 0.0085 : 0.22
}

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

/** Standard normal sample (Box–Muller). */
function gauss(rng: Rng): number {
  const a = Math.max(1e-9, rng())
  return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * rng())
}

export class GunSystem {
  private impacts: ExplosionManager
  /** How this gun's rounds look and sound where they strike. */
  private readonly impactFamily: Family
  private spec: GunSpec | null
  private rounds: GunRoundState[] = []
  private remainingRounds: number
  /**
   * Shells past their hitting life, flown on unseen until the fuze destroys
   * them. For show only: they can no longer hit anything.
   */
  private readonly spent: { round: GunRoundState; burstAtSec: number }[] = []
  /** Seconds until the next round is due while the trigger is held; ≤0 means overdue. */
  private fireTimer = 0
  /** Set by fire() for this tick; update() turns it into however many rounds are due. */
  private trigger: { state: AircraftState; spec: import('../types/aircraft').AircraftSpec } | null = null
  /** The burst the trigger is feeding: from its first round until an update() with no trigger. */
  private burstId: string | null = null
  private burstCount = 0
  /** Which burst each round in the air belongs to. */
  private readonly roundBurst = new WeakMap<GunRoundState, string>()
  /** Every round of this gun drawn in one instanced mesh (HIT-08). */
  private readonly renderer: RoundRenderer
  /** 0..1: how far the barrels are up to speed. */
  private spin = 0
  /** Recoil force (N) this tick, for the owner's flight model. */
  private recoilThisTickN = 0
  private rng: Rng = defaultRng
  /** Rounds already heard cracking past the pilot, so a round is reported once. */
  private readonly nearMissed = new WeakSet<GunRoundState>()
  private scene: THREE.Scene
  private onTargetHit: ((target: Aircraft, zone: DamageZone, severity: number) => void) | null = null
  /** RELEASE, HIT and IMPACT sink, and canonical owner for new rounds. */
  private eventSink: CombatEventSink | null = null
  private shooterId = ''


  private modelMuzzle: [number, number, number] | null = null
  private readonly flash: MuzzleFlash
  private readonly smoke = new PathEmitter()
  /** Rounds spawned this tick, and how long ago each left the muzzle. */
  private readonly justFired = new Map<GunRoundState, number>()
  /** The jet that last fired. */
  private firedFrom: { state: AircraftState; spec: import('../types/aircraft').AircraftSpec } | null = null

  get firedRecently(): boolean { return this.flash.active }

  muzzlePosition(state: AircraftState, spec: import('../types/aircraft').AircraftSpec): [number, number, number] {
    const offset = this.modelMuzzle ?? spec.gunMuzzleBodyM ?? GunSystem.DEFAULT_MUZZLE_BODY_M
    return v3add(state.positionNED, quatRotateVec(state.attitudeQuat, offset))
  }
  // Fallback muzzle position (body frame) when a spec omits gunMuzzleBodyM: 4 m
  // ahead of the CG on the centreline.
  static readonly DEFAULT_MUZZLE_BODY_M: [number, number, number] = [4, 0, 0]

  constructor(spec: GunSpec | null, scene: THREE.Scene, aircraftMesh?: THREE.Group) {
    this.impacts = new ExplosionManager(scene)
    this.spec = spec
    this.impactFamily = gunImpactFamily(spec)
    this.scene = scene
    this.remainingRounds = spec?.totalRounds ?? 0
    this.renderer = new RoundRenderer(scene, {
      capacity: Math.max(64, Math.ceil(((spec?.rateOfFireRPM ?? 1000) / 60) * 5.5)),
      ...roundStyle(spec),
    })

    // 20 mm is 1; a 30 mm round burns about three times the powder.
    this.flash = new MuzzleFlash(spec ? (spec.roundDiameterM / 0.02) ** 0.9 : 1)
    const anchor = aircraftMesh?.getObjectByName('cannon-muzzle')
    if (anchor && aircraftMesh) {
      const local = aircraftMesh.worldToLocal(anchor.getWorldPosition(new THREE.Vector3()))
      this.modelMuzzle = [local.x, local.z, -local.y]
      anchor.add(this.flash.group)
    } else {
      scene.add(this.flash.group)
    }
  }

  /** Random source for dispersion and the API/HEI belt (seed it in tests). */
  setRng(rng: Rng): void {
    this.rng = rng
  }

  /** Recoil force on the airframe from the rounds fired this tick (N, along body -x). */
  get recoilForceN(): number {
    return this.recoilThisTickN
  }

  /** Rounds left in the drum. */
  get roundsRemaining(): number {
    return this.remainingRounds
  }

  /** Rounds still in the air. */
  get activeRoundCount(): number {
    return this.rounds.length
  }

  /** Rounds are leaving the gun: trigger held with ammunition left. */
  get firing(): boolean {
    return this.burstId !== null
  }

  /** The burst further rounds may still join; null with the trigger up. */
  get openReleaseId(): string | null {
    return this.burstId
  }

  /** Bursts with effects still to come: the open one and any with rounds in the air. */
  get unresolvedReleaseIds(): readonly string[] {
    const ids = new Set(this.rounds.map(r => this.roundBurst.get(r)!))
    if (this.burstId !== null) ids.add(this.burstId)
    return [...ids]
  }

  /** 0..1 barrel spin (1 = full rate). */
  get spinFraction(): number {
    return this.spin
  }

  setOnTargetHit(cb: ((target: Aircraft, zone: DamageZone, severity: number) => void) | null): void {
    this.onTargetHit = cb
  }

  /**
   * Set the owner for newly released rounds and the sink for burst, hit and
   * ground-impact reporting.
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

  /**
   * Spawn one round where the muzzle was when it was due, `lagSec` before the
   * end of this tick; update() then flies it for just that long. `state` is
   * already the end of the tick, so a whole step more would put every round's
   * first appearance tens of metres ahead of the gun.
   */
  private spawnRound(state: AircraftState, spec: import('../types/aircraft').AircraftSpec, lagSec: number): void {
    const gun = this.spec!
    // Spawn round at the gun muzzle, along body +x direction. The muzzle offset is
    // in body frame (+x fwd, +y right, +z down); rotate it into NED and add to CG.
    const sigma = (gun.dispersionMrad ?? 0) / 1000
    const bodyForward: [number,number,number] = sigma > 0
      ? [1, gauss(this.rng) * sigma, gauss(this.rng) * sigma]
      : [1, 0, 0]
    const forwardNED = quatRotateVec(state.attitudeQuat, bodyForward)
    const muzzlePosNED = this.muzzlePosition(state, spec)
    const vel = v3add(state.velocityNED, v3scale(forwardNED, gun.muzzleVelocityMS))
    const firedSoFar = gun.totalRounds - this.remainingRounds
    const api = gun.apiPerHei ?? 0

    const round: GunRoundState = {
      positionNED: v3sub(muzzlePosNED, v3scale(state.velocityNED, lagSec)) as [number, number, number],
      velocityNED: vel,
      ageSec: 0,
      active: true,
      shooterEntityId: this.shooterId,
      spec: gun,
      kind: api > 0 && firedSoFar % (api + 1) !== api ? 'API' : 'HEI',
      tracer: firedSoFar % TRACER_EVERY === 0,
    }
    this.justFired.set(round, lagSec)
    this.burstId ??= `${this.shooterId}:GUN:${++this.burstCount}`
    this.roundBurst.set(round, this.burstId)
    this.rounds.push(round)

    this.firedFrom = { state, spec }
    this.flash.fire()

    this.remainingRounds--
  }

  /** One RELEASE per burst, carrying a copy of the shooter's state. */
  private reportBurstStart(state: AircraftState): void {
    this.eventSink?.({
      kind: 'RELEASE',
      releaseId: this.burstId!,
      shooterId: this.shooterId,
      weaponId: this.spec!.id,
      weaponClass: 'GUN',
      shooterState: {
        positionNED: [...state.positionNED],
        velocityNED: [...state.velocityNED],
      },
    })
  }

  update(dt: number, enemies: Aircraft[], groundTargets: readonly GroundTarget[] = []): void {
    this.flash.update(dt)
    this.recoilThisTickN = 0
    const spinUp = this.spec?.spinUpSec ?? 0
    if (this.trigger && this.spec) {
      // Barrels spin up while the trigger is held; the rate follows the spin.
      this.spin = spinUp > 0 ? Math.min(1, this.spin + dt / spinUp) : 1
      const rateFraction = spinUp > 0 ? SPIN_START_FRACTION + (1 - SPIN_START_FRACTION) * this.spin : 1
      const interval = 60 / (this.spec.rateOfFireRPM * rateFraction)
      this.fireTimer -= dt
      let fired = 0
      while (this.fireTimer <= FIRE_TIMER_EPS && this.remainingRounds > 0) {
        // How long ago this round was due — the earlier in the tick, the
        // further along its path it already is.
        const lagSec = Math.min(dt, Math.max(0, -this.fireTimer))
        const startsBurst = this.burstId === null
        this.spawnRound(this.trigger.state, this.trigger.spec, lagSec)
        if (startsBurst) this.reportBurstStart(this.trigger.state)
        this.fireTimer += interval
        fired++
      }
      // Recoil is the momentum the rounds carry away, spread over the tick.
      if (fired > 0 && dt > 0) {
        const perRound = this.spec.recoilN !== undefined
          ? this.spec.recoilN * 60 / this.spec.rateOfFireRPM
          : this.spec.roundMassKg * this.spec.muzzleVelocityMS * 1.3
        this.recoilThisTickN = (perRound * fired) / dt
      }
      // Only reachable with the magazine empty: don't let a held trigger bank
      // overdue rounds that would all come out at once after a reload.
      if (this.fireTimer < 0) this.fireTimer = 0
      this.trigger = null
    } else {
      // Released: let the bolt cycle finish, but never bank time for a burst.
      this.burstId = null
      if (this.fireTimer > 0) this.fireTimer = Math.max(0, this.fireTimer - dt)
      this.spin = spinUp > 0 ? Math.max(0, this.spin - dt / (spinUp * 2)) : 0
    }

    this.updateSpent(dt)

    // One adapter per enemy per update, not per round.
    const targets = enemies.map(hittableFromAircraft)
    const grounds: Hittable[] = this.rounds.length > 0
      ? groundTargets.map(gt => hittableFromGround(gt, groundGunHitRadiusM(gt)))
      : []
    // Ground contacts of one burst on one tick share its timing: one IMPACT covers them.
    const impactReported = new Set<string>()

    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const round = this.rounds[i]!
      // Capture the pre-integration position for a swept segment test — a round can
      // travel ~20 m per tick at muzzle+aircraft speed, well past the ~5 m hit sphere,
      // so testing only the post-integration point misses roughly half of well-aimed shots.
      const prevPos = round.positionNED
      const stepSec = this.justFired.get(round) ?? dt
      updateGunRound(round, stepSec)
      // A building stops the round there, so nothing behind it can be hit.
      const wall = structureHit(prevPos, round.positionNED)
      if (wall) round.positionNED = wall.pointNED

      let aircraftHit = false
      // Hit check — swept segment (prevPos -> new position) vs a sphere around each enemy.
      for (let j = 0; j < enemies.length; j++) {
        const enemy = enemies[j]!
        const contact = sweepRound(prevPos, round.positionNED, targets[j]!, stepSec)
        if (contact) {
          aircraftHit = true
          round.active = false
          round.positionNED = contact.impactNED
          // Where the round passed closest to the target, in the target's body frame.
          const centre = contact.targetNED
          const p = contact.impactNED
          this.impacts.spawn(nedToThree(p), this.impactFamily, 'skin')
          const offsetNED: [number, number, number] = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]]
          const zone = gunHitZoneFromBodyOffset(quatRotateVec(quatConjugate(enemy.state.attitudeQuat), offsetNED))
          const severity = gunAirSeverity(round.spec)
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
            releaseId: this.roundBurst.get(round),
          })
          // Stop after the first hit so a round can't damage two enemies standing
          // within the hit radius of each other.
          break
        }
      }

      if (!aircraftHit && grounds.length > 0) {
        for (let g = 0; g < grounds.length; g++) {
          const h = grounds[g]!
          if (h.isDestroyed()) continue
          const contact = sweepRound(prevPos, round.positionNED, h, stepSec)
          if (!contact) continue
          const gt = groundTargets[g]!
          const kind = round.kind === 'API' ? gunGroundDamageKind(round.spec.roundDiameterM) : 'GUN_HEI'
          const raw = gunRoundGroundDamage(round.spec.roundDiameterM)
          const dealt = gt.applyDamage(raw, kind)
          this.impacts.spawn(nedToThree(contact.impactNED), this.impactFamily, 'skin')
          this.eventSink?.({
            kind: 'HIT',
            shooterId: round.shooterEntityId,
            targetId: gt.entityId,
            targetKind: 'GROUND',
            weaponId: round.spec.id,
            weaponClass: 'GUN',
            damage: dealt,
            rawDamage: raw,
            damageKind: kind,
            impactNED: contact.impactNED,
            releaseId: this.roundBurst.get(round),
          })
          aircraftHit = true
          round.active = false
          round.positionNED = contact.impactNED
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
        if (wall || -down <= height) {
          const y = wall ? -down : height
          this.impacts.spawn(new THREE.Vector3(e, y, -n), this.impactFamily, wall ? 'skin' : impactSurface(n, e))
          round.active = false
          const releaseId = this.roundBurst.get(round)!
          if (!impactReported.has(releaseId)) {
            impactReported.add(releaseId)
            this.eventSink?.({
              kind: 'IMPACT',
              shooterId: round.shooterEntityId,
              weaponId: round.spec.id,
              weaponClass: 'GUN',
              impactNED: [n, e, -y],
              releaseId,
            })
          }
        }
      }

      if (!round.active) {
        this.rounds.splice(i, 1)
        const fuze = round.spec.selfDestructSec
        // Timed out in the air, rather than stopped by a target or the ground.
        if (fuze && !aircraftHit && round.ageSec > 5) {
          this.spent.push({ round, burstAtSec: fuze[0] + Math.random() * (fuze[1] - fuze[0]) })
        }
      }
    }
    this.justFired.clear()
  }

  private updateSpent(dt: number): void {
    for (let i = this.spent.length - 1; i >= 0; i--) {
      const { round, burstAtSec } = this.spent[i]!
      const from = round.positionNED
      const next = stepProjectile(from, round.velocityNED, dragCoefficient(round.spec), dt)
      round.positionNED = next.positionNED
      round.velocityNED = next.velocityNED
      round.ageSec += dt
      const landed = structureHit(from, round.positionNED) !== null ||
        -round.positionNED[2] <= getTerrainHeightAtNED(round.positionNED)
      if (!landed && round.ageSec < burstAtSec) continue
      if (!landed) shellBurst(this.scene, round.positionNED)
      this.spent.splice(i, 1)
    }
  }

  /** Redraw every live round in the one instanced mesh, the flash and the smoke. Once per frame. */
  updateMeshes(): void {
    const from = this.firedFrom
    const muzzle = from && this.muzzlePosition(from.state, from.spec)
    const bore = from && quatRotateVec(from.state.attitudeQuat, [1, 0, 0])
    this.flash.draw()
    if (muzzle && this.flash.group.parent === this.scene) {
      this.flash.group.position.copy(nedToThree(muzzle))
      this.flash.group.quaternion.copy(nedQuatToThree(from.state.attitudeQuat))
    }
    if (muzzle && this.firing) {
      const p = nedToThree(muzzle)
      layGunSmoke(getTrailFields(this.scene), this.smoke, p.x, p.y, p.z)
    } else this.smoke.reset()

    this.renderer.begin()
    for (const r of this.rounds) {
      const gain = r.tracer ? 1 : DIM_ROUND_GAIN
      if (muzzle && bore && r.ageSec < LEAVING_SEC) {
        const path = v3sub(r.positionNED, muzzle)
        const ahead = v3dot(path, bore)
        // Drawn between steps, the newest rounds have not left the barrel yet.
        if (ahead <= 0) continue
        if (ahead < ROUND_STREAK_M) {
          this.renderer.push(r.positionNED, path, Math.hypot(...path), gain)
          continue
        }
      }
      this.renderer.push(r.positionNED, r.velocityNED, ROUND_STREAK_M, gain)
    }
    this.renderer.end()
  }

  /** Rounds in the air. */
  getRounds(): readonly GunRoundState[] { return this.rounds }

  getRoundsRemaining(): number { return this.remainingRounds }
  refill(): void {
    this.remainingRounds = this.spec?.totalRounds ?? 0
    this.burstId = null
  }

  dispose(): void {
    this.rounds.length = 0
    this.spent.length = 0
    this.trigger = null
    this.burstId = null
    this.renderer.dispose()
    this.flash.dispose()
  }
}
