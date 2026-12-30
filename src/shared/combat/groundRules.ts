/**
 * Ground unit and Ground War rules shared by the lobby, the server and the game.
 * Imports nothing outside src/shared, because the server builds only that.
 */
import { DEFAULT_MATCH_CONFIG, DEFAULT_MATCH_SCENARIO_ID, type MatchConfig, type Team } from '../network/MultiplayerTypes'
import type { GroundTargetId } from '../registry/ids'
import { COOP_MISSIONS } from './coopMissions'

/** How well a ground unit resists each kind of weapon; see renderer/types/groundTarget. */
export type ArmourClass = 'SOFT' | 'LIGHT' | 'HEAVY' | 'STRUCTURE' | 'SHIP'

/** The kind of damage a weapon does to a ground unit. */
export type GroundDamageKind =
  /** 20-23 mm high-explosive incendiary (fighter cannon, AAA). */
  | 'GUN_HEI'
  /** 30 mm armour-piercing incendiary mix (GAU-8, GSh-30). */
  | 'GUN_API'
  /** Air-to-air missile blast-fragmentation warhead. */
  | 'AAM_FRAG'
  /** Air-to-ground missile shaped charge or heavy blast (Maverick). */
  | 'AGM'
  /** General-purpose and laser-guided bomb blast. */
  | 'BOMB'
  /** Cluster bomblet (shaped charge, many small hits). */
  | 'CLUSTER'
  /** Unguided rocket HE warhead. */
  | 'ROCKET'

const T: Readonly<Record<GroundDamageKind, Readonly<Record<ArmourClass, number>>>> = Object.freeze({
  GUN_HEI:   { SOFT: 1.0,  LIGHT: 0.35, HEAVY: 0.02, STRUCTURE: 0.05, SHIP: 0.05 },
  GUN_API:   { SOFT: 1.0,  LIGHT: 1.0,  HEAVY: 0.3,  STRUCTURE: 0.1,  SHIP: 0.15 },
  AAM_FRAG:  { SOFT: 1.0,  LIGHT: 0.5,  HEAVY: 0.15, STRUCTURE: 0.2,  SHIP: 0.3 },
  AGM:       { SOFT: 1.5,  LIGHT: 1.6,  HEAVY: 2.0,  STRUCTURE: 1.2,  SHIP: 1.0 },
  BOMB:      { SOFT: 1.5,  LIGHT: 1.2,  HEAVY: 1.0,  STRUCTURE: 1.0,  SHIP: 1.0 },
  CLUSTER:   { SOFT: 1.5,  LIGHT: 1.3,  HEAVY: 1.0,  STRUCTURE: 0.3,  SHIP: 0.3 },
  ROCKET:    { SOFT: 1.5,  LIGHT: 1.0,  HEAVY: 0.3,  STRUCTURE: 0.4,  SHIP: 0.4 },
})

export function isGroundDamageKind(v: unknown): v is GroundDamageKind {
  return typeof v === 'string' && Object.hasOwn(T, v)
}

/** Multiplier applied to a weapon's raw damage against a unit of this armour class. */
export function groundDamageMultiplier(kind: GroundDamageKind, armour: ArmourClass): number {
  return T[kind][armour]
}

/** Damage after armour. A missing kind (legacy callers, tests) passes the raw amount through. */
export function armouredDamage(raw: number, kind: GroundDamageKind | undefined, armour: ArmourClass): number {
  if (kind === undefined) return raw
  return raw * groundDamageMultiplier(kind, armour)
}

/**
 * The most one gun round, rocket, bomb or missile can do to one unit, before
 * armour; for cluster bombs, a whole dispenser. A test recomputes each from the
 * weapon catalogs.
 */
export const MAX_RAW_DAMAGE: Readonly<Record<GroundDamageKind, number>> = Object.freeze({
  GUN_HEI: 3.9, GUN_API: 3.9, AAM_FRAG: 40, AGM: 72, BOMB: 187, CLUSTER: 8080, ROCKET: 55,
})

/** How far over the ground an attacker may be from the unit, before the server's slack. */
export const MAX_GROUND_RANGE_M: Readonly<Record<GroundDamageKind, number>> = Object.freeze({
  GUN_HEI: 4000, GUN_API: 4000, AAM_FRAG: 70_000, AGM: 40_000, BOMB: 40_000, CLUSTER: 40_000, ROCKET: 10_000,
})

/** Team points in Ground War for each kind of loss. */
export const GROUND_WAR_POINTS = Object.freeze({ truck: 1, armour: 2, airDefence: 3, aircraft: 3 })

export interface GroundUnitRule {
  hpMax: number
  armour: ArmourClass
  /** Which of the points destroying it earns; ships and structures count as armour. */
  worth: Exclude<keyof typeof GROUND_WAR_POINTS, 'aircraft'>
  /** Missiles a SAM carries. Absent for other units and for unlimited launchers. */
  samRounds?: number
  /** How far an air defence detects or engages, whichever is further. Absent for units that cannot fire at aircraft. */
  reachM?: number
}

/** The server's copy of the ground unit catalog; a test keeps the two equal. */
export const GROUND_UNIT_RULES: Readonly<Record<GroundTargetId, Readonly<GroundUnitRule>>> = Object.freeze({
  sa10: { hpMax: 100, armour: 'LIGHT', worth: 'airDefence', reachM: 60_000 },
  t90: { hpMax: 100, armour: 'HEAVY', worth: 'armour' },
  frigate: { hpMax: 250, armour: 'SHIP', worth: 'armour' },
  shelter: { hpMax: 200, armour: 'STRUCTURE', worth: 'armour' },
  sa8: { hpMax: 70, armour: 'LIGHT', worth: 'airDefence', samRounds: 6, reachM: 30_000 },
  sa15: { hpMax: 80, armour: 'LIGHT', worth: 'airDefence', samRounds: 8, reachM: 25_000 },
  sa13: { hpMax: 60, armour: 'LIGHT', worth: 'airDefence', samRounds: 4, reachM: 10_000 },
  manpads: { hpMax: 10, armour: 'SOFT', worth: 'airDefence', samRounds: 2, reachM: 7000 },
  zsu234: { hpMax: 50, armour: 'LIGHT', worth: 'airDefence', reachM: 20_000 },
  zu232: { hpMax: 20, armour: 'SOFT', worth: 'airDefence', reachM: 6000 },
  bmp2: { hpMax: 60, armour: 'LIGHT', worth: 'armour' },
  ural: { hpMax: 25, armour: 'SOFT', worth: 'truck' },
})

/** Seconds from the JTAC's "mark on the way" to the mark on its target, and how long it then stays. */
export const CAS_MARK_TRANSIT_SEC = 4
export const CAS_MARK_BURN_SEC = 60

/** The directions a JTAC gives, clockwise from north. */
export const COMPASS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west']
/** The furthest a JTAC moves the next weapon. */
export const CORRECTION_MAX_M = 9900

/** A CAS tasking as the server knows it; a test keeps these equal to the mission catalog. */
export interface CasTaskRule {
  id: string
  /** What the JTAC marks its target with; smoke of any colour is one kind. */
  mark: 'smoke' | 'laser' | 'none'
}

export interface ScenarioRules {
  /**
   * COOP: everyone on one side against the AI, scored by aircraft lost on each side.
   * MISSION: everyone on one side, flying a mission's legs together to its end.
   * CAS: everyone on one side with one JTAC and one target set; a lost friendly fails it.
   */
  kind: 'STANDARD' | 'GROUND_WAR' | 'COOP' | 'MISSION' | 'CAS'
  /** The only side anyone flies for, or null where there is a choice. */
  soleSide: Team | null
  teamsRequired: boolean
  /** Whether a side may hit its own ground units. */
  friendlyGroundHits: boolean
  /** Default limits, applied when the host picks the scenario. */
  scoreLimit: number
  timeLimitSec: number
  /** CAS only: the taskings in order. */
  casTasks?: readonly CasTaskRule[]
}

const STANDARD: ScenarioRules = Object.freeze({
  kind: 'STANDARD', soleSide: null, teamsRequired: false, friendlyGroundHits: true,
  scoreLimit: DEFAULT_MATCH_CONFIG.scoreLimit, timeLimitSec: DEFAULT_MATCH_CONFIG.timeLimitSec,
})

const COOP: ScenarioRules = Object.freeze({ ...STANDARD, kind: 'COOP' })

const MISSION: ScenarioRules = Object.freeze({
  ...STANDARD, kind: 'MISSION', soleSide: 'BLUE', timeLimitSec: 45 * 60,
})

const cas = (...casTasks: CasTaskRule[]): ScenarioRules => Object.freeze({ ...MISSION, kind: 'CAS', casTasks })

const SPECIAL: Readonly<Record<string, ScenarioRules>> = Object.freeze({
  head_on_bvr: COOP,
  cap_wingman: COOP,
  ...Object.fromEntries(Object.keys(COOP_MISSIONS).map(id => [id, MISSION])),
  strike_package: Object.freeze({ ...MISSION, timeLimitSec: 15 * 60 }),
  cas_open_field: cas({ id: 'armour', mark: 'smoke' }),
  cas_timber_edge: cas({ id: 'treeline', mark: 'laser' }, { id: 'column', mark: 'smoke' }),
  cas_depot_ridge: cas({ id: 'depot', mark: 'none' }),
  ground_war: Object.freeze({
    kind: 'GROUND_WAR', soleSide: null, teamsRequired: true, friendlyGroundHits: false,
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
