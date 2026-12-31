import { expect, it } from 'vitest'
import { legBandits } from './legBandits'
import { SEA_LANE } from './scenarios'

const pair = SEA_LANE.phases![1]!.enemies!

it('sends the solo bandits as they are', () => {
  expect(legBandits(pair, 2)).toEqual(pair)
})

it('adds copies further out, each round 2 km more', () => {
  const before = structuredClone(pair)
  const five = legBandits(pair, 5)
  const ahead = five.map(b => b.offsetM.forward - pair[0]!.offsetM.forward)
  expect(ahead).toEqual([0, 0, 2000, 2000, 4000])
  expect(five[2]).toEqual({ ...pair[0], offsetM: { ...pair[0]!.offsetM, forward: pair[0]!.offsetM.forward + 2000 } })
  expect(pair).toEqual(before)
})

it('has nobody to send where the leg has no bandits', () => {
  expect(legBandits([], 3)).toEqual([])
})
