/**
 * What a CAS sortie's attacks did, pass by pass, and the grade they earned, as
 * the debrief reads them. Plain data: AttackAssessor builds it, and a mistake is
 * in it only once every effect of the release behind it is known.
 */
import type { RestrictionKind, WeaponFamily } from './attackRules'
import type { CasReport } from './CasBda'
import type { TargetTally } from './CasCalls'
import type { CasScore } from './CasScore'

/** A mistake the JTAC has words for. */
export type SpokenKind = 'WRONG_ORDNANCE' | 'WRONG_TARGET' | RestrictionKind
/** The rest are not reasons of a mistake call: check-fire has its own, and an abort no call. */
export type DeviationKind = SpokenKind | 'RELEASED_AFTER_ABORT' | 'DANGER_CLOSE' | 'FRIENDLY_DAMAGED'

export interface PassDeviation {
  kind: DeviationKind
  /** Sim time of the release it was judged on; in the restricted sector, of the crossing. */
  t: number
  /** The JTAC's call for it has gone out. */
  spoken: boolean
}

export interface PassWeapon {
  weaponId: string
  family: WeaponFamily
  /** Stores released; rounds for the gun. */
  count: number
  /** Of `count`, spent on a listed air-defence threat. */
  onThreat: number
  /** Of `count`, WP rockets that only marked. */
  exemptWp: number
}

export interface PassRecord {
  /** CasBda's pass number, unique over the sortie. */
  passId: number
  taskId: string
  /** Sim time of its first release. */
  startSec: number
  weapons: readonly PassWeapon[]
  /** Parked neutral vehicles and friendlies the pass damaged, each once. */
  wrongIds: readonly string[]
  friendlyIds: readonly string[]
  deviations: readonly PassDeviation[]
  /** The damage report that closed the pass; null while there is none. */
  report: CasReport | null
}

/** The attacks of a sortie, as they stand. */
export interface CasAttacks {
  /** The taskings flown, in order. */
  tasks: readonly { id: string; name: string }[]
  passes: readonly PassRecord[]
  /** Required targets of every tasking flown, by type. */
  destroyed: readonly TargetTally[]
  remaining: readonly TargetTally[]
}

/** The sortie as its first verdict left it, frozen. */
export interface CasDebrief extends CasAttacks {
  score: CasScore
  /** Sim time: on a win, when the last briefed target died; otherwise the end of the sortie. */
  verdictTimeSec: number
}
