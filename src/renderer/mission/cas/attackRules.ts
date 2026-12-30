/**
 * The rules an attack on a CAS tasking is judged by. A task's requested weapons
 * are families, so a rule and the card never name single stores.
 */
import { CORRECTION_MAX_M } from '../../../shared/combat/groundRules'
import { CAS_WEAPON_FAMILIES } from '../../../shared/network/MultiplayerTypes'
import type { WeaponId } from '../../../shared/registry/ids'
import type { CombatEvent, WeaponClass } from '../../combat/CombatEvents'
import { AGM65 } from '../../data/weapons/agm65'
import { BOMB_SPECS } from '../../data/weapons/bombs'
import { ROCKET_SPECS } from '../../data/weapons/rockets'
import type { Vec3 } from '../../types/common'
import type { AISkill } from '../../types/mission'
import { mToFt } from '../../utils/Units'
import { bearingDeg, distanceM, type CasBrief, type MapPoint, type RestrictedBearings } from './Brief'

export { CAS_WEAPON_FAMILIES as WEAPON_FAMILIES }

export type WeaponFamily = typeof CAS_WEAPON_FAMILIES[number]

const STORE_FAMILIES: Record<WeaponId, WeaponFamily> = {
  aim9x: 'aam', aim9m: 'aam', aim120b: 'aam', aim260: 'aam', r73: 'aam', r77: 'aam',
  agm65: 'maverick', agm65d: 'maverick', agm65h: 'maverick', agm65e: 'maverick',
  mk82: 'bomb', gbu12: 'lgb', gbu38: 'jdam', cbu87: 'cluster',
  hydra70_he: 'rocket', hydra70_wp: 'rocket_wp',
}

/**
 * The family of a weapon as a store or a combat event names it; null for one
 * that is not known. Guns are not stores, so they are known by class.
 */
export function weaponFamily(weaponId: string, weaponClass?: WeaponClass): WeaponFamily | null {
  if (weaponClass === 'GUN') return 'gun'
  return Object.hasOwn(STORE_FAMILIES, weaponId) ? STORE_FAMILIES[weaponId as WeaponId] : null
}

/** Mistakes this soon after a run's first, that instant included, are said as one call (D-13). */
export const COMBINE_WINDOW_SEC = 1
/** How old a call about how an attack is flown may be and still go on the air. */
export const JTAC_CALL_MAX_AGE_SEC = 5
/** A release this long or longer after an abort goes on the air was made through it; sooner, it was already leaving. */
export const ABORT_GRACE_SEC = 2

/** A lock held this long on a vehicle nobody briefed is warned of (D-01). */
export const LOCK_HOLD_SEC = 3

/** A release is aimed at the vehicle this close to its direction of flight. */
export const AIM_CONE_DEG = 10
const GUN_FOOTPRINT_M = 10
const AAM_FOOTPRINT_M = 10

/** How far from where a weapon goes off a unit can still be what it was spent on. */
export function weaponFootprintM(weaponId: string, family: WeaponFamily): number {
  switch (family) {
    case 'gun': return GUN_FOOTPRINT_M
    case 'maverick': return AGM65.lethalRadiusM
    case 'cluster': return BOMB_SPECS[weaponId]!.cluster!.maxRadiusM
    case 'bomb': case 'lgb': case 'jdam': return BOMB_SPECS[weaponId]!.lethalRadiusM
    case 'rocket': case 'rocket_wp': return ROCKET_SPECS[weaponId]!.lethalRadiusM
    case 'aam': return AAM_FOOTPRINT_M
  }
}

/**
 * A detonation horizontally nearer a friendly vehicle than this is danger close
 * (D-03); the distance itself is not. No air-to-air missile is judged.
 */
export const DANGER_CLOSE_M: Readonly<Record<WeaponFamily, number>> = {
  gun: 50, rocket: 50, rocket_wp: 50, maverick: 75, bomb: 150, lgb: 150, jdam: 150, cluster: 170, aam: 0,
}

export const dangerCloseLimitM = (family: WeaponFamily): number => DANGER_CLOSE_M[family]

/** One place a release struck. */
export interface Detonation {
  at: Readonly<Vec3>
  t: number
  releaseId: string | undefined
  /** The unit a round or a warhead hit there. */
  targetId: string | null
}

/** Effects of one release this close at one instant are the same contact. */
const SAME_CONTACT_M = 1

/**
 * The distinct places on the ground a release struck, from its impacts and its
 * hits on ground units. A dispenser counts once, at its pattern's centre.
 */
export function mergeDetonations(
  effects: readonly Extract<CombatEvent, { kind: 'HIT' | 'IMPACT' }>[], family: WeaponFamily,
): Detonation[] {
  const merged: Detonation[] = []
  for (const effect of effects) {
    if (effect.kind === 'HIT' && (family === 'cluster' || effect.targetKind !== 'GROUND')) continue
    const targetId = effect.kind === 'HIT' ? effect.targetId : null
    const at = effect.impactNED
    const same = merged.find(c => c.releaseId === effect.releaseId && c.t === effect.t &&
      Math.hypot(c.at[0] - at[0], c.at[1] - at[1], c.at[2] - at[2]) < SAME_CONTACT_M)
    if (same) same.targetId ??= targetId
    else merged.push({ at, t: effect.t, releaseId: effect.releaseId, targetId })
  }
  return merged
}

/** A correction is called only for places and a target this far apart, both ends included. */
export const CORRECTION_MIN_M = 50
export { CORRECTION_MAX_M }

/** The middle value, or the mean of the middle two. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const upper = Math.floor(sorted.length / 2)
  return (sorted[Math.ceil(sorted.length / 2) - 1]! + sorted[upper]!) / 2
}

/**
 * The ends of the correction for the next weapon (D-10): from the median north
 * and the median east of where the weapons went off, which a long strafe tail
 * does not drag, to the target nearest that point. The first of `targets` wins a
 * tie. Null with no place or target, or with the two too close or too far apart.
 */
export function hitsCorrection(
  detonations: readonly Pick<Detonation, 'at'>[], targets: readonly MapPoint[],
): { from: MapPoint; to: MapPoint } | null {
  const places = detonations.filter(({ at }) => at.every(Number.isFinite))
  if (places.length === 0) return null
  const from = { north: median(places.map(p => p.at[0])), east: median(places.map(p => p.at[1])) }
  let to: MapPoint | null = null
  for (const target of targets) {
    if (!to || distanceM(from, target) < distanceM(from, to)) to = target
  }
  if (!to) return null
  const apartM = distanceM(from, to)
  return apartM >= CORRECTION_MIN_M && apartM <= CORRECTION_MAX_M ? { from, to } : null
}

/** When the jet counts as running in on the target area. */
export const RUN_IN = {
  minM: 300,
  maxM: 5000,
  /** Ground track off the bearing to the target: this close to start, this far to drop out. */
  enterDeg: 20,
  exitDeg: 35,
  maxBankDeg: 30,
  holdSec: 1.5,
  /** Altitude is warned of only this close in. */
  altitudeMaxM: 3000,
  /** A run-in with no release that opens past this is over, and the next is a new run. */
  breakOffM: 3000,
} as const

/** A release this close to the target, flown at it, was an attack on it. */
export const RELEASE_JUDGE_MAX_M = 12_000

export interface RestrictionMargin {
  headingDeg: number
  altitudeFt: number
}

/** How far past a limit the pilot is let go, by the difficulty chosen. */
export const RESTRICTION_MARGINS: Readonly<Record<AISkill, Readonly<RestrictionMargin>>> = {
  ROOKIE: { headingDeg: 20, altitudeFt: 500 },
  REGULAR: { headingDeg: 12, altitudeFt: 300 },
  VETERAN: { headingDeg: 5, altitudeFt: 150 },
  ACE: { headingDeg: 0, altitudeFt: 0 },
}

export function restrictionMargin(skill: AISkill | undefined): Readonly<RestrictionMargin> {
  return RESTRICTION_MARGINS[skill ?? 'REGULAR']
}

export type RestrictionKind = 'ATTACK_HEADING' | 'MIN_ALTITUDE' | 'MAX_ALTITUDE' | 'RESTRICTED_SECTOR'

/** The restricted sector judges the way out only. */
export const SECTOR_RULES = {
  /** This long inside without a break is a mistake. */
  holdSec: 1,
  /** Opening this far past the sector's reach, the jet is clear of it. */
  disarmBeyondM: 500,
} as const

/** Whether a point is in the sector the map draws round the target, its edges included. */
export function insideSector(at: Readonly<Vec3>, target: MapPoint, sector: RestrictedBearings): boolean {
  const point = { north: at[0], east: at[1] }
  const span = (sector.toDeg - sector.fromDeg + 360) % 360
  return distanceM(target, point) <= sector.radiusM &&
    (bearingDeg(target, point) - sector.fromDeg + 360) % 360 <= span
}

/** Where the jet is and where it is going; a RELEASE event's shooterState is one. */
export interface Flight {
  positionNED: Readonly<Vec3>
  velocityNED: Readonly<Vec3>
}

export interface RunInPose extends Flight {
  bankDeg: number
  airborne: boolean
}

export function isFinitePose(pose: RunInPose): boolean {
  return [...pose.positionNED, ...pose.velocityNED, pose.bankDeg].every(Number.isFinite)
}

/** Ground track, not where the nose points; null when not moving over the ground. */
function trackDeg([north, east]: Readonly<Vec3>): number | null {
  return north === 0 && east === 0 ? null : bearingDeg({ north: 0, east: 0 }, { north, east })
}

/** How far off the ground track a point is, and how far away. */
function lineTo(flight: Flight, point: MapPoint): { offDeg: number; rangeM: number } {
  const from = { north: flight.positionNED[0], east: flight.positionNED[1] }
  const track = trackDeg(flight.velocityNED)
  const offDeg = track === null ? Infinity : Math.abs(((bearingDeg(from, point) - track + 540) % 360) - 180)
  return { offDeg, rangeM: distanceM(from, point) }
}

/** Whether this pose is flying at the target; holding it for long enough is the caller's to see. */
export function isRunningIn(pose: RunInPose, target: MapPoint, wasRunningIn: boolean): boolean {
  const { offDeg, rangeM } = lineTo(pose, target)
  return pose.airborne && Math.abs(pose.bankDeg) < RUN_IN.maxBankDeg &&
    rangeM >= RUN_IN.minM && rangeM <= RUN_IN.maxM && offDeg <= (wasRunningIn ? RUN_IN.exitDeg : RUN_IN.enterDeg)
}

export function releasedTowards(shooter: Flight, target: MapPoint): boolean {
  const { offDeg, rangeM } = lineTo(shooter, target)
  return offDeg <= RUN_IN.enterDeg && rangeM <= RELEASE_JUDGE_MAX_M
}

/**
 * Whether a track is outside a clockwise window widened at both ends by the
 * margin. The track is taken in whole degrees, and both ends are inside.
 */
export function headingOutside(track: number, window: { from: number; to: number }, marginDeg: number): boolean {
  const span = ((window.to - window.from + 360) % 360) + 2 * marginDeg
  if (span >= 360) return false
  return ((Math.round(track) - window.from + marginDeg + 720) % 360) > span
}

/**
 * Which limit an altitude above sea level is outside by more than the margin.
 * It is taken to the nearest 10 ft, and the limit plus margin is inside.
 */
export function altitudeOutside(
  altitudeFt: number, limits: { floor: number; ceiling: number }, marginFt: number,
): 'MIN_ALTITUDE' | 'MAX_ALTITUDE' | null {
  const ft = Math.round(altitudeFt / 10) * 10
  if (ft < limits.floor - marginFt) return 'MIN_ALTITUDE'
  return ft > limits.ceiling + marginFt ? 'MAX_ALTITUDE' : null
}

/** The tasking's limits this flight is outside; one the tasking does not set is never broken. */
export function brokenRestrictions(
  flight: Flight, brief: Pick<CasBrief, 'finalAttackHeadingDeg' | 'altitudeLimitsFt'>,
  margin: Readonly<RestrictionMargin>,
): RestrictionKind[] {
  const broken: RestrictionKind[] = []
  if (![...flight.positionNED, ...flight.velocityNED].every(Number.isFinite)) return broken
  const window = brief.finalAttackHeadingDeg
  const track = trackDeg(flight.velocityNED)
  if (window && track !== null && headingOutside(track, window, margin.headingDeg)) broken.push('ATTACK_HEADING')
  const limits = brief.altitudeLimitsFt
  const altitude = limits && altitudeOutside(mToFt(-flight.positionNED[2]), limits, margin.altitudeFt)
  if (altitude) broken.push(altitude)
  return broken
}
