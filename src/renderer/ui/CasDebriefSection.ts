/** The CAS attack passes on the debrief screen. */
import type { CasDebrief } from '../mission/cas/casDebrief'

export interface CasDebriefRow {
  passId: number
  /** Sim time of the first release. */
  timeSec: number
  heading: string
  mistakes: string[]
}

export function casDebriefRows(_cas: CasDebrief): CasDebriefRow[] {
  return []
}
