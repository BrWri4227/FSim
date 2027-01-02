import { expect, it } from 'vitest'
import { ContactSteps, type ContactSample } from './contactSteps'

const near: ContactSample = { dt: 1, rangeM: 400, rollDeg: 0, flares: 60 }
const hail = { id: 'h', type: 'hail' } as const
const rock = { id: 'r', type: 'wing_rock' } as const
const flares = { id: 'f', type: 'signal_flares' } as const

/** Seconds of `sample` until it is met, or null. */
function secondsToMeet(steps: ContactSteps, objective: Parameters<ContactSteps['update']>[0], sample: ContactSample, limit = 60) {
  for (let t = 1; t <= limit; t++) if (steps.update(objective, sample)) return t
  return null
}

it('has the unknown in sight at five kilometres', () => {
  const steps = new ContactSteps()
  const sight = { id: 'i', type: 'intercept' } as const
  expect(steps.update(sight, { ...near, rangeM: 5001 })).toBe(false)
  expect(steps.update(sight, { ...near, rangeM: 5000 })).toBe(true)
  expect(steps.update(sight, { ...near, rangeM: Infinity })).toBe(false)
})

it('calls after ten seconds alongside, and only alongside', () => {
  expect(secondsToMeet(new ContactSteps(), hail, near)).toBe(10)
  expect(secondsToMeet(new ContactSteps(), hail, { ...near, rangeM: 501 })).toBeNull()
})

it('forgives a short drift out of position', () => {
  const steps = new ContactSteps()
  secondsToMeet(steps, hail, near, 8)
  secondsToMeet(steps, hail, { ...near, rangeM: 600 }, 2)
  expect(secondsToMeet(steps, hail, near)).toBe(4)
})

it('needs both wings dipped, close together in time', () => {
  const fly = (rolls: number[], sample = near) => {
    const steps = new ContactSteps()
    return rolls.some(rollDeg => steps.update(rock, { ...sample, rollDeg }))
  }
  expect(fly([25, 0, -25, 0, 25])).toBe(true)
  expect(fly([-25, 25, -25])).toBe(true)
  expect(fly([25, 0, 25, 0, 25, 0, 25])).toBe(false)
  expect(fly([15, -15, 15, -15])).toBe(false)
  expect(fly([25, -25, 25], { ...near, rangeM: 900 })).toBe(false)
  expect(fly([25, -25, 25], { ...near, dt: 10 })).toBe(false)
})

it('wants flares dropped during this step, where they can be seen', () => {
  const steps = new ContactSteps()
  steps.update(rock, near)
  expect(steps.update(flares, { ...near, flares: 58 })).toBe(false)
  expect(steps.update(flares, { ...near, flares: 56, rangeM: 2000 })).toBe(false)
  expect(steps.update(flares, { ...near, flares: 56 })).toBe(false)
  expect(steps.update(flares, { ...near, flares: 54 })).toBe(true)
})

it('takes holding alongside from a pilot with no flares left', () => {
  const steps = new ContactSteps()
  expect(secondsToMeet(steps, flares, { ...near, flares: 0 })).toBe(10)
  expect(secondsToMeet(new ContactSteps(), flares, near)).toBeNull()
})

it('starts each step from nothing, and tells the pilot what is missing', () => {
  const steps = new ContactSteps()
  secondsToMeet(steps, hail, near)
  expect(steps.update({ id: 'h2', type: 'hail' }, near)).toBe(false)
  expect(steps.hint('hail')).toBe('HOLD 1/10 S')
  steps.update(rock, { ...near, rollDeg: 30 })
  expect(steps.hint('wing_rock')).toBe('ROCK WINGS 1/3')
  steps.update(flares, near)
  expect(steps.hint('signal_flares')).toBe('DROP FLARES')
  steps.update(flares, { ...near, rangeM: 900 })
  expect(steps.hint('signal_flares')).toBe('CLOSE TO 500 M')
})
