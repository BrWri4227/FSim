/**
 * The JTAC's damage reports for one CAS sortie. A pass opens on the player's
 * own release, hit or impact and closes once, after five quiet sim seconds with
 * none of the player's weapons still in the air. Only a confirmed ground
 * DESTROYED counts a target. The report that accounts for the last target, or
 * that the pilot's loss forces out, is the tasking's final one; a count summary
 * stands in only when no pass covers that. `update` runs at the session's comms
 * step, after the entities, so it sees the whole tick's events. Timers are sim
 * time, so pause holds them. A weapon still out when a tasking opens belongs to
 * the one before it, and opens no pass on this one.
 *
 * A pass that destroyed no target may be told where to move the next weapon,
 * from where its own went off; that stands in for the wreck reference.
 *
 * It also warns the pilot off the friendlies: a hit of theirs that damages or
 * destroys one draws a check-fire call. The verdict on a death is the mission
 * tracker's, and the failure it brings does not take that call off the air.
 *
 * In a team every pilot has his own reports, by the same rules, and hears the
 * others' as well: one after the other, none in place of another. The last one
 * on a task closes it, whoever it was for.
 */
import { TEXT_HOLD_SEC, type RadioStart } from '../../audio/RadioVoice'
import type { CombatEventBus } from '../../combat/CombatEventBus'
import type { CombatEvent } from '../../combat/CombatEvents'
import type { Vec3 } from '../../types/common'
import { distanceM, type MapPoint } from './Brief'
import { MAX_REFUSALS, type BriefRadio } from './BriefSequencer'
import {
  addressed, CHECK_FIRE, FROM_SMOKE, jtacCall, offsetSentence, reportSentences, sentence,
  type CallSentence, type CasCall, type PassEffect, type TargetTally,
} from './CasCalls'
import type { CasTask } from './CasCatalog'
import { fromHitsSentence, type DirectionAndDistance } from './JtacCalls'

/** Sim seconds without an impact that end a pass. */
export const PASS_QUIET_SEC = 5
/** Sim seconds after the final report has played before the sortie may end. */
export const END_PAUSE_SEC = 1.5
/** With every target gone, a pass closes this long after even if a weapon is still out. */
export const TERMINAL_PASS_SEC = 60
/** Real seconds a report may wait to get on the radio before it is shown as text. */
export const PLAYBACK_START_SEC = 20
/** Real seconds over its clips' length before playback counts as over. */
export const PLAYBACK_GRACE_SEC = 2
/** With every target gone and no pass open, a pilot waits this long for the report of the teammate who got the last. */
export const TEAM_REPORT_WAIT_SEC = 10
/** Reports a team may have waiting for the radio. One more is only shown. */
export const MAX_TEAM_WAITING = 8
/** Losses closer together than this can reach the games of a team in different steps. */
const TEAM_SMOKE_TIE_SEC = 0.5
/** One check-fire covers a team's hits for five seconds, and a little for their way through the server. */
export const CHECK_FIRE_GAP_SEC = 5.5
/** Absorbs rounding in the summed sim steps. */
const EPSILON_SEC = 1e-9

export interface CasFieldState {
  /** The player's rounds, rockets, missiles, bombs and bomblets still in the air. */
  outstanding: number
  live: readonly { entityId: string; state: { positionNED: Readonly<Vec3>; destroyed?: boolean } }[]
  wrecks: readonly { entityId: string; positionNED: Readonly<Vec3> }[]
}

export interface CasReport {
  readonly taskId: string
  /** The pass it closed, 1 upwards over the sortie; null for a summary. */
  readonly passId: number | null
  /** 1 upwards, over the sortie. */
  readonly number: number
  /** A summary is a count with no pass behind it. */
  readonly kind: 'pass' | 'summary'
  /** What the pass did; null for a summary. */
  readonly effect: PassEffect | null
  /** Required targets: those this pass destroyed, or all of them in a summary. */
  readonly destroyed: readonly TargetTally[]
  readonly remaining: readonly TargetTally[]
  /** Where it says to move the next weapon. */
  readonly correction: DirectionAndDistance | null
  /** The last report on its task: nothing remains, or the pilot was lost. */
  readonly final: boolean
  readonly atSec: number
  readonly call: CasCall
}

/** A teammate's report, ready but for the direction from the smoke. */
export interface TeamReport {
  taskId: string
  /** Nothing remains of its task. */
  final: boolean
  /** It says where to move the next weapon, which stands in for the direction from the smoke. */
  corrected: boolean
  call: (reference: CallSentence | null) => CasCall
}

export interface CasBdaTeam {
  /** The pilot's own name, put before the text of his reports. */
  callsign: () => string
  /** A pass of his has closed, or was cut short by his loss. */
  onReport: (report: CasReport) => void
}

export interface CasBdaDeps {
  bus: CombatEventBus
  /** Whose weapons are reported on. */
  shooterId: string
  radio: BriefRadio
  /** Show a report on the comms line. `lost`: the pilot is out, and it will not be spoken. */
  onText: (start: RadioStart, lost: boolean) => void
  /** Sim seconds per real second, for time acceleration. */
  simRate?: () => number
  /** Others attack the same targets: a pass is credited only with the player's own kills. */
  team?: CasBdaTeam
  /** A pass has closed into this report. */
  onPassClosed?: (passId: number, taskId: string, closedSec: number, report: CasReport) => void
  /** The check-fire for friendlies the player damaged is on the air. */
  onCheckFire?: () => void
  /** Where a pass's own weapons say to move the next one; asked only of a pass that destroyed no target. */
  correctionFor?: (passId: number) => DirectionAndDistance | null
}

interface Pass {
  id: number
  /** When a weapon of the player's was last in the air. */
  airborneAtSec: number
  impactAtSec: number | null
  /** Required targets that took damage. */
  damaged: Set<string>
  /** Required targets credited to it. Read only in a team; alone, every death not yet reported is the pass's. */
  destroyed: Set<string>
  /** Some other enemy unit was damaged or destroyed. */
  otherHit: boolean
}

/** The player's own report, or a teammate's. */
type Said = Pick<CasReport, 'call'>

/** A report waiting to be heard. */
interface Playback {
  report: Said
  controller: AbortController
  /** Real seconds it may still take; audio does not speed up with the sim. */
  remainingSec: number
  shown: boolean
  done: boolean
}

type WeaponEvent = Extract<CombatEvent, { kind: 'RELEASE' | 'IMPACT' | 'HIT' }>

const mapPoint = ([north, east]: Readonly<Vec3>): MapPoint => ({ north, east })

export class CasBda {
  private task: CasTask | null = null
  private generationCount = 0
  private readonly reports: CasReport[] = []
  /** The newest report on the current tasking. */
  private latest: Said | null = null
  private pass: Pass | null = null
  private passCount = 0
  /** Required targets confirmed destroyed, and when. */
  private readonly dead = new Map<string, number>()
  private readonly reported = new Set<string>()
  private allDownAtSec: number | null = null
  /** The report that accounted for the last target; nothing is counted after it. */
  private closing: Said | null = null
  private closingHeardAtSec: number | null = null
  private lost = false
  /** Weapons from before this tasking are still out: until they are gone, only a new release opens a pass. */
  private leftover = false
  /** Friendly vehicles of every tasking so far: an earlier one's stay protected. */
  private readonly friendlies = new Set<string>()
  /** Enemy units of every tasking so far: an earlier one's defences may still be standing. */
  private readonly enemies = new Set<string>()
  /** Friendlies the player's weapons have damaged since the last step. */
  private readonly hurt = new Set<string>()
  /** Since the last step a friendly has lost health by anyone's weapon, or a teammate's went off close to one. */
  private teamHurt = false
  /** The check-fire not yet heard to its end. */
  private warning: AbortController | null = null
  private warnedAtSec = -Infinity
  private nowSec = 0
  private field: CasFieldState = { outstanding: 0, live: [], wrecks: [] }
  private readonly pending = new Set<Playback>()
  /** Teammates' reports that came in since the last step. */
  private inbox: TeamReport[] = []
  /** Ends with the last report waiting in a team. */
  private turn: Promise<void> = Promise.resolve()
  private readonly off: (() => void)[]

  constructor(private readonly deps: CasBdaDeps) {
    const { bus } = deps
    this.off = [
      bus.on('RELEASE', e => {
        if (e.shooterId === deps.shooterId) this.leftover = false
        this.attack(e)
      }),
      bus.on('IMPACT', e => this.impact(e)),
      bus.on('HIT', e => this.hit(e)),
      bus.on('DESTROYED', e => this.destroyed(e)),
    ]
  }

  /** Every report made, oldest first. */
  get history(): readonly CasReport[] { return [...this.reports] }

  /** The number of the pass now open; null between passes. */
  get openPassId(): number | null { return this.pass?.id ?? null }

  /** Counts up with each tasking, so a later step can tell which one it waited on. */
  get generation(): number { return this.generationCount }

  /** A check-fire for damaged friendlies has still to be heard to its end. */
  get checkFireOnAir(): boolean { return this.warning !== null }

  /** Every target is destroyed, reported or not. */
  get allTargetsDown(): boolean { return this.allDownAtSec !== null }

  /** The tasking's final report has been heard, or has had all the time it gets. In a team, so has what came with it. */
  get taskReported(): boolean {
    if (this.closing === null || this.closingHeardAtSec === null) return false
    return !this.deps.team || (this.pending.size === 0 && !this.warning) ||
      this.nowSec - this.closingHeardAtSec >= PLAYBACK_START_SEC
  }

  /** The same, plus a short pause: the sortie may now end on a win. */
  get readyToEnd(): boolean {
    return this.taskReported && this.nowSec - this.closingHeardAtSec! >= END_PAUSE_SEC - EPSILON_SEC
  }

  /**
   * Report on a new tasking. Earlier reports are kept; nothing still waiting is.
   * `gone`: units lost before this pilot took it on. They count, but are no news.
   */
  startTask(task: CasTask, gone: readonly string[] = []): void {
    this.silence()
    this.task = task
    for (const unit of task.roster) {
      if (unit.role === 'FRIENDLY') this.friendlies.add(unit.id)
      // A team hears every report: one that lets on that a bystander was hit would tell on its pilot.
      else if (unit.team === 'RED' && !(this.deps.team && unit.role === 'NEUTRAL')) this.enemies.add(unit.id)
    }
    this.generationCount++
    this.latest = null
    this.pass = null
    this.dead.clear()
    this.reported.clear()
    for (const id of task.targetIds) {
      if (!gone.includes(id)) continue
      this.dead.set(id, -Infinity) // Long burnt out: no report points from its smoke.
      this.reported.add(id)
    }
    this.allDownAtSec = this.dead.size === task.targetIds.length ? this.nowSec : null
    this.closing = null
    this.closingHeardAtSec = null
    this.lost = false
    this.leftover = this.field.outstanding > 0
  }

  /**
   * A lost pilot is back on the same tasking. What was counted, and what is still
   * to be said to him, stays. What he had in the air belongs to the pass that was
   * reported as he was lost.
   */
  resume(): void {
    this.lost = false
    this.leftover = this.field.outstanding > 0
  }

  /** One sim step, after this tick's events. */
  update(nowSec: number, field: CasFieldState): void {
    if (!this.task) return
    const realSec = (nowSec - this.nowSec) / Math.max(1, this.deps.simRate?.() ?? 1)
    this.nowSec = nowSec
    this.field = field
    // In a team they take turns, and the time of each starts with its own.
    for (const playback of this.deps.team ? [...this.pending].slice(0, 1) : this.pending) {
      playback.remainingSec -= realSec
      if (playback.remainingSec > EPSILON_SEC) continue
      if (!playback.shown) this.showText(playback.report, false)
      this.finish(playback)
      playback.controller.abort()
    }
    if (field.outstanding === 0) this.leftover = false // This tick's impacts are already in.
    this.checkFire()
    for (const report of this.inbox.splice(0)) this.hear(report)
    const pass = this.pass
    if (pass) {
      if (field.outstanding > 0) pass.airborneAtSec = nowSec
      // A pass that never struck anything is quiet from when its last weapon expired.
      const quiet = field.outstanding === 0 &&
        nowSec - (pass.impactAtSec ?? pass.airborneAtSec) >= PASS_QUIET_SEC - EPSILON_SEC
      const overdue = this.allDownAtSec !== null && nowSec - this.allDownAtSec >= TERMINAL_PASS_SEC
      if (quiet || overdue) this.speak(this.close('pass'))
    } else if (this.allDownAtSec !== null && !this.closing && !this.lost &&
      (!this.deps.team || nowSec - this.allDownAtSec >= TEAM_REPORT_WAIT_SEC - EPSILON_SEC)) {
      this.speak(this.close('summary'))
    }
  }

  /** A teammate's damage report. It waits for the next step, when what he destroyed is down here too. */
  heardFromTeam(report: TeamReport): void {
    this.inbox.push(report)
  }

  /** The server has confirmed damage to a unit, by whoever it was. Nobody is told whose it was. */
  friendlyDamaged(unitId: string): void {
    if (this.friendlies.has(unitId)) this.teamHurt = true
  }

  /** A teammate's weapon went off too close to a friendly. Nobody is told whose it was. */
  teamNearMiss(): void {
    this.teamHurt = true
  }

  /** The pilot has been called off for a near miss of his own. That call covers the damage around it too. */
  ownNearMiss(): void {
    this.warnedAtSec = this.nowSec
  }

  /**
   * The pilot is lost or the mission failed: get the final count out, once, as
   * text. `keepCheckFire`: the pilot is still there to hear it.
   */
  lose(keepCheckFire = false): void {
    if (!this.task || this.lost) return
    const unheard = this.pending.size > 0
    this.silence(keepCheckFire)
    this.lost = true
    let report: Said | null = unheard ? this.latest : null
    if (!this.closing) {
      const unreported = [...this.dead.keys()].some(id => !this.reported.has(id))
      if (this.pass) report = this.close('pass')
      else if (!this.latest || unreported) report = this.close('summary')
    }
    if (report) this.showText(report, true)
  }

  /** Nothing more to be said on the radio, but for a check-fire if asked. */
  silence(keepCheckFire = false): void {
    this.hurt.clear()
    this.teamHurt = false
    if (!keepCheckFire) {
      this.warning?.abort()
      this.warning = null
    }
    for (const playback of [...this.pending]) {
      this.finish(playback)
      playback.controller.abort()
    }
  }

  dispose(): void {
    for (const off of this.off) off()
    this.silence()
    this.task = null
    this.pass = null
  }

  /** The pass a weapon event of the player's belongs to; null for anyone else's, or too late. */
  private attack(e: WeaponEvent): Pass | null {
    if (!this.task || this.closing || this.lost || this.leftover || e.shooterId !== this.deps.shooterId) return null
    return this.pass ??= {
      id: ++this.passCount, airborneAtSec: e.t, impactAtSec: null, damaged: new Set(), destroyed: new Set(), otherHit: false,
    }
  }

  private impact(e: WeaponEvent): Pass | null {
    const pass = this.attack(e)
    if (pass) pass.impactAtSec = e.t
    return pass
  }

  private hit(e: Extract<CombatEvent, { kind: 'HIT' }>): void {
    // Watched past the last report: a bomb still falling can find a friendly.
    if (this.task && !this.lost && e.shooterId === this.deps.shooterId && e.damage > 0 &&
      this.friendlies.has(e.targetId)) this.hurt.add(e.targetId)
    const pass = this.impact(e)
    if (!pass || e.targetKind !== 'GROUND' || !(e.damage > 0)) return
    const unit = this.task!.roster.find(u => u.id === e.targetId)
    if (unit?.role === 'TARGET') pass.damaged.add(unit.id)
    else if (this.enemies.has(e.targetId)) pass.otherHit = true
  }

  private destroyed(e: Extract<CombatEvent, { kind: 'DESTROYED' }>): void {
    // In a team the others work on while he is out, and he will be back.
    if (!this.task || this.closing || (this.lost && !this.deps.team) || e.targetKind !== 'GROUND') return
    const unit = this.task.roster.find(u => u.id === e.targetId)
    const credited = !this.deps.team || e.killerId === this.deps.shooterId
    if (unit?.role !== 'TARGET') {
      if (this.pass && credited && this.enemies.has(e.targetId)) this.pass.otherHit = true
    } else if (!this.dead.has(unit.id)) {
      this.dead.set(unit.id, e.t)
      if (credited) this.pass?.destroyed.add(unit.id)
      if (this.dead.size === this.task.targetIds.length) this.allDownAtSec = e.t
    }
  }

  /** One call for all of a tick's damage, and none while the last is still to be heard. */
  private checkFire(): void {
    const own = this.hurt.size > 0
    const hurt = own || this.teamHurt
    this.hurt.clear()
    this.teamHurt = false
    if (!hurt) return
    const covered = !!this.deps.team && this.nowSec - this.warnedAtSec < CHECK_FIRE_GAP_SEC
    if (!this.warning && !covered) void this.warn(own)
    // The call for a teammate's hit was for this one as well.
    else if (own && this.deps.team) this.deps.onCheckFire?.()
  }

  private async warn(own: boolean): Promise<void> {
    const controller = this.warning = new AbortController()
    this.warnedAtSec = this.nowSec
    const call = jtacCall(this.task!.brief.jtac, sentence(CHECK_FIRE))
    await this.deps.radio.play({
      speaker: 'jtac', text: call.text, clips: call.clips, priority: 'checkfire', signal: controller.signal,
      onStart: start => {
        this.deps.onText(start, false)
        if (own) this.deps.onCheckFire?.()
      },
    })
    if (this.warning === controller) this.warning = null
  }

  private hear(report: TeamReport): void {
    const task = this.task!
    const here = report.taskId === task.id
    const reference = here && !report.corrected ? this.smokeReference(task.targetIds.filter(id => !this.dead.has(id))) : null
    const said: Said = { call: report.call(reference) }
    // With a pass of his own open, that one's report is still to come and closes the task.
    if (here && report.final && this.allTargetsDown && !this.pass) this.closing ??= said
    this.latest = said
    this.speak(said)
  }

  private close(kind: CasReport['kind']): CasReport {
    const { team } = this.deps
    const task = this.task!
    const pass = this.pass
    this.pass = null
    // Both lists run in roster order, however the deaths arrived.
    const gone = task.targetIds.filter(id => this.dead.has(id) && (
      kind === 'summary' || (team ? pass!.destroyed.has(id) : !this.reported.has(id))))
    const left = task.targetIds.filter(id => !this.dead.has(id))
    for (const id of gone) this.reported.add(id)

    let effect: PassEffect | null = null
    if (kind === 'pass') {
      if (gone.length) effect = 'destroyed'
      else if ((team ? task.targetIds : left).some(id => pass!.damaged.has(id))) effect = 'damaged'
      else effect = pass!.otherHit ? 'other' : 'none'
    }
    const destroyed = this.tally(gone)
    const remaining = this.tally(left)
    const moveTo = (kind === 'pass' && !gone.length && !this.lost && this.deps.correctionFor?.(pass!.id)) || null
    const correction = moveTo ? fromHitsSentence(moveTo) : null
    // A report gives one reference: the correction stands in for the wreck's (D-10).
    const reference = kind === 'pass' && !this.lost && !correction ? this.smokeReference(left) : null
    let call = jtacCall(task.brief.jtac, ...reportSentences(effect, destroyed, remaining, correction), reference)
    if (team && kind === 'pass') call = addressed(team.callsign(), call)
    // It stands in for a teammate's report that never came: a line of text is enough.
    else if (team) call = { ...call, clips: [] }
    const report: CasReport = Object.freeze({
      taskId: task.id,
      passId: kind === 'pass' ? pass!.id : null,
      number: this.reports.length + 1,
      kind,
      effect,
      destroyed,
      remaining,
      correction: moveTo,
      final: left.length === 0 || this.lost,
      atSec: this.nowSec,
      call,
    })
    this.reports.push(report)
    this.latest = report
    if (left.length === 0) this.closing = report
    if (report.passId !== null) {
      this.deps.onPassClosed?.(report.passId, task.id, this.nowSec, report)
      team?.onReport(report)
    }
    return report
  }

  private tally(ids: readonly string[]): readonly TargetTally[] {
    const counts = new Map<string, number>()
    for (const unit of this.task!.roster) {
      if (ids.includes(unit.id)) counts.set(unit.targetId, (counts.get(unit.targetId) ?? 0) + 1)
    }
    return Object.freeze([...counts].map(([targetId, count]) => Object.freeze({ targetId, count })))
  }

  /**
   * From the newest wreck to the survivor nearest it; the roster breaks both ties.
   * In a team, targets lost almost together tie too: another game may have heard of both at once.
   */
  private smokeReference(left: readonly string[]): CallSentence | null {
    const smoking = this.task!.targetIds.flatMap(id => {
      const atSec = this.dead.get(id)
      const wreck = this.field.wrecks.find(w => w.entityId === id)
      return atSec === undefined || !wreck ? [] : [{ atSec, point: mapPoint(wreck.positionNED) }]
    })
    const newest = Math.max(...smoking.map(s => s.atSec))
    const from = smoking.find(s => s.atSec >= newest - (this.deps.team ? TEAM_SMOKE_TIE_SEC : 0))?.point
    if (!from) return null
    let next: MapPoint | null = null
    for (const id of left) {
      const unit = this.field.live.find(u => u.entityId === id)
      const point = mapPoint(unit?.state.positionNED ?? this.task!.roster.find(u => u.id === id)!.positionNED)
      if (!next || distanceM(from, point) < distanceM(from, next)) next = point
    }
    return next && offsetSentence(FROM_SMOKE, from, next)
  }

  private speak(report: Said): void {
    const playback: Playback = {
      report, controller: new AbortController(), remainingSec: PLAYBACK_START_SEC, shown: false, done: false,
    }
    this.pending.add(playback)
    if (!this.deps.team) void this.say(playback)
    else if (this.pending.size > MAX_TEAM_WAITING) {
      this.showText(report, false)
      this.finish(playback)
    } else this.turn = this.turn.then(() => playback.done ? undefined : this.say(playback))
  }

  private async say(playback: Playback): Promise<void> {
    const { report, controller: { signal } } = playback
    for (let refusals = 0; ;) {
      const outcome = await this.deps.radio.play({
        speaker: 'jtac', text: report.call.text, clips: report.call.clips, signal,
        onStart: start => {
          if (playback.done) return
          playback.shown = true
          playback.remainingSec = start.durationSec + PLAYBACK_GRACE_SEC
          this.deps.onText(start, false)
        },
      })
      if (playback.done) return
      if (outcome === 'completed' || outcome === 'unavailable' || outcome === 'cancelled') break
      // Only a higher-ranked call interrupts, so that cannot repeat without a new one.
      if (outcome !== 'interrupted' && ++refusals >= MAX_REFUSALS) break
      playback.remainingSec = PLAYBACK_START_SEC
      await this.deps.radio.whenIdle()
      if (playback.done) return
      if (!this.deps.team && report !== this.latest) break // newer news has replaced it
    }
    if (!playback.shown && (this.deps.team || report === this.latest)) this.showText(report, false)
    this.finish(playback)
  }

  private finish(playback: Playback): void {
    playback.done = true
    this.pending.delete(playback)
    if (playback.report === this.closing) this.closingHeardAtSec ??= this.nowSec
  }

  private showText(report: Said, lost: boolean): void {
    this.deps.onText({ speaker: 'jtac', text: report.call.text, audible: false, durationSec: TEXT_HOLD_SEC }, lost)
  }
}
