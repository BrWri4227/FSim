import { describe, expect, it } from 'vitest'
import { DEFAULT_MATCH_CONFIG, type MatchConfig } from '../network/MultiplayerTypes'
import { matchConfigForScenario, scenarioRules } from './groundRules'

const freeForAll: MatchConfig = { ...DEFAULT_MATCH_CONFIG, mode: 'FFA' }

describe('scenario rules', () => {
  it('Ground War is always a team match', () => {
    expect(scenarioRules('ground_war')).toMatchObject({
      kind: 'GROUND_WAR', teamsRequired: true, friendlyGroundHits: false,
    })
    expect(matchConfigForScenario(freeForAll, 'ground_war').mode).toBe('TDM')
  })

  it('each scenario brings its own default limits', () => {
    const ground = matchConfigForScenario(DEFAULT_MATCH_CONFIG, 'ground_war')
    expect(ground).toMatchObject({ scenarioId: 'ground_war', scoreLimit: 40, timeLimitSec: 20 * 60 })
    expect(matchConfigForScenario(ground, 'dogfight'))
      .toEqual({ ...DEFAULT_MATCH_CONFIG, scoreLimit: 25, timeLimitSec: 12 * 60 })
  })

  it('a changed limit survives until the scenario changes', () => {
    const changed = { ...matchConfigForScenario(DEFAULT_MATCH_CONFIG, 'ground_war'), scoreLimit: 60, timeLimitSec: 300 }
    expect(matchConfigForScenario(changed, 'ground_war')).toBe(changed)
    expect(matchConfigForScenario(changed, 'dogfight')).toMatchObject({ scoreLimit: 25, timeLimitSec: 720 })
    const older: MatchConfig = { mode: 'TDM', scoreLimit: 7, timeLimitSec: 60 }
    expect(matchConfigForScenario(older, 'dogfight')).toBe(older)
  })

  it('an unknown scenario id counts as STANDARD and keeps its mode', () => {
    for (const id of ['nowhere', 'toString', '__proto__']) {
      expect(scenarioRules(id)).toMatchObject({ kind: 'STANDARD', teamsRequired: false, friendlyGroundHits: true })
      expect(matchConfigForScenario(freeForAll, id)).toMatchObject({ mode: 'FFA', scoreLimit: 25, timeLimitSec: 720 })
    }
  })
})
