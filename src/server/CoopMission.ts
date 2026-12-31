/**
 * How far a team has come in a co-op mission. Plain state with the clock passed
 * in, driven by GameServer. Imports nothing outside src/shared.
 */
import { banditsFor, LANDING_WINDOW_MS, type CoopLeg, type CoopObjective } from '../shared/combat/coopMissions'
import type { MissionProgress } from '../shared/network/MultiplayerTypes'

export class CoopMission {
  private readonly state: MissionProgress
  /** When the leg's last objective was met, or null while some are open. */
  private legDoneAtMs: number | null = null
  private over = false

  constructor(private readonly legs: readonly CoopLeg[], pilots: number) {
    this.state = {
      leg: 0, done: [], bandits: banditsFor(legs[0]!, pilots), airKills: 0, groundKills: 0, landed: [], landByMs: null,
    }
  }

  get progress(): MissionProgress {
    return { ...this.state, done: [...this.state.done], landed: [...this.state.landed] }
  }

  /** The team has finished, and nobody is waited for any more. */
  get complete(): boolean {
    return this.over
  }

  /** A bandit is down, whoever or whatever brought it down. */
  banditDown(nowMs: number): boolean {
    if (this.state.airKills >= this.state.bandits) return false
    this.state.airKills++
    if (this.state.airKills === this.state.bandits) this.meetAll('air', nowMs)
    return true
  }

  /** A ground unit of the mission phase is destroyed. As in solo, any unit of the leg counts. */
  groundLost(phaseId: string | null, nowMs: number): boolean {
    if (phaseId !== this.leg.id) return false
    this.state.groundKills++
    this.meetAll('ground', nowMs)
    return true
  }

  /** A pilot's own word that he is airborne, at a waypoint or down. */
  objectiveMet(pilotId: string, leg: number, objectiveId: string, nowMs: number): boolean {
    if (leg !== this.state.leg) return false
    const objective = this.leg.objectives.find(o => o.id === objectiveId)
    if (!objective || objective.kind === 'air' || objective.kind === 'ground') return false
    if (objective.kind !== 'land') return this.meet(objective, nowMs)
    if (this.state.landed.includes(pilotId)) return false
    this.state.landed.push(pilotId)
    this.meet(objective, nowMs)
    return true
  }

  /** `flying` is everyone in a jet now; `pilots` is everyone in the session. */
  tick(nowMs: number, flying: readonly string[], pilots: number): boolean {
    if (this.legDoneAtMs === null || this.over) return false
    const next = this.legs[this.state.leg + 1]
    if (next) {
      if (nowMs - this.legDoneAtMs < next.delaySec * 1000) return false
      this.legDoneAtMs = null
      Object.assign(this.state, {
        leg: this.state.leg + 1, bandits: banditsFor(next, pilots), airKills: 0, groundKills: 0,
      })
      return true
    }
    const { landed, landByMs } = this.state
    if (landByMs !== null && nowMs < landByMs && flying.some(id => !landed.includes(id))) return false
    this.over = true
    return true
  }

  /** The verdict when the clock runs out. Waiting for the others to land is not a failure. */
  timeUp(): 'success' | 'failure' {
    return this.finished ? 'success' : 'failure'
  }

  private get leg(): CoopLeg {
    return this.legs[this.state.leg]!
  }

  private get finished(): boolean {
    return this.legDoneAtMs !== null && this.state.leg === this.legs.length - 1
  }

  private meetAll(kind: 'air' | 'ground', nowMs: number): void {
    for (const o of this.leg.objectives) {
      if (o.kind === kind && this.state.groundKills >= (o.count ?? 0)) this.meet(o, nowMs)
    }
  }

  private meet(objective: CoopObjective, nowMs: number): boolean {
    if (this.state.done.includes(objective.id)) return false
    this.state.done.push(objective.id)
    if (this.leg.objectives.every(o => this.state.done.includes(o.id))) {
      this.legDoneAtMs = nowMs
      if (!this.finished) return true
      // Without a landing there is nobody to wait for.
      if (this.state.landed.length === 0) this.over = true
      else this.state.landByMs = nowMs + LANDING_WINDOW_MS
    }
    return true
  }
}
