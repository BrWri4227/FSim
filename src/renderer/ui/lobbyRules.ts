import { scenarioRules } from '../../shared/combat/groundRules'
import type { Team } from '../../shared/network/MultiplayerTypes'
import type { ScenarioDescriptor } from '../types/mission'

/** What the chosen scenario changes in the lobby. */
export interface LobbyRules {
  /** The side everyone flies for, or null where each pilot picks one. */
  side: Team | null
  showScoreLimit: boolean
  /** Nobody takes off before the match is live. */
  launchNeedsMatch: boolean
  /** Shown under the scenario cards; empty when there is nothing to add. */
  note: string
}

export function lobbyRules(scenario: ScenarioDescriptor, hostTeam: Team | null): LobbyRules {
  const { kind, soleSide } = scenarioRules(scenario.id)
  const cas = kind === 'CAS'
  const mission = kind === 'MISSION' || cas
  const coop = scenario.multiplayer === 'coop'
  return {
    // The host's AI fights the other side, so a co-op session is on his.
    side: soleSide ?? (coop ? hostTeam : null),
    showScoreLimit: !mission,
    launchNeedsMatch: mission || scenario.id === 'formation',
    note: cas
      ? 'Close air support: everyone flies BLUE with one JTAC, one 9-line and one set of targets. You can respawn as ' +
        'often as you like. The mission fails if a friendly vehicle is destroyed or time runs out.'
      : mission
      ? 'Co-op mission: everyone flies BLUE on one shared set of objectives. You can respawn as often as you like; ' +
        'only the time limit fails the mission.'
      : !coop ? ''
      : scenario.enemies.length === 0
      ? 'Co-op: everyone flies on the host\'s side, with no enemies.'
      : 'Co-op: everyone flies on the host\'s side, and a new wave arrives when the last is down. ' +
        'Each bandit shot down scores for you, each jet you lose scores for them.',
  }
}
