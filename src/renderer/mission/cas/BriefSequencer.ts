/**
 * Puts a tasking's brief on the air through the shared radio, line by line, and
 * records which lines have been delivered. It never touches the flight or weapon
 * controls.
 *
 * - An urgent call cuts the line off; it restarts from its beginning once the
 *   radio is free, and the brief carries on in order.
 * - "Say again" abandons the run and reads the whole brief from line 1.
 * - A line with no usable audio is shown as text once and the brief moves on.
 */
import type { RadioVoice } from '../../audio/RadioVoice'
import { briefLines, type BriefLine, type CasBrief } from './Brief'

export type BriefRadio = Pick<RadioVoice, 'play' | 'whenIdle'>

/** How often a line the radio refused to air is offered again before it is skipped. */
export const MAX_REFUSALS = 3

export class BriefSequencer {
  private tasking: CasBrief | null = null
  private script: readonly BriefLine[] = []
  private readonly heard = new Set<number>()
  private current: BriefLine | null = null
  /** The replay generation: aborting it withdraws its line and ends its loop. */
  private run: AbortController | null = null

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

  /** Brief a new tasking, forgetting everything about the previous one. */
  start(brief: CasBrief): void {
    this.reset()
    this.tasking = brief
    this.script = briefLines(brief)
    this.onChange()
    this.readFromTop()
  }

  /** Read the whole brief again from line 1. Does nothing without a tasking. */
  sayAgain(): void {
    if (!this.tasking) return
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

  private reset(): void {
    this.run?.abort()
    this.run = null
    this.tasking = null
    this.script = []
    this.heard.clear()
    this.current = null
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
