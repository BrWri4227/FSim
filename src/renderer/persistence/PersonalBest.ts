import { readJSON, writeJSON } from './Storage'

/** Best successful completion time per scenario and aircraft, in seconds. */
type Bests = Record<string, number>

function load(): Bests {
  const raw = readJSON<unknown>('bests', {})
  const out: Bests = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) out[key] = value
  }
  return out
}

export interface BestResult {
  /** Best time before this attempt, if any. */
  previousSec: number | null
  /** True when this attempt set a new best. */
  improved: boolean
}

/** Record a successful completion and report how it compares. */
export function recordBest(scenarioId: string, aircraftName: string, seconds: number): BestResult {
  const key = `${scenarioId}|${aircraftName}`
  const bests = load()
  const previousSec = bests[key] ?? null
  const improved = previousSec === null || seconds < previousSec
  if (improved) {
    bests[key] = seconds
    writeJSON('bests', bests)
  }
  return { previousSec, improved }
}

export function formatTime(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}
