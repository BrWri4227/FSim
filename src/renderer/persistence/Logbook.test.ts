import { describe, expect, it, beforeEach } from 'vitest'
import { setStorageBackend, createMemoryBackend, type KVBackend } from './Storage'
import { appendSortie, summariseCareer, loadLogbook, recordSortie, type SortieRecord } from './Logbook'
import { EMPTY_SORTIE_STATS } from '../mission/SortieStats'

function rec(patch: Partial<SortieRecord> = {}): SortieRecord {
  return {
    timestamp: 1_000,
    missionName: 'Test',
    aircraftName: 'F-16C',
    outcome: 'success',
    kills: 1,
    groundKills: 0,
    deaths: 0,
    flightTimeSec: 600,
    landingSinkMS: null,
    stats: EMPTY_SORTIE_STATS,
    ...patch,
  }
}

describe('Logbook', () => {
  let backend: KVBackend
  beforeEach(() => {
    backend = createMemoryBackend()
    setStorageBackend(backend)
  })

  it('appendSortie caps the history at 200 records', () => {
    let log: SortieRecord[] = []
    for (let i = 0; i < 250; i++) log = appendSortie(log, rec({ timestamp: i }))
    expect(log).toHaveLength(200)
    expect(log[0]!.timestamp).toBe(50)
    expect(log[199]!.timestamp).toBe(249)
  })

  it('summariseCareer folds kills, deaths and K/D', () => {
    const log = [
      rec({ kills: 2, deaths: 1, outcome: 'success' }),
      rec({ kills: 1, deaths: 1, outcome: 'killed' }),
      rec({ kills: 0, groundKills: 3, deaths: 0, outcome: 'aborted' }),
    ]
    const c = summariseCareer(log)
    expect(c.sorties).toBe(3)
    expect(c.wins).toBe(1)
    expect(c.kills).toBe(3)
    expect(c.groundKills).toBe(3)
    expect(c.deaths).toBe(2)
    expect(c.killDeathRatio).toBeCloseTo(1.5)
  })

  it('tracks the best (lowest) landing sink rate', () => {
    const c = summariseCareer([
      rec({ landingSinkMS: 4.2 }),
      rec({ landingSinkMS: 1.1 }),
      rec({ landingSinkMS: null }),
    ])
    expect(c.bestLandingSinkMS).toBeCloseTo(1.1)
  })

  it('recordSortie persists and reloads', () => {
    recordSortie(rec({ kills: 5 }))
    const reloaded = loadLogbook()
    expect(reloaded).toHaveLength(1)
    expect(reloaded[0]!.kills).toBe(5)
  })

  it('old logbook records without a grade still total', () => {
    const old = JSON.stringify([
      rec({ kills: 2, deaths: 1, flightTimeSec: 1800, stats: { ...EMPTY_SORTIE_STATS, minAglM: 30 } }),
      rec({ outcome: 'killed', groundKills: 3, flightTimeSec: 1800, landingSinkMS: 2.5, stats: undefined }),
    ])
    backend.setItem('fsim.v1.logbook', old)
    expect(loadLogbook()).toEqual(JSON.parse(old))

    recordSortie(rec({ casGrade: 'B', flightTimeSec: 3600, stats: { ...EMPTY_SORTIE_STATS, minAglM: 30 } }))

    // Appending leaves every earlier record as it was written.
    expect(backend.getItem('fsim.v1.logbook')!.startsWith(`${old.slice(0, -1)},`)).toBe(true)
    expect(loadLogbook().map(r => r.casGrade)).toEqual([undefined, undefined, 'B'])
    expect(summariseCareer(loadLogbook())).toMatchObject({
      sorties: 3, wins: 2, kills: 4, groundKills: 3, deaths: 1, flightHours: 2, bestLandingSinkMS: 2.5,
    })
  })

  it('invalid optional CAS grades do not alter career totals', () => {
    const legacy = rec({ kills: 4, stats: { ...EMPTY_SORTIE_STATS, minAglM: 30 } })
    const stored = [
      ...['S', 'toString', 1, null, {}].map(casGrade => ({ ...legacy, casGrade })),
      { ...legacy, casGrade: 'F' },
    ]
    backend.setItem('fsim.v1.logbook', JSON.stringify(stored))

    const loaded = loadLogbook()

    // Only the real grade is left; every record stays.
    expect(loaded.filter(r => 'casGrade' in r).length).toBe(1)
    expect(loaded).toEqual([legacy, legacy, legacy, legacy, legacy, { ...legacy, casGrade: 'F' }])
    expect(summariseCareer(loaded)).toMatchObject({ sorties: 6, wins: 6, kills: 24 })
  })

  it('an incomplete sortie adds hours and kills but no win', () => {
    recordSortie(rec({ flightTimeSec: 1800, landingSinkMS: 3 }))
    // Whatever outcome came with it, nobody saw the mission through.
    for (const outcome of ['aborted', 'success'] as const) {
      recordSortie(rec({ outcome, incomplete: true, kills: 2, groundKills: 1, deaths: 1, flightTimeSec: 900, landingSinkMS: 1 }))
    }
    expect(summariseCareer(loadLogbook())).toMatchObject({
      sorties: 3, wins: 1, kills: 5, groundKills: 2, deaths: 2, flightHours: 1, bestLandingSinkMS: 3,
    })
  })

  it('a stored mark for incomplete that is not true is dropped, and old entries load unchanged', () => {
    const old = rec({ stats: { ...EMPTY_SORTIE_STATS, minAglM: 30 } })
    const stored = [old, ...[false, 'yes', 1, null].map(incomplete => ({ ...old, incomplete })),
      { ...old, incomplete: 1, casGrade: 'S' }, { ...old, incomplete: true }]
    backend.setItem('fsim.v1.logbook', JSON.stringify(stored))

    expect(loadLogbook()).toEqual([old, old, old, old, old, old, { ...old, incomplete: true }])
    expect(loadLogbook().filter(r => 'incomplete' in r)).toHaveLength(1)
    expect(summariseCareer(loadLogbook())).toMatchObject({ sorties: 7, wins: 6 })
  })

  it('skips entries that are not records and keeps the rest', () => {
    const kept = rec({ kills: 3, stats: { ...EMPTY_SORTIE_STATS, minAglM: 30 } })
    backend.setItem('fsim.v1.logbook', JSON.stringify([null, 1, 'x', [], kept]))

    expect(loadLogbook()).toEqual([kept])
    expect(summariseCareer(loadLogbook())).toMatchObject({ sorties: 1, kills: 3 })
  })

  it('degrades to an empty logbook with no backend', () => {
    setStorageBackend(null)
    // jsdom-less node: globalThis.localStorage is undefined → no throw, empty result
    expect(loadLogbook()).toEqual([])
  })
})
