/**
 * The JTAC's damage reports for one CAS sortie. A pass opens on the player's
 * own release, hit or impact and closes once, after five quiet sim seconds with
 * none of the player's weapons still in the air. Only a confirmed ground
 * DESTROYED counts a target. `update` runs at the session's comms step, after
 * the entities, so it sees the whole tick's events.
 */
import type { RadioStart } from '../../audio/RadioVoice'
import type { CombatEventBus } from '../../combat/CombatEventBus'
import type { CombatEvent } from '../../combat/CombatEvents'
import type { Vec3 } from '../../types/common'
import type { BriefRadio } from './BriefSequencer'
import { jtacCall, statusSentence, type CasCall, type TargetTally } from './CasCalls'
import type { CasTask } from './CasCatalog'

/** Sim seconds without an impact that end a pass. */
export const PASS_QUIET_SEC = 5
/** Absorbs rounding in the summed sim steps. */
const EPSILON_SEC = 1e-9

export interface CasFieldState {
  /** The player's rounds, rockets, missiles, bombs and bomblets still in the air. */
  outstanding: number
  live: readonly { entityId: string; state: { positionNED: Readonly<Vec3> } }[]
  wrecks: readonly { entityId: string; positionNED: Readonly<Vec3> }[]
}

export interface CasReport {
  readonly taskId: string
  /** 1 upwards, over the sortie. */
  readonly number: number
  /** Required targets this pass destroyed. */
  readonly destroyed: readonly TargetTally[]
  readonly remaining: readonly TargetTally[]
  /** No targets remain: the last report on its task. */
  readonly final: boolean
  readonly atSec: number
  readonly call: CasCall
}

export interface CasBdaDeps {
  bus: CombatEventBus
  /** Whose weapons are reported on. */
  shooterId: string
  radio: BriefRadio
  /** Show a report on the comms line. */
  onText: (start: RadioStart) => void
}

interface Pass {
  /** When a weapon of the player's was last in the air. */
  airborneAtSec: number
  impactAtSec: number | null
}

export class CasBda {
  private task: CasTask | null = null
  private readonly reports: CasReport[] = []
  private pass: Pass | null = null
  /** Required targets confirmed destroyed, and when. */
  private readonly dead = new Map<string, number>()
  private readonly reported = new Set<string>()
  private readonly off: (() => void)[]

  constructor(private readonly deps: CasBdaDeps) {
    const { bus } = deps
    this.off = [
      bus.on('RELEASE', e => { this.attack(e) }),
      bus.on('IMPACT', e => this.impact(e)),
      bus.on('HIT', e => this.impact(e)),
      bus.on('DESTROYED', e => {
        if (e.targetKind === 'GROUND' && this.task?.targetIds.includes(e.targetId) && !this.dead.has(e.targetId)) {
          this.dead.set(e.targetId, e.t)
        }
      }),
    ]
  }

  /** Every report made, oldest first. */
  get history(): readonly CasReport[] { return [...this.reports] }

  /** Report on a new tasking. Earlier reports are kept. */
  startTask(task: CasTask): void {
    this.task = task
    this.pass = null
    this.dead.clear()
    this.reported.clear()
  }

  /** One sim step, after this tick's events. */
  update(nowSec: number, field: CasFieldState): void {
    const pass = this.pass
    if (!pass) return
    if (field.outstanding > 0) {
      pass.airborneAtSec = nowSec
      return
    }
    // A pass that never struck anything is quiet from when its last weapon expired.
    if (nowSec - (pass.impactAtSec ?? pass.airborneAtSec) >= PASS_QUIET_SEC - EPSILON_SEC) this.close(nowSec)
  }

  dispose(): void {
    for (const off of this.off) off()
    this.pass = null
    this.task = null
  }

  /** The pass a weapon event of the player's belongs to; null for anyone else's. */
  private attack(e: Extract<CombatEvent, { kind: 'RELEASE' | 'IMPACT' | 'HIT' }>): Pass | null {
    if (!this.task || e.shooterId !== this.deps.shooterId) return null
    return this.pass ??= { airborneAtSec: e.t, impactAtSec: null }
  }

  private impact(e: Extract<CombatEvent, { kind: 'IMPACT' | 'HIT' }>): void {
    const pass = this.attack(e)
    if (pass) pass.impactAtSec = e.t
  }

  private close(nowSec: number): void {
    const task = this.task!
    this.pass = null
    // Both lists run in roster order, however the deaths arrived.
    const fresh = task.targetIds.filter(id => this.dead.has(id) && !this.reported.has(id))
    const remaining = task.targetIds.filter(id => !this.dead.has(id))
    for (const id of fresh) this.reported.add(id)
    const tallies = { destroyed: this.tally(fresh), remaining: this.tally(remaining) }
    const report: CasReport = Object.freeze({
      taskId: task.id,
      number: this.reports.length + 1,
      ...tallies,
      final: remaining.length === 0,
      atSec: nowSec,
      call: jtacCall(task.brief.jtac, statusSentence(tallies.destroyed, tallies.remaining)),
    })
    this.reports.push(report)
    void this.deps.radio.play({
      speaker: 'jtac', text: report.call.text, clips: report.call.clips, onStart: this.deps.onText,
    })
  }

  private tally(ids: readonly string[]): readonly TargetTally[] {
    const counts = new Map<string, number>()
    for (const unit of this.task!.roster) {
      if (ids.includes(unit.id)) counts.set(unit.targetId, (counts.get(unit.targetId) ?? 0) + 1)
    }
    return Object.freeze([...counts].map(([targetId, count]) => Object.freeze({ targetId, count })))
  }
}
