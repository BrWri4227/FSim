import type { AircraftState, ControlInputs } from '../types/aircraft'
import type { TimeOfDayPreset } from '../scene/TimeOfDay'

export interface ReplayFrame {
  time: number
  position: AircraftState['positionNED']
  orientation: AircraftState['attitudeQuat']
  pitch: number
  roll: number
  yaw: number
  throttle: number
  knots: number
  g: number
  gear: number
  aircraft: string
  light: TimeOfDayPreset
}

/** Sample the 60 Hz simulation every third step. Never serialize pilot data. */
export class Replay {
  private frames: ReplayFrame[] = []
  private archive: ReplayFrame[] = []
  private stride = 1
  private grounded = true
  private landedAt = -Infinity
  landing?: ReplayFrame[]
  private index = 0
  private tick = 0
  constructor(private aircraft: string, private light: TimeOfDayPreset) {}
  record(time: number, s: AircraftState, c: ControlInputs): void {
    if (s.onGround && !this.grounded && time - this.landedAt > 6) this.landedAt = time
    this.grounded = s.onGround
    if (this.tick++ % 3 !== 0) return
    this.frames[this.index] = {
      time, position: [...s.positionNED], orientation: [...s.attitudeQuat],
      pitch: c.pitch, roll: c.roll, yaw: c.yaw, throttle: s.throttle,
      knots: s.iasKts, g: s.gCurrent, gear: s.gearPosition, aircraft: this.aircraft, light: this.light,
    }
    // Thin older samples uniformly for very long flights, retaining the
    // recent 20 Hz ring at full resolution for touchdown.
    if ((this.tick - 1) % (3 * this.stride) === 0) this.archive.push(this.frames[this.index]!)
    if (this.archive.length >= 36000) {
      this.archive = this.archive.filter((_, i) => i % 2 === 0)
      this.stride *= 2
    }
    this.index = (this.index + 1) % 401
    if (time - this.landedAt <= 4) this.landing = this.snapshot()
  }
  recording(): ReplayFrame[] {
    const frames = this.archive.slice()
    const latest = this.snapshot().at(-1)
    if (latest && latest !== frames.at(-1)) frames.push(latest)
    return frames
  }
  snapshot(): ReplayFrame[] {
    return this.frames.slice(this.index).concat(this.frames.slice(0, this.index))
  }
}

