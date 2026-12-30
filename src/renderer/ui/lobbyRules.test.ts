import { expect, it } from 'vitest'
import { MULTIPLAYER_SCENARIOS, getScenarioById, HEAD_ON_BVR, IRON_HAND } from '../mission/scenarios'
import { lobbyRules } from './lobbyRules'

it('a mission flies BLUE, has no score limit and starts for everyone at once', () => {
  for (const hostTeam of ['RED', 'BLUE', null] as const) {
    expect(lobbyRules(IRON_HAND, hostTeam)).toEqual({
      side: 'BLUE', showScoreLimit: false, launchNeedsMatch: true,
      note: 'Co-op mission: everyone flies BLUE on one shared set of objectives. You can respawn as often as you like; ' +
        'only the time limit fails the mission.',
    })
  }
})

it('endless co-op follows the host\'s side and may be joined any time', () => {
  expect(lobbyRules(HEAD_ON_BVR, 'RED')).toMatchObject({ side: 'RED', showScoreLimit: true, launchNeedsMatch: false })
  expect(lobbyRules(HEAD_ON_BVR, null).side).toBeNull()
  expect(lobbyRules(HEAD_ON_BVR, 'RED').note).toContain('a new wave arrives')
})

it('the others keep their rules', () => {
  expect(lobbyRules(getScenarioById('dogfight')!, 'RED')).toEqual({
    side: null, showScoreLimit: true, launchNeedsMatch: false, note: '',
  })
  expect(lobbyRules(getScenarioById('formation')!, 'BLUE')).toMatchObject({ side: 'BLUE', launchNeedsMatch: true })
  expect(lobbyRules(getScenarioById('carrier_qual')!, 'BLUE').note).toContain('with no enemies')
})

it('the lobby offers all seven missions', () => {
  const ids = MULTIPLAYER_SCENARIOS.map(s => s.id)
  for (const id of ['strike_package', 'op_long_reach', 'iron_hand', 'valley_shield', 'sea_lane', 'base_defense', 'barrier_cap']) {
    expect(ids).toContain(id)
  }
})
