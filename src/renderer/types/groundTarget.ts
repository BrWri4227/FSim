import type { Vec3 } from './common'

export type GroundCategory = 'SAM_SITE' | 'ARMOR' | 'SHIP' | 'STRUCTURE' | 'AAA' | 'SOFT_VEHICLE'

/**
 * How well a ground unit resists each kind of weapon (combat/DamageTable).
 * - SOFT: trucks, towed guns, infantry teams. Anything hurts them.
 * - LIGHT: IFVs, SPAAG and SAM vehicles. Cannon and fragments work.
 * - HEAVY: main battle tanks. Small-calibre HEI barely scratches; shaped
 *   charges and direct bomb hits kill.
 * - STRUCTURE: hardened buildings and shelters; blast is what counts.
 * - SHIP: hull plating, large hp pool.
 */
export type ArmourClass = 'SOFT' | 'LIGHT' | 'HEAVY' | 'STRUCTURE' | 'SHIP'

/** Which side a ground unit fights for. Ground units are hostile to the player unless BLUE. */
export type GroundTeam = 'RED' | 'BLUE'

/** How a SAM finds and guides on its target. */
export type SamGuidance = 'RADAR' | 'IR'

/**
 * Anti-aircraft artillery: a ballistic gun that leads its target and fires
 * dispersed bursts. Values are per site (all barrels together).
 */
export interface AAASpec {
  /** Muzzle velocity (m/s). */
  muzzleVelocityMS: number
  /** Combined cyclic rate of all barrels (rounds per minute). */
  rateOfFireRPM: number
  /** Projectile ballistics, as for aircraft guns. */
  roundMassKg: number
  roundDiameterM: number
  ballisticCd: number
  /** Rounds self-destruct (airburst) after this long in flight (s). */
  selfDestructSec: number
  /** Rounds per burst, picked uniformly in [min, max]. */
  burstRounds: [number, number]
  /** Pause between bursts (s), picked uniformly in [min, max]. */
  burstPauseSec: [number, number]
  /** Range out to which the crew will open fire (m, slant). */
  maxEngageRangeM: number
  /** Range at which fire is reasonably accurate; dispersion grows beyond it (m). */
  effectiveRangeM: number
  /** Highest target altitude above the site the gun can reach usefully (m). */
  maxAltitudeM: number
  /** Range at which the crew or radar picks the target up (m). */
  detectionRangeM: number
  /** Seconds of continuous track before the first round is fired. */
  reactionSec: number
  /** Radar-directed guns track better; below `radarMinAltM` AGL they fall back to optical. */
  radarDirected: boolean
  /** Ground clutter floor for the fire-control radar (m AGL). */
  radarMinAltM?: number
  /** Round-to-round spread (mrad, 1 sigma). */
  dispersionMrad: number
  /** Per-burst aim error (mrad, 1 sigma) at the effective range against a non-manoeuvring target. */
  aimErrorMrad: number
  /** One round in this many is a tracer. */
  tracerEvery: number
  /** Damage-model severity a single round does to an aircraft zone. */
  roundSeverity: number
  /** Rounds carried before the site stops firing. */
  magazine: number
}

export interface GroundTargetSpec {
  id: string
  displayName: string
  category: GroundCategory
  /** Armour class for the weapon-vs-armour table. Defaults by category when omitted. */
  armour?: ArmourClass
  hpMax: number
  /** Effective omni RCS (m²) for ground radar / GMTI. */
  rcsM2: number
  /** Steady-state IR signature (kW). */
  irSignatureKW: number
  /** Cruise speed (m/s). 0 for static targets. */
  speedMS: number
  /** Visual placeholder mesh size. */
  meshSize: { lengthM: number; widthM: number; heightM: number }
  /** Hex color for placeholder mesh. */
  meshColor: number
  /** SAM-only: detection range against fighter-class RCS (m). */
  samDetectionRangeM?: number
  /** SAM-only: missile catalog id used by the launcher. */
  samMissileId?: string
  /** SAM-only: max engagement range (m). */
  samEngagementRangeM?: number
  /** SAM-only: salvo cooldown (sec). */
  samReloadSec?: number
  /** SAM-only: minimum engagement range (m). Default 0. */
  samMinRangeM?: number
  /** SAM-only: lowest target height above ground it can engage (m AGL). Default 0. */
  samMinAltM?: number
  /** SAM-only: highest target altitude it can engage (m above the site). Default unlimited. */
  samMaxAltM?: number
  /** SAM-only: radar (lights the RWR, decoyed by chaff) or IR (silent, decoyed by flares). Default RADAR. */
  samGuidance?: SamGuidance
  /** SAM-only: seconds of continuous track before the first launch. Default 0. */
  samReactionSec?: number
  /** SAM-only: missiles in the launcher before it is empty. Default unlimited. */
  samRounds?: number
  /** SAM-only: launch straight up (vertical launch) rather than toward the target. */
  samVerticalLaunch?: boolean
  /** AAA-only: gun data. */
  aaa?: AAASpec
}

/** Live per-instance ground target state. */
export interface GroundTargetState {
  positionNED: Vec3
  velocityNED: Vec3
  /** Attitude is identity-quaternion for ground targets; provided so that the
   *  damage / collision plumbing that expects an `attitudeQuat` field works. */
  attitudeQuat: [number, number, number, number]
  /** Yaw / heading in degrees, used for ship motion and mesh orientation. */
  headingDeg: number
  hp: number
  invincible: boolean
  destroyed: boolean
}

const DEFAULT_ARMOUR: Readonly<Record<GroundCategory, ArmourClass>> = Object.freeze({
  SAM_SITE: 'LIGHT',
  ARMOR: 'HEAVY',
  SHIP: 'SHIP',
  STRUCTURE: 'STRUCTURE',
  AAA: 'LIGHT',
  SOFT_VEHICLE: 'SOFT',
})

/** The unit's armour class: its own, else the default for its category. */
export function armourOf(spec: GroundTargetSpec): ArmourClass {
  return spec.armour ?? DEFAULT_ARMOUR[spec.category]
}
