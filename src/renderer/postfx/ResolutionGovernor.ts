/**
 * Decides how many pixels the 3D view is worth on this machine right now.
 *
 * It lowers the scene's resolution only when both are true: the game is missing
 * 60 fps, and the GPU is what is late. A slow processor or a capped display
 * leaves the picture alone, because fewer pixels would not help either.
 */

/** Share of the full resolution, per axis. */
export const RENDER_SCALES = [1, 0.85, 0.72, 0.6, 0.5] as const

/** Below this many lines the cockpit displays stop being readable. */
const MIN_LINES = 540
/** Frames averaged before each decision. */
const WINDOW = 30
/** An average frame longer than this is missing 60 fps, ms. */
const LATE_FRAME_MS = 17.8
/** A GPU busier than this per frame is the reason, ms. */
const GPU_LATE_MS = 13
/** Step up only when the sharper picture should still fit in this, ms. */
const GPU_ROOM_MS = 10
/** Longer gaps are loading, a hidden window or a hitch, not the frame rate. */
const IGNORE_GAP_MS = 250
/** Wait this long before trying a sharper picture; doubles each time that fails. */
const RAISE_WAIT_MS = 4000
const RAISE_WAIT_MAX_MS = 64000
/** Dropping back this soon after a raise means the raise was a mistake. */
const FAILED_RAISE_MS = 15000

export class ResolutionGovernor {
  private level = 0
  private frames = 0
  private frameSum = 0
  private gpuFrames = 0
  private gpuSum = 0
  private roomMs = 0
  private raiseWaitMs = RAISE_WAIT_MS
  private sinceRaiseMs = Infinity

  /** `lines` is the full-resolution height of the view, px. */
  constructor(private lines: number) {}

  get scale(): number { return RENDER_SCALES[this.level]! }

  setLines(lines: number): void {
    this.lines = lines
    this.level = Math.min(this.level, this.lowest())
    this.resetWindow()
  }

  /**
   * Feed one frame: time since the last one, and the GPU time of any frame that
   * has reported back since (null for none). True when `scale` changed.
   */
  frame(intervalMs: number, gpuMs: number | null): boolean {
    if (intervalMs > IGNORE_GAP_MS) { this.resetWindow(); return false }
    this.sinceRaiseMs += intervalMs
    this.frames++
    this.frameSum += intervalMs
    if (gpuMs !== null) { this.gpuFrames++; this.gpuSum += gpuMs }
    if (this.frames < WINDOW) return false

    const frame = this.frameSum / this.frames
    const elapsed = this.frameSum
    const gpu = this.gpuFrames > 0 ? this.gpuSum / this.gpuFrames : null
    this.resetWindow()
    // Without GPU timings there is no telling which side is late, so leave it.
    if (gpu === null) return false

    if (frame > LATE_FRAME_MS && gpu > GPU_LATE_MS) {
      this.roomMs = 0
      if (this.level >= this.lowest()) return false
      if (this.sinceRaiseMs < FAILED_RAISE_MS) this.raiseWaitMs = Math.min(RAISE_WAIT_MAX_MS, this.raiseWaitMs * 2)
      this.sinceRaiseMs = Infinity
      this.level++
      return true
    }

    if (this.level === 0) return false
    const sharper = RENDER_SCALES[this.level - 1]!
    const predicted = gpu * (sharper / this.scale) ** 2
    this.roomMs = predicted < GPU_ROOM_MS ? this.roomMs + elapsed : 0
    if (this.roomMs < this.raiseWaitMs) return false
    this.roomMs = 0
    this.sinceRaiseMs = 0
    this.level--
    return true
  }

  /** The lowest step that still leaves MIN_LINES. */
  private lowest(): number {
    let level = 0
    while (level + 1 < RENDER_SCALES.length && this.lines * RENDER_SCALES[level + 1]! >= MIN_LINES) level++
    return level
  }

  private resetWindow(): void {
    this.frames = this.gpuFrames = 0
    this.frameSum = this.gpuSum = 0
  }
}
