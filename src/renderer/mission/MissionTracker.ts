import type {
  MissionObjective,
  MissionOutcome,
  MissionPhase,
  ScenarioDescriptor,
  WinCondition,
} from '../types/mission'
import { isContactType } from './contactSteps'

export interface MissionTickState {
  elapsedSec: number
  enemyKills: number
  groundKills: number
  enemiesRemaining: number
  groundRemaining: number
  playerEjected: boolean
  playerKilled: boolean
  /** True when this sortie began on the runway (enables the `takeoff` objective). */
  startedOnRunway?: boolean
  /** Latched true once the aircraft has climbed clear of the ground. */
  hasBeenAirborne?: boolean
  /** True while the aircraft sits on the runway after a survivable landing. */
  landedSafely?: boolean
  /** Player position, for `reach_waypoint`. */
  playerPositionNED?: readonly [number, number, number]
  /** CAS: the current tasking has been reported and the pause after it is over. */
  nextTaskReady?: boolean
  /** The contact objective this pilot meets right now (see ContactSteps). */
  contactMet?: string | null
}

export interface MissionEvaluation {
  outcome: MissionOutcome | null
  completedObjectiveIds: string[]
  /**
   * Index of a phase whose turn has come: the caller spawns its entities and
   * then calls `startPhase`. Null when nothing is waiting.
   */
  phaseToStart: number | null
}

/** Kill counts and spawn totals a phase's objectives are measured against. */
interface PhaseBaseline {
  enemyKills: number
  groundKills: number
  enemies: number
  groundTargets: number
}

export const DEFAULT_WAYPOINT_RADIUS_M = 3000
const DEFAULT_PHASE_DELAY_SEC = 4

export class MissionTracker {
  private readonly primaryObjectives: MissionObjective[]
  readonly scenario: ScenarioDescriptor
  private readonly phases: readonly MissionPhase[]
  private phaseIndex = 0
  private baseline: PhaseBaseline
  /** Sim time the current phase's primary objectives were all met, or null. */
  private phaseDoneAtSec: number | null = null
  /** Objectives are latched once met: a later kill count cannot un-complete them. */
  private readonly latched = new Set<string>()
  /** Named ground units confirmed destroyed, for `destroy_target_set`. */
  private readonly destroyedTargets = new Set<string>()
  /** Friendly vehicles of every leg started so far: an earlier leg's stay protected. */
  private readonly friendlies = new Set<string>()
  private friendlyDestroyed = false
  /** The server keeps the progress, and this tracker only shows it. */
  private shared = false

  constructor(scenario: ScenarioDescriptor, spawnCounts: { enemies: number; groundTargets: number }) {
    this.scenario = scenario
    this.primaryObjectives = scenario.objectives.filter(o => !o.optional)
    this.phases = scenario.phases ?? []
    this.baseline = {
      enemyKills: 0,
      groundKills: 0,
      enemies: spawnCounts.enemies,
      groundTargets: spawnCounts.groundTargets,
    }
    this.retainFriendlies()
  }

  /** A friendly vehicle has been destroyed. */
  get friendlyLost(): boolean {
    return this.friendlyDestroyed
  }

  /** The phase now being flown, or null for a mission without phases. */
  get currentPhase(): MissionPhase | null {
    return this.phases[this.phaseIndex] ?? null
  }

  get currentPhaseIndex(): number {
    return this.phaseIndex
  }

  get phaseCount(): number {
    return this.phases.length
  }

  /** The objectives the player should be working on right now. */
  get activeObjectives(): readonly MissionObjective[] {
    return this.currentPhase?.objectives ?? this.scenario.objectives
  }

  isLatched(id: string): boolean {
    return this.latched.has(id)
  }

  /** A ground unit is confirmed destroyed. Neither a friendly nor named by an active target set: ignored. */
  recordGroundDestroyed(id: string): void {
    if (this.friendlies.has(id)) this.friendlyDestroyed = true
    else if (this.activeObjectives.some(o => o.type === 'destroy_target_set' && o.targetIds?.includes(id))) {
      this.destroyedTargets.add(id)
    }
  }

  /** A session pilot's opening bandits arrive after the mission began, once he is named to run them. */
  recordOpeningEnemies(enemies: number): void {
    this.baseline.enemies = enemies
  }

  /** Begin phase `index` once the caller has spawned its entities. */
  startPhase(
    index: number,
    spawnCounts: { enemies: number; groundTargets: number },
    state: Pick<MissionTickState, 'enemyKills' | 'groundKills'>,
  ): void {
    this.phaseIndex = index
    this.phaseDoneAtSec = null
    this.baseline = {
      enemyKills: state.enemyKills,
      groundKills: state.groundKills,
      enemies: spawnCounts.enemies,
      groundTargets: spawnCounts.groundTargets,
    }
    this.retainFriendlies()
  }

  /** A co-op mission: the server's leg and every objective it holds as met. From then on nothing latches here. */
  setShared(leg: number, done: readonly string[]): void {
    this.shared = true
    this.phaseIndex = leg
    this.latched.clear()
    for (const id of done) this.latched.add(id)
  }

  /**
   * The objectives of the leg this pilot has met himself and the team still needs
   * from him. A landing always counts: every pilot lands for himself.
   */
  personalObjectivesMet(state: MissionTickState): string[] {
    return this.activeObjectives
      .filter(o => o.type === 'land' ||
        ((o.type === 'takeoff' || o.type === 'reach_waypoint' || isContactType(o.type)) && !this.latched.has(o.id)))
      .filter(o => this.isObjectiveComplete(o, state))
      .map(o => o.id)
  }

  private retainFriendlies(): void {
    const task = this.scenario.cas?.tasks.find(t => t.id === this.currentPhase?.id)
    for (const unit of task?.roster ?? []) if (unit.role === 'FRIENDLY') this.friendlies.add(unit.id)
  }

  evaluate(state: MissionTickState): MissionEvaluation {
    this.latchObjectives(state)
    const completedObjectiveIds = this.scenario.objectives
      .filter(o => this.latched.has(o.id))
      .map(o => o.id)
    const phaseToStart = this.nextPhaseDue(state)

    if (this.scenario.loseConditions.length > 0) {
      if (this.scenario.loseConditions.includes('player_ejected') && state.playerEjected) {
        return { outcome: 'ejected', completedObjectiveIds, phaseToStart: null }
      }
      if (this.scenario.loseConditions.includes('player_killed') && state.playerKilled) {
        return { outcome: 'killed', completedObjectiveIds, phaseToStart: null }
      }
      // Ahead of any win or next leg, even one the same blast earned.
      if (this.scenario.loseConditions.includes('fratricide') && this.friendlyDestroyed) {
        return { outcome: 'failure', completedObjectiveIds, phaseToStart: null }
      }
      if (
        this.scenario.loseConditions.includes('time_limit') &&
        this.scenario.timeLimitSec !== undefined &&
        state.elapsedSec >= this.scenario.timeLimitSec
      ) {
        return { outcome: 'failure', completedObjectiveIds, phaseToStart: null }
      }
    }

    if (this.scenario.winConditions.length === 0) {
      return { outcome: null, completedObjectiveIds, phaseToStart }
    }

    if (this.checkWin(completedObjectiveIds, state)) {
      return { outcome: 'success', completedObjectiveIds, phaseToStart: null }
    }

    return { outcome: null, completedObjectiveIds, phaseToStart }
  }

  getObjectiveLabels(completedIds: readonly string[]): string[] {
    return this.scenario.objectives.map(obj => {
      const done = completedIds.includes(obj.id)
      return `${done ? '[x]' : '[ ]'} ${obj.description}`
    })
  }

  get primaryObjectiveCount(): number {
    return this.primaryObjectives.length
  }

  private latchObjectives(state: MissionTickState): void {
    if (this.shared) return
    // Only the current leg is live: a later phase's "destroy 2" must not be
    // satisfied by kills scored before its bandits even existed.
    for (const obj of this.activeObjectives) {
      if (!this.latched.has(obj.id) && this.isObjectiveComplete(obj, state)) this.latched.add(obj.id)
    }
    const phase = this.currentPhase
    if (phase && this.phaseDoneAtSec === null &&
        phase.objectives.every(o => o.optional || this.latched.has(o.id))) {
      this.phaseDoneAtSec = state.elapsedSec
    }
  }

  private nextPhaseDue({ elapsedSec, nextTaskReady }: MissionTickState): number | null {
    if (this.phaseDoneAtSec === null) return null
    const next = this.phaseIndex + 1
    const phase = this.phases[next]
    if (!phase) return null
    // A CAS tasking follows the last one's damage report, not a timer.
    if (this.scenario.cas) return nextTaskReady ? next : null
    const delay = phase.delaySec ?? DEFAULT_PHASE_DELAY_SEC
    return elapsedSec - this.phaseDoneAtSec >= delay ? next : null
  }

  private isObjectiveComplete(obj: MissionObjective, state: MissionTickState): boolean {
    const b = this.baseline
    switch (obj.type) {
      case 'destroy_enemies': {
        const need = obj.targetCount ?? b.enemies
        return state.enemyKills - b.enemyKills >= need
      }
      case 'destroy_ground': {
        const need = obj.targetCount ?? b.groundTargets
        return state.groundKills - b.groundKills >= need
      }
      case 'destroy_target_set': {
        // A missing or empty set is an authoring fault and never wins.
        const ids = obj.targetIds ?? []
        return ids.length > 0 && ids.every(id => this.destroyedTargets.has(id))
      }
      case 'all_enemies_destroyed':
        return b.enemies > 0 && state.enemiesRemaining === 0
      case 'all_ground_destroyed':
        return b.groundTargets > 0 && state.groundRemaining === 0
      case 'takeoff':
        return Boolean(state.startedOnRunway) && Boolean(state.hasBeenAirborne)
      case 'land':
        // Must have flown first, then be stopped on the runway intact.
        return Boolean(state.hasBeenAirborne) && Boolean(state.landedSafely)
      case 'reach_waypoint': {
        const wp = obj.waypoint
        const p = state.playerPositionNED
        if (!wp || !p) return false
        const r = wp.radiusM ?? DEFAULT_WAYPOINT_RADIUS_M
        const vertical = wp.altitudeM === undefined ? 0 : -p[2] - wp.altitudeM
        return Math.hypot(p[0] - wp.north, p[1] - wp.east, vertical) <= r
      }
      case 'intercept':
      case 'hail':
      case 'wing_rock':
      case 'signal_flares':
        return state.contactMet === obj.id
      default:
        return false
    }
  }

  private checkWin(completedIds: string[], state: MissionTickState): boolean {
    for (const cond of this.scenario.winConditions) {
      if (this.checkWinCondition(cond, completedIds, state)) return true
    }
    return false
  }

  private checkWinCondition(
    cond: WinCondition,
    completedIds: string[],
    state: MissionTickState
  ): boolean {
    switch (cond) {
      case 'primary_objectives_complete':
        return this.primaryObjectives.every(o => completedIds.includes(o.id))
      case 'all_enemies_destroyed':
        // In a chained mission "everything" is only known on the last leg.
        if (this.phases.length > 0 && this.phaseIndex < this.phases.length - 1) return false
        return this.baseline.enemies > 0 && state.enemiesRemaining === 0
      default:
        return false
    }
  }
}
