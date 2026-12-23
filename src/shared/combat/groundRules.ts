/**
 * Ground War rules shared by the lobby, the server and the game.
 * Imports nothing outside src/shared, because the server builds only that.
 */
import { DEFAULT_MATCH_CONFIG, DEFAULT_MATCH_SCENARIO_ID, type MatchConfig } from '../network/MultiplayerTypes'

export interface ScenarioRules {
  kind: 'STANDARD' | 'GROUND_WAR'
  teamsRequired: boolean
  /** Whether a side may hit its own ground units. */
  friendlyGroundHits: boolean
  /** Default limits, applied when the host picks the scenario. */
  scoreLimit: number
  timeLimitSec: number
}

const STANDARD: ScenarioRules = Object.freeze({
  kind: 'STANDARD', teamsRequired: false, friendlyGroundHits: true,
  scoreLimit: DEFAULT_MATCH_CONFIG.scoreLimit, timeLimitSec: DEFAULT_MATCH_CONFIG.timeLimitSec,
})

const SPECIAL: Readonly<Record<string, ScenarioRules>> = Object.freeze({
  ground_war: Object.freeze({
    kind: 'GROUND_WAR', teamsRequired: true, friendlyGroundHits: false,
    scoreLimit: 40, timeLimitSec: 20 * 60,
  }),
})

export function scenarioRules(id: string): ScenarioRules {
  return Object.prototype.hasOwnProperty.call(SPECIAL, id) ? SPECIAL[id]! : STANDARD
}

/** The lobby's settings after the host picks a scenario. */
export function matchConfigForScenario(previous: MatchConfig, id: string): MatchConfig {
  if (id === (previous.scenarioId ?? DEFAULT_MATCH_SCENARIO_ID)) return previous
  const { teamsRequired, scoreLimit, timeLimitSec } = scenarioRules(id)
  return { ...previous, scenarioId: id, mode: teamsRequired ? 'TDM' : previous.mode, scoreLimit, timeLimitSec }
}
