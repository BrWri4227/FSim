/**
 * Puts a tasking's brief on the air through the shared radio and records which
 * lines have been delivered. It never touches the flight or weapon controls.
 */
import type { RadioVoice } from '../../audio/RadioVoice'
import { briefLines, type BriefLine, type CasBrief } from './Brief'

export type BriefRadio = Pick<RadioVoice, 'play' | 'whenIdle'>

export class BriefSequencer {
  private tasking: CasBrief | null = null
  private current: BriefLine | null = null
  private run: AbortController | null = null

  constructor(
    private readonly radio: BriefRadio,
    /** Called when the line on the air changes. */
    private readonly onChange: () => void = () => {},
  ) {}

  get brief(): CasBrief | null { return this.tasking }

  /** The line being spoken (or shown as text) now. */
  get onAir(): BriefLine | null { return this.current }

  /** Begin briefing a tasking. */
  start(brief: CasBrief): void {
    this.stop()
    this.tasking = brief
    const run = new AbortController()
    this.run = run
    void this.speak(briefLines(brief)[0]!, run.signal)
  }

  /** Forget the tasking and take its line off the air. */
  stop(): void {
    this.run?.abort()
    this.run = null
    this.tasking = null
    this.show(null)
  }

  private show(line: BriefLine | null): void {
    if (this.current === line) return
    this.current = line
    this.onChange()
  }

  private async speak(line: BriefLine, signal: AbortSignal): Promise<void> {
    await this.radio.play({
      speaker: 'jtac',
      text: line.text,
      clips: [line.clipId],
      signal,
      onStart: () => this.show(line),
    })
    if (!signal.aborted) this.show(null)
  }
}
