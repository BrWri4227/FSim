/**
 * A co-op close air support mission as the server judges it: which tasking is
 * open, which mark is up, and how it ends. Only losses in the server's own
 * ledger count. Plain state with the clock passed in, driven by GameServer.
 * Imports nothing outside src/shared.
 */
import { CAS_MARK_BURN_SEC, CAS_MARK_TRANSIT_SEC, type CasTaskRule } from '../shared/combat/groundRules'
import type { CasMark, GroundManifestUnit, MissionProgress } from '../shared/network/MultiplayerTypes'

/** From the last target's loss to the end: a pass closes and its report is read. */
export const SUCCESS_HOLD_MS = 15_000
/** From a friendly's loss to the end: the check-fire is heard. */
export const FAILURE_HOLD_MS = 4000

export type CasOutcome = 'success' | 'failure'

export class CasMatch {
  private task = 0
  private readonly done: string[] = []
  private readonly friendlies = new Set<string>()
  /** Targets still standing, by task; empty until the unit list is there. */
  private standing: Set<string>[] = []
  private groundKills = 0
  private mark: { seq: number; aimId: string; grantedAtMs: number } | null = null
  private marksGiven = 0
  private friendlyLost = false
  private verdict: { outcome: CasOutcome; dueMs: number } | null = null

  constructor(private readonly scenarioId: string, private readonly tasks: readonly CasTaskRule[]) {}

  /** The list must have passed isValidGroundManifest. */
  load(units: readonly GroundManifestUnit[]): void {
    for (const { id, role } of units) if (role === 'FRIENDLY') this.friendlies.add(id)
    this.standing = this.tasks.map(task =>
      new Set(units.filter(u => u.role === 'TARGET' && u.phaseId === task.id).map(u => u.id)))
  }

  /** `leg` is the index of the open task. */
  get progress(): MissionProgress {
    return {
      leg: this.task, done: [...this.done], bandits: 0, airKills: 0, groundKills: this.groundKills, landed: [], landByMs: null,
    }
  }

  /** Units of a tasking not yet given stand in nobody's world, so nothing may hit them. */
  isOpen(phaseId: string | null): boolean {
    const index = this.tasks.findIndex(t => t.id === phaseId)
    return index >= 0 && index <= this.task
  }

  /** The id of a tasking the team has been given, done or not. */
  givenTask(index: number): string | null {
    return index <= this.task ? this.tasks[index]!.id : null
  }

  /** A unit is destroyed. Judged only once the whole batch is in, so its order decides nothing. */
  lost(id: string): void {
    if (this.friendlies.has(id)) this.friendlyLost = true
    for (const targets of this.standing) if (targets.delete(id)) this.groundKills++
  }

  /** The team's one mark. The first pilot to ask for one while none is up gets it for everybody. */
  requestMark(task: number, aimId: string, nowMs: number): boolean {
    if (task !== this.task || this.tasks[task]!.mark === 'none' || !this.standing[task]?.has(aimId)) return false
    if (this.markAgeSec(nowMs) < CAS_MARK_TRANSIT_SEC + CAS_MARK_BURN_SEC) return false
    this.mark = { seq: ++this.marksGiven, aimId, grantedAtMs: nowMs }
    return true
  }

  /** The mark as it is sent now. A burnt-out one stays, so that one no longer there was withdrawn. */
  markAt(nowMs: number): CasMark | null {
    return this.mark && { seq: this.mark.seq, aimId: this.mark.aimId, ageSec: this.markAgeSec(nowMs) }
  }

  private markAgeSec(nowMs: number): number {
    return this.mark ? (nowMs - this.mark.grantedAtMs) / 1000 : Infinity
  }

  /** Smoke in the air and a laser are of no use without their target; smoke on the ground burns on. */
  private withdrawMark(nowMs: number): boolean {
    if (!this.mark || this.standing[this.task]!.has(this.mark.aimId)) return false
    if (this.tasks[this.task]!.mark === 'smoke' && this.markAgeSec(nowMs) >= CAS_MARK_TRANSIT_SEC) return false
    this.mark = null
    return true
  }

  /** True when the team's progress or its mark has changed. */
  judge(nowMs: number): boolean {
    const withdrawn = this.withdrawMark(nowMs)
    if (this.friendlyLost) {
      if (this.verdict?.outcome !== 'failure') this.verdict = { outcome: 'failure', dueMs: nowMs + FAILURE_HOLD_MS }
      return withdrawn
    }
    if (this.standing.length === 0 || this.verdict || this.standing[this.task]!.size > 0) return withdrawn
    this.done.push(`${this.scenarioId}_${this.tasks[this.task]!.id}`)
    if (this.task < this.tasks.length - 1) {
      this.task++
      this.mark = null
    } else this.verdict = { outcome: 'success', dueMs: nowMs + SUCCESS_HOLD_MS }
    return true
  }

  /** The result once its hold is over. */
  due(nowMs: number): CasOutcome | null {
    return this.verdict && nowMs >= this.verdict.dueMs ? this.verdict.outcome : null
  }

  /** The verdict when the clock runs out. */
  timeUp(): CasOutcome {
    return this.verdict?.outcome ?? 'failure'
  }
}
