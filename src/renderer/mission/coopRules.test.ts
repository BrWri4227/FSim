import { expect, it } from 'vitest'
import { scenarioRules } from '../../shared/combat/groundRules'
import { SCENARIO_CATALOG } from './scenarios'

/** The server holds its own list, so a new co-op mission left off it would always end in a draw. */
it('scores every mission flown together against AI as co-op', () => {
  const coop = SCENARIO_CATALOG.filter(s => s.multiplayer === 'coop' && s.enemies.length > 0).map(s => s.id)
  expect(coop).toEqual(['head_on_bvr', 'cap_wingman'])
  for (const id of coop) expect(scenarioRules(id)).toMatchObject({ kind: 'COOP', teamsRequired: false, scoreLimit: 25 })
})
