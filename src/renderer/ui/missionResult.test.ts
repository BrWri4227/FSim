import { expect, it } from 'vitest'
import type { MissionProgress } from '../../shared/network/MultiplayerTypes'
import { BASE_DEFENSE, IRON_HAND, SEA_LANE, STRIKE_PACKAGE } from '../mission/scenarios'
import { killTally, landingLine, missionTitle } from './missionResult'

const progress = (over: Partial<MissionProgress> = {}): MissionProgress =>
  ({ leg: 0, done: [], bandits: 0, airKills: 0, groundKills: 0, landed: [], landByMs: null, ...over })

it('names the result', () => {
  expect(missionTitle('success')).toBe('MISSION COMPLETE')
  expect(missionTitle('failure')).toBe('MISSION FAILED')
})

it('counts the team\'s kills against what the leg needs', () => {
  const [screen] = SEA_LANE.phases![1]!.objectives
  expect(killTally(screen!, progress({ bandits: 3, airKills: 1 }))).toBe('1/3')
  const [column] = IRON_HAND.phases![2]!.objectives
  expect(killTally(column!, progress({ groundKills: 2 }))).toBe('2/3')
  // The fourth target is there to be hit as well.
  expect(killTally(column!, progress({ groundKills: 4 }))).toBe('3/3')
  expect(STRIKE_PACKAGE.objectives.map(o => killTally(o, progress({ bandits: 1, groundKills: 1 })))).toEqual(['1/2', '0/1'])
  expect(killTally(IRON_HAND.phases![0]!.objectives[0]!, progress())).toBeUndefined()
  expect(killTally(BASE_DEFENSE.phases![0]!.objectives[0]!, progress())).toBeUndefined()
})

it('counts down for those still in the air once somebody is down', () => {
  const landing = progress({ landed: ['peer_1'], landByMs: 500_000 })
  expect(landingLine(landing, 500_000 - 161_000, 'peer_1')).toBe('OTHERS HAVE 2:41 TO LAND')
  expect(landingLine(landing, 500_000 - 5_000, 'peer_2')).toBe('LAND WITHIN 0:05')
  expect(landingLine(landing, 500_000, 'peer_1')).toBeNull()
  expect(landingLine(progress(), 0, 'peer_1')).toBeNull()
})
