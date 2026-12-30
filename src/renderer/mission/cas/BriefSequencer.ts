/**
 * Puts a tasking's brief on the air through the shared radio, line by line, and
 * records which lines have been delivered. It never touches the flight or weapon
 * controls.
 *
 * - An urgent call cuts the line off; it restarts from its beginning once the
 *   radio is free, and the brief carries on in order.
 * - "Say again" abandons the run and reads the whole brief from line 1.
 * - A line with no usable audio is shown as text once and the brief moves on.
 *
 * A tasking is either read at once (`start`) or taken on in silence (`hold`)
 * until the jet is at the IP, which `tick` watches on sim time. A pilot who joins
 * a team late takes it as read (`takeAsRead`) and hears it only on "say again".
 */
import type { RadioVoice } from '../../audio/RadioVoice'
import { briefLines, distanceM, type BriefLine, type CasBrief, type MapPoint } from './Brief'

export type BriefRadio = Pick<RadioVoice, 'play' | 'whenIdle'>

/** How often a line the radio refused to air is offered again before it is skipped. */
export const MAX_REFUSALS = 3

/** Sim seconds before line 1 for a jet that starts airborne at the IP. */
export const AIR_BRIEF_DELAY_SEC = 3
/** Horizontal range from the IP that counts as arriving. */
export const IP_ARRIVAL_M = 3000

/** Where the jet is. `airborne`: it started in the air or has since left the ground. */
export interface BriefApproach extends MapPoint {
  airborne: boolean
}

export class BriefSequencer {
  private tasking: CasBrief | null = null
  private script: readonly BriefLine[] = []
  private readonly heard = new Set<number>()
  private current: BriefLine | null = null
  /** The replay generation: aborting it withdraws its line and ends its loop. */
  private run: AbortController | null = null
  /** Set while line 1 waits: seconds of grace left, or null to wait for arrival. */
  private waiting: { graceSec: number | null } | null = null

  constructor(
    private readonly radio: BriefRadio,
    /** Called when the tasking, the line on the air or the delivered lines change. */
    private readonly onChange: () => void = () => {},
  ) {}

  get brief(): CasBrief | null { return this.tasking }

  /** All nine lines of the current tasking, delivered or not. */
  get lines(): readonly BriefLine[] { return this.script }

  /** The line being spoken (or shown as text) now. */
  get onAir(): BriefLine | null { return this.current }

  /** Lines that have gone out at least once, in line order. Survives "say again". */
  get delivered(): readonly BriefLine[] { return this.script.filter(line => this.heard.has(line.number)) }

  /** Whether the current tasking's first read has begun. */
  get started(): boolean { return this.tasking !== null && this.waiting === null }

  /** Brief a new tasking now, forgetting everything about the previous one. */
  start(brief: CasBrief): void {
    this.take(brief)
    this.onChange()
    this.readFromTop()
  }

  /** Take on a new tasking without reading it: `tick` releases line 1, once. */
  hold(brief: CasBrief, launch: BriefApproach): void {
    this.take(brief)
    const atIP = launch.airborne && distanceM(launch, brief.ip) <= IP_ARRIVAL_M
    this.waiting = { graceSec: atIP ? AIR_BRIEF_DELAY_SEC : null }
    this.onChange()
  }

  /** Take on a tasking the team has already heard: every line is delivered, and nothing is read. */
  takeAsRead(brief: CasBrief): void {
    this.take(brief)
    for (const line of this.script) this.heard.add(line.number)
    this.onChange()
  }

  /** One sim step of a held tasking; does nothing once it has been read. */
  tick(dtSec: number, jet: BriefApproach): void {
    const waiting = this.waiting
    if (!waiting || !this.tasking) return
    if (waiting.graceSec !== null) {
      waiting.graceSec -= dtSec
      if (waiting.graceSec > 1e-9) return // the margin absorbs rounding in the summed steps
    } else if (!jet.airborne || distanceM(jet, this.tasking.ip) > IP_ARRIVAL_M) {
      return
    }
    this.waiting = null
    this.readFromTop()
  }

  /** Read the whole brief again from line 1. Does nothing before the first read. */
  sayAgain(): void {
    if (!this.started) return
    this.run?.abort()
    this.show(null)
    this.readFromTop()
  }

  /** End of tasking or session: silence the brief and forget it. */
  stop(): void {
    if (!this.tasking) return
    this.reset()
    this.onChange()
  }

  private take(brief: CasBrief): void {
    this.reset()
    this.tasking = brief
    this.script = briefLines(brief)
  }

  private reset(): void {
    this.run?.abort()
    this.run = null
    this.tasking = null
    this.script = []
    this.heard.clear()
    this.current = null
    this.waiting = null
  }

  private readFromTop(): void {
    const run = new AbortController()
    this.run = run
    void this.speak(this.script, run.signal)
  }

  private show(line: BriefLine | null): void {
    if (this.current === line) return
    this.current = line
    this.onChange()
  }

  private deliver(line: BriefLine): void {
    if (this.heard.has(line.number)) return
    this.heard.add(line.number)
    this.onChange()
  }

  private async speak(script: readonly BriefLine[], signal: AbortSignal): Promise<void> {
    let refusals = 0
    let index = 0
    while (index < script.length) {
      const line = script[index]!
      const outcome = await this.radio.play({
        speaker: 'jtac',
        text: line.text,
        clips: [line.clipId],
        signal,
        onStart: () => {
          this.show(line)
          this.deliver(line)
        },
      })
      // A newer run, a new tasking or the end of the session owns the state now.
      if (signal.aborted) return
      this.show(null)
      switch (outcome) {
        case 'completed':
        case 'unavailable':
          this.deliver(line)
          index++
          refusals = 0
          continue
        case 'cancelled':
          // Not our abort, so the radio itself was disposed: nothing more can air.
          return
        case 'interrupted':
          // Only an urgent call does this, so it cannot repeat without a new one.
          break
        case 'dropped':
        case 'expired':
        case 'superseded':
          // Never heard. The brief sets no key or deadline, so only a full queue
          // should get here; the limit keeps a misbehaving radio from looping.
          if (++refusals >= MAX_REFUSALS) {
            index++
            refusals = 0
          }
          break
      }
      await this.radio.whenIdle()
      if (signal.aborted) return
    }
  }
}
