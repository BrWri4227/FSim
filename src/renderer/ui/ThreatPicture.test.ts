import { expect, it } from 'vitest'
import { threatPicture } from './ThreatPicture'
import type { InboundMissile } from '../entities/EntityManager'

it('marks the sooner arrival and counts unique active tracks', () => {
  const near: InboundMissile = { id: 'a', positionNED: [10, 0, 0], velocityNED: [-1, 0, 0] }
  const fast: InboundMissile = { id: 'b', positionNED: [20, 0, 0], velocityNED: [-10, 0, 0] }
  expect(threatPicture([near, fast, fast], [0, 0, 0], [0, 0, 0])).toEqual({ first: fast, count: 2 })
  expect(threatPicture([], [0, 0, 0], [0, 0, 0])).toEqual({ first: undefined, count: 0 })
})
