import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryBackend, readJSON, setStorageBackend, writeJSON, type KVBackend } from './Storage'
import { recordCasBest } from './CasBest'
import { recordBest } from './PersonalBest'
import type { CasGrade } from '../mission/cas/CasScore'

describe('CAS personal best', () => {
  let backend: KVBackend

  beforeEach(() => {
    backend = createMemoryBackend()
    setStorageBackend(backend)
  })

  it('a better grade beats a faster time', () => {
    expect(recordCasBest('cas', 'A-10C', 'B', 400)).toEqual({ previous: null, improved: true })
    expect(recordCasBest('cas', 'A-10C', 'B', 380)).toEqual({
      previous: { grade: 'B', seconds: 400 }, improved: true,
    })
    // Slower, but the grade is better.
    expect(recordCasBest('cas', 'A-10C', 'A', 500)).toEqual({
      previous: { grade: 'B', seconds: 380 }, improved: true,
    })
    expect(recordCasBest('cas', 'A-10C', 'B', 100)).toEqual({
      previous: { grade: 'A', seconds: 500 }, improved: false,
    })
    expect(readJSON('casBests', {})).toEqual({ 'cas|A-10C': { grade: 'A', seconds: 500 } })
    expect(recordCasBest('cas', 'F-16C', 'C', 800).previous).toBeNull()
    expect(recordCasBest('other', 'A-10C', 'D', 900).previous).toBeNull()
  })

  it('ranks every grade above the ones below it', () => {
    const rising: CasGrade[] = ['F', 'D', 'C', 'B', 'A']
    rising.forEach((grade, i) => {
      expect(recordCasBest('cas', 'A-10C', grade, 100 + i).improved).toBe(true)
    })
    for (const grade of rising.slice(0, -1)) expect(recordCasBest('cas', 'A-10C', grade, 1).improved).toBe(false)
  })

  it('the faster time breaks a tie and an equal run is not a new best', () => {
    recordCasBest('cas', 'A-10C', 'A', 500)
    const setItem = vi.spyOn(backend, 'setItem')
    expect(recordCasBest('cas', 'A-10C', 'A', 500)).toEqual({
      previous: { grade: 'A', seconds: 500 }, improved: false,
    })
    expect(recordCasBest('cas', 'A-10C', 'A', 501).improved).toBe(false)
    expect(setItem).not.toHaveBeenCalled()
    expect(recordCasBest('cas', 'A-10C', 'A', 499).improved).toBe(true)
  })

  it('saved times are byte for byte the same after a CAS best is recorded', () => {
    // Spacing that a rewrite would not reproduce, and an old time on a CAS mission.
    const oldBests = '{ "learn|F-16C": 251.5, "cas|A-10C": 600 }'
    backend.setItem('fsim.v1.bests', oldBests)
    expect(recordCasBest('cas', 'A-10C', 'A', 510)).toEqual({ previous: null, improved: true })
    expect(backend.getItem('fsim.v1.bests')).toBe(oldBests)
    expect(recordBest('learn', 'F-16C', 300)).toEqual({ previousSec: 251.5, improved: false })
    expect(recordBest('cas', 'A-10C', 650)).toEqual({ previousSec: 600, improved: false })
    expect(backend.getItem('fsim.v1.bests')).toBe(oldBests)
  })

  it('ignores corrupt grades and times', () => {
    backend.setItem('fsim.v1.casBests', JSON.stringify({
      'cas|A-10C': { grade: 'S', seconds: 200 },
      'inherited|A-10C': { grade: 'toString', seconds: 200 },
      'other|A-10C': { grade: 'B', seconds: -1 },
      'third|A-10C': { grade: 'C', seconds: '100' },
      'fourth|A-10C': null,
      'fifth|A-10C': 12,
      'valid|A-10C': { grade: 'D', seconds: 300 },
    }))
    for (const key of ['cas', 'inherited', 'other', 'third', 'fourth', 'fifth']) {
      expect(recordCasBest(key, 'A-10C', 'F', 0).previous).toBeNull()
    }
    expect(recordCasBest('cas', 'A-10C', 'B', 400)).toEqual({ previous: null, improved: true })
    expect(readJSON('casBests', {})).toEqual({
      'cas|A-10C': { grade: 'B', seconds: 400 },
      'valid|A-10C': { grade: 'D', seconds: 300 },
    })
  })

  it.each(['null', '[{"grade":"A","seconds":1}]', '"bad"', '4', '{not json'])(
    'starts over from a stored collection that is not one (%s)', raw => {
      backend.setItem('fsim.v1.casBests', raw)
      expect(recordCasBest('cas', 'A-10C', 'F', 400)).toEqual({ previous: null, improved: true })
      expect(readJSON('casBests', {})).toEqual({ 'cas|A-10C': { grade: 'F', seconds: 400 } })
    })

  it('writes nothing for an invalid attempt', () => {
    recordCasBest('cas', 'A-10C', 'B', 400)
    const setItem = vi.spyOn(backend, 'setItem')
    for (const seconds of [0, -1, NaN, Infinity]) {
      expect(recordCasBest('cas', 'A-10C', 'A', seconds)).toEqual({
        previous: { grade: 'B', seconds: 400 }, improved: false,
      })
      expect(recordCasBest('other', 'A-10C', 'A', seconds)).toEqual({ previous: null, improved: false })
    }
    expect(recordCasBest('cas', 'A-10C', 'S' as CasGrade, 1).improved).toBe(false)
    expect(setItem).not.toHaveBeenCalled()
  })

  it('treats names that Object knows as plain names', () => {
    backend.setItem('fsim.v1.casBests', '{"__proto__":{"grade":"A","seconds":1}}')
    expect(recordCasBest('__proto__', 'constructor', 'C', 400)).toEqual({ previous: null, improved: true })
    expect(recordCasBest('__proto__', 'constructor', 'C', 400).previous).toEqual({ grade: 'C', seconds: 400 })
    expect(recordCasBest('constructor', '__proto__', 'D', 500).previous).toBeNull()
    expect(({} as Record<string, unknown>).grade).toBeUndefined()
  })
})
