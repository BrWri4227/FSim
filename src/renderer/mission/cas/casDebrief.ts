/**
 * What a CAS sortie's attacks did, pass by pass, and the grade they earned, as
 * the debrief reads them. Plain data: AttackAssessor builds it, and a mistake is
 * in it only once every effect of the release behind it is known.
 */
import type { RestrictionKind, WeaponFamily } from './attackRules'
import type { CasReport } from './CasBda'
import type { TargetTally } from './CasCalls'
import type { CasScore } from './CasScore'
import type { TeamScore } from './teamDebrief'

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

/** The sortie as its first verdict left it, frozen. In a team the passes are the pilot's own and the targets everybody's. */
export interface CasDebrief extends CasAttacks {
  /** The pilot's own grade. A team has none: nothing kept as his may be taken from the others' work. */
  score?: CasScore
  /** Only in a team: its grade, null when there is none, and the ground units this pilot destroyed. */
  team?: { score: TeamScore | null; groundKills: number }
  /** Sim time: on a win, when the last briefed target died; otherwise the end of the sortie. */
  verdictTimeSec: number
}
