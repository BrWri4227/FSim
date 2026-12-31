import { describe, expect, it } from 'vitest'
import { COOP_MISSIONS, LANDING_WINDOW_MS } from '../shared/combat/coopMissions'
import { CoopMission } from './CoopMission'

const mission = (id: string, pilots = 2) => new CoopMission(COOP_MISSIONS[id]!, pilots)

/** Fly every leg but the last, one minute at a time. Returns the time it is now. */
function toLastLeg(m: CoopMission, id: string): number {
  const legs = COOP_MISSIONS[id]!
  let now = 0
  for (const leg of legs.slice(0, -1)) {
    for (const o of leg.objectives) {
      if (o.kind === 'air') for (let i = m.progress.bandits; i > 0; i--) m.banditDown(now)
      else if (o.kind === 'ground') for (let i = o.count!; i > 0; i--) m.groundLost(leg.id, now)
      else m.objectiveMet('a', m.progress.leg, o.id, now)
    }
    now += 60_000
    m.tick(now, ['a', 'b'], 2)
  }
  expect(m.progress.leg).toBe(legs.length - 1)
  return now
}

describe('legs', () => {
  it('walks Iron Hand from push to strike', () => {
    const m = mission('iron_hand')
    expect(m.objectiveMet('a', 0, 'ih_push', 1000)).toBe(true)
    expect(m.tick(1000 + 1999, ['a'], 2)).toBe(false)
    expect(m.progress.leg).toBe(0)
    expect(m.tick(1000 + 2000, ['a'], 2)).toBe(true)
    expect(m.progress).toMatchObject({ leg: 1, done: ['ih_push'], groundKills: 0 })

    m.groundLost('sead', 5000)
    expect(m.progress.done).toEqual(['ih_push'])
    m.groundLost('sead', 5000)
    expect(m.progress).toMatchObject({ done: ['ih_push', 'ih_sams'], groundKills: 2 })
    m.tick(10_000, ['a'], 2)
    expect(m.progress).toMatchObject({ leg: 2, groundKills: 0 })
  })

  it('an air fight needs every bandit, the extra ones too', () => {
    const m = mission('sea_lane', 4)
    m.objectiveMet('a', 0, 'sl_coast', 0)
    m.tick(3000, ['a'], 4)
    expect(m.progress.bandits).toBe(4)
    for (let i = 0; i < 3; i++) m.banditDown(4000)
    expect(m.progress.done).not.toContain('sl_screen')
    m.banditDown(4000)
    expect(m.progress.done).toContain('sl_screen')
    expect(m.banditDown(4000)).toBe(false)
  })

  it('fixes the bandits when the fight begins', () => {
    const m = mission('sea_lane', 2)
    m.objectiveMet('a', 0, 'sl_coast', 0)
    m.tick(3000, ['a'], 3)
    m.tick(3200, ['a'], 5)
    expect(m.progress.bandits).toBe(3)
  })

  it('ignores reports for another leg or an unknown objective', () => {
    const m = mission('strike_package')
    const before = m.progress
    expect(m.objectiveMet('a', 1, 'kill_cap', 0)).toBe(false)
    expect(m.objectiveMet('a', 0, 'nothing', 0)).toBe(false)
    expect(m.objectiveMet('a', 0, 'kill_cap', 0)).toBe(false)
    expect(m.progress).toEqual(before)
  })

  it('ignores kills outside their leg', () => {
    const m = mission('iron_hand')
    m.objectiveMet('a', 0, 'ih_push', 0)
    m.tick(2000, ['a'], 2)
    expect(m.banditDown(2000)).toBe(false)
    expect(m.groundLost('strike', 2000)).toBe(false)
  })

  it('hands out copies of its progress', () => {
    const m = mission('iron_hand')
    m.progress.done.push('ih_push')
    expect(m.progress.done).toEqual([])
  })
})

describe('ending', () => {
  it('ends a mission without a landing at its last objective', () => {
    const m = mission('strike_package')
    m.groundLost(null, 0)
    m.groundLost(null, 0)
    expect(m.complete).toBe(false)
    m.banditDown(0)
    expect(m.complete).toBe(true)
  })

  it('gives the others three minutes to land', () => {
    const m = mission('base_defense')
    const t = toLastLeg(m, 'base_defense')
    m.objectiveMet('a', 4, 'bd_rtb', t)
    expect(m.objectiveMet('a', 4, 'bd_land', t)).toBe(true)
    expect(m.progress).toMatchObject({ landed: ['a'], landByMs: t + LANDING_WINDOW_MS })
    m.tick(t + 179_999, ['a', 'b'], 2)
    expect(m.complete).toBe(false)
    m.tick(t + 180_000, ['a', 'b'], 2)
    expect(m.complete).toBe(true)
  })

  it('ends early once everyone flying is down', () => {
    const m = mission('base_defense')
    const t = toLastLeg(m, 'base_defense')
    m.objectiveMet('a', 4, 'bd_rtb', t)
    m.objectiveMet('a', 4, 'bd_land', t)
    expect(m.objectiveMet('b', 4, 'bd_land', t + 10_000)).toBe(true)
    expect(m.objectiveMet('b', 4, 'bd_land', t + 10_000)).toBe(false)
    m.tick(t + 10_000, ['a', 'b'], 2)
    expect(m.complete).toBe(true)
  })

  it('a pilot who has left does not hold up the ending', () => {
    const m = mission('base_defense')
    const t = toLastLeg(m, 'base_defense')
    m.objectiveMet('a', 4, 'bd_rtb', t)
    m.objectiveMet('a', 4, 'bd_land', t)
    m.tick(t + 10_000, ['a'], 1)
    expect(m.complete).toBe(true)
  })

  it('a landing without the rest of the leg does not finish it', () => {
    const m = mission('base_defense')
    const t = toLastLeg(m, 'base_defense')
    m.objectiveMet('a', 4, 'bd_land', t)
    expect(m.progress).toMatchObject({ landed: ['a'], landByMs: null })
    m.tick(t + 180_000, ['a', 'b'], 2)
    expect(m.complete).toBe(false)
    expect(m.timeUp()).toBe('failure')
  })

  it('the wait for the others starts at the last objective, when that comes after the first landing', () => {
    const m = mission('base_defense')
    const t = toLastLeg(m, 'base_defense')
    m.objectiveMet('a', 4, 'bd_land', t)
    m.objectiveMet('b', 4, 'bd_rtb', t + 181_000)
    m.tick(t + 181_000, ['a', 'b'], 2)
    expect(m.complete).toBe(false)
    expect(m.timeUp()).toBe('success')
    expect(m.progress.landByMs).toBe(t + 181_000 + LANDING_WINDOW_MS)
    m.tick(t + 181_000 + LANDING_WINDOW_MS, ['a', 'b'], 2)
    expect(m.complete).toBe(true)
  })

  it('ends at the last objective when everyone flying is already down', () => {
    const m = mission('base_defense')
    const t = toLastLeg(m, 'base_defense')
    m.objectiveMet('a', 4, 'bd_land', t)
    m.objectiveMet('b', 4, 'bd_land', t + 1000)
    m.objectiveMet('b', 4, 'bd_rtb', t + 2000)
    m.tick(t + 2000, ['a', 'b'], 2)
    expect(m.complete).toBe(true)
  })

  it('counts running out of time while landing as success', () => {
    const m = mission('base_defense')
    const t = toLastLeg(m, 'base_defense')
    m.objectiveMet('a', 4, 'bd_rtb', t)
    expect(m.timeUp()).toBe('failure')
    m.objectiveMet('a', 4, 'bd_land', t)
    expect(m.timeUp()).toBe('success')
  })
})
