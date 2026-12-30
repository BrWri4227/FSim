import { describe, expect, it } from 'vitest'
import { isValidWeaponFx } from '../../shared/network/validation'
import type { Vec3 } from '../types/common'
import { BATCH_INTERVAL_SEC } from './CombatBatcher'
import { WeaponFxBatcher } from './WeaponFxBatcher'

const DT = 1 / 60
const AT: Vec3 = [100, 0, -900]

type Kind = 'BOMB' | 'ROCKET' | 'MISSILE' | 'GUN'
const release = (id: number, weaponId = 'hydra70_he', weaponClass: Kind = 'ROCKET') => ({
  kind: 'RELEASE' as const, t: 0, shooterId: 'player', weaponId, weaponClass, releaseId: `player:${weaponClass}:${id}`,
  // The jet's own state, not the store's.
  shooterState: { positionNED: [0, 0, 0] as Vec3, velocityNED: [0, 0, 0] as Vec3 },
})
const impact = (id: number, weaponId = 'hydra70_he', weaponClass: Kind = 'ROCKET') => ({
  kind: 'IMPACT' as const, t: 0, shooterId: 'player', weaponId, weaponClass, releaseId: `player:${weaponClass}:${id}`, impactNED: AT,
})
const store = (id: number, weaponClass: Kind = 'ROCKET') => ({
  releaseId: `player:${weaponClass}:${id}`, positionNED: [id, 0, -1000] as Vec3, velocityNED: [240, id, 0] as Vec3,
})

describe('WeaponFxBatcher', () => {
  it('a large salvo leaves in several messages, oldest first', () => {
    const batcher = new WeaponFxBatcher()
    const pod = Array.from({ length: 40 }, (_, i) => store(i))
    for (let i = 0; i < 40; i++) batcher.add(release(i), pod)
    const sent: Array<{ tick: number; ids: string[] }> = []
    for (let tick = 1; tick <= 30; tick++) {
      const fx = batcher.flush(DT)
      if (!fx) continue
      expect(isValidWeaponFx(fx)).toBe(true)
      expect(fx.impact).toBeUndefined()
      sent.push({ tick, ids: fx.release!.map(r => r.id) })
    }
    expect(sent.map(s => [s.tick, s.ids.length])).toEqual([[6, 16], [12, 16], [18, 8]])
    expect(sent.flatMap(s => s.ids)).toEqual(pod.map(s => s.releaseId))
  })

  it('a release carries the store as it left, and how long ago that was', () => {
    const batcher = new WeaponFxBatcher()
    const bomb = store(1, 'BOMB')
    batcher.add(release(1, 'mk82', 'BOMB'), [store(0, 'BOMB'), bomb])
    // It falls on before the message goes.
    bomb.positionNED[0] = 999
    for (let tick = 1; tick < 6; tick++) expect(batcher.flush(DT)).toBeNull()
    batcher.add(impact(0, 'mk82', 'BOMB'), [])
    const fx = batcher.flush(DT)!
    expect(fx.release).toEqual([{
      id: 'player:BOMB:1', weaponId: 'mk82', positionNED: [1, 0, -1000], velocityNED: [240, 1, 0], ageSec: expect.closeTo(5 * DT, 9),
    }])
    expect(fx.impact).toEqual([{ id: 'player:BOMB:0', weaponId: 'mk82', positionNED: AT, ageSec: 0 }])
  })

  it('has nothing to send without a bomb or a rocket', () => {
    const batcher = new WeaponFxBatcher()
    expect(batcher.flush(BATCH_INTERVAL_SEC)).toBeNull()
    for (const kind of ['MISSILE', 'GUN'] as const) {
      batcher.add(release(1, 'agm65', kind), [store(1, kind)])
      batcher.add(impact(1, 'agm65', kind), [])
    }
    // A cluster bomb's copy opens by itself.
    batcher.add(impact(1, 'cbu87', 'BOMB'), [])
    expect(batcher.flush(BATCH_INTERVAL_SEC)).toBeNull()
    batcher.add(impact(2), [])
    expect(batcher.flush(BATCH_INTERVAL_SEC)).not.toHaveProperty('release')
    expect(batcher.flush(BATCH_INTERVAL_SEC)).toBeNull()
  })
})
