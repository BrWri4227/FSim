import { describe, expect, it } from 'vitest'
import { isValidCombatBatch } from '../../shared/network/validation'
import { BATCH_INTERVAL_SEC, CombatBatcher } from './CombatBatcher'
import type { HitEvent } from './MultiplayerTypes'

const hit: HitEvent = { sourceId: 'peer_1', targetId: 'peer_2', weapon: 'GUN', zone: 'ENGINE', severity: 0.05 }

describe('CombatBatcher', () => {
  it('grouping never adds or rounds a severity', () => {
    const batcher = new CombatBatcher()
    batcher.add(hit)
    batcher.add({ ...hit, severity: 0.0500001 })
    batcher.add(hit)
    batcher.add({ ...hit, targetId: 'peer_3' })
    batcher.add({ ...hit, sourceId: 'ai_1' })
    expect(batcher.flushNow()?.air).toEqual([
      { sourceId: 'peer_1', targetId: 'peer_2', weapon: 'GUN', parts: [['ENGINE', 0.05, 2], ['ENGINE', 0.0500001, 1]] },
      { sourceId: 'peer_1', targetId: 'peer_3', weapon: 'GUN', parts: [['ENGINE', 0.05, 1]] },
      { sourceId: 'ai_1', targetId: 'peer_2', weapon: 'GUN', parts: [['ENGINE', 0.05, 1]] },
    ])
  })

  it('a batch leaves at 100 ms and includes that tick\'s hits', () => {
    const batcher = new CombatBatcher()
    const dt = 1 / 60
    expect(batcher.flush(1)).toBeNull()
    batcher.add(hit)
    for (let frame = 0; frame < 5; frame++) expect(batcher.flush(dt)).toBeNull()
    batcher.add(hit)
    expect(batcher.flush(dt)?.air?.[0]?.parts).toEqual([['ENGINE', 0.05, 2]])
    expect(batcher.flush(dt)).toBeNull()

    batcher.add(hit)
    expect(batcher.flush(0.25)?.air?.[0]?.parts).toEqual([['ENGINE', 0.05, 1]])
    batcher.add(hit)
    expect(batcher.flush(dt)).toBeNull()
  })

  it('keeps every zone of a detonation in one entry, moving it whole when it does not fit', () => {
    const blast: HitEvent = { ...hit, weapon: 'MISSILE', zone: 'WING_LEFT', severity: 1 }
    const extra = [['FUSELAGE', 1], ['FUSELAGE', 0.15], ['ENGINE', 0.15], ['WING_RIGHT', 0.15]] as const
    const batcher = new CombatBatcher()
    batcher.add(blast, extra)
    batcher.add({ ...blast, severity: 0.9 }, extra.map(([zone, severity]) => [zone, severity * 0.9] as const))
    for (let count = 0; count < 2; count++) {
      const batch = batcher.flushNow()
      expect(isValidCombatBatch(batch)).toBe(true)
      expect(batch?.air?.[0]?.parts.map(([zone]) => zone)).toEqual(['WING_LEFT', ...extra.map(([zone]) => zone)])
    }
    expect(batcher.flushNow()).toBeNull()
  })

  it('defers hits beyond the repeat limit to the next batch', () => {
    const batcher = new CombatBatcher()
    for (let count = 0; count < 31; count++) batcher.add(hit)
    const first = batcher.flush(BATCH_INTERVAL_SEC)
    expect(isValidCombatBatch(first)).toBe(true)
    expect(first?.air?.[0]?.parts).toEqual([['ENGINE', 0.05, 30]])
    expect(batcher.flush(0.05)).toBeNull()
    expect(batcher.flush(0.05)?.air?.[0]?.parts).toEqual([['ENGINE', 0.05, 1]])
  })

  it('defers hits beyond the part and entry limits without changing them', () => {
    const withManyParts = new CombatBatcher()
    for (let index = 0; index < 9; index++) withManyParts.add({ ...hit, severity: index / 10 })
    const parts = withManyParts.flushNow()
    expect(isValidCombatBatch(parts)).toBe(true)
    expect(parts?.air?.[0]?.parts).toHaveLength(8)
    expect(withManyParts.flushNow()?.air?.[0]?.parts).toEqual([['ENGINE', 0.8, 1]])

    const withManyTargets = new CombatBatcher()
    for (let index = 0; index < 33; index++) withManyTargets.add({ ...hit, targetId: `target_${index}` })
    const entries = withManyTargets.flushNow()
    expect(isValidCombatBatch(entries)).toBe(true)
    expect(entries?.air).toHaveLength(32)
    expect(withManyTargets.flushNow()?.air?.[0]).toEqual({
      sourceId: 'peer_1', targetId: 'target_32', weapon: 'GUN', parts: [['ENGINE', 0.05, 1]],
    })
  })
})
