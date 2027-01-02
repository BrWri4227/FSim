import type { AIBehavior } from '../ai/AIAircraft'
import type { TimeOfDayPreset } from '../scene/TimeOfDay'
import type { WeatherPreset } from '../physics/WeatherPresets'
import type { SortieStatsResult } from '../mission/SortieStats'
import type { CasBrief } from '../mission/cas/Brief'
import type { CasMission } from '../mission/cas/CasCatalog'

export type MissionOutcome = 'success' | 'failure' | 'aborted' | 'ejected' | 'killed'

export type ObjectiveType =
  | 'destroy_enemies'
  | 'destroy_ground'
  | 'all_enemies_destroyed'
  | 'all_ground_destroyed'
  | 'takeoff'
  | 'land'
  | 'reach_waypoint'
  | 'destroy_target_set'
  // An unknown aircraft: get it in sight, then try to get an answer. See contactSteps.
  | 'intercept'
  | 'hail'
  | 'wing_rock'
  | 'signal_flares'

export interface MissionObjective {
  id: string
  description: string
  type: ObjectiveType
  /** Required count for destroy_* objectives; defaults to all spawned of that type. */
  targetCount?: number
  optional?: boolean
  /** For `destroy_target_set`: ids of the ground units that must each be destroyed. */
  targetIds?: readonly string[]
  /** For `reach_waypoint`: world position (metres north/east of the airbase). */
  waypoint?: MissionWaypoint
}

/** Ordered story cues for a fictional mission's existing objectives. */
export interface ObjectiveBriefing {
  title: string
  entries: readonly {
    objectiveId: MissionObjective['id']
    cue: string
  }[]
}

export interface MissionWaypoint {
  north: number
  east: number
  /** Capture radius; default 3 km. */
  radiusM?: number
  altitudeM?: number
  /** Short HUD label, e.g. "IP" or "CAP". */
  label: string
}

/**
 * One leg of a chained mission. Its spawns only appear once the previous
 * phase's primary objectives are done, so a long sortie unfolds as a sequence
 * (take off → push to the IP → strike → fight your way home) instead of the
 * whole map being live from the first second.
 */
export interface MissionPhase {
  id: string
  /** Shown on the HUD banner, e.g. "STRIKE". */
  name: string
  /** Radio call shown and spoken when the phase begins. */
  message: string
  objectives: MissionObjective[]
  enemies?: ScenarioEnemySpawn[]
  groundTargets?: ScenarioGroundSpawn[]
  /** The one unknown aircraft is about: on its loop, or running. It stays from leg to leg. */
  unknown?: 'LOITER' | 'RUN'
  /** Nobody is cleared to fire. */
  weaponsHold?: true
  /**
   * What the phase's spawn offsets are measured from.
   * - `player` (default): the player's position and heading when the phase begins.
   * - `world`: the airbase, facing north — fixed places on the map.
   */
  anchor?: 'player' | 'world'
  /** Breather after the previous phase completes. Default 4 s. */
  delaySec?: number
}

export interface ScenarioOffsetM {
  forward: number
  right: number
  up?: number
}

export type AISkill = 'ROOKIE' | 'REGULAR' | 'VETERAN' | 'ACE'
import type { GroundTeam } from './groundTarget'

import type { GroundSpawnRole } from '../../shared/network/MultiplayerTypes'

export type { GroundSpawnRole }

export interface ScenarioEnemySpawn {
  /** Track 1, phase 3 AI difficulty. */
  skill?: AISkill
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
  /**
   * Start on the runway with the player (who must also start `onRunway`) and
   * take off when the player starts rolling. `offsetM` is then in the runway
   * frame from the player's start point: forward is north, `up` is ignored.
   */
  onRunway?: boolean
}

export interface ScenarioGroundSpawn {
  /** Track 2, phases 8 and 11 scenario role. */
  role?: GroundSpawnRole
  targetId: string
  offsetM: Omit<ScenarioOffsetM, 'up'>
  headingDeg?: number
  /** Side the unit fights for. Default RED (engages the player). */
  team?: GroundTeam
  /** Named group (a column, a layered air-defence cluster), kept on the unit for briefs and BDA. */
  group?: string
}

export type WinCondition = 'primary_objectives_complete' | 'all_enemies_destroyed'
export type LoseCondition = 'player_killed' | 'player_ejected' | 'time_limit' | 'fratricide'

/**
 * How a scenario plays in a LAN session.
 * - `versus`: players against each other (team or free-for-all), no AI.
 * - `coop`: everyone on one side against the host's replicated AI.
 * - `none`: single-player only — hidden from the multiplayer lobby.
 */
export type ScenarioMultiplayerKind = 'versus' | 'coop' | 'none'

export interface ScenarioDescriptor {
  /** Optional story cues keyed to playable objectives in the scenario. */
  objectiveBriefing?: ObjectiveBriefing
  /** A JTAC 9-line read out over the radio once the flight starts. */
  brief?: CasBrief
  /** The catalog mission behind a CAS card: roster, launch choices and briefing text. */
  cas?: CasMission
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
    /** Start on the carrier's deck, lined up behind catapult 1. */
    onCarrier?: boolean
    /** Which way an airborne start points, for finals that are not due north. */
    headingDeg?: number
  }
  /** Engines off at the start, in a session too, whatever the pilot's checklist setting. */
  coldStart?: true
  /** Only these aircraft can fly the mission. Absent means any. */
  aircraftIds?: readonly string[]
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
  /** Requires other human pilots. Co-op missions with AI may still support solo. */
  multiplayerOnly?: boolean
  /**
   * Chained mission legs. When set, `objectives` is every phase's objectives
   * in order and the top-level spawns are phase 1's (see `chainedMission`).
   */
  phases?: MissionPhase[]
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
  landing?: import('../mission/Practice').Touchdown
  goArounds?: number
  distanceM?: number
  recording?: import('../mission/Replay').ReplayFrame[]
  landingClip?: import('../mission/Replay').ReplayFrame[]
  replay?: import('../mission/Replay').ReplayFrame[]
  /** Hits, near misses and kills, bookmarked on the replay timeline. */
  marks?: import('../mission/Replay').ReplayMark[]
  /** The missiles and gun rounds in the air during the sortie, and their hits. */
  shots?: import('../mission/ReplayShots').ReplayShots
  /** The airframe's condition at the end, for the post-flight inspection. */
  damage?: import('../mission/DamageReport').DamageReport
  /** A solo CAS sortie's attack passes. */
  cas?: import('../mission/cas/casDebrief').CasDebrief
  /**
   * The sortie ended because the *match* did, and the pilot has already seen the
   * end-of-match board. The sortie is still logged, but showing a personal
   * debrief on top of that board would put a second click in front of REMATCH —
   * the one path that has to stay quick.
   */
  fromMatchEnd?: boolean
  /** The host quit in mid-mission: no result, no grade, neither a win nor a loss. */
  incomplete?: boolean
  /** What became of the session, to be read above the result. */
  sessionNotice?: string
  /**
   * The session is still alive behind the debrief (frozen, not disposed) and
   * can be resumed with FlightSession.continueFlying(). Set for a solo sortie
   * that ended in success with the pilot still in the jet.
   */
  canContinue?: boolean
}
