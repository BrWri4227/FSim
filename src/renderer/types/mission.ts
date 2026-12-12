import type { AIBehavior } from '../ai/AIAircraft'
import type { TimeOfDayPreset } from '../scene/TimeOfDay'
import type { WeatherPreset } from '../physics/WeatherPresets'
import type { SortieStatsResult } from '../mission/SortieStats'

export type MissionOutcome = 'success' | 'failure' | 'aborted' | 'ejected' | 'killed'

export type ObjectiveType =
  | 'destroy_enemies'
  | 'destroy_ground'
  | 'all_enemies_destroyed'
  | 'all_ground_destroyed'
  | 'takeoff'
  | 'land'

export interface MissionObjective {
  id: string
  description: string
  type: ObjectiveType
  /** Required count for destroy_* objectives; defaults to all spawned of that type. */
  targetCount?: number
  optional?: boolean
}

export interface ScenarioOffsetM {
  forward: number
  right: number
  up?: number
}

export interface ScenarioEnemySpawn {
  aircraftId: string
  behavior: AIBehavior
  offsetM: ScenarioOffsetM
  /** Closing speed for head-on spawns; default 220 m/s toward player. */
  headOn?: boolean
  speedMS?: number
}

export interface ScenarioWingmanSpawn {
  /** Use player's aircraft type when set to `player_match`. */
  aircraftId: string
  offsetM: ScenarioOffsetM
}

export interface ScenarioGroundSpawn {
  targetId: string
  offsetM: Omit<ScenarioOffsetM, 'up'>
  headingDeg?: number
}

export type WinCondition = 'primary_objectives_complete' | 'all_enemies_destroyed'
export type LoseCondition = 'player_killed' | 'player_ejected' | 'time_limit'

/**
 * How a scenario plays in a LAN session.
 * - `versus`: players against each other (team or free-for-all), no AI.
 * - `coop`: everyone on one side against the host's replicated AI.
 * - `none`: single-player only — hidden from the multiplayer lobby.
 */
export type ScenarioMultiplayerKind = 'versus' | 'coop' | 'none'

export interface ScenarioDescriptor {
  id: string
  name: string
  description: string
  briefing: string
  playerSpawn: {
    positionNED?: [number, number, number]
    velocityNED?: [number, number, number]
    /** Start on the runway threshold: gear down, flaps takeoff, throttle idle, stationary. */
    onRunway?: boolean
    /** Start parked in hardened shelter 1, nose at the door: taxi out to the runway. */
    inShelter?: boolean
  }
  enemies: ScenarioEnemySpawn[]
  wingmen: ScenarioWingmanSpawn[]
  groundTargets: ScenarioGroundSpawn[]
  objectives: MissionObjective[]
  winConditions: WinCondition[]
  loseConditions: LoseCondition[]
  timeLimitSec?: number
  /** Default lighting preset; the player can override on the Loadout screen. */
  timeOfDay?: TimeOfDayPreset
  /** Default weather preset; the player can override on the Loadout screen. */
  weather?: WeatherPreset
  /** See [ScenarioMultiplayerKind]. */
  multiplayer: ScenarioMultiplayerKind
}

export interface FlightResult {
  kills: number
  groundKills: number
  deaths: number
  flightTimeSec: number
  aircraftName: string
  missionName: string
  outcome: MissionOutcome
  objectivesCompleted: number
  objectivesTotal: number
  objectiveLabels: string[]
  /** Per-sortie telemetry summary (combat + flight envelope). */
  stats?: SortieStatsResult
  /** Present when the sortie ended with the aircraft on the ground after a landing. */
  landing?: { sinkMS: number; gearIntact: boolean }
  /**
   * The sortie ended because the *match* did, and the pilot has already seen the
   * end-of-match board. The sortie is still logged, but showing a personal
   * debrief on top of that board would put a second click in front of REMATCH —
   * the one path that has to stay quick.
   */
  fromMatchEnd?: boolean
  /**
   * The session is still alive behind the debrief (frozen, not disposed) and
   * can be resumed with FlightSession.continueFlying(). Set for a solo sortie
   * that ended in success with the pilot still in the jet.
   */
  canContinue?: boolean
}
