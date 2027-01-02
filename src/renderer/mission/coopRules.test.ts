import { expect, it } from 'vitest'
import { banditsFor, COOP_MISSIONS, type CoopObjective } from '../../shared/combat/coopMissions'
import { scenarioRules } from '../../shared/combat/groundRules'
import type { MissionObjective } from '../types/mission'
import { getScenarioById, SCENARIO_CATALOG } from './scenarios'

const MISSIONS = ['strike_package', 'op_long_reach', 'iron_hand', 'valley_shield', 'sea_lane', 'base_defense', 'barrier_cap', 'unknown_contact']

/** The server holds its own list, so a new co-op mission left off it would always end in a draw. */
it('scores every mission of endless waves as co-op', () => {
  const coop = SCENARIO_CATALOG
    .filter(s => s.multiplayer === 'coop' && s.enemies.length > 0 && scenarioRules(s.id).kind !== 'MISSION').map(s => s.id)
  expect(coop).toEqual(['head_on_bvr', 'cap_wingman'])
  for (const id of coop) {
    expect(scenarioRules(id)).toMatchObject({ kind: 'COOP', teamsRequired: false, scoreLimit: 25, soleSide: null })
  }
})

it('gives the missions the mission rules', () => {
  expect(Object.keys(COOP_MISSIONS).sort()).toEqual([...MISSIONS].sort())
  for (const id of MISSIONS) {
    expect(scenarioRules(id)).toMatchObject({
      kind: 'MISSION', soleSide: 'BLUE', teamsRequired: false, friendlyGroundHits: true,
      timeLimitSec: id === 'strike_package' ? 900 : 2700,
    })
  }
})

function toCoopObjective({ id, type, targetCount }: MissionObjective): CoopObjective {
  switch (type) {
    case 'takeoff': case 'reach_waypoint': case 'land':
    case 'intercept': case 'hail': case 'wing_rock': case 'signal_flares': return { id, kind: type }
    case 'destroy_enemies': case 'all_enemies_destroyed': return { id, kind: 'air' }
    case 'destroy_ground': return { id, kind: 'ground', count: targetCount! }
    default: throw new Error(`no co-op objective for ${type}`)
  }
}

it.each(MISSIONS)('%s: the server table matches the scenario', id => {
  const s = getScenarioById(id)!
  const parts = s.phases ?? [{ ...s, id: null, delaySec: 0 }]
  expect(COOP_MISSIONS[id]).toEqual(parts.map(p => ({
    id: p.id, delaySec: p.delaySec ?? 4, bandits: p.enemies?.length ?? 0,
    // The unknown is alone, and only counts once it is to be shot down.
    ...('unknown' in p && p.unknown === 'RUN' && { bandits: 1, fixed: true }),
    objectives: p.objectives.map(toCoopObjective),
  })))
})

it('adds one bandit for each pilot after the second, only to air fights', () => {
  const leg = (bandits: number) => ({ id: null, delaySec: 0, objectives: [], bandits })
  expect([1, 2, 3, 5].map(n => banditsFor(leg(2), n))).toEqual([2, 2, 3, 5])
  expect(banditsFor(leg(0), 5)).toBe(0)
})
