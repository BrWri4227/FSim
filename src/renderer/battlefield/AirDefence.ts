/**
 * Ground air defence: the session system that owns surface-to-air engagement
 * (GRND-04 to GRND-07).
 *
 * Each tick it walks the ground units. A unit engages only pilots of the other
 * side, only while it has terrain line of sight to the aircraft (cached a few
 * times a second, staggered per site), and only after it has held a track for
 * its reaction time:
 *
 * A unit is on one pilot at a time, the nearest it can see, and takes another
 * only when he is clearly closer or the present one stays out of sight.
 *
 * - SAM launchers (radar sites, IR sites and MANPADS teams) check their range
 *   and altitude envelope, keep one round in the air, and reload. Radar sites
 *   light up the RWR while they track and spike it while they guide; IR sites
 *   are silent. A radar site guides its rounds only while it can see the
 *   target, so dropping behind a ridge cuts the guidance.
 * - AAA leads the target with a ballistic solution, fires bursts with a
 *   per-burst aim error and per-round spread that grow with range and target
 *   crossing rate, and pauses between bursts. Its rounds are real ballistic
 *   projectiles with tracers and an airburst at self-destruct.
 *
 * In a session one machine runs all of it, with every pilot in the air in the
 * target list; a remote jet takes no damage here.
 *
 * The other machines get each gun's new rounds as a direction and a count, and
 * draw their own.
 *
 * EntityManager still owns the SAM MissileSystem (bus wiring, decoys, threat
 * collection) and the ground-unit lifecycle; it calls tick() once per update
 * and updateMeshes() once per frame.
 */
import type * as THREE from 'three'
import type { MissileSystem } from '../weapons/MissileSystem'
import type { GroundTarget } from '../entities/GroundTarget'
import type { PlayerAircraft } from '../entities/PlayerAircraft'
import type { Aircraft } from '../entities/Aircraft'
import type { AircraftState } from '../types/aircraft'
import type { AAASpec, GroundTeam } from '../types/groundTarget'
import type { Vec3 } from '../types/common'
import type { NetGroundAmmo, NetGroundTrack, NetGunBurst } from '../network/MultiplayerTypes'
import { MAX_NET_BURST_ROUNDS } from '../../shared/network/validation'
import type { CombatEventSink } from '../combat/CombatEvents'
import { defaultRng, type Rng } from '../combat/rng'
import { sweepRound } from '../combat/HitResolver'
import { hittableFromAircraft } from '../combat/Hittable'
import { isAirframeLost } from '../types/damage'
import { dragCoefficient, stepProjectile } from '../physics/Ballistics'
import { quatConjugate, quatFromEulerZYX, quatRotateVec } from '../utils/MathUtils'
import { getTerrainHeightAtNED } from '../scene/TerrainHeight'
import { structureHit } from '../scene/StructureColliders'
import { gunHitZoneFromBodyOffset } from '../weapons/GunSystem'
import { reportNearMiss } from '../weapons/NearMiss'
import { RoundRenderer } from '../scene/RoundRenderer'
import { getTrailFields } from '../scene/TrailSmoke'
import { hasTerrainLOS, LosCache, type HeightAt } from './TerrainLOS'

const G0 = 9.80665
/** Sensor and muzzle height above the unit's ground position (m). */
export const SENSOR_HEIGHT_M = 3
/** An aircraft below this height above the terrain is on the ground: not engaged. */
const MIN_TARGET_AGL_M = 3
/** A lost track decays this many seconds per second, so a brief mask does not reset it. */
const TRACK_DECAY_PER_SEC = 2
/** Drawn length of an AAA tracer streak (m). */
export const TRACER_LENGTH_M = 14
export const TRACER_STYLE = { color: 0xffa040, radiusM: 0.18 } as const

/** A site takes another pilot only when he is this much of the present one's distance, or less. */
export const TARGET_SWITCH_RATIO = 0.8

/** A SAM radar the player's RWR hears this tick. */
type SamEmitter = { entityId: string; positionNED: [number, number, number]; engaging: boolean }

/** One pilot the air defences may shoot at. `isLocal` is the one flying on this machine. */
export type AirTarget = { entityId: string; side: GroundTeam } & (
  | { isLocal: true; aircraft: PlayerAircraft }
  | { isLocal: false; aircraft: Aircraft }
)

/** A pilot in the air, as one site measures him. */
interface Contact {
  pilot: AirTarget
  state: AircraftState
  agl: number
  dist: number
}

interface AaaRound {
  positionNED: Vec3
  velocityNED: Vec3
  ageSec: number
  tracer: boolean
  shooterId: string
  side: GroundTeam
  weaponId: string
  spec: AAASpec
  dragK: number
}

interface AaaState {
  burstLeft: number
  pauseSec: number
  fireTimer: number
  roundsLeft: number
  roundsFired: number
  /** Per-burst aim error, as offsets (rad) along the two axes across the line of fire. */
  biasU: number
  biasV: number
}

interface SiteState {
  los: LosCache
  /** The pilot the site is on. */
  targetId: string | null
  /** Seconds of continuous track (decays when the track is lost). */
  trackSec: number
  /** Seconds since the pilot it is on was last seen. */
  unseenSec: number
  /** Which other pilot is looked at next, and whether the next look is his. */
  rival: number
  rivalTurn: boolean
  aaa: AaaState | null
}

export interface AirDefenceOptions {
  /** Scene for tracers and airbursts; omitted in headless tests. */
  scene?: THREE.Scene
  /** Random source for aim error and bursts (seed it for reproducible tests). */
  rng?: Rng
  /** Terrain height lookup (defaults to the game terrain). */
  heightAt?: HeightAt
  /** Where AAA hits on pilots are published (read each time, so a late-bound bus works). */
  eventSink?: () => CombatEventSink | null
}

/** One aiming solution: unit direction to fire along, slant range and time of flight. */
export interface AaaSolution {
  dir: Vec3
  rangeM: number
  tofSec: number
}

/**
 * Lead a constant-velocity target with a drag-and-gravity round: iterate the
 * time of flight against the drag-slowed average speed, aim at the predicted
 * point, and raise the aim by the gravity drop over that time.
 */
export function solveAaaLead(
  muzzleNED: Vec3, targetNED: Vec3, targetVelNED: Vec3, muzzleVelocityMS: number, dragK: number,
): AaaSolution {
  let aim: Vec3 = [targetNED[0], targetNED[1], targetNED[2]]
  let tof = 0
  let range = 0
  for (let i = 0; i < 4; i++) {
    range = Math.hypot(aim[0] - muzzleNED[0], aim[1] - muzzleNED[1], aim[2] - muzzleNED[2])
    // v(s) = v0·e^(−k s)  ⇒  t(R) = (e^(kR) − 1) / (k v0)
    tof = dragK > 1e-9 ? (Math.exp(dragK * range) - 1) / (dragK * muzzleVelocityMS) : range / muzzleVelocityMS
    aim = [
      targetNED[0] + targetVelNED[0] * tof,
      targetNED[1] + targetVelNED[1] * tof,
      targetNED[2] + targetVelNED[2] * tof,
    ]
  }
  // First guess: raise the aim by a little more than ½gt² (the round slows down).
  let offset: Vec3 = [0, 0, -0.55 * G0 * tof * tof]
  let dir = unit([aim[0] - muzzleNED[0] + offset[0], aim[1] - muzzleNED[1] + offset[1], aim[2] - muzzleNED[2] + offset[2]])
  // Then fly the round in coarse steps and correct the aim by where it actually
  // passes the predicted point (two passes are plenty).
  for (let pass = 0; pass < 2; pass++) {
    const miss = coarseMiss(muzzleNED, dir, muzzleVelocityMS, dragK, aim, range)
    if (!miss) break
    offset = [offset[0] - miss.err[0], offset[1] - miss.err[1], offset[2] - miss.err[2]]
    tof = miss.tof
    dir = unit([aim[0] - muzzleNED[0] + offset[0], aim[1] - muzzleNED[1] + offset[1], aim[2] - muzzleNED[2] + offset[2]])
  }
  return { dir, rangeM: range, tofSec: tof }
}

function unit(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** Where a round fired along `dir` is, relative to `aim`, when it has travelled `range` downrange. */
function coarseMiss(
  muzzle: Vec3, dir: Vec3, v0: number, dragK: number, aim: Vec3, range: number,
): { err: Vec3; tof: number } | null {
  const los = unit([aim[0] - muzzle[0], aim[1] - muzzle[1], aim[2] - muzzle[2]])
  let p: Vec3 = [muzzle[0], muzzle[1], muzzle[2]]
  let v: Vec3 = [dir[0] * v0, dir[1] * v0, dir[2] * v0]
  const h = 0.02
  for (let t = 0; t < 12; t += h) {
    const n = stepProjectile(p, v, dragK, h)
    const along = (n.positionNED[0] - muzzle[0]) * los[0] + (n.positionNED[1] - muzzle[1]) * los[1] + (n.positionNED[2] - muzzle[2]) * los[2]
    if (along >= range) {
      const prevAlong = (p[0] - muzzle[0]) * los[0] + (p[1] - muzzle[1]) * los[1] + (p[2] - muzzle[2]) * los[2]
      const f = (range - prevAlong) / Math.max(1e-6, along - prevAlong)
      const x: Vec3 = [p[0] + (n.positionNED[0] - p[0]) * f, p[1] + (n.positionNED[1] - p[1]) * f, p[2] + (n.positionNED[2] - p[2]) * f]
      return { err: [x[0] - aim[0], x[1] - aim[1], x[2] - aim[2]], tof: t + h * f }
    }
    p = n.positionNED
    v = n.velocityNED
  }
  return null
}

/** Two unit vectors across a direction of fire. */
export function crossAxes(dir: Vec3): [Vec3, Vec3] {
  // Horizontal axis to the right of the line of fire, then the one perpendicular to both.
  let u: Vec3 = [-dir[1], dir[0], 0]
  const ul = Math.hypot(u[0], u[1])
  u = ul > 1e-6 ? [u[0] / ul, u[1] / ul, 0] : [0, 1, 0]
  const v: Vec3 = [
    dir[1] * u[2] - dir[2] * u[1],
    dir[2] * u[0] - dir[0] * u[2],
    dir[0] * u[1] - dir[1] * u[0],
  ]
  return [u, v]
}

/** Standard normal sample (Box–Muller) from a uniform source. */
export function gauss(rng: Rng): number {
  const a = Math.max(1e-9, rng())
  const b = rng()
  return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b)
}

const lerpRange = (rng: Rng, r: readonly [number, number]): number => r[0] + rng() * (r[1] - r[0])

/** Small dark flak puff where a round self-destructs. */
export function flakBurst(scene: THREE.Scene, p: Vec3): void {
  const f = getTrailFields(scene)
  if (f.frozen || Math.random() > 0.35) return
  const shade = 0.08 + Math.random() * 0.06
  f.smoke.spawn({
    x: p[1], y: -p[2], z: -p[0],
    vx: 0, vy: 0.5, vz: 0,
    life: 3 + Math.random() * 2, fadeIn: 0.05,
    size0: 2, size1: 9,
    r: shade, g: shade, b: shade, alpha: 0.75,
    drag: 1, rise: 0.3,
  })
  f.fire.spawn({
    x: p[1], y: -p[2], z: -p[0], vx: 0, vy: 0, vz: 0,
    life: 0.08, fadeIn: 0.01, size0: 3, size1: 1,
    r: 1, g: 0.7, b: 0.3, alpha: 0.9, drag: 0, rise: 0,
  })
}

export function muzzleFlash(scene: THREE.Scene, p: Vec3): void {
  const f = getTrailFields(scene)
  if (f.frozen) return
  f.fire.spawn({
    x: p[1], y: -p[2], z: -p[0], vx: 0, vy: 0, vz: 0,
    life: 0.06, fadeIn: 0.01, size0: 3.5, size1: 1.5,
    r: 1, g: 0.75, b: 0.35, alpha: 0.9, drag: 0, rise: 0,
  })
}

export class AirDefence {
  private readonly sites = new Map<string, SiteState>()
  private readonly rounds: AaaRound[] = []
  private readonly nearMissed = new WeakSet<AaaRound>()
  private readonly rng: Rng
  private readonly heightAt: HeightAt
  private readonly eventSink: () => CombatEventSink | null
  private readonly scene: THREE.Scene | null
  private tracers: RoundRenderer | null = null
  private siteCounter = 0
  /** Seconds left in which no site may fire. */
  private holdSec = 0
  /** Radar sites on a pilot at the last tick, for the machines that do not run them. */
  private tracks: Array<Omit<NetGroundTrack, 'engaging'>> = []
  /** Sites that have launched since the tracks were last taken. */
  private readonly launched = new Set<string>()
  /** Gun rounds fired since they were last taken, by unit. */
  private readonly bursts = new Map<string, NetGunBurst>()
  /** Magazines that changed and are not yet reported, as they then stood: the unit may be gone by then. */
  private readonly ammo = new Map<string, NetGroundAmmo>()

  constructor(private readonly samMissiles: MissileSystem, opts: AirDefenceOptions = {}) {
    this.rng = opts.rng ?? defaultRng
    this.heightAt = opts.heightAt ?? getTerrainHeightAtNED
    this.eventSink = opts.eventSink ?? (() => null)
    this.scene = opts.scene ?? null
  }

  /** AAA rounds in flight (for tests and debug overlays). */
  getRounds(): readonly AaaRound[] {
    return this.rounds
  }

  /** No site fires for this long, though each goes on looking and tracking. A new call starts it again. */
  holdFire(seconds: number): void {
    this.holdSec = seconds
  }

  /** Every AAA round and SAM in the air goes, without harm; magazines stay as they are. */
  clearInFlight(): void {
    this.rounds.length = 0
    this.samMissiles.clear()
    this.tracks = []
    this.launched.clear()
    this.bursts.clear()
  }

  /** The field is rebuilt under the same unit ids: nothing of the old sites carries over. */
  reset(): void {
    this.clearInFlight()
    this.sites.clear()
    this.ammo.clear()
    this.holdSec = 0
  }

  /** The current track time a site holds on its target (0 when it has none). */
  getTrackSec(entityId: string): number {
    return this.sites.get(entityId)?.trackSec ?? 0
  }

  /**
   * Every radar site on a pilot, to be sent to the other machines. A launch
   * lasts one tick, so it is held until asked for.
   */
  takeTracks(): NetGroundTrack[] {
    const out = this.tracks.map(t => ({ ...t, engaging: this.launched.has(t.unitId) }))
    this.launched.clear()
    return out
  }

  /** Each gun's rounds since the last call, as one direction and a count. */
  takeBursts(): NetGunBurst[] {
    const out = [...this.bursts.values()]
    this.bursts.clear()
    return out
  }

  /** Each magazine that changed and has not been confirmed as sent. */
  peekAmmo(): NetGroundAmmo[] {
    return [...this.ammo.values()]
  }

  /** These went out. One that changed again since it was read stays. */
  confirmAmmo(sent: readonly NetGroundAmmo[]): void {
    for (const entry of sent) if (this.ammo.get(entry.unitId) === entry) this.ammo.delete(entry.unitId)
  }

  /** What another machine's gun had left. The site need not have looked at anyone yet. */
  limitGunRounds(gt: GroundTarget, rounds: number): void {
    const { aaa } = this.siteState(gt)
    if (aaa) aaa.roundsLeft = Math.min(aaa.roundsLeft, rounds)
  }

  private noteAmmo(gt: GroundTarget): void {
    const sam = gt.samRoundsRemaining
    const gun = this.sites.get(gt.entityId)?.aaa?.roundsLeft
    this.ammo.set(gt.entityId, {
      unitId: gt.entityId,
      ...(Number.isFinite(sam) && { sam }),
      ...(gun !== undefined && { gun }),
    })
  }

  /** The pilot a site is on (null before it has seen one). */
  getTargetId(entityId: string): string | null {
    return this.sites.get(entityId)?.targetId ?? null
  }

  private siteState(gt: GroundTarget): SiteState {
    let s = this.sites.get(gt.entityId)
    if (!s) {
      // Golden-ratio phases spread the LOS refreshes evenly across sites.
      const phase = (this.siteCounter++ * 0.618034) % 1
      s = { los: new LosCache(0.2, phase), targetId: null, trackSec: 0, unseenSec: 0, rival: 0, rivalTurn: true, aaa: null }
      s.los.invalidate()
      if (gt.spec.aaa) {
        s.aaa = {
          burstLeft: 0, pauseSec: 0, fireTimer: 0,
          roundsLeft: gt.spec.aaa.magazine, roundsFired: 0, biasU: 0, biasV: 0,
        }
      }
      this.sites.set(gt.entityId, s)
    }
    return s
  }

  /**
   * Engage the other side's pilots from every site, step SAM and AAA rounds, then
   * push the emitters onto the local pilot's RWR. Sites are walked in reverse
   * list order; destroyed sites are skipped (the caller despawns them).
   */
  tick(dt: number, targets: readonly AirTarget[], groundTargets: readonly GroundTarget[]): void {
    const samEmitters: SamEmitter[] = []
    /** Pilots some radar site sees: their SAMs get midcourse updates. */
    const radarSeen = new Map<string, AircraftState>()
    this.tracks = []
    this.holdSec = Math.max(0, this.holdSec - dt)
    // The margin lets the tick that reaches the end fire, whatever the sum of the steps rounds to.
    const held = this.holdSec > 1e-9
    // Pilots on the ground or out of the jet are left alone.
    const inAir = targets.flatMap(pilot => {
      const state = pilot.aircraft.state
      if (state.onGround || state.ejected || isAirframeLost(pilot.aircraft.damage)) return []
      const agl = -state.positionNED[2] - this.heightAt(state.positionNED)
      return agl > MIN_TARGET_AGL_M ? [{ pilot, state, agl }] : []
    })

    for (let i = groundTargets.length - 1; i >= 0; i--) {
      const gt = groundTargets[i]!
      if (gt.state.destroyed) continue
      const samCapable = gt.isSamLauncher
      const aaa = gt.spec.aaa
      if (!samCapable && !aaa) continue
      const site = this.siteState(gt)

      const sensor: Vec3 = [gt.state.positionNED[0], gt.state.positionNED[1], gt.state.positionNED[2] - SENSOR_HEIGHT_M]
      const rangeTo = (p: Vec3): number => Math.hypot(p[0] - sensor[0], p[1] - sensor[1], p[2] - sensor[2])
      const detectR = samCapable
        ? (gt.spec.samDetectionRangeM ?? 50000)
        : aaa!.detectionRangeM
      const enemies = inAir
        .filter(c => c.pilot.side !== gt.team)
        .map(c => ({ ...c, dist: rangeTo(c.state.positionNED) }))
      const reactionSec = Math.max(samCapable ? (gt.spec.samReactionSec ?? 0) : 0, aaa?.reactionSec ?? 0)
      const chosen = this.track(dt, site, sensor, enemies, detectR, reactionSec)
      if (chosen) site.trackSec += dt
      else site.trackSec = Math.max(0, site.trackSec - TRACK_DECAY_PER_SEC * dt)
      site.unseenSec = chosen ? 0 : site.unseenSec + dt
      const dist = chosen?.dist ?? Infinity
      const heightAboveSite = chosen ? sensor[2] - chosen.state.positionNED[2] : 0
      const targetAGL = chosen?.agl ?? 0

      if (samCapable) {
        const radar = (gt.spec.samGuidance ?? 'RADAR') === 'RADAR'
        const ownRoundAirborne = this.samMissiles
          .getMissiles()
          .some(m => m.active && m.shooterEntityId === gt.entityId)
        const engageR = gt.spec.samEngagementRangeM ?? 40000
        const inEnvelope = dist <= engageR &&
          dist >= (gt.spec.samMinRangeM ?? 0) &&
          targetAGL >= (gt.spec.samMinAltM ?? 0) &&
          heightAboveSite <= (gt.spec.samMaxAltM ?? Infinity)
        // Same discipline the BVR brain follows: one round in the air at a
        // time. A site that re-fires on its reload timer regardless stacks
        // missiles on a target that is still defending the last one.
        const launch = !held && chosen !== undefined && inEnvelope && site.trackSec >= (gt.spec.samReactionSec ?? 0) &&
          gt.samReadyToFire() && !ownRoundAirborne
        if (launch) this.launchSam(gt, chosen.pilot.entityId, chosen.state)
        if (radar && chosen) {
          radarSeen.set(chosen.pilot.entityId, chosen.state)
          this.tracks.push({ unitId: gt.entityId, targetId: chosen.pilot.entityId })
          if (launch) this.launched.add(gt.entityId)
          if (chosen.pilot.isLocal) {
            samEmitters.push({
              entityId: gt.entityId,
              positionNED: [...gt.state.positionNED] as [number, number, number],
              engaging: launch,
            })
          }
        }
      }

      if (aaa && site.aaa) {
        const radarTrack = aaa.radarDirected && targetAGL >= (aaa.radarMinAltM ?? 0)
        const canFire = !held && dist <= aaa.maxEngageRangeM && heightAboveSite <= aaa.maxAltitudeM &&
          site.trackSec >= aaa.reactionSec && gt.gunReadyToFire()
        this.stepGun(dt, gt, site.aaa, aaa, canFire ? chosen?.state : undefined, sensor, radarTrack)
      }
    }

    // Step SAM missiles forward. Only a radar site that can still see the pilot
    // feeds its rounds midcourse updates: drop behind a ridge and the command
    // guidance goes blind. A remote pilot is reached through the same list AI
    // missiles use, with his own flares and chaff.
    const local = targets.find(t => t.isLocal)
    if (targets.length > 0) {
      const aimedAt = new Set(this.samMissiles.getMissiles().map(m => m.targetEntityId))
      this.samMissiles.update(
        dt, targets[0]!.aircraft.state,
        targets.filter(t => !t.isLocal && aimedAt.has(t.entityId)).map(t => t.aircraft),
        local?.aircraft,
        radarSeen.size > 0 ? id => radarSeen.get(id) : undefined,
        // A session's ground units take damage from the server only.
        groundTargets.some(g => g.serverOwned) ? [] : groundTargets as GroundTarget[],
      )
    }

    this.stepRounds(dt, targets)

    // Push SAM emitters onto player RWR
    if (samEmitters.length > 0) local?.aircraft.rwr.addSAMEmitterThreats(samEmitters, local.aircraft.state)

    // Forget sites that are gone.
    if (this.sites.size > groundTargets.length) {
      const live = new Set(groundTargets.map(g => g.entityId))
      for (const id of this.sites.keys()) if (!live.has(id)) this.sites.delete(id)
    }
  }

  /**
   * The pilot the site sees this tick, choosing whom it is on. It keeps him
   * until another is clearly closer, or he has been out of sight for as long as
   * its track takes to decay. Each refresh checks the terrain once, for him or
   * for one other pilot in turn, so more pilots cost no more.
   */
  private track(
    dt: number, site: SiteState, sensor: Vec3, enemies: Contact[], detectR: number, reactionSec: number,
  ): Contact | undefined {
    const present = enemies.find(c => c.pilot.entityId === site.targetId)
    const reachable = present && present.dist <= detectR ? present : undefined
    const lost = !present || (site.unseenSec > 0 &&
      (site.trackSec <= 0 || site.unseenSec * TRACK_DECAY_PER_SEC >= reactionSec))
    const rivals = enemies
      .filter(c => c !== present && c.dist <= detectR && (lost || c.dist <= present.dist * TARGET_SWITCH_RATIO))
      // Nearest first; equal distances by id, whatever the list order.
      .sort((a, b) => a.dist - b.dist || (a.pilot.entityId < b.pilot.entityId ? -1 : 1))
    if (rivals.length === 0) {
      site.rival = 0
      site.rivalTurn = true
      if (!reachable) return undefined
    }

    let chosen = reachable
    const visible = site.los.step(dt, () => {
      const rival = site.rivalTurn || !reachable ? rivals[site.rival % rivals.length] : undefined
      site.rivalTurn = !rival
      const looked = rival ?? reachable!
      const clear = hasTerrainLOS(sensor, looked.state.positionNED, this.heightAt)
      if (!rival) return clear
      if (!clear) {
        site.rival++
        return reachable !== undefined && site.los.visible
      }
      site.targetId = rival.pilot.entityId
      site.trackSec = 0
      site.rival = 0
      chosen = rival
      return true
    })
    return visible ? chosen : undefined
  }

  private launchSam(gt: GroundTarget, targetId: string, target: AircraftState): void {
    const samMissileId = gt.spec.samMissileId ?? 'r77'
    const p = gt.state.positionNED
    let attitude: [number, number, number, number]
    if (gt.spec.samVerticalLaunch) {
      // Body +x straight up: rotate +π/2 about +Y.
      const halfAng = Math.PI / 4
      attitude = [Math.cos(halfAng), 0, Math.sin(halfAng), 0]
    } else {
      // Rail launch toward the target, at least 15° above the horizon.
      const t = target.positionNED
      const az = Math.atan2(t[1] - p[1], t[0] - p[0])
      const el = Math.max(15 * Math.PI / 180, Math.atan2(-(t[2] - p[2]), Math.hypot(t[0] - p[0], t[1] - p[1])))
      attitude = quatFromEulerZYX(az, el, 0) as [number, number, number, number]
    }
    const synthState = {
      positionNED: [p[0], p[1], p[2] - 6] as [number, number, number],
      velocityNED: [0, 0, 0] as [number, number, number],   // launch impulse adds speed along +x_body
      attitudeQuat: attitude,
    } as unknown as AircraftState
    this.samMissiles.launch(
      samMissileId, synthState, targetId, gt.entityId,
      [...target.positionNED] as [number, number, number],
      [...target.velocityNED] as [number, number, number],
    )
    gt.triggerSamCooldown()
    this.noteAmmo(gt)
  }

  private stepGun(
    dt: number, gt: GroundTarget, s: AaaState, aaa: AAASpec, t: AircraftState | undefined,
    muzzle: Vec3, radarTrack: boolean,
  ): void {
    if (s.pauseSec > 0) s.pauseSec = Math.max(0, s.pauseSec - dt)
    if (!t || s.roundsLeft <= 0) {
      // Track lost or out of reach: the burst ends; the bolt does not bank time.
      s.burstLeft = 0
      s.fireTimer = Math.max(0, s.fireTimer - dt)
      return
    }
    if (s.pauseSec > 0) return

    const dragK = dragCoefficient(aaa)
    const sol = solveAaaLead(muzzle, t.positionNED, t.velocityNED, aaa.muzzleVelocityMS, dragK)

    if (s.burstLeft <= 0) {
      // New burst: new aim error. It grows past the effective range and with
      // the target's crossing rate, and is worse without radar fire control.
      const rel: Vec3 = [t.positionNED[0] - muzzle[0], t.positionNED[1] - muzzle[1], t.positionNED[2] - muzzle[2]]
      const r = Math.max(1, Math.hypot(rel[0], rel[1], rel[2]))
      const radial = (t.velocityNED[0] * rel[0] + t.velocityNED[1] * rel[1] + t.velocityNED[2] * rel[2]) / r
      const speed = Math.hypot(t.velocityNED[0], t.velocityNED[1], t.velocityNED[2])
      const crossing = Math.sqrt(Math.max(0, speed * speed - radial * radial))
      const angRateMrad = (crossing / r) * 1000
      const optical = !radarTrack
      const rangeFactor = 0.6 + 0.4 * (sol.rangeM / aaa.effectiveRangeM) ** 2
      const sigmaMrad = (aaa.aimErrorMrad * rangeFactor + angRateMrad * (optical ? 0.05 : 0.02)) * (optical ? 1.6 : 1)
      s.biasU = gauss(this.rng) * sigmaMrad / 1000
      s.biasV = gauss(this.rng) * sigmaMrad / 1000
      s.burstLeft = Math.round(lerpRange(this.rng, aaa.burstRounds))
    }

    const [u, v] = crossAxes(sol.dir)
    const spreadMrad = aaa.dispersionMrad * (1 + Math.max(0, (sol.rangeM - aaa.effectiveRangeM) / aaa.effectiveRangeM))
    const interval = 60 / aaa.rateOfFireRPM
    // Where this burst is pointed, before each round's own spread.
    const laid = unit([
      sol.dir[0] + u[0] * s.biasU + v[0] * s.biasV,
      sol.dir[1] + u[1] * s.biasU + v[1] * s.biasV,
      sol.dir[2] + u[2] * s.biasU + v[2] * s.biasV,
    ])
    const before = s.roundsLeft
    s.fireTimer -= dt
    while (s.fireTimer <= 1e-9 && s.burstLeft > 0 && s.roundsLeft > 0) {
      const lag = Math.min(dt, Math.max(0, -s.fireTimer))
      const eu = s.biasU + gauss(this.rng) * spreadMrad / 1000
      const ev = s.biasV + gauss(this.rng) * spreadMrad / 1000
      const d: Vec3 = [
        sol.dir[0] + u[0] * eu + v[0] * ev,
        sol.dir[1] + u[1] * eu + v[1] * ev,
        sol.dir[2] + u[2] * eu + v[2] * ev,
      ]
      const dl = Math.hypot(d[0], d[1], d[2])
      const vel: Vec3 = [d[0] / dl * aaa.muzzleVelocityMS, d[1] / dl * aaa.muzzleVelocityMS, d[2] / dl * aaa.muzzleVelocityMS]
      this.rounds.push({
        positionNED: [muzzle[0] + vel[0] * lag, muzzle[1] + vel[1] * lag, muzzle[2] + vel[2] * lag],
        velocityNED: vel,
        ageSec: lag,
        tracer: s.roundsFired % aaa.tracerEvery === 0,
        shooterId: gt.entityId,
        side: gt.team,
        weaponId: gt.spec.id,
        spec: aaa,
        dragK,
      })
      this.countRound(gt.entityId, laid)
      s.roundsFired++
      s.roundsLeft--
      s.burstLeft--
      s.fireTimer += interval
    }
    if (s.roundsLeft < before) this.noteAmmo(gt)
    if (s.fireTimer < 0) s.fireTimer = 0
    if (s.burstLeft <= 0) s.pauseSec = lerpRange(this.rng, aaa.burstPauseSec)
    if (this.scene) muzzleFlash(this.scene, muzzle)
  }

  private countRound(unitId: string, direction: Vec3): void {
    const rounds = (this.bursts.get(unitId)?.rounds ?? 0) + 1
    // Capped: in single player nothing takes them.
    this.bursts.set(unitId, { unitId, direction, rounds: Math.min(rounds, MAX_NET_BURST_ROUNDS) })
  }

  private stepRounds(dt: number, targets: readonly AirTarget[]): void {
    if (this.rounds.length === 0) return
    const pilots = targets.map(pilot => ({ pilot, hit: hittableFromAircraft(pilot.aircraft) }))
    const local = pilots.find(p => p.pilot.isLocal)
    const localAlive = local !== undefined && !local.hit.isDestroyed()
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const r = this.rounds[i]!
      const prev = r.positionNED
      const next = stepProjectile(r.positionNED, r.velocityNED, r.dragK, dt)
      const wall = structureHit(prev, next.positionNED)
      r.positionNED = wall ? wall.pointNED : next.positionNED
      r.velocityNED = next.velocityNED
      r.ageSec += dt

      // Every pilot of the other side is in the round's way; it stops at the first.
      let struck: { pilot: AirTarget; contact: NonNullable<ReturnType<typeof sweepRound>>; alongM: number } | undefined
      for (const { pilot, hit } of pilots) {
        if (pilot.side === r.side) continue
        const contact = sweepRound(prev, r.positionNED, hit, dt)
        if (!contact) continue
        const at = contact.impactNED
        const alongM = Math.hypot(at[0] - prev[0], at[1] - prev[1], at[2] - prev[2])
        if (!struck || alongM < struck.alongM) struck = { pilot, contact, alongM }
      }
      if (struck) {
        const { contact } = struck
        const { aircraft, entityId } = struck.pilot
        const c = contact.targetNED
        const p = contact.impactNED
        const off: Vec3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]
        const zone = gunHitZoneFromBodyOffset(quatRotateVec(quatConjugate(aircraft.state.attitudeQuat), off))
        aircraft.applyIncomingHit(zone, r.spec.roundSeverity)
        this.eventSink()?.({
          kind: 'HIT',
          shooterId: r.shooterId,
          targetId: entityId,
          targetKind: 'AIR',
          weaponId: r.weaponId,
          weaponClass: 'AAA',
          zone,
          damage: r.spec.roundSeverity,
          impactNED: p,
        })
        r.positionNED = p
        this.rounds.splice(i, 1)
        continue
      }
      if (localAlive && !this.nearMissed.has(r) && reportNearMiss('round', prev, r.positionNED, r.ageSec)) {
        this.nearMissed.add(r)
      }

      if (!wall && r.ageSec >= r.spec.selfDestructSec) {
        if (this.scene) flakBurst(this.scene, r.positionNED)
        this.rounds.splice(i, 1)
        continue
      }
      if (wall || -r.positionNED[2] <= this.heightAt(r.positionNED)) {
        this.rounds.splice(i, 1)
      }
    }
  }

  /** Redraw the tracers: one instanced draw for every AAA round in the air. */
  updateMeshes(): void {
    if (!this.scene) return
    if (!this.tracers) {
      if (this.rounds.length === 0) return
      this.tracers = new RoundRenderer(this.scene, { capacity: 1024, ...TRACER_STYLE })
    }
    const tr = this.tracers
    tr.begin()
    for (const r of this.rounds) if (r.tracer) tr.push(r.positionNED, r.velocityNED, TRACER_LENGTH_M)
    tr.end()
  }

  dispose(): void {
    this.rounds.length = 0
    this.bursts.clear()
    this.ammo.clear()
    this.sites.clear()
    this.tracers?.dispose()
    this.tracers = null
  }
}
