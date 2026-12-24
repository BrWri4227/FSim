/** The grade and part scores of a CAS sortie (D-15), read from its filed passes. */
import type { MissionOutcome } from '../../types/mission'
import type { PassRecord } from './casDebrief'

export type CasGrade = 'A' | 'B' | 'C' | 'D' | 'F'

export interface CasScore {
  readonly grade: CasGrade
  readonly restrictions: number
  readonly ordnance: number
  readonly collateral: number
  readonly overall: number
  readonly usedUnits: number
  readonly parUnits: number
}

export function scoreSortie(_passes: readonly PassRecord[], parUnits: number, _outcome: MissionOutcome): CasScore {
  return { grade: 'F', restrictions: 0, ordnance: 0, collateral: 0, overall: 0, usedUnits: 0, parUnits }
}
