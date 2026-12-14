import { beforeEach, describe, expect, it } from 'vitest'
import { createMemoryBackend, setStorageBackend, writeJSON } from './Storage'
import { formatTime, recordBest } from './PersonalBest'

describe('personal best', () => {
  beforeEach(() => setStorageBackend(createMemoryBackend()))

  it('keeps the fastest successful run per scenario and aircraft', () => {
    expect(recordBest('learn', 'F-16C', 300)).toEqual({ previousSec: null, improved: true })
    expect(recordBest('learn', 'F-16C', 320)).toEqual({ previousSec: 300, improved: false })
    expect(recordBest('learn', 'F-16C', 250)).toEqual({ previousSec: 300, improved: true })
    expect(recordBest('learn', 'Su-27', 400).previousSec).toBeNull()
  })

  it('ignores corrupt saved values', () => {
    writeJSON('bests', { 'learn|F-16C': 'fast', other: -1 })
    expect(recordBest('learn', 'F-16C', 300).previousSec).toBeNull()
  })

  it('formats minutes and tenths', () => {
    expect(formatTime(65.25)).toBe('1:05.3')
  })
})
