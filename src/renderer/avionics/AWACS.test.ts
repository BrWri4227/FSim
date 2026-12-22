import { expect, it, vi } from 'vitest'
import type { Aircraft } from '../entities/Aircraft'
import { AWACS } from './AWACS'

it('calls new bandits farthest first, so the nearest is the picture the radio keeps', () => {
  const bandit = (entityId: string, northM: number) => ({
    entityId, spec: { nation: 'RUS' },
    state: { positionNED: [northM, 0, -5000], velocityNED: [0, 0, 0] },
  }) as unknown as Aircraft
  const awacs = new AWACS()
  const onBRACallout = vi.fn()
  awacs.onBRACallout = onBRACallout
  awacs.update(2, [bandit('near', 3000), bandit('far', 60000), bandit('mid', 20000)], 'player', [0, 0, -5000])
  expect(onBRACallout.mock.calls.map(([c]) => c.rangeNm)).toEqual([32, 11, 2])

  awacs.update(2, [bandit('near', 3000), bandit('far', 60000), bandit('mid', 20000)], 'player', [0, 0, -5000])
  expect(onBRACallout).toHaveBeenCalledTimes(3)
})
