/**
 * The one typed stream every weapon reports through, and every consumer
 * (HUD, audio, sortie stats, replay, credit, multiplayer) listens to.
 *
 * Weapons build a `CombatEventDraft` (an event without its time) and hand it to
 * the sink their owner wired. The session's `CombatEventBus` stamps `t` from
 * the sim clock and dispatches it.
 *
 * The full union is declared here, up front, so later work only emits new
 * kinds of event and never has to reshape the contract.
 *
 * Render-free: type imports only, nothing from three, the DOM, ui or audio.
 */
import type { Vec3 } from '../types/common'
import type { DamageZone } from '../types/damage'
import type { GroundDamageKind } from './DamageTable'

export type WeaponClass = 'GUN' | 'MISSILE' | 'BOMB' | 'ROCKET' | 'AAA' | 'SAM'

export type TargetKind = 'AIR' | 'GROUND'

/** Why a launch or release was refused. */
export const LAUNCH_REFUSAL = {
  NO_LOCK: 'NO_LOCK',
  OUT_OF_RANGE: 'OUT_OF_RANGE',
  NO_STORES: 'NO_STORES',
  WRONG_MODE: 'WRONG_MODE',
  NO_RADAR_TRACK: 'NO_RADAR_TRACK',
  NO_SEEKER_TARGET: 'NO_SEEKER_TARGET',
  NO_GROUND_TARGET: 'NO_GROUND_TARGET',
  /** A GPS bomb with neither a pod designation nor a 9-line target. */
  NO_TARGET_POINT: 'NO_TARGET_POINT',
  NEEDS_DAYLIGHT: 'NEEDS_DAYLIGHT',
  NO_SPOT: 'NO_SPOT',
} as const

export type LaunchRefusal = typeof LAUNCH_REFUSAL[keyof typeof LAUNCH_REFUSAL]

/** The shooter's state at the moment a store left the rail. */
export interface ReleaseSnapshot {
  positionNED: Vec3
  velocityNED: Vec3
}

/** Damage one detonation does beyond its primary zone. */
export type ExtraHit = readonly [zone: DamageZone, severity: number]

/**
 * `releaseId` names one store, or one gun burst, from the moment it leaves the
 * jet to its last effect, so a listener can tell overlapping releases apart. It
 * is local to this session: it is not replicated, and a reporter that does not
 * allocate one leaves it out.
 */
export type CombatEvent =
  | {
    kind: 'RELEASE'
    t: number
    shooterId: string
    weaponId: string
    weaponClass: WeaponClass
    shooterState: ReleaseSnapshot
    releaseId?: string
    /** The unit a guided missile was launched at, kept after the missile is gone. */
    aimTargetId?: string
    /** Missiles dropped before they light: seconds from release to ignition. */
    motorDelaySec?: number
  }
  | {
    kind: 'HIT'
    t: number
    shooterId: string
    targetId: string
    targetKind: TargetKind
    weaponId: string
    weaponClass: WeaponClass
    zone?: DamageZone
    /** Severity handed to the target's damage model. */
    damage: number
    /** Ground hits: the weapon's damage before armour, and its kind, for the server. */
    rawDamage?: number
    damageKind?: GroundDamageKind
    /**
     * The rest of the same detonation, in the order it is applied after the
     * primary zone and until the airframe is lost. For replication only.
     */
    extraHits?: readonly ExtraHit[]
    impactNED: Vec3
    releaseId?: string
  }
  | {
    kind: 'IMPACT'
    t: number
    shooterId: string
    weaponId: string
    weaponClass: WeaponClass
    impactNED: Vec3
    releaseId?: string
  }
  | {
    kind: 'DESTROYED'
    t: number
    targetId: string
    targetKind: TargetKind
    targetDisplayName: string
    friendlyToLocal: boolean
    killerId: string | null
    weaponClass: WeaponClass | null
  }
  | {
    kind: 'LAUNCH_REFUSED'
    t: number
    shooterId: string
    weaponId: string
    reason: LaunchRefusal
  }

/** Distributive Omit: drops `t` from each member, keeping the union discriminated. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** An event as a weapon builds it; the bus adds `t`. */
export type CombatEventDraft = DistributiveOmit<CombatEvent, 't'>

/** Where a weapon system sends its drafts. Wired by the system's owner. */
export type CombatEventSink = (e: CombatEventDraft) => void
