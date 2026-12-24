/**
 * The best CAS grade per scenario and aircraft, with the faster verdict time
 * breaking ties (D-16). Kept under its own key: the time-only `bests` of
 * PersonalBest are never read or written here.
 */
import { readJSON, writeJSON } from './Storage'
import type { CasGrade } from '../mission/cas/CasScore'

const KEY = 'casBests'
const RANK: Record<CasGrade, number> = { A: 4, B: 3, C: 2, D: 1, F: 0 }

export interface CasBestEntry {
  grade: CasGrade
  seconds: number
}

export interface CasBestResult {
  /** Best entry before this attempt, if any. */
  previous: CasBestEntry | null
  /** True when this attempt set a new best. */
  improved: boolean
}

export function isCasGrade(value: unknown): value is CasGrade {
  return typeof value === 'string' && Object.hasOwn(RANK, value)
}

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

function load(): Record<string, CasBestEntry> {
  const raw = readJSON<unknown>(KEY, {})
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const entries: [string, CasBestEntry][] = []
  for (const [key, value] of Object.entries(raw)) {
    const { grade, seconds } = (value ?? {}) as Partial<Record<keyof CasBestEntry, unknown>>
    if (isCasGrade(grade) && isTime(seconds)) entries.push([key, { grade, seconds }])
  }
  // fromEntries defines own keys, so a stored `__proto__` stays an ordinary name.
  return Object.fromEntries(entries)
}

/** Record a successful completion and report how it compares. */
export function recordCasBest(
  scenarioId: string, aircraftName: string, grade: CasGrade, seconds: number,
): CasBestResult {
  const key = `${scenarioId}|${aircraftName}`
  const bests = load()
  const previous = bests[key] ?? null
  if (!isCasGrade(grade) || !isTime(seconds)) return { previous, improved: false }

  const improved = previous === null || RANK[grade] > RANK[previous.grade] ||
    (grade === previous.grade && seconds < previous.seconds)
  if (improved) {
    bests[key] = { grade, seconds }
    writeJSON(KEY, bests)
  }
  return { previous, improved }
}
