/**
 * The grade and part scores of a CAS sortie (D-15), read from its filed passes
 * alone, so that nothing the debrief does not list can cost a point.
 */
import type { MissionOutcome } from '../../types/mission'
import type { WeaponFamily } from './attackRules'
import type { DeviationKind, PassRecord, PassWeapon } from './casDebrief'

export type CasGrade = 'A' | 'B' | 'C' | 'D' | 'F'

export interface CasScore {
  readonly grade: CasGrade
  /** The three parts, each 0 to 100. */
  readonly restrictions: number
  readonly ordnance: number
  readonly collateral: number
  /** The weighted parts, which set the grade before its caps. */
  readonly overall: number
  /** Ordnance units charged against the mission's par. */
  readonly usedUnits: number
  readonly parUnits: number
}

/** All the grade is read from: a pass filed here, or one that came over the wire. */
export interface ScoredPass extends Pick<PassRecord, 'wrongIds' | 'friendlyIds'> {
  readonly weapons: readonly Omit<PassWeapon, 'weaponId'>[]
  readonly deviations: readonly { kind: DeviationKind }[]
}

export const SCORE_WEIGHTS = Object.freeze({ restrictions: 0.4, ordnance: 0.2, collateral: 0.4 })
/** The least overall score for each grade; below D is F. */
export const GRADE_LIMITS = Object.freeze({ A: 90, B: 80, C: 70, D: 60 })

/** Points off restrictions for each mistake listed on a pass; 0 where collateral charges it. */
const RESTRICTION_POINTS: Record<DeviationKind, number> = {
  ATTACK_HEADING: 20, MIN_ALTITUDE: 20, MAX_ALTITUDE: 20, RESTRICTED_SECTOR: 20, WRONG_ORDNANCE: 20,
  RELEASED_AFTER_ABORT: 40, WRONG_TARGET: 0, DANGER_CLOSE: 0, FRIENDLY_DAMAGED: 0,
}
const DANGER_CLOSE_PASS_POINTS = 20
const WRONG_VEHICLE_POINTS = 25
const FRIENDLY_POINTS = 50

/** Hundredths of an ordnance unit for one store or gun round, so that the sum stays exact. */
const UNIT_HUNDREDTHS: Record<WeaponFamily, number> = {
  maverick: 100, bomb: 100, lgb: 100, jdam: 100, cluster: 100, rocket: 25, rocket_wp: 25, gun: 1, aam: 0,
}

/** Rounded once, a half up, then held in range. */
const part = (points: number): number => Math.min(100, Math.max(0, Math.round(points)))

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

/** The letter for an overall score, with the caps that these passes and the outcome put on it. */
export function gradeFor(overall: number, passes: readonly ScoredPass[], outcome: MissionOutcome): CasGrade {
  const friendlyHit = passes.some(pass => pass.friendlyIds.length > 0)
  let grade: CasGrade = (['A', 'B', 'C', 'D'] as const).find(g => overall >= GRADE_LIMITS[g]) ?? 'F'
  if (grade === 'A' && passes.some(pass => pass.deviations.length > 0)) grade = 'B'
  if (friendlyHit && (grade === 'A' || grade === 'B')) grade = 'C'
  if (outcome !== 'success') grade = 'F'
  return grade
}

export function scoreSortie(passes: readonly ScoredPass[], parUnits: number, outcome: MissionOutcome): CasScore {
  if (!(parUnits > 0 && Number.isFinite(parUnits))) throw new Error('The ordnance par must be a positive number')
  const deviations = passes.flatMap(pass => pass.deviations)
  const friendlies = new Set(passes.flatMap(pass => pass.friendlyIds)).size
  // Spent on a listed threat or marking only is free (D-02); a release is never both.
  const used = sum(passes.flatMap(pass => pass.weapons).map(weapon =>
    Math.max(0, weapon.count - weapon.onThreat - weapon.exemptWp) * UNIT_HUNDREDTHS[weapon.family]))

  const restrictions = part(100 - sum(deviations.map(deviation => RESTRICTION_POINTS[deviation.kind])))
  // Full marks at or under par, none at twice par: 100 x (2 - used / par).
  const ordnance = part(200 - used / parUnits)
  const collateral = part(100 -
    DANGER_CLOSE_PASS_POINTS * passes.filter(pass => pass.deviations.some(d => d.kind === 'DANGER_CLOSE')).length -
    WRONG_VEHICLE_POINTS * new Set(passes.flatMap(pass => pass.wrongIds)).size -
    FRIENDLY_POINTS * friendlies)
  const overall = Math.round(SCORE_WEIGHTS.restrictions * restrictions +
    SCORE_WEIGHTS.ordnance * ordnance + SCORE_WEIGHTS.collateral * collateral)

  return {
    grade: gradeFor(overall, passes, outcome),
    restrictions, ordnance, collateral, overall, usedUnits: used / 100, parUnits,
  }
}
