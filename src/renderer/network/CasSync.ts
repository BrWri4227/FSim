/**
 * A co-op CAS flight beside its team: which tasking the server has open, which
 * one this pilot is on, which mark is his to see, which match he flies in and which
 * of his passes the server has still to be told of. It only decides; the
 * session spawns, briefs, sends and leaves. Plain inputs: nothing from three or the
 * client class.
 */
import type { TeamReport } from '../mission/cas/CasBda'
import { addressed, jtacCall, reportSentences } from '../mission/cas/CasCalls'
import type { CasTask } from '../mission/cas/CasCatalog'
import { fromHitsSentence } from '../mission/cas/JtacCalls'
import type { CasMark, CasPassFacts, CasTally, MatchState, NetCasPass } from './MultiplayerTypes'

/** Seconds from the start of the match in which a pilot still gets the spoken brief. */
export const LATE_JOIN_SEC = 120

type CasMatchState = Pick<MatchState, 'phase' | 'startedAtMs' | 'mission'>

export interface CasStep {
  /** Taskings whose units have to stand in this world now, in order. */
  spawn: number[]
  /** The tasking to give this pilot now, or null. */
  begin: number | null
}

/** The JTAC's call about a teammate's pass, in this game's own words. */
export function teamReport(
  task: CasTask, callsign: string,
  { effect, destroyed = [], correction, remaining = [] }: CasPassFacts & { remaining?: readonly CasTally[] },
): TeamReport {
  const sentences = reportSentences(effect, destroyed, remaining, correction ? fromHitsSentence(correction) : null)
  return {
    taskId: task.id,
    final: remaining.length === 0,
    corrected: !!correction,
    call: reference => addressed(callsign, jtacCall(task.brief.jtac, ...sentences, reference)),
  }
}

export class CasSync {
  /** The start of the match this flight belongs to; null until one is live. */
  private match: number | null = null
  private current = 0
  /** The last tasking whose units stand in this world. The scenario brings the first. */
  private spawned = 0
  /** Tells this flight's passes from those of another by the same pilot. */
  readonly sortie = Math.floor(Math.random() * 2 ** 32)
  /** Each pass as the server was last told of it. */
  private readonly told = new Map<number, string>()

  /** `targets`: the ids of each tasking's required targets. */
  constructor(private readonly targets: readonly (readonly string[])[]) {}

  /** The index of the tasking this pilot is on. The server's may be ahead until he has heard his report. */
  get task(): number { return this.current }

  /**
   * Take up the open tasking on launch. `late`: the brief is not read to him.
   * `lost`: every ground unit destroyed so far.
   */
  launch(match: CasMatchState, matchSec: number, lost: readonly string[]): { task: number; late: boolean } {
    if (match.phase !== 'LIVE') return { task: 0, late: false }
    this.match = match.startedAtMs
    this.current = this.open(match)
    const late = this.current > 0 || matchSec > LATE_JOIN_SEC || this.targets[0]!.some(id => lost.includes(id))
    return { task: this.current, late }
  }

  /** The match this flight was launched for is gone. */
  over({ phase, startedAtMs }: CasMatchState): boolean {
    return this.match !== null && (phase === 'LOBBY' || startedAtMs !== this.match)
  }

  /** Each step. `ready`: the pilot can take a new tasking, his last report heard. */
  update(match: CasMatchState, ready: boolean): CasStep {
    const step: CasStep = { spawn: [], begin: null }
    if (match.phase !== 'LIVE') return step
    this.match ??= match.startedAtMs
    if (this.over(match)) return step
    const open = this.open(match)
    while (this.spawned < open) step.spawn.push(++this.spawned)
    if (ready && this.current < open) step.begin = this.current = open
    return step
  }

  /**
   * The team's mark as it is now, `sinceSec` after the match state came. It
   * belongs to the open tasking: a pilot still on the last one has not been
   * told of its target, and sees the mark when he takes the tasking.
   */
  mark(match: CasMatchState, sinceSec: number): CasMark | null {
    const mark = match.mission?.mark
    return mark && this.current === this.open(match) ? { ...mark, ageSec: mark.ageSec + sinceSec } : null
  }

  /** Those of these passes the server does not have as they are. They count as told from now on. */
  untold(passes: readonly NetCasPass[]): NetCasPass[] {
    return passes.filter(pass => {
      const text = JSON.stringify(pass)
      if (this.told.get(pass.passId) === text) return false
      this.told.set(pass.passId, text)
      return true
    })
  }

  /** The index of the last tasking the team has been given. */
  open({ mission }: Pick<MatchState, 'mission'>): number {
    return Math.min(mission?.leg ?? 0, this.targets.length - 1)
  }
}
