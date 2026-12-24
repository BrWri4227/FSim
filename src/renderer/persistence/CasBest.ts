import type { CasGrade } from '../mission/cas/CasScore'

export interface CasBestEntry {
  grade: CasGrade
  seconds: number
}

export interface CasBestResult {
  /** Best entry before this attempt, if any. */
  previous: CasBestEntry | null
  improved: boolean
}

export function recordCasBest(
  _scenarioId: string, _aircraftName: string, _grade: CasGrade, _seconds: number,
): CasBestResult {
  return { previous: null, improved: false }
}
